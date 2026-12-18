import { randomUUID } from "node:crypto";
import { expect, type Page, type Locator } from "@playwright/test";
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

export {
  noteApi,
  buttonText,
  orderScreen,
  api,
  btn,
  dialog,
  field,
  path,
  headers,
  widget,
  check,
  row,
  batch,
  single,
  moduleUrl,
  show,
  attachOverlay,
  orders,
  competingEdit,
  expectSaved,
  review,
  type Order,
};
