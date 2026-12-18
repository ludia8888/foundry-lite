import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  buttonText,
  check,
  row,
  batch,
  btn,
  widget,
  dialog,
  field,
  show,
  path,
  orders,
  orderScreen,
  competingEdit,
} from "./workshop-orders";

const grid = (page: Page) =>
  dialog(page).getByRole("region", { name: "항목별 입력표" });
const cell = (page: Page, index: number) =>
  grid(page).getByRole("textbox", {
    name: "O-" + index + " · note",
    exact: true,
  });
const per = (page: Page) => btn(dialog(page), "행마다 입력");
const common = (page: Page) => btn(dialog(page), "같은 값");
const confirm = (page: Page) => btn(dialog(page), "실행 조건 확인");
const apply = (page: Page) => btn(dialog(page), "2개에 적용");
const sort = (page: Page) => btn(grid(page), "대상 ID 정렬");
const two = [1001, 1002];

async function selectTwo(page: Page) {
  await show(page);
  for (const id of two) await check(page, id).check();
  await row(page, 1003).click();
  await btn(batch(page), buttonText).click();
  await expect(dialog(page)).toHaveAccessibleName(buttonText);
  await expect(common(page)).toHaveAttribute("aria-pressed", "true");
}

test("each checked order gets its own verified value after sorting, switching modes and recovering a lost response", async ({
  page,
}) => {
  const before = await orders(page);
  const key = randomUUID().slice(0, 8);
  const edits = ["특별 포장 " + key, "금액 재확인 " + key];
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
  await selectTwo(page);
  await field(page).fill("공통으로 쓰는 메모");
  await per(page).click();
  for (const index of two)
    await expect(cell(page, index)).toHaveValue("공통으로 쓰는 메모");
  await cell(page, 1001).fill(edits[0]);
  await cell(page, 1001).press("Enter");
  await expect(cell(page, 1002)).toBeFocused();
  await cell(page, 1002).fill("임시 값");
  await sort(page).click();
  await sort(page).click();
  await expect(grid(page).getByRole("row").nth(1)).toContainText("O-1002");
  await confirm(page).click();
  await expect(apply(page)).toBeEnabled();
  await cell(page, 1002).fill(edits[1]);
  await expect(apply(page)).toHaveCount(0);
  await common(page).click();
  await expect(field(page)).toHaveValue("공통으로 쓰는 메모");
  await per(page).click();
  await expect(cell(page, 1001)).toHaveValue(edits[0]);
  await expect(cell(page, 1002)).toHaveValue(edits[1]);
  const preview = page.waitForResponse((r) =>
    r.url().endsWith(path + "preview-batch"),
  );
  await confirm(page).click();
  const response = await preview;
  const review = await response.json();
  const targets = two.map((n, i) => ({
    objectId: "O-" + n,
    expectedObjectVersion: before.find((item) => item.objectId === "O-" + n)!
      .objectVersion,
    params: { note: edits[i] },
  }));
  expect(response.request().postDataJSON()).toEqual({
    objectType: "Order",
    params: {},
    targets,
  });
  expect(review.result).toBe("VALID");
  expect(JSON.stringify(review)).not.toContain(key);
  expect(await orders(page)).toEqual(before);
  await apply(page).click();
  const retry = btn(dialog(page), "같은 요청으로 재시도");
  await expect(retry).toBeVisible();
  await expect(cell(page, 1002)).toBeDisabled();
  await expect(common(page)).toBeDisabled();
  await retry.click();
  const d = dialog(page);
  await expect(d).toContainText("이미 처리된 요청입니다.");
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  expect(attempts[0].data).toEqual({
    objectType: "Order",
    params: {},
    targets,
    expectedPlanHash: review.planHash,
  });
  expect(attempts[0].key).toBeTruthy();
  const after = await orders(page);
  for (const [i, n] of two.entries()) {
    const order = after.find((o) => o.objectId === "O-" + n)!;
    expect(order.objectVersion).toBe(targets[i].expectedObjectVersion + 1);
    expect(order.properties.operatorNote).toBe(edits[i]);
  }
  const other = (entries: typeof after) =>
    entries.filter((o) => !targets.some((t) => t.objectId === o.objectId));
  expect(other(after)).toEqual(other(before));
  await btn(d, "결과 새로고침").click();
  await expect(batch(page)).toContainText("체크한 항목 0건");
});

test("an external edit to one checked order rejects all row values while preserving the competing edit", async ({
  page,
}) => {
  const before = await orders(page);
  await selectTwo(page);
  await per(page).click();
  await cell(page, 1001).fill("내 메모 하나");
  await expect(confirm(page)).toBeDisabled();
  await btn(grid(page), "note 첫 행 값으로 빈칸 채우기").click();
  await expect(cell(page, 1002)).toHaveValue("내 메모 하나");
  await cell(page, 1002).fill("내 메모 둘");
  await confirm(page).click();
  await expect(apply(page)).toBeEnabled();
  const other = await competingEdit(
    page,
    before.find((row) => row.objectId === "O-1002")!,
  );
  const response = page.waitForResponse((r) =>
    r.url().endsWith(path + "apply-batch"),
  );
  await apply(page).click();
  expect((await response).status()).toBe(409);
  await expect(dialog(page)).toContainText("변경되어 적용하지 않았습니다.");
  await expect(cell(page, 1001)).toBeDisabled();
  await btn(dialog(page), "닫고 새로고침").click();
  const after = await orders(page);
  expect(after.find((item) => item.objectId === "O-1001")).toEqual(
    before.find((item) => item.objectId === "O-1001"),
  );
  expect(
    after.find((item) => item.objectId === "O-1002")?.properties.operatorNote,
  ).toBe(other);
});

test("a mobile table moves between pages by keyboard and fills only empty cells without sending unchecked rows", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const requests: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(path)) requests.push(req.url());
  });
  await page.route("**/api/objects/Order/query", async (route) => {
    const response = await route.fetch();
    const payload = await response.json();
    const sample = payload.items[0];
    payload.items = Array.from({ length: 23 }, (_, i) => ({
      ...sample,
      objectId: "O-" + (1001 + i),
      properties: {
        ...sample.properties,
        orderId: "O-" + (1001 + i),
        amount: i + 100,
      },
    }));
    payload.nextCursor = null;
    await route.fulfill({ response, json: payload });
  });
  const screen = orderScreen();
  await show(page, screen);
  await widget(page, "inbox")
    .getByRole("checkbox", { name: "표시된 행 모두 체크" })
    .check();
  await btn(batch(page), buttonText).click();
  await per(page).click();
  const area = grid(page);
  await expect(area).toContainText("확인 필요 23개");
  await expect(
    area
      .getByRole("row")
      .nth(1)
      .getByText("입력 확인")
      .filter({ visible: true }),
  ).toBeVisible();
  await expect(dialog(page)).toContainText("각 대상에 입력한 값");
  expect(
    await area
      .getByRole("table")
      .evaluate((t) => t.scrollWidth - t.parentElement!.clientWidth),
  ).toBeLessThanOrEqual(1);
  await cell(page, 1001).fill("첫 값");
  await cell(page, 1020).fill("다른 값");
  await cell(page, 1020).press("Enter");
  await expect(cell(page, 1021)).toBeFocused();
  await expect(area).toContainText("21–23 / 23개");
  await cell(page, 1021).fill("유지할 값");
  await cell(page, 1021).press("Shift+Enter");
  await expect(cell(page, 1020)).toBeFocused();
  await btn(area, "note 첫 행 값으로 빈칸 채우기").click();
  await expect(cell(page, 1020)).toHaveValue("다른 값");
  await expect(confirm(page)).toBeEnabled();
  await btn(area, "다음 페이지").click();
  await expect(cell(page, 1021)).toHaveValue("유지할 값");
  await expect(cell(page, 1023)).toHaveValue("첫 값");
  const bounds = await dialog(page).boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  expect(
    await dialog(page).evaluate(
      (dialog) => dialog.scrollWidth - dialog.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  await btn(dialog(page), "취소").click();
  expect(requests).toEqual([]);
});

test("a stale target is labelled on its own row and a revoked permission blocks a reviewed request", async ({
  page,
}) => {
  const before = await orders(page);
  await selectTwo(page);
  await per(page).click();
  for (const id of two) await cell(page, id).fill("처리 " + id);
  await competingEdit(page, before.find((row) => row.objectId === "O-1001")!);
  await confirm(page).click();
  await expect(
    grid(page).getByRole("row").filter({ hasText: "O-1001" }),
  ).toContainText("버전 변경");
  await expect(apply(page)).toHaveCount(0);
  await btn(dialog(page), "닫고 새로고침").click();
  await page.reload();
  await expect(widget(page, "inbox")).toBeVisible();
  const current = await orders(page);
  for (const id of two) await check(page, id).check();
  await btn(batch(page), buttonText).click();
  await per(page).click();
  for (const id of two) await cell(page, id).fill("다시 확인 " + id);
  await confirm(page).click();
  await expect(apply(page)).toBeEnabled();
  await page.route("**" + path + "apply-batch", async (route) => {
    const response = await route.fetch({
      headers: { ...route.request().headers(), "x-roles": "viewer" },
    });
    expect(response.status()).toBe(403);
    await route.fulfill({ response });
  });
  await apply(page).click();
  await expect(dialog(page)).toContainText("현재 권한을 확인하세요.");
  await expect(per(page)).toBeDisabled();
  expect(await orders(page)).toEqual(current);
});

test("a lost conflict receipt never turns the earlier valid check into a success message", async ({
  page,
}) => {
  const before = await orders(page);
  await selectTwo(page);
  await per(page).click();
  for (const id of two) await cell(page, id).fill("검토 " + id);
  await confirm(page).click();
  await expect(apply(page)).toBeEnabled();
  await competingEdit(page, before.find((o) => o.objectId === "O-1002")!);
  const snapshot = await orders(page);
  const keys: string[] = [];
  await page.route("**" + path + "apply-batch", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    const response = await route.fetch();
    if (keys.length === 1) {
      expect(response.status()).toBe(409);
      await route.abort("failed");
    } else {
      expect(await response.json()).toMatchObject({
        status: "conflict",
        idempotentReplay: true,
        results: [],
      });
      await route.fulfill({ response });
    }
  });
  await apply(page).click();
  const d = dialog(page);
  await expect(btn(d, "같은 요청으로 재시도")).toBeVisible();
  await expect(grid(page)).not.toContainText("통과");
  await btn(d, "같은 요청으로 재시도").click();
  await expect(d).toContainText("변경되어 적용하지 않았습니다.");
  await expect(grid(page)).toContainText("충돌로 미적용");
  await expect(grid(page)).not.toContainText("통과");
  await expect(d).not.toContainText("적용했습니다.");
  await expect(btn(d, "닫고 새로고침")).toBeVisible();
  expect(keys).toEqual([keys[0], keys[0]]);
  expect(keys[0]).toBeTruthy();
  expect(await orders(page)).toEqual(snapshot);
});
