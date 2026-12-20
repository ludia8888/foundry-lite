import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Locator } from "@playwright/test";
const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api";
const btn = (p: Page | Locator, name: string) =>
  p.getByRole("button", { name, exact: true });
const dialog = (p: Page) => p.getByRole("dialog");
const principal = () => ({
  "x-tenant-id": "tenant-demo",
  "x-user-id": "explore-" + randomUUID().slice(0, 12),
  "x-roles": "ops_manager,data_engineer,finance",
});

type Order = {
  objectId: string;
  objectVersion: number;
  properties: Record<string, unknown>;
};
const path = "/api/actions/RecordOrderReviewNote/";
const check = (page: Page, id: string) =>
  page.getByRole("checkbox", { name: id + " 선택", exact: true });
const field = (page: Page) =>
  dialog(page).getByRole("textbox", { name: "note", exact: true });
const action = (page: Page) =>
  page.getByRole("menuitem", { name: /주문 점검 메모/ });
const ordersUrl = "/objects?objectType=Order&view=results";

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
async function openGroup(page: Page) {
  await btn(page, "액션").click();
  await expect(
    page.getByRole("menuitem", { name: /Approve order/ }),
  ).toHaveCount(0);
  await action(page).click();
  await expect(btn(dialog(page), "실행 조건 확인")).toBeDisabled();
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

test("checked orders span server pages, editing invalidates review and a lost reply reuses the same submission", async ({
  page,
}) => {
  const before = await orders(page);
  const ids = ["O-1001", "O-1002"];
  const attempts: { key: string; data: unknown; run: string }[] = [];
  await page.route("**/api/objects/Order/query", (route) =>
    route.continue({
      postData: JSON.stringify({ ...route.request().postDataJSON(), limit: 1 }),
    }),
  );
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
  await page.goto(ordersUrl);
  await check(page, ids[0]).check();
  await btn(page, "다음 페이지").click();
  await check(page, ids[1]).check();
  await expect(btn(page, "선택 해제")).toContainText("2개 선택");
  await openGroup(page);
  const d = dialog(page);
  await expect(d).toContainText("선택한 2개");
  await expect(d.getByRole("row")).toHaveCount(3);
  const first = await review(page, "수정 전", 2);
  expect(await orders(page)).toEqual(before);
  await field(page).fill("내용 변경");
  await expect(first).toHaveCount(0);
  const note = "출고 전 점검 " + randomUUID();
  const apply = await review(page, note, 2);
  await apply.click();
  const retry = btn(d, "같은 요청으로 재시도");
  await expect(retry).toBeEnabled();
  await expect(field(page)).toBeDisabled();
  await expectSaved(page, before, ids, note);
  await retry.click();
  await expect(d).toContainText("2개 항목에 적용했습니다.");
  await expect(d).toContainText("이미 처리된 요청입니다.");
  expect(attempts).toHaveLength(2);
  expect(attempts[0].key).toBeTruthy();
  expect(attempts[0].run).toBeTruthy();
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0].data).toMatchObject({
    params: { note },
    expectedPlanHash: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
  await expectSaved(page, before, ids, note);
  await btn(d, "결과 새로고침").click();
  await expect(d).toHaveCount(0);
  await expect(btn(page, "선택 해제")).toHaveCount(0);
  await expect(page.getByText(note, { exact: true }).first()).toBeVisible();
});

test("all matching orders include later pages and one concurrent edit cancels the whole batch", async ({
  page,
}) => {
  const before = await orders(page);
  await page.route("**/api/objects/Order/query", (route) =>
    route.continue({
      postData: JSON.stringify({ ...route.request().postDataJSON(), limit: 2 }),
    }),
  );
  await page.goto(ordersUrl);
  await expect(check(page, "O-1001")).toBeVisible();
  await expect(check(page, "O-1003")).toHaveCount(0);
  await openGroup(page);
  const d = dialog(page);
  await expect(d).toContainText("검색 결과 전체 " + before.length + "개");
  await expect(d.getByRole("row")).toHaveCount(before.length + 1);
  const apply = await review(page, "일괄 변경하면 안 되는 값", before.length);
  const last = before[before.length - 1];
  const note = await competingEdit(page, last);
  await apply.click();
  await expect(d).toContainText(
    "검토한 대상이나 작업이 변경되어 적용하지 않았습니다",
  );
  await expect(apply).toHaveCount(0);
  await expectSaved(page, before, [last.objectId], note);
  await btn(d, "닫고 새로고침").click();
  await expect(d).toHaveCount(0);
});
test("revoking action permission before review keeps all targets intact on a small screen", async ({
  page,
}) => {
  const before = await orders(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**" + path + "preview-batch", (r) =>
    r.continue({ headers: { ...r.request().headers(), "x-roles": "viewer" } }),
  );
  await page.goto(ordersUrl);
  await check(page, "O-1001").check();
  await check(page, "O-1002").check();
  await openGroup(page);
  const d = dialog(page);
  await field(page).fill("승인 금지");
  await btn(d, "실행 조건 확인").click();
  await expect(d).toContainText("대상이나 작업에 대한 권한을 확인하세요.");
  await expect(btn(d, "2개에 적용")).toHaveCount(0);
  expect(await d.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy();
  expect(await orders(page)).toEqual(before);
});
test("a single selected order opens directly and refreshes its own version after a conflict", async ({
  page,
}) => {
  const before = await orders(page);
  const order = before.find((row) => row.objectId === "O-1001")!;
  await page.goto(ordersUrl);
  await check(page, order.objectId).check();
  await btn(page, "액션").click();
  await expect(
    page.getByRole("menuitem", { name: /Approve order/ }),
  ).toBeEnabled();
  await action(page).click();
  const d = dialog(page);
  await expect(d).toContainText("Order / " + order.objectId);
  await expect(d).toContainText(
    "expectedObjectVersion=v" + order.objectVersion,
  );
  await field(page).fill("한 건 검토");
  await btn(d, "사전 검증").click();
  await expect(d).toContainText("검증 통과");
  const note = await competingEdit(page, order);
  await btn(d, "액션 실행").click();
  await btn(d, "현재 버전 새로고침").click();
  await expect(d).toContainText(
    "expectedObjectVersion=v" + (order.objectVersion + 1),
  );
  await expectSaved(page, before, [order.objectId], note);
  await btn(d, "닫기").click();
});

test("access is reloaded when opening Actions and a changed action version cannot be submitted", async ({
  page,
}) => {
  let access = 0;
  await page.route("**/api/actions?*", (r) => {
    access += 1;
    return r.continue();
  });
  await page.goto(ordersUrl);
  await expect(check(page, "O-1001")).toBeVisible();
  await btn(page, "액션").click();
  await expect(action(page)).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: /Adjust margin/ }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(action(page)).toHaveCount(0);
  const initial = access;
  expect(initial).toBeGreaterThan(0);
  await openGroup(page);
  expect(access).toBeGreaterThan(initial);
  const before = await orders(page);
  await page.route("**" + path + "preview-batch", async (route) => {
    const response = await route.fetch();
    expect(response.ok(), await response.text()).toBeTruthy();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        ontologyVersionId: "replaced-ontology",
      },
    });
  });
  await field(page).fill("규칙 변경 확인");
  await btn(dialog(page), "실행 조건 확인").click();
  await expect(dialog(page)).toContainText("작업 설정이 바뀌었습니다.");
  await expect(btn(dialog(page), before.length + "개에 적용")).toHaveCount(0);
  await btn(dialog(page), "닫고 새로고침").click();
  expect(await orders(page)).toEqual(before);
});
