import { expect, test, type Page } from "@playwright/test";
import {
  createPage,
  DEFAULT_MODULE_HEADER,
} from "../../apps/foundry/src/features/workshop/lib/app-model";
import {
  btn,
  buttonText,
  moduleUrl,
  orderScreen,
  show,
  widget,
  dialog,
  check,
  row,
} from "./workshop-orders";

function headerScreen() {
  const s = orderScreen();
  const { definition } = s;
  const { page, header } = definition;
  header.title = "출고 점검 센터";
  header.module = { ...DEFAULT_MODULE_HEADER };
  const search = s.widget("across", "searchBar", { title: "전체 주문 검색" });
  header.slots.left.widgets = [search];
  s.active.config.actionSource = null;
  header.slots.right.widgets = [s.active];
  page.name = "주문 현황";
  page.intent = "overview";
  page.sections = [s.section("", 12, [s.table])];
  const second = createPage("주문 대장", false);
  second.intent = "records";
  const list = s.widget("second-list", "objectTable", {
    ...s.table.config,
    title: "점검 결과",
  });
  second.sections = [s.section("", 12, [list])];
  definition.pages = [page, second];
  return s;
}

const header = (page: Page) =>
  page.getByRole("region", { name: "모듈 헤더", exact: true });
const search = (page: Page) =>
  header(page).getByRole("textbox", { name: "전체 주문 검색" });
const editHeader = (page: Page) =>
  page.getByRole("button", { name: /^헤더( 표시| 숨김)?$/ });

test("the horizontal header keeps its search and action bound to the visible page and survives scrolling", async ({
  page,
}) => {
  const s = headerScreen();
  s.definition.header.module!.heightPx = 72;
  for (const i of [1, 2, 3])
    s.definition.page.sections.push(
      s.section("", 12, [
        s.widget("more-" + i, "objectDetail", {
          title: "점검 상세 " + i,
          propertyApiNames: ["orderId", "amount"],
        }),
      ]),
    );
  await page.setViewportSize({ width: 1280, height: 498 });
  await show(page, s);
  await expect(page).toHaveTitle("출고 점검 센터");
  const h = header(page);
  await expect(h).toHaveAttribute("data-orientation", "horizontal");
  await expect(h).toHaveCSS("min-height", "72px");
  await expect(btn(h, "주문 현황")).toHaveAttribute("aria-current", "page");
  await expect(btn(h, buttonText)).toBeEnabled();
  await expect(page.getByText("오늘의 업무 흐름")).toHaveCount(0);
  await search(page).fill("O-1002");
  await expect(row(page, 1001)).toHaveCount(0);
  await expect(row(page, 1002)).toBeVisible();
  await check(page, 1002).check();
  const y = (await h.boundingBox())!.y;
  const content = page.getByRole("region", { name: "주문 현황 내용" });
  await content.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect(await content.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect((await h.boundingBox())!.y).toBe(y);
  await btn(h, "주문 대장").click();
  await expect(widget(page, "second-list")).toContainText("O-1002");
  await expect(widget(page, "second-list")).not.toContainText("O-1001");
  await expect(btn(h, "주문 대장")).toHaveAttribute("aria-current", "page");
  await expect(search(page)).toHaveValue("O-1002");
  await btn(h, buttonText).click();
  await expect(dialog(page)).toContainText("주문 #1002");
  await btn(dialog(page), "취소").click();
  await btn(h, "검색 지우기").click();
  await btn(h, "주문 현황").click();
  await expect(row(page, 1001)).toBeVisible();
  await expect(check(page, 1002)).not.toBeChecked();
});

test("a published vertical header keeps page and action icons, hides search when folded, and reflows on a phone", async ({
  page,
}) => {
  const screen = headerScreen();
  delete screen.definition.header.module;
  const url = await moduleUrl(page, screen);
  await page.goto(url);
  await editHeader(page).click();
  await page.getByRole("checkbox", { name: "간결한 모듈 헤더 사용" }).check();
  await page
    .getByRole("textbox", { name: "헤더 제목" })
    .fill("출고팀 주문 검토");
  await btn(page, "세로").click();
  const width = page.getByRole("spinbutton", { name: "헤더 너비" });
  await width.fill("236");
  await width.press("Enter");
  const initial = page.getByRole("checkbox", { name: "처음에는 접어서 표시" });
  await initial.check();
  await page.getByRole("combobox", { name: "헤더 배경" }).selectOption("navy");
  await btn(page, "변경사항 게시").click();
  await expect(page.getByText("게시 버전 2", { exact: true })).toBeVisible();
  await page.reload();
  await editHeader(page).click();
  await expect(initial).toBeChecked();
  await expect(width).toHaveValue("236");
  await expect(btn(page, "세로")).toHaveAttribute("aria-pressed", "true");
  await page.goto(url + "?view=published");
  const h = header(page);
  await expect(page).toHaveTitle("출고팀 주문 검토");
  await expect(h).toHaveAttribute("data-orientation", "vertical");
  await expect(h).toHaveCSS("width", "48px");
  await expect(search(page)).toHaveCount(0);
  await expect(btn(h, "주문 대장")).toHaveText("");
  await expect(btn(h, buttonText)).toBeEnabled();
  await expect(btn(h, buttonText)).toHaveText("");
  await btn(h, buttonText).click();
  await expect(dialog(page)).toContainText("주문 #1001");
  await btn(dialog(page), "취소").click();
  await btn(h, "주문 대장").click();
  await expect(widget(page, "second-list")).toBeVisible();
  await btn(h, "헤더 펼치기").click();
  await expect(h).toHaveCSS("width", "236px");
  await expect(btn(h, buttonText)).toHaveText(buttonText);
  await expect(search(page)).toBeVisible();
  await search(page).fill("O-1003");
  await btn(h, "헤더 접기").click();
  await expect(widget(page, "second-list")).not.toContainText("O-1001");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(h).toHaveAttribute("data-orientation", "horizontal");
  await expect(search(page)).toHaveValue("O-1003");
  expect((await h.boundingBox())!.height).toBeLessThan(140);
  await expect(btn(h, "헤더 펼치기")).toHaveCount(0);
  await btn(h, "주문 현황").click();
  await expect(widget(page, "inbox")).toContainText("O-1003");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(h).toHaveCSS("width", "48px");
});

test("a hidden toolbar preserves navigation and an empty custom title uses the module name", async ({
  page,
}) => {
  const screen = headerScreen();
  const { definition } = screen;
  definition.header.visible = false;
  definition.header.title = " ";
  const url = await show(page, screen);
  await expect(header(page)).toHaveCount(0);
  await expect(page).toHaveTitle(definition.name);
  await page
    .getByRole("combobox", { name: "페이지 이동" })
    .selectOption({ label: "주문 대장" });
  await expect(widget(page, "second-list")).toContainText("O-1001");
  await page.goto(url);
  await editHeader(page).click();
  await expect(
    page.getByRole("checkbox", { name: "헤더 표시" }),
  ).not.toBeChecked();
  await page.getByRole("checkbox", { name: "헤더 표시" }).check();
  const height = page.getByRole("spinbutton", { name: "헤더 최소 높이" });
  await height.fill("1000");
  await height.press("Enter");
  await expect(height).toHaveValue("144");
  await btn(page, "사용자 미리보기").click();
  await expect(header(page)).toHaveCSS("min-height", "144px");
  await btn(page, "편집으로 돌아가기").click();
  await expect(header(page)).toHaveCount(0);
  await expect(page).not.toHaveTitle(definition.name);
  await page.goto(url + "?view=published");
  await expect(widget(page, "inbox")).toBeVisible();
  await expect(header(page)).toHaveCount(0);
});
