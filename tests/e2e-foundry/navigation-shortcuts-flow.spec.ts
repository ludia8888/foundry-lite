import { randomUUID } from "node:crypto";
import { test, expect, type Page, type Locator } from "@playwright/test";

const api =
  process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000";
const principal = (id: string) => ({
  "x-tenant-id": "tenant-demo",
  "x-user-id": id,
  "x-roles": "ops_manager,data_engineer,finance",
});
const user = () => "nav-" + randomUUID().slice(0, 12);
const button = (page: Page | Locator, name: string) =>
  page.getByRole("button", { name, exact: true });
const manage = (page: Page) =>
  page.getByRole("dialog", { name: "즐겨찾기 관리" });
const shortcuts = "/api/workspace/shortcuts";
async function asActor(page: Page, actor: string) {
  await page.context().route("**/api/**", async (route) => {
    const request = route.request();
    await route.continue({
      headers: { ...request.headers(), ...principal(actor) },
    });
  });
}
function apiPost(page: Page, actor: string) {
  const post = async (path: string, data: object) => {
    const r = await page.request.post(api + "/api/" + path, {
      headers: { ...principal(actor), "Idempotency-Key": randomUUID() },
      data,
    });
    expect(r.ok(), await r.text()).toBeTruthy();
    return r.json();
  };
  return post;
}
async function current(page: Page, actor: string) {
  const r = await page.request.get(api + shortcuts, {
    headers: principal(actor),
  });
  expect(r.ok()).toBeTruthy();
  return r.json();
}
async function open(page: Page) {
  await button(page, "즐겨찾기 관리").click();
  await expect(manage(page)).toBeVisible();
  return manage(page);
}

test("pins are shared by one person across devices, ordered and protected from stale writes", async ({
  page,
  browser,
  baseURL,
}) => {
  const actor = user();
  await asActor(page, actor);
  await page.goto("/");
  const initial = await open(page);
  const input = initial.getByRole("searchbox");
  await input.fill("SQL Studio");
  await button(initial, "SQL Studio 즐겨찾기 추가").click();
  await expect(button(initial, "SQL Studio 즐겨찾기 해제")).toBeEnabled();
  await input.fill("Pipeline Builder");
  await button(initial, "Pipeline Builder 즐겨찾기 추가").click();
  await expect(button(initial, "Pipeline Builder 즐겨찾기 해제")).toBeEnabled();
  await input.clear();
  await button(initial, "Pipeline Builder 위로").click();
  await expect(button(initial, "Pipeline Builder 위로")).toBeDisabled();
  await expect
    .poll(async () => (await current(page, actor)).appIds)
    .toEqual(["pipelines", "sql-studio"]);
  const other = await browser.newPage({ baseURL });
  try {
    await asActor(other, actor);
    await other.goto("/");
    const fromServer = await open(other);
    await expect(button(fromServer, "SQL Studio 즐겨찾기 해제")).toBeEnabled();
    const before = await current(page, actor);
    const external = await page.request.put(api + shortcuts, {
      headers: { ...principal(actor), "Idempotency-Key": randomUUID() },
      data: {
        operation: "apps",
        expectedVersion: before.version,
        appIds: ["objects"],
      },
    });
    expect(external.ok()).toBeTruthy();
    const rejected = other.waitForResponse(
      (r) => r.url().endsWith(shortcuts) && r.request().method() === "PUT",
    );
    await button(fromServer, "SQL Studio 즐겨찾기 해제").click();
    expect((await rejected).status()).toBe(409);
    await expect(
      button(fromServer, "Object Explorer 즐겨찾기 해제"),
    ).toBeEnabled();
    expect((await current(page, actor)).appIds).toEqual(["objects"]);
    expect((await current(page, user())).appIds).toBeNull();
  } finally {
    await other.close();
  }
});

test("favoriting an individual object opens the exact live object from the sidebar without a local copy", async ({
  page,
}) => {
  const actor = user();
  await asActor(page, actor);
  await page.goto("/objects?objectType=Order&objectId=O-1001");
  await button(page, "객체 즐겨찾기 추가").click();
  await expect(button(page, "객체 즐겨찾기 해제")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const visible = await current(page, actor);
  expect(visible.objects).toEqual([
    { objectType: "Order", objectId: "O-1001" },
  ]);
  const keys = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => /foundry\.(pinned-apps|recent-visits)/.test(k))
      .map((k) => localStorage.getItem(k)),
  );
  expect(JSON.stringify(keys)).not.toContain("O-1001");
  await page.goto("/");
  await button(page, "네비게이션 열기").click();
  const link = page.locator("aside").getByRole("link", { name: /O-1001/ });
  await expect(link).toHaveAttribute(
    "href",
    "/objects?objectType=Order&objectId=O-1001",
  );
  await link.click();
  await expect(button(page, "객체 즐겨찾기 해제")).toBeVisible();
  const d = await open(page);
  await button(d, "O-1001 즐겨찾기 해제").click();
  await expect
    .poll(async () => (await current(page, actor)).objects)
    .toEqual([]);
  await button(d, "완료").click();
  await expect(button(page, "객체 즐겨찾기 추가")).toBeEnabled();
});

test("file suggestions update the real catalog and use internal destinations even with untrusted metadata", async ({
  page,
}) => {
  const actor = user();
  await asActor(page, actor);
  const post = apiPost(page, actor);
  const { project } = await post("projects", {
    displayName: "Navigation " + actor,
  });
  const title = "Report " + actor;
  const { folder } = await post("projects/" + project.id + "/folders", {
    displayName: "Regional files",
  });
  const { resource } = await post("resources/register", {
    projectId: project.id,
    folderId: folder.id,
    displayName: title,
    resourceType: "report",
    sourceSurface: "workshop",
    sourceRef: actor,
    operationsPath: "https://example.invalid/untrusted",
  });
  await page.goto("/");
  const d = await open(page);
  await d.getByRole("searchbox").fill(actor);
  await expect(
    d.getByText("Navigation " + actor + " / Regional files", { exact: true }),
  ).toBeVisible();
  await button(d, "추천 파일 1개 추가").click();
  await expect(button(d, title + " 즐겨찾기 해제")).toBeVisible();
  await page.reload();
  const list = await open(page);
  await expect(button(list, title + " 즐겨찾기 해제")).toBeVisible();
  const link = list.getByRole("link", { name: new RegExp(actor) });
  const href = await link.getAttribute("href");
  expect(href).toMatch(/^\/projects\?/);
  expect(new URL(href!, page.url()).searchParams.get("rid")).toBe(resource.rid);
  // A modifier-click creates a new tab without a JavaScript opener.
  const popup = page.context().waitForEvent("page");
  await link.click({ modifiers: ["ControlOrMeta"] });
  const next = await popup;
  try {
    await expect(next).toHaveURL(/\/projects\?/);
    await expect(next.locator("main")).toContainText(title);
    await expect(list).toBeVisible();
  } finally {
    await next.close();
  }
  await button(list, title + " 즐겨찾기 해제").click();
  await expect(button(list, title + " 즐겨찾기 추가")).toBeVisible();
});

test("twenty scoped recent links are reachable from a phone without retaining search phrases", async ({
  page,
}) => {
  await asActor(page, user());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const items = Array.from({ length: 23 }, (_, i) => ({
      screenId: "datasets",
      title: "sample.set" + (22 - i),
      route: "/datasets?ref=sample.set" + (22 - i),
      visitedAt: new Date().toISOString(),
    }));
    localStorage.setItem(
      "foundry.recent-visits.v2:tenant-demo:web-demo-operator",
      JSON.stringify(items),
    );
  });
  await page.goto("/datasets?ref=clean.orders&q=do-not-remember");
  await expect
    .poll(() =>
      page.evaluate(() =>
        localStorage.getItem(
          "foundry.recent-visits.v2:tenant-demo:web-demo-operator",
        ),
      ),
    )
    .toContain("clean.orders");
  await button(page, "최근 방문 열기").click();
  const panel = page.getByRole("dialog", { name: "최근 방문 목록" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link")).toHaveCount(20);
  await expect(panel.getByRole("link").first()).toHaveAttribute(
    "href",
    "/datasets?ref=clean.orders",
  );
  await expect(panel.getByRole("link").last()).toHaveAttribute(
    "href",
    "/datasets?ref=sample.set4",
  );
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "do-not-remember",
  );
  await button(panel, "기록 지우기").click();
  await expect(panel.getByRole("link")).toHaveCount(0);
  await page.keyboard.press("Escape");
  const d = await open(page);
  await expect(d.getByRole("searchbox")).toBeVisible();
  await button(d, "파일과 객체 보기").click();
  await expect(
    d.getByRole("region", { name: "파일 및 객체 즐겨찾기" }),
  ).toBeVisible();
  await expect(d.getByRole("region", { name: "앱 즐겨찾기" })).toBeHidden();
  await button(d, "앱 보기").click();
  await expect(d.getByRole("region", { name: "앱 즐겨찾기" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});

test("browser-only pins are never uploaded on read or restored over an intentionally empty list", async ({
  page,
}) => {
  const actor = user();
  await asActor(page, actor);
  await page.addInitScript(() => {
    localStorage.setItem(
      "foundry.pinned-apps.v1:tenant-demo:web-demo-operator",
      JSON.stringify(["sql-studio", "not-an-app"]),
    );
  });
  await page.goto("/");
  const dialog = await open(page);
  await expect(button(dialog, "SQL Studio 즐겨찾기 해제")).toBeEnabled();
  expect(await current(page, actor)).toEqual({
    version: 0,
    appIds: null,
    objects: [],
  });
  await button(dialog, "SQL Studio 즐겨찾기 해제").click();
  await expect
    .poll(async () => (await current(page, actor)).appIds)
    .toEqual([]);
  await page.reload();
  const fresh = await open(page);
  await expect(button(fresh, "SQL Studio 즐겨찾기 추가")).toBeEnabled();
  expect((await current(page, actor)).version).toBe(1);
});

test("the manager reloads the real saved files if one of two suggested changes fails", async ({
  page,
}) => {
  const actor = user();
  await asActor(page, actor);
  const post = apiPost(page, actor);
  const { project } = await post("projects", { displayName: "Files " + actor });
  const register = (id: string) =>
    post("resources/register", {
      projectId: project.id,
      displayName: id + " " + actor,
      resourceType: "report",
      sourceSurface: "workshop",
      sourceRef: id + actor,
    });
  await register("Report");
  const { resource } = await register("Other");
  await page.route("**/api/resources/*/favorite", async (route) => {
    if (decodeURIComponent(route.request().url()).includes(resource.rid)) {
      await route.fulfill({ status: 403, json: { detail: "unavailable" } });
    } else await route.fallback();
  });
  await page.goto("/");
  const d = await open(page);
  await d.getByRole("searchbox").fill(actor);
  await button(d, "추천 파일 2개 추가").click();
  await expect(
    page.getByText(/파일 1개의 저장을 확인하지 못했습니다/).first(),
  ).toBeVisible();
  await expect(button(d, "Report " + actor + " 즐겨찾기 해제")).toBeEnabled();
  await expect(button(d, "Other " + actor + " 즐겨찾기 추가")).toBeEnabled();
  await page.reload();
  const again = await open(page);
  await expect(
    button(again, "Report " + actor + " 즐겨찾기 해제"),
  ).toBeEnabled();
  await expect(
    button(again, "Other " + actor + " 즐겨찾기 추가"),
  ).toBeEnabled();
});
