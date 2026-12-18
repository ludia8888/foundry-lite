import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Locator } from "@playwright/test";
import {
  createEmptyAppDefinition,
  createSection,
  createWidget,
  resourceMetadataForAppDefinition,
  type WidgetConfig,
  type AppWidget,
  type AppDefinition,
} from "../../apps/foundry/src/features/workshop/lib/app-model";

const noteApi = "RecordOrderReviewNote";
const buttonText = "주문 점검 메모";

function orderScreen() {
  const definition = createEmptyAppDefinition();
  definition.name = "출고 관리";
  definition.purpose =
    "주문을 열어 상세 정보를 살펴보거나, 체크한 주문에 같은 점검 메모를 남기세요.";
  definition.header.title = definition.name;
  definition.theme = {
    preset: "ocean",
    brandName: "물류 운영",
    logoText: "물류",
  };
  definition.shell = {
    ...definition.shell,
    navigation: "topbar",
    pageWidth: "wide",
  };
  definition.presentation.objectTypeNames = { Order: "주문" };
  definition.presentation.actionNames = {
    [noteApi]: buttonText,
    ApproveOrder: "주문 승인",
  };
  definition.presentation.propertyNames = {
    orderId: "주문 번호",
    customerId: "고객 번호",
    amount: "금액",
    operatorNote: "점검 메모",
    status: "상태",
    riskScore: "위험 점수",
  };
  const page = definition.page;
  page.name = "출고 전 주문 점검";
  const widget = (
    id: string,
    kind: AppWidget["kind"],
    config: WidgetConfig,
  ) => {
    const item = createWidget(kind, { objectApiName: "Order", ...config });
    item.id = id;
    return item;
  };
  const section = (
    name: string,
    span: 3 | 4 | 6 | 8 | 9 | 12,
    widgets: AppWidget[],
  ) => ({
    ...createSection(name, "flow", span),
    style: {
      background: "transparent",
      padding: "none" as const,
      border: "none" as const,
    },
    widgets,
  });
  const fields = ["orderId", "customerId", "amount", "status", "operatorNote"];
  const table = widget("inbox", "objectTable", {
    title: "주문 목록",
    propertyApiNames: fields,
    enableMultiSelect: true,
    autoSelectFirst: true,
  });
  const group = (id: string, title: string, output: "active" | "selected") =>
    widget(id, "buttonGroup", {
      title,
      actionSource: { tableId: table.id, output },
      actionApiNames: [noteApi],
      actionLayout: "inline",
      invalidActionDisplay: "disabled",
    });
  const active = group("single", "보고 있는 주문", "active");
  const checked = group("batch", "여러 주문에 메모 남기기", "selected");
  const detail = widget("info", "objectDetail", {
    title: "상세 정보",
    propertyApiNames: fields,
  });
  const search = widget("lookup", "searchBar", { title: "주문 검색" });
  page.sections = [
    section("", 8, [search, table]),
    section("", 4, [checked, active, detail]),
  ];
  definition.pages = [page];
  return { definition, table, active, checked, widget, section, detail };
}

function publication(ref: string, definition: AppDefinition) {
  return {
    resourceType: "workshop_app",
    sourceSurface: "workshop",
    sourceRef: ref,
    displayName: definition.name,
    metadata: resourceMetadataForAppDefinition(definition),
    operationsPath: "/workshop/" + ref,
    workshopPublication: {
      expectedRevision: 0,
      description: "현재 행과 체크 목록을 따로 쓰는 주문 점검 화면",
    },
  };
}

import {
  applySelection,
  emptySelection,
  activeIdFor,
} from "../../apps/foundry/src/features/workshop/lib/table-selection";
const api =
  (
    process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000"
  ).replace(/\/+$/, "") + "/api";
const btn = (p: Page | Locator, name: string) =>
  p.getByRole("button", { name, exact: true });
const dialog = (page: Page) => page.getByRole("dialog");
const field = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "note", exact: true });
const path = "/api/actions/RecordOrderReviewNote/";
const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};

const widget = (page: Page, id: string) =>
  page.locator('[data-widget-id="' + id + '"]');
const check = (page: Page, n: number) =>
  widget(page, "inbox").getByRole("checkbox", {
    name: "주문 #" + n + " 체크",
    exact: true,
  });
const row = (page: Page, n: number) =>
  widget(page, "inbox")
    .locator("tbody tr")
    .filter({ hasText: "O-" + n });
const batch = (page: Page) => widget(page, "batch");
const single = (page: Page) => widget(page, "single");

async function moduleUrl(page: Page, screen: ReturnType<typeof orderScreen>) {
  const ref = "check-" + randomUUID();
  const response = await page.request.post(api + "/resources/register", {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    data: publication(ref, screen.definition),
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return "/workshop/" + ref;
}

async function show(page: Page, screen = orderScreen()) {
  const url = await moduleUrl(page, screen);
  await page.goto(url + "?view=published");
  await expect(widget(page, "inbox")).toBeVisible();
  return url;
}

function attachOverlay(screen: ReturnType<typeof orderScreen>) {
  const { definition, section, widget } = screen;
  definition.overlays.push({
    id: "receipt",
    kind: "drawer",
    widthPx: 420,
    name: "처리 기록",
    sections: [
      section("", 12, [
        widget("log", "objectTable", {
          title: "점검 내역",
          propertyApiNames: ["orderId", "operatorNote"],
        }),
      ]),
    ],
  });
}

type Order = {
  objectId: string;
  objectVersion: number;
  properties: Record<string, unknown>;
};
const principal = () => ({
  "x-tenant-id": "tenant-demo",
  "x-user-id": "explore-" + randomUUID().slice(0, 12),
  "x-roles": "ops_manager,data_engineer,finance",
});

async function orders(page: Page): Promise<Order[]> {
  const response = await page.request.post(api + "/objects/Order/query", {
    headers: principal(),
    data: { limit: 500 },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  const result = await response.json();
  expect(result.nextCursor).toBeFalsy();
  expect(result.items.length).toBeGreaterThanOrEqual(3);
  return result.items;
}
async function competingEdit(page: Page, order: Order) {
  const note = "동료가 점검함 " + randomUUID();
  const response = await page.request.post(
    api + "/actions/RecordOrderReviewNote/apply",
    {
      headers: { ...principal(), "Idempotency-Key": randomUUID() },
      data: {
        target: { objectType: "Order", objectId: order.objectId },
        expectedObjectVersion: order.objectVersion,
        params: { note },
      },
    },
  );
  expect(response.ok(), await response.text()).toBeTruthy();
  return note;
}
async function expectSaved(
  page: Page,
  before: Order[],
  ids: string[],
  note: string,
) {
  const snapshot = (rows: Order[]) =>
    rows.map(({ objectId, objectVersion, properties }) => ({
      objectId,
      objectVersion,
      properties,
    }));
  const expected = snapshot(before).map((row) =>
    ids.includes(row.objectId)
      ? {
          ...row,
          objectVersion: row.objectVersion + 1,
          properties: { ...row.properties, operatorNote: note },
        }
      : row,
  );
  expect(snapshot(await orders(page))).toEqual(expected);
}

async function review(page: Page, note: string, count: number) {
  await field(page).fill(note);
  const review = btn(dialog(page), "실행 조건 확인");
  await expect(review).toBeEnabled();
  await review.click();
  const submit = btn(dialog(page), count + "개에 적용");
  await expect(submit).toBeEnabled();
  await expect(dialog(page)).toContainText("변경할 속성 · operatorNote");
  return submit;
}

test("table identity includes the object type, and a hidden row is not restored silently", () => {
  const mounted = applySelection(emptySelection(), {
    type: "syncTable",
    tableId: "orders",
    objectType: "Order",
    visible: new Set(["1", "2"]),
    multiple: true,
    autoSelect: true,
  });
  expect(activeIdFor(mounted, "Order")).toBe("1");
  expect(activeIdFor(mounted, "Customer")).toBeNull();
  const other = applySelection(mounted, {
    type: "selectObject",
    objectId: "1",
    objectType: "Customer",
  });
  expect(activeIdFor(other, "Order")).toBeNull();
  expect(other.tables.get("orders")?.active).toBe("1");
  const hidden = applySelection(other, {
    type: "syncTable",
    tableId: "orders",
    objectType: "Order",
    visible: new Set(["2"]),
    multiple: true,
    autoSelect: true,
  });
  expect(hidden.tables.get("orders")?.active).toBeNull();
  expect(activeIdFor(hidden, "Customer")).toBe("1");
});

test("one page shares its reads, keeps separate outputs per table, and prunes hidden checks", async ({
  page,
}) => {
  const s = orderScreen();
  s.definition.page.sections.push(
    s.section("", 12, [
      s.widget("another", "objectTable", {
        title: "두 번째 표",
        autoSelectFirst: false,
        enableMultiSelect: false,
        propertyApiNames: ["orderId"],
      }),
    ]),
  );
  const counters = { objects: 0, actions: 0 };
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/objects/Order/query") counters.objects++;
    if (path === "/api/actions") counters.actions++;
  });
  await show(page, s);
  const table = widget(page, "inbox");
  const second = widget(page, "another");
  await expect(row(page, 1001)).toHaveAttribute("aria-selected", "true");
  await expect(second.locator("tr[aria-selected=true]")).toHaveCount(0);
  await expect(second.getByRole("checkbox")).toHaveCount(0);
  await expect(btn(batch(page), buttonText)).toBeDisabled();
  await expect(btn(single(page), buttonText)).toBeEnabled();
  await check(page, 1001).check();
  await row(page, 1002).press("Space");
  await row(page, 1003).press("Enter");
  await expect(row(page, 1003)).toHaveAttribute("aria-selected", "true");
  await expect(batch(page)).toContainText("체크한 항목 2건");
  await expect(widget(page, "info")).toContainText("주문 #1003");
  await second.getByText("O-1002", { exact: true }).click();
  await expect(widget(page, "info")).toContainText("주문 #1002");
  await expect(single(page)).toContainText("현재 행 · 주문 #1003");
  await btn(table, "금액").click();
  await expect(check(page, 1002)).toBeChecked();
  await expect(
    table.getByRole("checkbox", { name: "표시된 행 모두 체크" }),
  ).toHaveAttribute("aria-checked", "mixed");
  await page.getByPlaceholder("주문 검색", { exact: true }).fill("O-1001");
  await expect(batch(page)).toContainText("체크한 항목 1건");
  await expect(single(page)).toContainText("현재 행 없음");
  await page.getByPlaceholder("주문 검색", { exact: true }).clear();
  await expect(check(page, 1002)).not.toBeChecked();
  await expect(check(page, 1001)).toBeChecked();
  await expect(btn(single(page), buttonText)).toBeDisabled();
  expect(counters).toEqual({ objects: 1, actions: 1 });
});

test("checked orders are reviewed at their displayed versions and a lost response changes only those orders once", async ({
  page,
}) => {
  const s = orderScreen();
  attachOverlay(s);
  s.checked.config.successOverlayId = "receipt";
  const before = await orders(page);
  const ids = ["O-1001", "O-1002"];
  const attempts: { key: string; data: unknown; run: string }[] = [];
  await page.route("**" + path + "apply-batch", async (route) => {
    const response = await route.fetch();
    expect(response.ok(), await response.text()).toBeTruthy();
    attempts.push({
      key: route.request().headers()["idempotency-key"],
      data: route.request().postDataJSON(),
      run: (await response.json()).actionRunId,
    });
    if (attempts.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  });

  await show(page, s);
  await check(page, 1001).check();
  await check(page, 1002).check();
  await row(page, 1003).click();
  await btn(batch(page), buttonText).click();
  const d = dialog(page);
  await expect(d.getByRole("row")).toHaveCount(3);
  await expect(d).not.toContainText("O-1003");
  const note = "검토 " + randomUUID();
  const apply = await review(page, note, 2);
  expect(await orders(page)).toEqual(before);
  await apply.click();
  await expect(field(page)).toBeDisabled();
  await expect(page.getByRole("dialog", { name: "처리 기록" })).toHaveCount(0);
  await btn(d, "같은 요청으로 재시도").click();
  await expect(d).toContainText("이미 처리된 요청입니다.");
  expect(attempts).toHaveLength(2);
  expect(attempts[0].key).toBeTruthy();
  expect(attempts[0].run).toBeTruthy();
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0].data).toMatchObject({
    params: { note },
    expectedPlanHash: expect.stringMatching(/^[0-9a-f]{64}$/),
    targets: ids.map((id) => ({
      objectId: id,
      expectedObjectVersion: before.find((o) => o.objectId === id)!
        .objectVersion,
    })),
  });
  await expectSaved(page, before, ids, note);
  await btn(d, "결과 새로고침").click();
  const result = page.getByRole("dialog", { name: "처리 기록" });
  await expect(result).toBeVisible();
  await expect(result.getByText(note, { exact: true })).toHaveCount(2);
  await btn(result, "닫기").click();
  await expect(batch(page)).toContainText("체크한 항목 0건");
});

test("approval applies only to the active order; a confirmation cannot be bypassed through a checked list", async ({
  page,
}) => {
  const screen = orderScreen();
  screen.active.config.humanApprovalActionApiNames = [noteApi];
  const before = await orders(page);
  await show(page, screen);
  await check(page, 1001).check();
  await check(page, 1002).check();
  await row(page, 1003).click();
  await expect(btn(batch(page), buttonText)).toBeDisabled();
  await expect(batch(page)).toContainText("한 건씩 처리");
  await btn(single(page), buttonText).click();
  const d = dialog(page);
  await expect(d).toContainText("주문 #1003");
  const note = "담당자 검토 " + randomUUID();
  await field(page).fill(note + " · 수정 전");
  await btn(d, "내용 검토").click();
  await expect(btn(d, "확인하고 실행")).toBeVisible();
  await field(page).fill(note);
  await expect(btn(d, "확인하고 실행")).toHaveCount(0);
  await btn(d, "내용 검토").click();
  expect(await orders(page)).toEqual(before);
  await btn(d, "확인하고 실행").click();
  await expect(d).toHaveCount(0);
  await expectSaved(page, before, ["O-1003"], note);
  await expect(row(page, 1003)).toContainText(note);
});

test("a newly hidden or stale order cancels every write and cannot trigger the completion event", async ({
  page,
}) => {
  const before = await orders(page);
  const screen = orderScreen();
  attachOverlay(screen);
  screen.checked.config.successOverlayId = "receipt";
  await show(page, screen);
  await check(page, 1001).check();
  await check(page, 1002).check();
  await btn(batch(page), buttonText).click();
  const apply = await review(page, "검토 취소", 2);
  const second = before.find((row) => row.objectId === "O-1002")!;
  const note = await competingEdit(page, second);
  await apply.click();
  await expect(dialog(page)).toContainText(
    "검토한 대상이나 작업이 변경되어 적용하지 않았습니다",
  );
  await expectSaved(page, before, [second.objectId], note);
  await btn(dialog(page), "닫고 새로고침").click();
  await expect(row(page, 1002)).toContainText(note);
  await expect(dialog(page)).toHaveCount(0);
  await expect(check(page, 1001)).not.toBeChecked();
});

test("a pending server operation cannot report success or change its submitted input", async ({
  page,
}) => {
  const screen = orderScreen();
  attachOverlay(screen);
  screen.active.config.successOverlayId = "receipt";
  const submitted: { key: string; data: unknown }[] = [];
  await page.route("**" + path + "apply", async (route) => {
    submitted.push({
      key: route.request().headers()["idempotency-key"],
      data: route.request().postDataJSON(),
    });
    await route.fulfill({
      json: {
        status: submitted.length === 1 ? "running" : "failed",
        actionRunId: "pending-test",
      },
    });
  });
  await show(page, screen);
  await btn(single(page), buttonText).click();
  await field(page).fill("실행 대기");
  await btn(dialog(page), buttonText).click();
  await expect(dialog(page)).toContainText("처리 중입니다");
  await expect(field(page)).toBeDisabled();
  await btn(dialog(page), "진행 상황 다시 확인").click();
  await expect(dialog(page)).toContainText("완료되지 않았습니다");
  await expect(btn(dialog(page), "처리 중단")).toBeDisabled();
  await expect(dialog(page)).not.toContainText("업무를 완료했습니다");
  await expect(page.getByRole("dialog", { name: "처리 기록" })).toHaveCount(0);
  expect(submitted).toHaveLength(2);
  expect(submitted[0]).toEqual(submitted[1]);
  expect(submitted[0].key).toBeTruthy();
});

test("mobile checks survive opening a different order and the preview cannot submit", async ({
  page,
}) => {
  const s = orderScreen();
  s.table.config.autoSelectFirst = false;
  s.active.config.actionLayout = "menu";
  s.checked.config.invalidActionDisplay = "hidden";
  const url = await moduleUrl(page, s);
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(path) && r.method() === "POST") writes.push(r.url());
  });
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto(url);
  await btn(page, "사용자 화면 보기").last().click();
  const table = widget(page, "inbox");
  await expect(single(page)).toContainText("현재 행 없음");
  await check(page, 1001).check();
  await table.getByRole("button", { name: /주문 #1003/ }).click();
  await expect(batch(page)).toContainText("체크한 항목 1건");
  await expect(btn(batch(page), buttonText)).toHaveCount(0);
  await expect(batch(page)).toContainText("편집 미리보기");
  await btn(single(page), "작업 선택").click();
  await page.getByRole("menuitem", { name: buttonText }).click();
  await expect(dialog(page)).toContainText("주문 #1003");
  await field(page).fill("미리보기");
  await expect(
    btn(dialog(page), "미리보기에서는 실행할 수 없습니다"),
  ).toBeDisabled();
  expect(writes).toEqual([]);
  await btn(dialog(page), "취소").click();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("an editor reconnects a table output and publishes settings without leaking runtime IDs", async ({
  page,
}) => {
  const url = await moduleUrl(page, orderScreen());
  await page.goto(url);
  await btn(page, "업무 목록 설정 열기").click();
  await page.getByLabel("처음에 첫 행을 현재 행으로 표시").uncheck();
  await page.getByLabel("여러 행 체크 허용").uncheck();
  await expect(page.getByRole("alert")).toContainText(
    "처리할 표와 행을 다시 연결",
  );
  await expect(btn(page, "변경사항 게시")).toBeDisabled();
  await expect(btn(page, "초안 저장")).toBeEnabled();
  await btn(page, "다음 업무 설정 열기").first().click();
  const targets = page.getByRole("combobox", {
    name: "처리할 대상",
    exact: true,
  });
  await expect(targets).toHaveValue("missing");
  await targets.selectOption({ label: "주문 목록 · 현재 행" });
  await page
    .getByRole("combobox", { name: "버튼 배치" })
    .selectOption({ label: "메뉴" });
  await page
    .getByRole("combobox", { name: "실행할 수 없는 버튼" })
    .selectOption({ label: "숨기기" });
  await btn(page, "변경사항 게시").click();
  await expect(page.getByText("게시 버전 2", { exact: true })).toBeVisible();
  await page.reload();
  await btn(page, "다음 업무 설정 열기").first().click();
  await expect(targets).toHaveValue("active:inbox");
  await page.goto(url + "?view=published");
  await expect(batch(page)).toContainText("현재 행 없음");
  await expect(widget(page, "inbox").getByRole("checkbox")).toHaveCount(0);
  await expect(btn(batch(page), "작업 선택")).toHaveCount(0);
  await row(page, 1002).click();
  await btn(batch(page), "작업 선택").click();
  await page.getByRole("menuitem", { name: buttonText }).click();
  await expect(dialog(page)).toContainText("주문 #1002");
  await btn(dialog(page), "취소").click();
  const res = await page.request.get(
    api + "/workshop/modules/" + url.split("/").at(-1) + "?published=true",
    { headers },
  );
  expect(res.ok()).toBeTruthy();
  const saved = await res.json();
  expect(saved.publishedVersion).toBe(2);
  expect(JSON.stringify(saved.definition)).not.toContain("O-1002");
});

test("clearing the last action never enables every operation on the same object type", async ({
  page,
}) => {
  const url = await moduleUrl(page, orderScreen());
  await page.goto(url);
  await btn(page, "다음 업무 설정 열기").last().click();
  const group = page.getByRole("group", { name: "사용자가 할 수 있는 일" });
  const option = group.getByRole("checkbox", { name: buttonText, exact: true });
  await expect(option).toBeChecked();
  await option.uncheck();
  await expect(option).not.toBeChecked();
  await btn(page, "변경사항 게시").click();
  await expect(page.getByText("게시 버전 2", { exact: true })).toBeVisible();
  await page.goto(url + "?view=published");
  await expect(single(page)).toContainText(
    "지금 실행할 수 있는 업무가 없습니다",
  );
  await expect(single(page).getByRole("button")).toHaveCount(0);
  await expect(btn(batch(page), buttonText)).toBeDisabled();
});

test("a revoked permission, a mixed action catalog and a failed lookup block execution, then retry uses current permissions", async ({
  page,
}) => {
  let mode = "revoked";
  let passes = 0;
  await page.route(/\/api\/actions\?limit=200/, async (route) => {
    passes++;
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
  await show(page);
  const launch = btn(single(page), buttonText);
  await expect(single(page)).toContainText("이 작업을 실행할 권한이 없습니다");
  await expect(launch).toBeDisabled();
  mode = "stale";
  await page.reload();
  await expect(single(page)).toContainText("작업 설정이 바뀌었습니다");
  await expect(launch).toBeDisabled();
  mode = "error";
  await page.reload();
  await expect(launch).toBeDisabled();
  await expect(btn(single(page), "권한 다시 확인")).toBeEnabled();
  mode = "success";
  await btn(single(page), "권한 다시 확인").click();
  await expect(launch).toBeEnabled();
  expect(passes).toBe(4);
});

test("a checked set of 501 visible records stops at the Workshop limit before any action is called", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes(path)) calls.push(r.url());
  });
  await page.route("**/api/objects/Order/query", async (route) => {
    const { cursor, limit } = route.request().postDataJSON();
    expect(limit).toBe(500);
    if (cursor) expect(cursor).toBe("after-500");
    const response = await route.fetch({
      postData: JSON.stringify({ limit: 1 }),
    });
    const payload = await response.json();
    const sample = payload.items[0];
    const rows = Array.from({ length: 501 }, (_, i) => ({
      ...sample,
      objectId: "DEMO-" + (1001 + i),
      properties: { orderId: "DEMO-" + (1001 + i), amount: i },
    }));
    payload.items = cursor ? rows.slice(500) : rows.slice(0, 500);
    payload.nextCursor = cursor ? null : "after-500";
    await route.fulfill({ response, json: payload });
  });
  await show(page);
  await widget(page, "inbox")
    .getByRole("checkbox", { name: "표시된 행 모두 체크" })
    .check();
  await expect(batch(page)).toContainText("체크한 항목 501건");
  await expect(batch(page)).toContainText("한 번에 500건까지");
  await expect(btn(batch(page), buttonText)).toBeDisabled();
  await check(page, 1001).uncheck();
  await expect(batch(page)).toContainText("체크한 항목 500건");
  await expect(btn(batch(page), buttonText)).toBeEnabled();
  expect(calls).toEqual([]);
});

test("drawer opens only for explicit activation, split menu preserves configured order and hidden tabs do not keep live targets", async ({
  page,
}) => {
  const s = orderScreen();
  attachOverlay(s);
  s.table.config.selectionOverlayId = "receipt";
  s.active.config.actionLayout = "split";
  s.active.config.actionApiNames = [noteApi, "ApproveOrder"];
  const section = s.definition.page.sections[0];
  section.layout = "tabs";
  section.widgets.reverse();
  await show(page, s);
  await expect(single(page)).toContainText("현재 행 · 주문 #1001");
  await expect(dialog(page)).toHaveCount(0);
  await check(page, 1002).check();
  await expect(dialog(page)).toHaveCount(0);
  await row(page, 1003).click();
  await expect(dialog(page)).toHaveAccessibleName("처리 기록");
  await btn(dialog(page), "닫기").click();
  await expect(single(page)).toContainText("현재 행 · 주문 #1003");
  await expect(btn(single(page), buttonText)).toBeEnabled();
  await btn(single(page), "다른 작업").click();
  await expect(page.getByRole("menuitem", { name: /주문 승인/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("tab").nth(1).click();
  await expect(widget(page, "inbox")).toHaveCount(0);
  await expect(batch(page)).toContainText("연결된 표를 먼저 여세요");
  await expect(btn(single(page), buttonText)).toBeDisabled();
  await page.getByRole("tab").first().click();
  await expect(single(page)).toContainText("현재 행 · 주문 #1001");
  await expect(check(page, 1002)).not.toBeChecked();
});

test("Workshop displays the actual failed submission rule before approval, without writing or changing the order", async ({
  page,
}) => {
  const screen = orderScreen();
  screen.active.config.actionApiNames = ["ApproveOrder"];
  const before = await orders(page);
  const approved = before.find((item) => item.objectId === "O-1003")!;
  expect(approved.properties.status).toBe("APPROVED");
  const writes: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.endsWith("/apply"))
      writes.push(request.url());
  });
  await show(page, screen);
  await row(page, 1003).click();
  await btn(single(page), "주문 승인").click();
  const d = dialog(page);
  await expect(d).toHaveAccessibleName("주문 승인");
  const submit = btn(d, "주문 승인");
  await expect(submit).toHaveCSS("background-color", "rgb(8, 127, 140)");
  await expect(d).toContainText("주문 #1003");
  await expect(submit).toBeDisabled();
  await expect(d).toContainText("확인할 조건 1개");
  const response = page.waitForResponse((r) =>
    r.url().endsWith("/api/actions/ApproveOrder/validate"),
  );
  await d.getByRole("textbox", { name: "reason" }).fill("출고 전 점검");
  const check = await response;
  expect(check.request().postDataJSON()).toMatchObject({
    target: { objectId: approved.objectId, objectType: "Order" },
    expectedObjectVersion: approved.objectVersion,
    params: { reason: "출고 전 점검" },
  });
  await expect(d).toContainText("Only pending/review orders can be approved");
  await expect(submit).toBeDisabled();
  await btn(d, "취소").click();
  expect(writes).toEqual([]);
  expect(await orders(page)).toEqual(before);
});

test("changing the note immediately disables submit and late results cannot validate a new value", async ({
  page,
}) => {
  let release!: () => void;
  let seen!: () => void;
  let delivered!: () => void;
  const ready = new Promise<void>((resolve) => {
    seen = resolve;
  });
  const delay = new Promise<void>((resolve) => {
    release = resolve;
  });
  const complete = new Promise<void>((resolve) => {
    delivered = resolve;
  });
  let failures = 0;
  const writes: string[] = [];
  await page.route("**" + path + "validate", async (route) => {
    const text = route.request().postDataJSON().params.note;
    if (text === "일시적 오류" && failures++ === 0)
      return route.fulfill({
        status: 503,
        json: { error: { code: "UNAVAILABLE", message: "retry" } },
      });
    const response = await route.fetch();
    if (text === "먼저 입력") {
      seen();
      await delay;
      await route.fulfill({ response });
      delivered();
      return;
    }
    const payload = await response.json();
    if (text === "잘못된 값") {
      payload.result = "INVALID";
      payload.parameters.note.result = "INVALID";
      payload.parameters.note.issues = [
        {
          code: "VALIDATION_FAILED",
          message: "검토 메모를 다시 입력해 주세요.",
        },
      ];
    }
    if (text === "다른 대상") payload.target.objectId = "O-1003";
    await route.fulfill({ response, json: payload });
  });
  page.on("request", (request) => {
    if (request.url().endsWith(path + "apply")) writes.push(request.url());
  });
  await show(page);
  await btn(single(page), buttonText).click();
  const d = dialog(page);
  const submit = btn(d, buttonText);
  await field(page).fill("먼저 입력");
  await ready;
  await expect(submit).toBeDisabled();
  await field(page).fill("잘못된 값");
  await expect(d).toContainText("검토 메모를 다시 입력해 주세요.");
  release();
  await complete;
  await expect(submit).toBeDisabled();
  await expect(d).not.toContainText("실행 조건을 확인했습니다");
  await field(page).fill("다른 대상");
  await expect(d).toContainText("대상과 확인 결과가 일치하지 않습니다");
  await expect(submit).toBeDisabled();
  await field(page).fill("일시적 오류");
  await expect(btn(d, "다시 확인")).toBeEnabled();
  await expect(submit).toBeDisabled();
  await btn(d, "다시 확인").click();
  await expect(submit).toBeEnabled();
  await expect(d).toContainText("실행 조건을 확인했습니다");
  await field(page).clear();
  await expect(submit).toBeDisabled();
  await btn(d, "취소").click();
  expect(writes).toEqual([]);
});

test("a catalog enum is rendered as options in an inline form and the selected value is the exact value checked", async ({
  page,
}) => {
  const screen = orderScreen();
  screen.definition.page.sections.push(
    screen.section("", 12, [
      screen.widget("inline", "actionForm", {
        title: "기록",
        actionApiName: noteApi,
      }),
    ]),
  );
  await page.route("**/api/ontology/catalog", async (route) => {
    const response = await route.fetch();
    const catalog = await response.json();
    const type = catalog.objectTypes.find(
      (item: { apiName: string }) => item.apiName === "Order",
    );
    const action = type.actions.find(
      (item: { apiName: string }) => item.apiName === noteApi,
    );
    const note = action.parameterSchema.properties.note;
    note.title = "검토 결과";
    note["x-foundry-parameter-config"].constraints = {
      enum: ["확인 완료", "재확인 필요"],
    };
    await route.fulfill({ response, json: catalog });
  });
  const before = await orders(page);
  await show(page, screen);
  const form = widget(page, "inline");
  await expect(btn(form, buttonText)).toBeDisabled();
  const check = page.waitForRequest((req) =>
    req.url().endsWith(path + "validate"),
  );
  await form
    .getByRole("combobox", { name: "검토 결과" })
    .selectOption({ label: "재확인 필요" });
  expect((await check).postDataJSON().params).toEqual({ note: "재확인 필요" });
  await expect(btn(form, buttonText)).toBeEnabled();
  await expect(form).toContainText("실행 조건을 확인했습니다");
  await row(page, 1002).click();
  await expect(form.getByRole("combobox", { name: "검토 결과" })).toHaveValue(
    "",
  );
  await expect(btn(form, buttonText)).toBeDisabled();
  expect(await orders(page)).toEqual(before);
});
