import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api";
const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "data_engineer,ops_manager,finance,aip_prompt_artifact_reader",
};
const input = (p: Page) => p.getByRole("textbox", { name: "SQL 쿼리 편집기" });
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const query = "SELECT region, amount FROM clean.orders ORDER BY amount DESC";
const grouped =
  "SELECT region, SUM(amount) AS total_amount FROM clean.orders GROUP BY region";
const url = "/sql-studio?ref=clean.orders";
const recent = (p: Page) => button(p, "버전 기록");
const sheetId = (p: Page) => new URL(p.url()).searchParams.get("worksheetId");
const title = () => "매출 분석 " + randomUUID().slice(0, 8);

async function sheet(p: Page, id = sheetId(p)) {
  const response = await p.request.get(api + "/sql/worksheets/" + id, {
    headers,
  });
  expect(response.status()).toBe(200);
  return response.json();
}

async function savePrivate(page: Page, name = title()) {
  await button(page, "워크시트 저장").click();
  await page.getByLabel("워크시트 이름").fill(name);
  await button(page, "개인 워크시트 저장").click();
  await expect(recent(page)).toHaveText("v1");
  expect(sheetId(page)).toMatch(/^ws_/);
  return name;
}

async function create(page: Page) {
  await page.goto(url);
  await input(page).fill(query);
  return savePrivate(page);
}

test("embedded console saves pinned inputs, resumes a personal draft and restores a new version without auto-running SQL", async ({
  page,
  context,
}) => {
  let executions = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/sql/query")) executions++;
  });
  await page.goto("/datasets?ref=clean.orders");
  await button(page, "SQL 콘솔").click();
  await input(page).fill(query);
  const name = await savePrivate(page);
  const first = await sheet(page);
  expect(first.document.versions["clean.orders"]).toBeTruthy();
  expect(first.history).toHaveLength(1);
  await input(page).fill(grouped);
  await expect(page.getByText("개인 초안 자동 저장됨")).toBeVisible();
  const before = await sheet(page);
  expect(before.document.sql).toEqual(query);
  expect(before.draft.document.sql).toEqual(grouped);
  expect(before.history).toHaveLength(1);
  await page.reload();
  await expect(input(page)).toHaveValue(grouped);
  expect(
    await page.evaluate(() =>
      JSON.stringify([
        history.state,
        location.href,
        localStorage,
        sessionStorage,
      ]),
    ),
  ).not.toContain("total_amount");
  await input(page).press("Control+s");
  await expect(recent(page)).toHaveText("v2");
  await recent(page).click();
  await button(page, "버전 1 보기").click();
  await expect(
    page.getByRole("textbox", { name: "이전 버전 SQL" }),
  ).toHaveValue(query);
  await button(page, "이 버전 복원").click();
  await button(page, "복원 확인").click();
  await expect(recent(page)).toHaveText("v3");
  await expect(input(page)).toHaveValue(query);
  const after = await sheet(page);
  expect(after.history.map((v: { version: number }) => v.version)).toEqual([
    3, 2, 1,
  ]);
  expect(after.history[0].restoredFrom).toBe(1);
  expect(after.draft).toBeNull();
  expect(executions).toBe(0);
  await button(page, "실행").click();
  await expect(
    page
      .getByRole("region", { name: "SQL 실행 결과" })
      .getByRole("columnheader", { name: /amount/ }),
  ).toBeVisible();
  const other = await context.newPage();
  await other.route("**/api/**", (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        "x-user-id": "separate-account",
        "x-roles": "admin",
      },
    }),
  );
  await other.goto(page.url());
  await expect(other.getByRole("alert")).toContainText("열 수 없습니다");
  await expect(input(other)).toHaveCount(0);
  await button(other, "새 스크래치패드 열기").click();
  await expect(button(other, name + " 열기")).toHaveCount(0);
});

test("a project copy opens from Compass, requires a live grant and remains read-only for viewers", async ({
  page,
  context,
}) => {
  const privateTitle = await create(page);
  const original = page.url();
  const sharedTitle = title();
  const project = "주문 프로젝트 " + randomUUID().slice(0, 8);
  await button(page, "다른 이름으로 저장").click();
  await button(page, "프로젝트에 저장").click();
  await page.getByLabel("저장할 이름").fill(sharedTitle);
  await button(page, "새 프로젝트").click();
  await page.getByLabel("새 프로젝트 이름").fill(project);
  await button(page, "만들기").click();
  await expect(
    page.getByRole("navigation", { name: "파일 경로" }),
  ).toContainText(project);
  await button(page, "여기에 저장").click();
  await expect(page.getByRole("link", { name: "프로젝트 파일" })).toBeVisible();
  const shared = page.url();
  expect(shared).not.toEqual(original);
  const { worksheet } = await sheet(page);
  expect(worksheet.projectId).toBeTruthy();
  await button(page, "개인").click();
  await expect(button(page, privateTitle + " 열기")).toBeVisible();
  await expect(button(page, sharedTitle + " 열기")).toHaveCount(0);
  await button(page, "프로젝트").click();
  await page.getByLabel("워크시트 검색").fill(sharedTitle);
  await expect(button(page, sharedTitle + " 열기")).toBeVisible();
  await page.getByRole("link", { name: "프로젝트 파일" }).click();
  await page.getByRole("row").filter({ hasText: sharedTitle }).dblclick();
  await expect(page).toHaveURL(shared);
  await expect(input(page)).toHaveValue(query);
  const viewer = await context.newPage();
  const user = "viewer-" + randomUUID().slice(0, 8);
  await viewer.route("**/api/**", (r) =>
    r.continue({
      headers: {
        ...r.request().headers(),
        "x-user-id": user,
        "x-roles": "viewer",
      },
    }),
  );
  const grant =
    api + "/projects/" + worksheet.projectId + "/grants/user/" + user;
  const response = await page.request.put(grant, {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    data: { role: "viewer" },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  await viewer.goto(shared);
  await expect(input(viewer)).toHaveValue(query);
  await expect(input(viewer)).not.toBeEditable();
  await expect(button(viewer, "버전 저장")).toHaveCount(0);
  await expect(button(viewer, "다른 이름으로 저장")).toHaveCount(0);
  await expect(button(viewer, privateTitle + " 열기")).toHaveCount(0);
  const revoke = await page.request.delete(grant, {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
  });
  expect(revoke.ok(), await revoke.text()).toBeTruthy();
  await button(viewer, "최신 워크시트 다시 열기").click();
  await expect(viewer.getByRole("alert")).toContainText("열 수 없습니다");
  await expect(input(viewer)).toHaveCount(0);
});

test("stale saves preserve the second tab, its copy and the winning version", async ({
  page,
  context,
}) => {
  await create(page);
  const link = page.url();
  const other = await context.newPage();
  await other.goto(link);
  await expect(input(other)).toHaveValue(query);
  await input(page).fill(grouped);
  await button(page, "버전 저장").click();
  await expect(recent(page)).toHaveText("v2");
  await input(other).fill("SELECT 17 AS my_edit");
  await button(other, "버전 저장").click();
  await expect(other.getByRole("alert")).toContainText("더 새 버전");
  await expect(input(other)).toHaveValue("SELECT 17 AS my_edit");
  await button(other, "스크래치패드로 복사").click();
  await expect(input(other)).toHaveValue("SELECT 17 AS my_edit");
  await savePrivate(other);
  expect(other.url()).not.toBe(link);
  expect((await sheet(other)).document.sql).toBe("SELECT 17 AS my_edit");
  expect((await sheet(page)).document.sql).toBe(grouped);
});

test("a lost create response and a failed version response retry the original keys", async ({
  page,
}) => {
  await page.goto(url);
  await input(page).fill(query);
  const keys: string[] = [];
  await page.route("**/api/sql/worksheets", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length === 1) {
      expect((await route.fetch()).ok()).toBeTruthy();
      return route.abort("failed");
    }
    return route.continue();
  });
  await savePrivate(page);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toEqual(keys[1]);
  const saves: string[] = [];
  await page.route("**/api/sql/worksheets/" + sheetId(page), async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    saves.push(route.request().headers()["idempotency-key"]);
    if (saves.length === 1) expect((await route.fetch()).ok()).toBeTruthy();
    if (saves.length <= 3) return route.abort("failed");
    return route.continue();
  });
  await input(page).fill(grouped);
  await button(page, "버전 저장").click();
  await button(page, "같은 요청 다시 시도").click();
  await expect(recent(page)).toHaveText("v2");
  expect(saves).toHaveLength(4);
  expect(new Set(saves).size).toBe(1);
  const actual = await sheet(page);
  expect(actual.history).toHaveLength(2);
  expect(actual.document.sql).toBe(grouped);
});

test("a delayed autosave never replaces later typing and a manual save follows its revision", async ({
  page,
}) => {
  await create(page);
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  const draftUrl = "/api/sql/worksheets/" + sheetId(page) + "/draft";
  await page.route("**" + draftUrl, async (route) => {
    const response = await route.fetch();
    await hold;
    await route.fulfill({ response });
  });
  const request = page.waitForRequest((req) => req.url().endsWith(draftUrl));
  await input(page).fill(grouped);
  expect((await request).postDataJSON().document.sql).toEqual(grouped);
  const later = grouped + " ORDER BY total_amount DESC";
  try {
    await input(page).fill(later);
    await button(page, "버전 저장").click();
    await expect(button(page, "버전 저장")).toBeDisabled();
  } finally {
    release();
  }
  await expect(recent(page)).toHaveText("v2");
  await expect(input(page)).toHaveValue(later);
  const persisted = await sheet(page);
  expect(persisted.draft).toBeNull();
  expect(persisted.document.sql).toBe(later);
  expect(persisted.history).toHaveLength(2);
});

test("a narrow editor keeps the full work area and uses a collapsible browser", async ({
  page,
}) => {
  const name = await create(page);
  await page.setViewportSize({ width: 410, height: 820 });
  const browser = page.getByRole("region", { name: "저장된 워크시트" });
  await expect(browser).not.toBeVisible();
  const width = (await input(page).boundingBox())!.width;
  expect(width).toBeGreaterThan(275);
  await expect(button(page, "버전 저장")).toBeInViewport();
  await expect(button(page, "실행")).toBeInViewport();
  await page.getByTitle("데이터 탐색기 전환").click();
  await expect(button(page, name + " 열기")).toBeVisible();
  await button(page, name + " 열기").click();
  await expect(browser).not.toBeVisible();
  await expect(input(page)).toHaveValue(query);
  await button(page, "실행").click();
  await expect(
    page
      .getByRole("region", { name: "SQL 실행 결과" })
      .getByRole("columnheader", { name: /amount/ }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toEqual(410);
});
