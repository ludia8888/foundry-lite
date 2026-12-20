import { expect, type Page, test } from "@playwright/test";

const api =
  process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000";
const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};

async function openSearch(page: Page, shortcut = "Control+j") {
  await page.keyboard.press(shortcut);
  const input = page.getByRole("combobox", { name: "리소스 및 화면 검색" });
  await expect(input).toBeFocused();
  return input;
}

test("quick navigation, full column results, scoped recents, keyboard object navigation", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: /Foundry에/ })).toBeVisible();
  await page.keyboard.press("Control+o");
  await expect(
    page.getByRole("button", { name: "네비게이션 닫기" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "네비게이션 닫기" }),
  ).toHaveCount(0);
  const input = await openSearch(page);
  const dialog = page.getByRole("dialog");
  const jump = page.waitForResponse(
    (response) =>
      response.url().includes("/api/resources/quicksearch") &&
      response.request().postDataJSON().query === "amount" &&
      response.request().postDataJSON().mode === "jump",
  );
  await input.fill("amount");
  expect((await jump).ok()).toBe(true);
  const target = dialog.getByRole("button", { name: "clean.orders 열기" });
  await expect(target).toHaveCount(0);
  await input.press("Enter");
  await expect(target).toBeVisible();
  await dialog
    .getByRole("button", { name: /^데이터셋\s*\d/ })
    .first()
    .click();
  await expect(target).toContainText("amount");
  await target.click();
  await expect(page).toHaveURL(/\/datasets\?ref=clean.orders/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("main")).toContainText("O-1001");
  await page.getByRole("link", { name: "홈", exact: true }).click();
  const recent = page
    .getByRole("region", { name: "최근 방문" })
    .filter({ visible: true });
  await expect(
    recent.getByRole("link", { name: "clean.orders" }),
  ).toBeVisible();
  const second = await openSearch(page, "Control+k");
  await second.fill("blue river");
  await expect(
    dialog.getByRole("button", { name: "Blue River Retail 열기" }),
  ).toBeVisible();
  await second.press("ArrowDown");
  await second.press("Enter");
  await expect(page).toHaveURL(/\/objects\?objectType=Customer&objectId=C-101/);
  await expect(
    page.getByRole("button", { name: "객체 새로고침" }),
  ).toBeVisible();
  await expect(page.locator("main")).toContainText("Blue River Retail");
  await page.getByRole("link", { name: "홈", exact: true }).click();
  await expect(recent).toContainText("Customer");
  const values = await page.evaluate(() =>
    Object.entries(localStorage).filter(([key]) =>
      key.startsWith("foundry.recent-visits."),
    ),
  );
  expect(values).toHaveLength(1);
  expect(values[0][0]).toContain("tenant-demo:web-demo-operator");
  expect(values[0][1]).not.toMatch(/C-101|blue river|amount/);
  await recent.getByRole("button", { name: "지우기" }).click();
  await recent.getByRole("button", { name: "내 브라우저 기록 지우기" }).click();
  await expect(recent).toHaveCount(0);
});

test("personal application pins survive a reload and work from the sidebar", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "모든 앱", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Applications Portal" });
  await dialog.getByRole("searchbox", { name: "앱 찾기" }).fill("추출");
  await dialog
    .getByRole("button", { name: "Document Intelligence 고정", exact: true })
    .click();
  await expect(
    dialog.getByRole("button", { name: "Document Intelligence 고정 해제" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("button", { name: "네비게이션 열기" }).click();
  const sidebar = page
    .locator("aside")
    .filter({ has: page.getByRole("button", { name: "네비게이션 닫기" }) });
  await expect(
    sidebar.getByRole("link", { name: "Document Intelligence" }),
  ).toHaveAttribute("href", "/document-intelligence");
  await sidebar.getByRole("button", { name: "View all" }).click();
  await dialog.getByRole("button", { name: /고정한 앱/ }).click();
  await dialog
    .getByRole("button", { name: "Document Intelligence 고정 해제" })
    .click();
  await expect(dialog).toContainText("아직 고정한 앱이 없습니다");
});

test("file metadata search can star and open the exact project, folder and resource", async ({
  page,
}) => {
  const key = "qs" + Date.now();
  const tag = "regional-" + key;
  const title = "Sales " + key;
  const post = async (path: string, data: object) => {
    const response = await page.request.post(api + "/api/" + path, {
      headers: {
        ...headers,
        "Idempotency-Key": key + "-" + path.replaceAll("/", "-"),
      },
      data,
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const { project } = await post("projects", { displayName: "West " + key });
  const { folder } = await post("projects/" + project.id + "/folders", {
    displayName: "reports " + key,
  });
  const { resource } = await post("resources/register", {
    projectId: project.id,
    folderId: folder.id,
    displayName: title,
    resourceType: "report",
    sourceSurface: "workshop",
    sourceRef: key,
    operationsPath: "https://example.invalid/unsafe",
    metadata: { description: "Operations", tags: [tag] },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Quicksearch 열기" }).click();
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("combobox", { name: "리소스 및 화면 검색" });
  await input.fill(tag);
  await input.press("Enter");
  await dialog.getByRole("button", { name: title + " 즐겨찾기 추가" }).click();
  await expect(
    dialog.getByRole("button", { name: title + " 즐겨찾기 해제" }),
  ).toBeVisible();
  await dialog.getByLabel("즐겨찾기만").check();
  await dialog.getByRole("button", { name: title + " 열기" }).click();
  await expect(page).toHaveURL(/\/projects\?/);
  const params = new URL(page.url()).searchParams;
  expect(params.get("projectId")).toBe(project.id);
  expect(params.get("folderId")).toBe(folder.id);
  expect(params.get("rid")).toBe(resource.rid);
  const drawer = page
    .locator("aside")
    .filter({ has: page.getByRole("button", { name: "상세 닫기" }) });
  await expect(drawer).toContainText(resource.rid);
  await expect(drawer).toContainText(title);
  await page.goto("/projects?projectId=missing-" + key);
  await expect(page.locator("main")).toContainText("프로젝트를 열 수 없습니다");
  await expect(page.locator("tbody tr")).toHaveCount(0);
});

test("the global search and portal remain reachable on a narrow screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 820 });
  await page.goto("/");
  await page.getByRole("button", { name: "Quicksearch 열기" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").fill("clean.orders");
  await dialog.getByRole("combobox").press("Enter");
  await expect(
    dialog.getByRole("button", { name: "clean.orders 열기" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "검색 필터" }).click();
  await expect(dialog.getByLabel("휴지통에서 찾기")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "모든 앱", exact: true }).click();
  await expect(dialog.getByRole("searchbox")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
