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

test("a search, comparison, hidden column and sort reopen with an ID-only link", async ({
  page,
}) => {
  const actor = await actors(page);
  const name = "유럽 고객 분석 " + randomUUID().slice(0, 8);
  await page.goto("/objects?objectType=Customer");
  await btn(page, "EU").click();
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await btn(page, "비교하기").click();
  await btn(page, "전체 Customer와 비교").click();
  await expect(
    page.getByRole("button", { name: /기준 · region = EU/ }),
  ).toContainText("1개");
  await page.getByRole("button", { name: /레이아웃 기본/ }).click();
  await page.getByRole("menuitem", { name: "한 열로 정렬" }).click();
  await btn(page, "결과").click();
  await page.getByRole("button", { name: /표시할 속성/ }).click();
  const columns = dialog(page).getByRole("checkbox");
  const oldCount = await columns.count();
  expect(oldCount).toBeGreaterThan(1);
  await columns.last().uncheck();
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: / 정렬$/ })
    .first()
    .click();
  await btn(page, "저장").click();
  const form = dialog(page);
  await expect(btn(form, "탐색")).toHaveAttribute("aria-pressed", "true");
  await form.getByLabel("탐색 이름").fill(name);
  await form.getByLabel(/설명/).fill("유럽 필터와 전체 그룹 비교");
  await btn(form, "저장").click();
  await expect(page).toHaveURL(/objects\?exploration=/);
  await expect(btn(page, "버전 기록")).toBeVisible();
  const file = await getFile(page, actor);
  expect(file.document.layout.view).toBe("results");
  expect(file.document.layout.comparison.basePills[0]).toMatchObject({
    property: "region",
    value: "EU",
  });
  expect(file.document.layout.sort.direction).toBe("asc");
  expect(file.document.layout.hiddenProperties).toHaveLength(1);
  const charts = file.document.layout.charts;
  expect(charts.length).toBeGreaterThan(0);
  for (const chart of charts) expect(chart.wide).toBe(true);
  expect(file.document.objectIds).toBeNull();
  await btn(page, "공유").click();
  const link = await page.getByLabel("탐색 링크", { exact: true }).inputValue();
  expect(new URL(link).hash).toBe("");
  expect(new URL(link).search).toBe(
    "?exploration=" + file.exploration.id + "&version=1",
  );
  await page.goto(link);
  await expect(
    page.getByRole("button", { name: /기준 · region = EU/ }),
  ).toContainText("1개");
  await expect(
    page.getByRole("button", { name: /비교 · 전체 Customer/ }),
  ).toContainText("2개");
  await expect(btn(page, "표시할 속성 " + (oldCount - 1) + "개")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /레이아웃 사용자 지정/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: "Blue River Retail" }),
  ).toHaveCount(1);
  await expect(
    page.getByRole("row").filter({ hasText: "Acme Supply" }),
  ).toHaveCount(0);
});

async function saveEU(page: Page, project?: string) {
  const name = "유럽 고객 " + randomUUID().slice(0, 8);
  await page.goto("/objects?objectType=Customer");
  await btn(page, "EU").click();
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await btn(page, "저장").click();
  const form = dialog(page);
  await form.getByLabel("탐색 이름").fill(name);
  await form.getByLabel(/설명/).fill("첫 번째 조사");
  if (project) {
    await btn(form, "프로젝트 공유").click();
    await btn(form, "저장 위치 선택").click();
    await page.getByLabel("저장 위치 및 파일 검색").fill(project);
    await btn(form, project).click();
    await btn(form, "여기에 저장").click();
  } else await btn(form, "저장").click();
  await expect(page).toHaveURL(/objects\?exploration=/);
  await expect(btn(page, "버전 기록")).toHaveText("v1");
  return name;
}
test("a personal favorite is searchable from home and opens from the saved tab menu", async ({
  page,
}) => {
  await actors(page);
  const name = await saveEU(page);
  const original = page.url();
  await page.setViewportSize({ width: 390, height: 844 });
  for (const title of ["새 탐색", "저장한 탐색", "목록", "공유", "저장"]) {
    await expect(btn(page, title)).toBeInViewport({ ratio: 0.95 });
  }
  await btn(page, "탐색 시작 화면").click();
  const home = page.getByRole("region", { name: "저장한 탐색과 목록" });
  const search = page.getByRole("combobox", { name: "객체와 속성 검색" });
  await search.fill(name);
  await search.press("Enter");
  await btn(home, name + " 즐겨찾기 추가").click();
  await expect(btn(home, name + " 즐겨찾기 해제")).toBeVisible();
  await page.reload();
  await btn(page, "저장한 탐색").click();
  const menu = dialog(page);
  await btn(menu, "즐겨찾기").click();
  const picker = menu.getByLabel("탐색 검색");
  await picker.fill("일치하는 파일이 없는 단어");
  await expect(menu.getByRole("link", { name: new RegExp(name) })).toHaveCount(
    0,
  );
  await picker.fill(name);
  await menu.getByRole("link", { name: new RegExp(name) }).click();
  await expect(page).toHaveURL(original);
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
});
test("a project resource opens in Compass, then a revoked reader loses the file and its result", async ({
  page,
  context,
}) => {
  const owner = await actors(page);
  const project = "분석 공유 " + randomUUID().slice(0, 8);
  const created = await page.request.post(api + "/projects", {
    headers: { ...owner, "Idempotency-Key": randomUUID() },
    data: { displayName: project },
  });
  expect(created.ok(), await created.text()).toBe(true);
  const {
    project: { id },
  } = await created.json();
  const name = await saveEU(page, project);
  const fileUrl = page.url();
  expect((await getFile(page, owner)).exploration.projectId).toBe(id);
  await page.goto("/projects?projectId=" + id);
  await page.getByRole("row").filter({ hasText: name }).dblclick();
  await expect(page).toHaveURL(fileUrl);
  const viewer = await context.newPage();
  const reader = await actors(viewer);
  const grant = api + "/projects/" + id + "/grants/user/" + reader["x-user-id"];
  const response = await page.request.put(grant, {
    headers: { ...owner, "Idempotency-Key": randomUUID() },
    data: { role: "viewer" },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  await viewer.goto("/objects");
  await btn(viewer, "저장한 탐색").click();
  await btn(dialog(viewer), "공유받은 항목").click();
  await dialog(viewer)
    .getByRole("link", { name: new RegExp(name) })
    .click();
  await expect(viewer).toHaveURL(fileUrl);
  await btn(viewer, "버전 기록").click();
  await expect(dialog(viewer)).toContainText("읽기 전용");
  await viewer.keyboard.press("Escape");
  await btn(viewer, "저장").click();
  await expect(btn(dialog(viewer), "새 버전 저장")).toHaveCount(0);
  await expect(dialog(viewer).getByLabel("탐색 이름")).toBeEditable();
  const revoke = await page.request.delete(grant, {
    headers: { ...owner, "Idempotency-Key": randomUUID() },
  });
  expect(revoke.ok(), await revoke.text()).toBeTruthy();
  await viewer.reload();
  await expect(
    viewer.getByText(/저장한 탐색이나 목록을 열 수 없습니다/),
  ).toBeVisible();
  await expect(viewer.getByText("Blue River Retail")).toHaveCount(0);
  await expect(viewer.getByText(name)).toHaveCount(0);
});

test("a lost reply is retried once, simultaneous edits cannot overwrite it, and restore appends a version", async ({
  page,
  context,
}) => {
  const actor = await actors(page);
  const name = await saveEU(page);
  const original = page.url();
  const other = await context.newPage();
  await actors(other, actor);
  await other.goto(original);
  await expect(btn(other, "버전 기록")).toHaveText("v1");
  const keys: string[] = [];
  await page.route("**/api/explorations/*/versions", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    const response = await route.fetch({
      headers: { ...route.request().headers(), ...actor },
    });
    expect(response.ok(), await response.text()).toBe(true);
    if (keys.length === 1) await route.abort("failed");
    else await route.fulfill({ response });
  });
  await btn(page, "저장").click();
  const form = dialog(page);
  await form.getByLabel(/설명/).fill("확인된 조사");
  await btn(form, "새 버전 저장").click();
  await expect(form).toContainText("같은 내용으로 다시 시도");
  await btn(form, "새 버전 저장").click();
  await expect(btn(page, "버전 기록")).toHaveText("v2");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  await page.unroute("**/api/explorations/*/versions");
  await btn(other, "저장").click();
  await dialog(other).getByLabel(/설명/).fill("다른 창의 수정");
  await btn(dialog(other), "새 버전 저장").click();
  await expect(dialog(other)).toContainText("다른 변경이 먼저 저장");
  await expect(dialog(other).getByLabel(/설명/)).toHaveValue("다른 창의 수정");
  await btn(dialog(other), "최신 버전 열기").click();
  await expect(btn(other, "버전 기록")).toHaveText("v2");
  await btn(page, "버전 기록").click();
  await page.getByRole("link", { name: /버전 1/ }).click();
  await expect(btn(page, "버전 기록")).toContainText("이전");
  await btn(page, "버전 기록").click();
  await expect(dialog(page)).toContainText("첫 번째 조사");
  await btn(page, "이 버전 복원").click();
  await btn(page, "복원 확인").click();
  await expect(btn(page, "버전 기록")).toHaveText("v3");
  await expect(page).toHaveURL(original);
  const file = await getFile(page, actor);
  expect(file.exploration.head).toBe(3);
  expect(file.document.description).toBe("첫 번째 조사");
  await btn(page, "버전 기록").click();
  await expect(page.getByRole("link", { name: /버전 3/ })).toContainText(
    "v1 복원",
  );
  await expect(page.getByRole("link", { name: /버전 2/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: new RegExp(name) }),
  ).toHaveCount(1);
  await expect(btn(page, "탐색 탭 닫기")).toHaveCount(2);
});
