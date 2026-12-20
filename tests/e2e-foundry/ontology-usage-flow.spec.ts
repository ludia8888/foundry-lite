import { randomUUID } from "node:crypto";
import {
  addInput,
  newBranch,
  nodes,
  routeFor,
  save,
} from "./pipeline-edit-helpers";
import { expect, test, type Page } from "@playwright/test";
import {
  api,
  batch,
  btn,
  buttonText,
  check,
  expectSaved,
  headers,
  moduleUrl,
  orderScreen,
  orders,
  review,
} from "./workshop-orders";

const objectPath = "/ontology?objectType=Order";
const view = objectPath + "&tab=usage";
const resource = "/ontology/resources/object_type/Order/";
const body = (page: Page) => page.getByRole("region", { name: "객체 사용량" });
const links = (page: Page) =>
  body(page).getByRole("region", { name: "연결된 Workshop 앱" });
const summary = (page: Page) =>
  body(page).getByRole("complementary", { name: "기간 합계" });
async function totals(page: Page) {
  const response = await page.request.get(
    api + resource + "usage?windowDays=30",
    { headers },
  );
  expect(response.ok()).toBeTruthy();
  return (await response.json()).actionRuns.totalRuns as number;
}

test("follow a saved pipeline input to the object and published app, edit one order and verify activity", async ({
  page: pipeline,
}) => {
  test.setTimeout(120_000);
  const { id } = await newBranch(pipeline);
  await pipeline.goto(routeFor(id));
  await addInput(pipeline, "clean.orders");
  await save(pipeline, id);
  await expect(btn(pipeline, "저장")).toBeDisabled();
  await pipeline.reload();
  await expect(nodes(pipeline)).toHaveCount(1);
  await btn(pipeline, "파이프라인 출력 열기").click();
  const panel = pipeline.getByRole("region", {
    name: "파이프라인 출력",
    exact: true,
  });
  await panel.getByRole("tab", { name: "객체 타입" }).click();
  const manager = pipeline.waitForEvent("popup");
  await panel.locator('a[href="' + objectPath + '"]').click();
  const page = await manager;
  await expect(page).toHaveURL(new RegExp("objectType=Order$"));
  const screen = orderScreen();
  const name = "출고 " + randomUUID();
  screen.definition.name = name;
  const url = await moduleUrl(page, screen);
  const before = await orders(page);
  const initial = await totals(page);
  await btn(page, "사용량과 연결된 앱 보기").click();
  await expect(page).toHaveURL(new RegExp("tab=usage"));
  await expect(summary(page)).toContainText("액션 실행" + initial + "회");
  const apps = links(page);
  await apps.getByRole("checkbox").check();
  await apps.getByRole("searchbox").fill(name);
  const link = apps.getByRole("link", { name: new RegExp(name) });
  await expect(link).toHaveAttribute("href", url + "?view=published");
  await expect(link).toContainText("위젯 5개 · 작업 2개");
  const opening = page.waitForEvent("popup");
  await link.click();
  const app = await opening;
  await check(app, 1001).check();
  await btn(batch(app), buttonText).click();
  const note = "확인 " + randomUUID();
  const apply = await review(app, note, 1);
  await apply.click();
  await expect.poll(() => totals(page)).toBe(initial + 1);
  await expectSaved(page, before, ["O-1001"], note);
  await app.close();
  await btn(page, "사용량 새로고침").click();
  await expect(summary(page)).toContainText("액션 실행" + (initial + 1) + "회");
  await expect(links(page).getByRole("searchbox")).toHaveValue(name);
  await expect(summary(page)).toContainText(/액션 실행자[1-9][0-9]*명/);
});

test("daily charts keep the same date highlighted across keyboard navigation, period changes and small screens", async ({
  page,
}) => {
  await page.goto(view);
  const timeline = body(page).getByRole("region", { name: "기간별 실행 횟수" });
  const actors = body(page).getByRole("region", { name: "일별 실행자 수" });
  await expect(timeline.getByRole("button")).toHaveCount(31);
  await btn(page, "7일").click();
  await expect(timeline.getByRole("button")).toHaveCount(8);
  await timeline.getByRole("button").last().press("Home");
  await expect(actors.getByRole("button").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("ArrowRight");
  await expect(timeline.getByRole("button").nth(1)).toBeFocused();
  await expect(actors.getByRole("button").nth(1)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await btn(page, "90일").click();
  await expect(timeline.getByRole("button")).toHaveCount(91);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    )
    .toBe(true);
  await expect(links(page).getByRole("searchbox")).toBeVisible();
  await page.reload();
  await expect(summary(page)).toContainText("최근 30일 합계");
});

test("lack of project access hides a previously listed app on refresh; a failed usage request remains retryable", async ({
  page,
}) => {
  const s = orderScreen();
  s.definition.name = "내 앱 " + randomUUID();
  const url = await moduleUrl(page, s);
  await page.goto(view);
  const link = links(page).getByRole("link", {
    name: new RegExp(s.definition.name),
  });
  await expect(link).toBeVisible();
  const dependents = "**/api" + resource + "dependents";
  await page.route(dependents, (r) =>
    r.continue({
      headers: {
        ...r.request().headers(),
        "x-user-id": "other-" + randomUUID(),
        "x-roles": "viewer",
      },
    }),
  );
  await btn(page, "사용량 새로고침").click();
  await expect(link).toHaveCount(0);
  await expect(links(page)).toBeVisible();
  await expect(
    page.locator('a[href="' + url + '?view=published"]'),
  ).toHaveCount(0);
  await page.unroute(dependents);
  const target = "**/api" + resource + "usage?*";
  await page.route(target, (r) => r.abort("failed"));
  await btn(page, "사용량 새로고침").click();
  await expect(body(page).getByRole("alert")).toContainText(
    "실행 기록을 불러오지 못했습니다",
  );
  await expect(summary(page)).toHaveCount(0);
  await page.unroute(target);
  await btn(page, "사용량 새로고침").click();
  await expect(summary(page)).toBeVisible();
  await expect(link).toBeVisible();
});

test("the overview pairs the live source preview with the 30 day chart without discovering unrelated applications", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(resource)) requests.push(r.url());
  });
  await page.goto(objectPath);
  const overview = page.getByRole("region", { name: "사용량 요약" });
  const chart = overview.getByRole("region", { name: "일별 실행" });
  await expect(chart.getByRole("button")).toHaveCount(31);
  expect(requests.some((r) => r.includes("dependents"))).toBe(false);
  const sources = page.getByRole("region", { name: "연결 데이터" });
  const source = sources.getByRole("link", { name: "clean.orders" });
  await expect(source).toHaveAttribute("href", "/datasets?ref=clean.orders");
  await source.scrollIntoViewIfNeeded();
  await expect(btn(page, "객체 타입")).toBeInViewport();
  const opening = page.waitForEvent("popup");
  await source.click();
  const data = await opening;
  await expect(data.locator("body")).toContainText("O-1001");
  await data.close();
  await btn(page, "열 연결 보기").click();
  await expect(
    page.getByText("데이터셋 컬럼", { exact: true }).first(),
  ).toBeVisible();
  await btn(page, "개요").click();
  await btn(page, "사용량과 연결된 앱 보기").click();
  await expect(summary(page)).toContainText("최근 30일 합계");
  await expect(links(page)).toBeVisible();
});
