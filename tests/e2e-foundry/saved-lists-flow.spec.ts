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

async function actors(page: Page, who = principal()) {
  await page.route("**/api/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), ...who } }),
  );
  return who;
}
async function getFile(page: Page, who: ReturnType<typeof principal>) {
  const id = new URL(page.url()).searchParams.get("exploration");
  expect(id).toBeTruthy();
  const response = await page.request.get(api + "/explorations/" + id, {
    headers: who,
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

test("selected rows span real server cursors, while all matching rows include later pages", async ({
  page,
}) => {
  const actor = principal();
  const all: string[] = [];
  let cursor: string | undefined;
  do {
    const response = await page.request.post(api + "/objects/Order/query", {
      headers: actor,
      data: { cursor, limit: 50 },
    });
    expect(response.ok(), await response.text()).toBe(true);
    const result = await response.json();
    all.push(...result.items.map((row: { objectId: string }) => row.objectId));
    cursor = result.nextCursor;
  } while (cursor && all.length <= 5000);
  expect(cursor).toBeFalsy();
  expect(all.slice(0, 3)).toEqual(["O-1001", "O-1002", "O-1003"]);
  let paged = true;
  const bodies: unknown[] = [];
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { ...request.headers(), ...actor };
    if (path === "/api/explorations" && request.method() === "POST")
      bodies.push(request.postDataJSON());
    // Use small pages to exercise the real server cursor on the demo orders.
    if (paged && path === "/api/objects/Order/query") {
      return route.continue({
        headers,
        postData: JSON.stringify({ ...request.postDataJSON(), limit: 1 }),
      });
    }
    return route.continue({ headers });
  });
  await page.goto("/objects?objectType=Order&view=results");
  const check = (name: string) =>
    page.getByRole("checkbox", { name, exact: true });
  await check("O-1001 선택").check();
  await btn(page, "다음 페이지").click();
  await check("현재 페이지 전체 선택").check();
  await expect(check("O-1002 선택")).toBeChecked();
  await expect(btn(page, "선택 해제")).toContainText("2개 선택");
  await btn(page, "이전 페이지").click();
  await expect(check("O-1001 선택")).toBeChecked();
  await btn(page, "저장").click();
  const form = dialog(page);
  await expect(btn(form, "목록")).toHaveAttribute("aria-pressed", "true");
  await expect(
    form.getByRole("radio", { name: "선택한 2개만 저장" }),
  ).toBeChecked();
  await form
    .getByLabel("목록 이름")
    .fill("선택한 주문 " + randomUUID().slice(0, 6));
  paged = false;
  await btn(form, "저장").click();
  await expect(page).toHaveURL(/\?exploration=/);
  await expect(page.getByText("2개 결과", { exact: true })).toBeVisible();
  await expect(check("O-1002 선택")).not.toBeChecked();
  await expect(check("O-1003 선택")).toHaveCount(0);
  expect((await getFile(page, actor)).document.objectIds).toEqual([
    "O-1001",
    "O-1002",
  ]);
  expect(bodies[0]).toMatchObject({
    kind: "list",
    document: { mode: "selected", objectIds: ["O-1001", "O-1002"] },
  });
  paged = true;
  await page.goto("/objects?objectType=Order&view=results");
  await check("O-1001 선택").check();
  await btn(page, "저장").click();
  await form
    .getByRole("radio", {
      name:
        "조건에 맞는 전체 " + all.length.toLocaleString("ko-KR") + "개 저장",
    })
    .check();
  await form
    .getByLabel("목록 이름")
    .fill("모든 주문 " + randomUUID().slice(0, 6));
  paged = false;
  await btn(form, "저장").click();
  await expect(check("O-1003 선택")).toBeVisible();
  expect((await getFile(page, actor)).document.objectIds).toEqual(all);
  expect(bodies[1]).toMatchObject({
    kind: "list",
    document: { mode: "matching", filter: null },
  });
});

test("an inaccessible list and a malformed link never start an unfiltered query", async ({
  page,
}) => {
  const who = await actors(page);
  const created = await page.request.post(api + "/explorations", {
    headers: { ...principal(), "Idempotency-Key": randomUUID() },
    data: {
      name: "Private",
      kind: "list",
      objectType: "Customer",
      document: { mode: "selected", objectIds: ["C-101"] },
    },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const { explorationId } = await created.json();
  const observed: string[] = [];
  page.on("request", (req) => {
    if (/\/objects\/Customer\/(query|aggregate)/.test(req.url()))
      observed.push(req.url());
  });
  const inspect = await page.request.get(
    api + "/explorations/" + explorationId,
    { headers: who },
  );
  expect(inspect.status()).toBe(404);
  for (const suffix of [
    "",
    "&objectType=Customer",
    "&version=0",
    "&objectSet=none",
  ]) {
    await page.goto("/objects?exploration=" + explorationId + suffix);
    await expect(
      page.getByText(/저장한 탐색이나 목록을 열 수 없습니다/),
    ).toBeVisible();
    await expect(page.getByRole("row")).toHaveCount(0);
  }
  expect(observed).toEqual([]);
});
