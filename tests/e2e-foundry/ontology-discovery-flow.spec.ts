import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api";
const groupPage = "/ontology?section=groups";
const homepage = "/ontology?section=overview";
const groupTable = (p: Page) => p.getByRole("table", { name: "그룹 목록" });
const panel = (p: Page) => p.getByRole("region", { name: "그룹 상세" });
const dialog = (p: Page) => p.getByRole("dialog");
const btn = (p: Page | Locator, name: string) =>
  p.getByRole("button", { name, exact: true });
const region = (p: Page, name: string) =>
  p.getByRole("region", { name, exact: true });
const fresh = () => ({
  "x-tenant-id": "tenant-demo",
  "x-user-id": "discovery-" + randomUUID().slice(0, 12),
  "x-roles": "data_engineer,ops_manager,finance",
});
type Headers = ReturnType<typeof fresh>;

async function actAs(page: Page, headers: Headers) {
  await page.route("**/api/**", (route) =>
    route.continue({ headers: { ...route.request().headers(), ...headers } }),
  );
}
async function start(page: Page) {
  const headers = fresh();
  await actAs(page, headers);
  const project = "실습 " + randomUUID().slice(0, 8);
  const request = await page.request.post(api + "/projects", {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    data: { displayName: project },
  });
  expect(request.ok()).toBeTruthy();
  const id = (await request.json()).project.id;
  return {
    headers,
    id,
    project,
    group: "실험 그룹 " + randomUUID().slice(0, 7),
  };
}
async function saveGroup(page: Page, owner: Awaited<ReturnType<typeof start>>) {
  const response = await page.request.post(api + "/ontology/type-groups", {
    headers: { ...owner.headers, "Idempotency-Key": randomUUID() },
    data: {
      projectId: owner.id,
      displayName: owner.group,
      objectTypes: ["Order", "Customer"],
      expectedVersion: 0,
    },
  });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).id as string;
}
async function home(page: Page, headers: Headers) {
  const response = await page.request.get(api + "/ontology/discover", {
    headers,
  });
  expect(response.ok()).toBeTruthy();
  return response.json();
}

test("manage a project group from its list and object, filter members and return from search", async ({
  page,
}) => {
  const owner = await start(page);
  await page.goto(groupPage);
  await btn(page, "새 그룹").click();
  await dialog(page).getByLabel("그룹 이름").fill(owner.group);
  await dialog(page).getByLabel("설명").fill("담당 주문과 연결된 고객");
  await dialog(page).getByLabel("객체 타입 필터").fill("ord");
  await dialog(page)
    .getByRole("checkbox", { name: "Order", exact: true })
    .check();
  await btn(dialog(page), "그룹 만들기").click();
  await expect(btn(panel(page), "Order")).toBeVisible();
  await expect(btn(panel(page), "Customer")).toHaveCount(0);
  const id = new URL(page.url()).searchParams.get("groupId");
  expect(id).toBeTruthy();
  await btn(panel(page), "권한").click();
  await expect(panel(page)).toContainText(owner.project);
  await expect(panel(page)).toContainText("편집 가능");
  await btn(panel(page), "표시 정보").click();
  await expect(panel(page)).toContainText("담당 주문");
  await btn(panel(page), "그룹 편집").click();
  await dialog(page)
    .getByRole("checkbox", { name: "Customer", exact: true })
    .check();
  await btn(dialog(page), "변경 저장").click();
  await btn(panel(page), "구성").click();
  await btn(panel(page), "Customer").click();
  await btn(page, "그룹 관리").click();
  await dialog(page)
    .getByRole("button", { name: /그룹에서 제외/ })
    .click();
  await expect(
    dialog(page).getByRole("button", { name: /그룹에 추가/ }),
  ).toHaveAttribute("aria-pressed", "false");
  await btn(dialog(page), "닫기").click();
  await btn(page, "객체 타입").click();
  await expect(panel(page)).toBeVisible();
  await expect(btn(panel(page), "Customer")).toHaveCount(0);
  await page.goto("/ontology?section=objectTypes");
  await page.getByLabel("그룹 필터").selectOption(id!);
  const table = page.getByRole("table").first();
  await expect(table.getByText("Customer", { exact: true })).toHaveCount(0);
  await table.getByText("Order", { exact: true }).first().click();
  await btn(page, "객체 타입").click();
  await expect(page.getByLabel("그룹 필터")).toHaveValue(id!);
  await btn(page, "필터 해제").click();
  await expect(
    table.getByText("Customer", { exact: true }).first(),
  ).toBeVisible();
  await btn(page, "온톨로지 검색").click();
  const field = page.getByRole("combobox", { name: "온톨로지 리소스 찾기" });
  await field.fill(owner.group);
  await expect(dialog(page).getByRole("option")).toHaveCount(1);
  await expect(region(page, "선택 리소스 미리보기")).toContainText(
    owner.project,
  );
  await field.press("Enter");
  await expect(panel(page)).toBeVisible();
  await page.reload();
  await expect(panel(page)).toContainText(owner.group);
  const other = await home(page, fresh());
  expect(other.groups).toEqual([]);
  expect((await home(page, owner.headers)).groups[0]).toMatchObject({
    id,
    version: 3,
    objectTypes: ["Order"],
  });
});
test("saved sections, stars and recents survive reload, stay personal and fit a narrow screen", async ({
  page,
}) => {
  const owner = await start(page);
  const id = await saveGroup(page, owner);
  await page.goto(groupPage);
  await btn(groupTable(page), owner.group + " 즐겨찾기에 추가").click();
  await expect(
    btn(groupTable(page), owner.group + " 즐겨찾기 해제"),
  ).toBeEnabled();
  for (const name of ["Customer", "Order"]) {
    await page.goto("/ontology?objectType=" + name);
    await btn(page, name + " 즐겨찾기에 추가").click();
    await expect(btn(page, name + " 즐겨찾기 해제")).toBeEnabled();
  }
  await page.goto(homepage);
  const recent = region(page, "최근 본 객체 타입");
  await expect(recent.getByRole("article")).toHaveCount(2);
  await expect(recent.getByRole("article").first()).toContainText("Order");
  await expect(
    region(page, "즐겨찾는 객체 타입").getByRole("article"),
  ).toHaveCount(2);
  await btn(page, "홈 화면 설정").click();
  const d = dialog(page);
  await d.getByLabel("섹션당 항목 수").selectOption("3");
  await d.getByLabel("섹션 추가").selectOption("group:" + id);
  await btn(d, "추가").click();
  await btn(d, "최근 본 객체 타입 아래로").click();
  await btn(d, "적용").click();
  await expect(d).toBeHidden();
  await page.reload();
  await expect(region(page, owner.group).getByRole("article")).toHaveCount(2);
  const data = await home(page, owner.headers);
  expect(data).toMatchObject({
    itemsPerSection: 3,
    sections: ["favorites", "recent", "groups", "group:" + id],
    recentObjects: ["Order", "Customer"],
    favoriteObjects: ["Order", "Customer"],
    favoriteGroups: [id],
  });
  expect(await home(page, fresh())).toMatchObject({
    version: 0,
    sections: ["recent", "favorites", "groups"],
    favoriteObjects: [],
    favoriteGroups: [],
    recentObjects: [],
    groups: [],
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await btn(page, "홈 화면 설정").click();
  await expect(d).toBeVisible();
  expect(
    await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  ).toBeTruthy();
  await btn(d, "즐겨찾는 그룹 제외").click();
  await btn(d, "취소").click();
  await expect(region(page, "즐겨찾는 그룹")).toBeVisible();
  await btn(recent, "Order 즐겨찾기 해제").click();
  await expect(
    region(page, "즐겨찾는 객체 타입").getByRole("article"),
  ).toHaveCount(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await region(page, owner.group)
    .getByRole("button", { name: /^Order \d+개 속성/ })
    .click();
  await btn(page, "객체 타입").click();
  await expect(page).toHaveURL(homepage);
  await expect(region(page, owner.group)).toBeVisible();
});

test("a lost group acknowledgement is retried once and a competing edit never overwrites the saved group", async ({
  page,
}) => {
  const owner = await start(page);
  const keys: string[] = [];
  await page.route("**/api/ontology/type-groups", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    keys.push(route.request().headers()["idempotency-key"]);
    if (keys.length > 1) return route.fallback();
    const stored = await route.fetch({
      headers: { ...route.request().headers(), ...owner.headers },
    });
    expect(stored.status()).toBe(200);
    await route.abort("failed");
  });
  await page.goto(groupPage);
  await btn(page, "새 그룹").click();
  await dialog(page).getByLabel("그룹 이름").fill(owner.group);
  await dialog(page)
    .getByRole("checkbox", { name: "Order", exact: true })
    .check();
  await btn(dialog(page), "그룹 만들기").click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "저장 완료를 확인",
  );
  await btn(dialog(page), "그룹 만들기").click();
  await expect(panel(page)).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toEqual(keys[0]);
  const { groups } = await home(page, owner.headers);
  expect(groups).toHaveLength(1);
  await btn(panel(page), "구성 편집").click();
  await dialog(page).getByLabel("설명").fill("두 번째 편집자의 작업");
  const response = await page.request.put(
    api + "/ontology/type-groups/" + groups[0].id,
    {
      headers: { ...owner.headers, "Idempotency-Key": randomUUID() },
      data: {
        projectId: owner.id,
        displayName: owner.group,
        description: "먼저 저장된 작업",
        objectTypes: ["Order", "Customer"],
        expectedVersion: 1,
      },
    },
  );
  expect(response.status()).toBe(200);
  await btn(dialog(page), "변경 저장").click();
  await expect(dialog(page)).toContainText("저장된 그룹이 변경되었습니다");
  await expect(dialog(page).getByLabel("설명")).toHaveValue(
    "두 번째 편집자의 작업",
  );
  await expect(btn(dialog(page), "변경 저장")).toBeDisabled();
  await btn(dialog(page), "취소").click();
  await btn(panel(page), "표시 정보").click();
  await expect(panel(page)).toContainText("먼저 저장된 작업");
  expect((await home(page, owner.headers)).groups[0].version).toEqual(2);
});
test("a concurrent change to personal sections must be reviewed before applying another configuration", async ({
  page,
}) => {
  const headers = fresh();
  await actAs(page, headers);
  await page.goto(homepage);
  await btn(page, "홈 화면 설정").click();
  await dialog(page).getByLabel("섹션당 항목 수").selectOption("12");
  const response = await page.request.put(api + "/ontology/discover", {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    data: {
      operation: "configure",
      sections: ["favorites"],
      itemsPerSection: 9,
      expectedVersion: 0,
    },
  });
  expect(response.ok()).toBeTruthy();
  await btn(dialog(page), "적용").click();
  await expect(dialog(page)).toContainText("개인 설정이 바뀌었습니다");
  await expect(btn(dialog(page), "적용")).toBeDisabled();
  await btn(dialog(page), "취소").click();
  await expect(region(page, "최근 본 객체 타입")).toHaveCount(0);
  await expect(region(page, "즐겨찾는 객체 타입")).toBeVisible();
  expect(await home(page, headers)).toMatchObject({
    version: 1,
    sections: ["favorites"],
    itemsPerSection: 9,
  });
});
test("revoking project access removes a previously open group from the editor, list and search", async ({
  page,
}) => {
  const owner = await start(page);
  const id = await saveGroup(page, owner);
  const collaborator = fresh();
  const grant =
    api + "/projects/" + owner.id + "/grants/user/" + collaborator["x-user-id"];
  const grantHeaders = () => ({
    ...owner.headers,
    "Idempotency-Key": randomUUID(),
  });
  expect(
    (
      await page.request.put(grant, {
        headers: grantHeaders(),
        data: { role: "editor" },
      })
    ).ok(),
  ).toBeTruthy();
  await actAs(page, collaborator);
  await page.goto(groupPage + "&groupId=" + id);
  await btn(panel(page), "구성 편집").click();
  await dialog(page).getByLabel("설명").fill("변경 요청");
  expect(
    (await page.request.delete(grant, { headers: grantHeaders() })).ok(),
  ).toBeTruthy();
  await btn(dialog(page), "변경 저장").click();
  await expect(dialog(page)).toContainText("그룹을 볼 수 없습니다");
  await expect(dialog(page).getByLabel("그룹 이름")).toHaveCount(0);
  await btn(dialog(page), "닫기").click();
  await expect(panel(page)).toHaveCount(0);
  await expect(groupTable(page)).not.toContainText(owner.group);
  await btn(page, "온톨로지 검색").click();
  await page
    .getByRole("combobox", { name: "온톨로지 리소스 찾기" })
    .fill(owner.group);
  await expect(dialog(page)).toContainText("일치하는 리소스가 없습니다");
  expect((await home(page, owner.headers)).groups[0].version).toBe(1);
});
