import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";

const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api";
test("a lost reply to a fixed selection save reuses its key and leaves a single list", async ({
  page,
}) => {
  const headers = {
    "x-user-id": "orders-" + randomUUID().slice(0, 12),
    "x-tenant-id": "tenant-demo",
    "x-roles": "data_engineer,ops_manager,finance",
  };
  const keys: string[] = [];
  const ids: string[] = [];
  let sent = false;
  const label = "고객 검토 " + randomUUID().slice(0, 8);
  await page.route("**/api/**", async (route) => {
    const req = route.request();
    const actor = { ...req.headers(), ...headers };
    if (
      req.method() === "POST" &&
      new URL(req.url()).pathname === "/api/object-sets"
    ) {
      const response = await route.fetch({ headers: actor });
      expect(response.status()).toBe(200);
      const body = await response.json();
      keys.push(req.headers()["idempotency-key"] ?? "");
      ids.push(body.id);
      if (!sent) {
        sent = true;
        return route.fulfill({
          status: 502,
          json: {
            code: "BAD_GATEWAY",
            message: "목록 저장 응답을 받지 못했습니다.",
            requestId: "test-lost-reply",
          },
        });
      }
      return route.fulfill({ response });
    }
    return route.continue({ headers: actor });
  });
  await page.goto("/objects?objectType=Customer");
  await page.getByRole("button", { name: "EU", exact: true }).click();
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "목록", exact: true }).click();
  await page
    .getByRole("button", { name: "기존 목록 관리", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const name = dialog.getByPlaceholder("ObjectSet 이름");
  await name.fill(label);
  await dialog.getByText(/정적 · 현재 페이지/).click();
  const save = dialog.getByRole("button", { name: "저장", exact: true });
  await save.click();
  await expect.poll(() => keys.length).toBe(1);
  await expect(save).toBeEnabled();
  await expect(name).toHaveValue(label);
  await save.click();
  await expect(dialog.getByText("저장됨", { exact: true })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toMatch(/^objects-set-/);
  expect(keys[0]).not.toContain(label);
  expect(keys[0]).not.toContain("C-101");
  expect(keys[1]).toBe(keys[0]);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  const lists = await page.request.get(api + "/object-sets?view=summary", {
    headers,
  });
  const rows = (await lists.json()).items.filter(
    (row: { name: string }) => row.name === label,
  );
  expect(rows).toHaveLength(1);
  const snapshot = await page.request.get(api + "/object-sets/" + rows[0].id, {
    headers,
  });
  expect((await snapshot.json()).objectIds).toEqual(["C-101"]);
  await name.fill(label + " 추가");
  await save.click();
  await expect.poll(() => ids.length).toBe(3);
  expect(keys[2]).not.toBe(keys[0]);
  expect(ids[2]).not.toBe(ids[0]);
});

test("list pickers only fetch summaries until a single filter is applied", async ({
  page,
}) => {
  const headers = {
    "x-user-id": "filters-" + randomUUID().slice(0, 12),
    "x-tenant-id": "tenant-demo",
    "x-roles": "data_engineer,ops_manager,finance",
  };
  const name = "유럽 고객 " + randomUUID().slice(0, 8);
  const response = await page.request.post(api + "/object-sets", {
    headers,
    data: {
      name,
      objectType: "Customer",
      setType: "dynamic",
      visibility: "private",
      filter: { property: "region", op: "eq", value: "EU" },
    },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { id } = await response.json();
  const details: string[] = [];
  const summaries: string[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname.startsWith("/api/object-sets")) {
      if (url.pathname === "/api/object-sets")
        summaries.push(url.searchParams.get("view") ?? "");
      else details.push(url.pathname);
    }
    return route.continue({ headers: { ...req.headers(), ...headers } });
  });
  await page.goto("/objects?objectType=Customer");
  await page.getByRole("button", { name: "비교하기" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(name, { exact: true })).toBeVisible();
  expect(summaries.length).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  const before = summaries.length;
  await page.getByRole("button", { name: "목록", exact: true }).click();
  await page
    .getByRole("button", { name: "기존 목록 관리", exact: true })
    .click();
  const row = dialog.getByText(name, { exact: true }).locator("../..");
  await expect(row.getByText(/비공개/)).toBeVisible();
  expect(summaries.length).toBeGreaterThan(before);
  expect(new Set(summaries)).toEqual(new Set(["summary"]));
  expect(details).toEqual([]);
  await row.getByRole("button", { name: "필터 적용" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Blue River Retail/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Acme Supply/ }),
  ).toHaveCount(0);
  expect(details).toEqual(["/api/object-sets/" + id]);
});
