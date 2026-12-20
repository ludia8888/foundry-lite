import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  noteApi,
  orderScreen,
  api,
  btn,
  dialog,
  path,
  headers,
  widget,
  check,
  row,
  competingEdit,
  moduleUrl,
  show,
  attachOverlay,
  orders,
} from "./workshop-orders";

function inlineScreen() {
  const s = orderScreen();
  const form = s.widget("embedded", "actionForm", {
    title: "주문별 점검",
    actionApiName: noteApi,
    actionSource: { tableId: s.table.id, output: "selected" },
    inlineInput: { layout: "table", canSwitch: false, allowCsv: true },
  });
  s.definition.page.sections = [
    s.section("", 12, [s.table]),
    s.section("", 12, [form]),
  ];
  s.definition.pages = [s.definition.page];
  return { ...s, form };
}

const panel = (page: Page) => widget(page, "embedded");
const cell = (page: Page, n: number) =>
  panel(page).getByRole("textbox", { name: "O-" + n + " · note", exact: true });

test("an inline Action table freezes a checked set and opens the configured receipt only for a successful write", async ({
  page,
}) => {
  const s = inlineScreen();
  attachOverlay(s);
  s.form.config.successOverlayId = "receipt";
  const before = await orders(page);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(path + "apply")) writes.push(r.url());
  });
  await show(page, s);
  const f = panel(page);
  await expect(f).toContainText("표에서 처리할 항목을 체크하세요");
  await check(page, 1001).check();
  await check(page, 1002).check();
  await expect(dialog(page)).toHaveCount(0);
  await expect(btn(f, "CSV 불러오기")).toBeEnabled();
  await expect(btn(f, "같은 값")).toHaveCount(0);
  const notes: Record<string, string> = {
    "O-1001": "직접 점검 " + randomUUID(),
    "O-1002": "현장 포장 " + randomUUID(),
  };
  await cell(page, 1001).fill(notes["O-1001"]);
  await cell(page, 1002).fill(notes["O-1002"]);
  await btn(f, "실행 조건 확인").click();
  const submit = btn(f, "2개에 적용");
  await expect(submit).toBeEnabled();
  await expect(f).toContainText("주문 · 2개");
  await expect(f).toContainText("변경할 속성 · 점검 메모");
  await check(page, 1003).check();
  await expect(f).toContainText("입력 중에 선택한 대상이 바뀌었습니다.");
  await expect(submit).toHaveCount(0);
  expect(writes).toEqual([]);
  await check(page, 1003).uncheck();
  await expect(cell(page, 1001)).toHaveValue(notes["O-1001"]);
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(f).toContainText("2개 항목에 적용했습니다.");
  await expect(dialog(page)).toHaveCount(0);
  await btn(f, "결과 새로고침").click();
  const receipt = page.getByRole("dialog", { name: "처리 기록" });
  await expect(receipt).toBeVisible();
  for (const note of Object.values(notes))
    await expect(receipt.getByText(note, { exact: true })).toBeVisible();
  await btn(receipt, "닫기").click();
  await expect(check(page, 1001)).not.toBeChecked();
  await expect(f).toContainText("표에서 처리할 항목을 체크하세요");
  expect(writes).toHaveLength(1);
  const after = await orders(page);
  expect(after).toHaveLength(before.length);
  for (const original of before) {
    const saved = after.find((o) => o.objectId === original.objectId)!;
    const note = notes[original.objectId];
    expect(saved.objectVersion).toBe(original.objectVersion + (note ? 1 : 0));
    expect(saved.properties).toEqual(
      note
        ? { ...original.properties, operatorNote: note }
        : original.properties,
    );
  }
});

test("the editor binds checked rows and persists layout controls without any selected data", async ({
  page,
}) => {
  const screen = inlineScreen();
  screen.form.config.inlineInput = null;
  screen.form.config.actionSource = null;
  const url = await moduleUrl(page, screen);
  await page.goto(url);
  const inspector = btn(page, "업무 처리 양식 설정 열기");
  await inspector.click();
  const target = page.getByRole("combobox", {
    name: "처리할 대상",
    exact: true,
  });
  await target.selectOption({ label: "주문 목록 · 체크한 항목" });
  const layout = page.getByRole("combobox", { name: "기본 입력 방식" });
  const toggle = page.getByLabel("사용자가 입력 방식 전환");
  const csv = page.getByLabel("표에서 CSV 가져오기");
  await expect(layout).toHaveValue("table");
  await expect(toggle).toBeChecked();
  await expect(csv).not.toBeChecked();
  await layout.selectOption("form");
  await toggle.uncheck();
  await expect(csv).toBeDisabled();
  await toggle.check();
  await csv.check();
  await btn(page, "변경사항 게시").click();
  await expect(page.getByText("게시 버전 2", { exact: true })).toBeVisible();
  await page.reload();
  await inspector.click();
  await expect(target).toHaveValue("selected:inbox");
  await expect(layout).toHaveValue("form");
  await expect(toggle).toBeChecked();
  await expect(csv).toBeChecked();
  await btn(page, "사용자 미리보기").click();
  await expect(panel(page)).toContainText(
    "편집 미리보기에서는 일괄 처리를 실행할 수 없습니다",
  );
  await page.goto(url + "?view=published");
  await check(page, 1001).check();
  await check(page, 1002).check();
  const f = panel(page);
  await expect(btn(f, "CSV 불러오기")).toHaveCount(0);
  await f
    .getByRole("textbox", { name: "note", exact: true })
    .fill("현장 확인 중");
  await btn(f, "행마다 입력").click();
  await expect(btn(f, "CSV 불러오기")).toBeEnabled();
  await expect(cell(page, 1002)).toHaveValue("현장 확인 중");
  await cell(page, 1001).fill("냉장 확인");
  await check(page, 1002).uncheck();
  await btn(f, "입력 지우고 새 선택 사용").click();
  await expect(
    f.getByRole("textbox", { name: "note", exact: true }),
  ).toHaveValue("");
  await expect(f).not.toContainText("O-1002");
  const res = await page.request.get(
    api + "/workshop/modules/" + url.split("/").at(-1) + "?published=true",
    { headers },
  );
  expect(res.ok()).toBeTruthy();
  const saved = await res.json();
  expect(saved.publishedVersion).toBe(2);
  const definition = saved.definition;
  const item = definition.pages[0].sections[1].widgets[0];
  expect(item.config.inlineInput).toEqual({
    layout: "form",
    canSwitch: true,
    allowCsv: true,
  });
  expect(JSON.stringify(definition)).not.toMatch(
    /O-1001|O-1002|현장 확인 중|냉장 확인/,
  );
});

test("a checked input cannot bypass per-item approval, inactive permissions or stale catalogs", async ({
  page,
}) => {
  const screen = inlineScreen();
  const sent: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(path) && r.method() === "POST") sent.push(r.url());
  });
  screen.form.config.humanApprovalActionApiNames = [noteApi];
  await show(page, screen);
  await check(page, 1001).check();
  const f = panel(page);
  await expect(f).toContainText(
    "사람의 확인이 필요한 작업은 한 건씩 처리하세요.",
  );
  await expect(f.getByRole("textbox")).toHaveCount(0);
  let mode = "revoked";
  await page.route(/\/api\/actions\?limit=200/, async (route) => {
    if (mode === "error")
      return route.fulfill({
        status: 403,
        json: { error: { code: "PERMISSION_DENIED", message: "Restricted" } },
      });
    const response = await route.fetch();
    const result = await response.json();
    for (const item of result.items) {
      if (mode === "stale") item.ontologyVersionId = "obsolete";
      if (mode === "revoked" && item.apiName === noteApi)
        item.access.canApply = false;
    }
    await route.fulfill({ response, json: result });
  });
  const next = inlineScreen();
  next.form.config.inlineInput = {
    layout: "table",
    canSwitch: false,
    allowCsv: false,
  };
  await show(page, next);
  await check(page, 1001).check();
  await expect(f).toContainText("이 작업을 실행할 권한이 없습니다.");
  await expect(f.getByRole("textbox")).toHaveCount(0);
  mode = "stale";
  await page.reload();
  await expect(f).toContainText("작업 설정이 바뀌었습니다.");
  mode = "error";
  await page.reload();
  await check(page, 1001).check();
  await expect(f).toContainText("실행 권한을 확인할 수 없습니다.");
  mode = "permitted";
  await btn(f, "권한 다시 확인").click();
  await expect(cell(page, 1001)).toBeVisible();
  await expect(btn(f, "CSV 불러오기")).toHaveCount(0);
  await expect(btn(f, "CSV 양식")).toHaveCount(0);
  expect(sent).toEqual([]);
});

test("on a narrow screen a draft stays on its checked order while the active detail row changes", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await show(page, inlineScreen());
  await check(page, 1001).check();
  await cell(page, 1001).fill("화면 확인");
  await widget(page, "inbox")
    .getByRole("button", { name: /주문 #1002/ })
    .click();
  await expect(cell(page, 1001)).toHaveValue("화면 확인");
  await expect(cell(page, 1002)).toHaveCount(0);
  await check(page, 1001).uncheck();
  await expect(panel(page)).toContainText(
    "입력 중에 선택한 대상이 바뀌었습니다.",
  );
  await btn(panel(page), "입력 지우고 새 선택 사용").click();
  await expect(panel(page)).toContainText("표에서 처리할 항목을 체크하세요");
  await check(page, 1001).check();
  await expect(cell(page, 1001)).toHaveValue("");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("cancel on an explicitly connected form leaves the active row in a different table intact", async ({
  page,
}) => {
  const screen = inlineScreen();
  screen.form.config.actionSource = { tableId: "inbox", output: "active" };
  screen.form.config.inlineInput = null;
  const second = screen.widget("other", "objectTable", {
    ...screen.table.config,
    title: "추가 주문",
  });
  screen.active.config.actionSource = { tableId: "other", output: "active" };
  screen.definition.page.sections.push(
    screen.section("", 12, [second, screen.active]),
  );
  await show(page, screen);
  const f = panel(page);
  await expect(f).toContainText("주문 #1001");
  await widget(page, "other")
    .locator("tbody tr")
    .filter({ hasText: "O-1003" })
    .click();
  await expect(widget(page, "single")).toContainText("주문 #1003");
  await check(page, 1001).check();
  await expect(f).toContainText("주문 #1001");
  await btn(f, "취소").click();
  await expect(f).toContainText("처리할 행을 여세요");
  await expect(widget(page, "single")).toContainText("주문 #1003");
  await expect(check(page, 1001)).toBeChecked();
  await row(page, 1002).click();
  await expect(f).toContainText("주문 #1002");
  await expect(widget(page, "single")).toContainText("주문 #1003");
});

test("a concurrent edit rejects every inline row, does not open the success drawer, and reloads the new version", async ({
  page,
}) => {
  const screen = inlineScreen();
  attachOverlay(screen);
  screen.form.config.successOverlayId = "receipt";
  const before = await orders(page);
  const original = before.find((o) => o.objectId === "O-1001")!;
  const blocked = before.find((o) => o.objectId === "O-1002")!;
  await show(page, screen);
  await check(page, 1001).check();
  await check(page, 1002).check();
  const f = panel(page);
  await cell(page, 1001).fill("다시 검토할 항목");
  await cell(page, 1002).fill("다시 검토할 항목");
  await btn(f, "실행 조건 확인").click();
  const submit = btn(f, "2개에 적용");
  await expect(submit).toBeEnabled();
  const accepted = await competingEdit(page, blocked);
  await submit.click();
  await expect(f).toContainText("충돌로 미적용");
  await btn(f, "닫고 새로고침").click();
  await expect(row(page, 1002)).toContainText(accepted);
  await expect(f).toContainText("표에서 처리할 항목을 체크하세요");
  await expect(dialog(page)).toHaveCount(0);
  const after = await orders(page);
  const untouched = after.find((o) => o.objectId === original.objectId)!;
  expect(untouched.properties).toEqual(original.properties);
  expect(untouched.objectVersion).toBe(original.objectVersion);
  expect(
    after.find((o) => o.objectId === blocked.objectId)!.objectVersion,
  ).toBe(blocked.objectVersion + 1);
});
