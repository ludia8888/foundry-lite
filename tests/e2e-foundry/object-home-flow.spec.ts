import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";

const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api";
const dialog = (p: Page) => p.getByRole("dialog");
const btn = (p: Page | Locator, name: string) =>
  p.getByRole("button", { name, exact: true });
const region = (p: Page, name: string) =>
  p.getByRole("region", { name, exact: true });
const fresh = () => ({
  "x-tenant-id": "tenant-demo",
  "x-user-id": "explorer-" + randomUUID().slice(0, 12),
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
async function saveGroup(
  page: Page,
  owner: Awaited<ReturnType<typeof start>>,
  types = ["Order", "Customer"],
) {
  const response = await page.request.post(api + "/ontology/type-groups", {
    headers: { ...owner.headers, "Idempotency-Key": randomUUID() },
    data: {
      projectId: owner.id,
      displayName: owner.group,
      objectTypes: types,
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

const types = (page: Page) => region(page, "전체 객체 타입");
const search = (page: Page) =>
  page.getByRole("combobox", { name: "객체와 속성 검색" });
const apiPath = (url: string) => new URL(url).pathname;
const cards = (page: Page) => region(page, "객체 탐색 홈");

test("browse groups and inspect a link before any row query; favorites persist across apps", async ({
  page,
}) => {
  const owner = await start(page);
  await saveGroup(page, owner);
  const group = region(page, owner.group);
  const reads: string[] = [];
  page.on("request", (r) => {
    if (/\/api\/(objects\/|resources\/quicksearch|object-sets\/)/.test(r.url()))
      reads.push(apiPath(r.url()));
  });
  await page.goto("/objects");
  await btn(types(page), "Order 즐겨찾기에 추가").click();
  await expect(
    btn(region(page, "즐겨찾기"), "Order 즐겨찾기 해제"),
  ).toBeVisible();
  expect((await home(page, owner.headers)).favoriteObjects).toContain("Order");
  await btn(group, "Order 미리보기").click();
  await expect(dialog(page)).toContainText("연결된 객체 타입");
  await expect(
    dialog(page).getByRole("link", { name: "온톨로지에서 열기" }),
  ).toHaveAttribute("href", /objectType=Order/);
  await btn(dialog(page), "Customer").click();
  await expect(dialog(page)).toContainText("객체 타입 · Customer");
  await page.keyboard.press("Escape");
  await btn(group, "그래프").click();
  await btn(group, "관계 1개 보기").click();
  const detail = region(page, "그래프 선택 정보");
  await expect(detail.getByRole("link")).toHaveAttribute(
    "href",
    "/ontology?linkType=OrderCustomer",
  );
  await expect(detail).toContainText("Order → Customer");
  await btn(group, "세로 배치").click();
  await btn(group, "Order 객체 메뉴").click();
  expect(reads).toEqual([]);
  await btn(group, "탐색 시작").click();
  await expect(page).toHaveURL(/objectType=Order/);
  await expect(btn(page, "필터 추가")).toBeVisible();
  await page.goBack();
  await expect(cards(page)).toBeVisible();
  await page.goForward();
  await expect(btn(page, "필터 추가")).toBeVisible();
  await expect(btn(page, "탐색 탭 닫기")).toHaveCount(1);
  await btn(page, "탐색 시작 화면").click();
  await btn(page, "표로 보기").click();
  await btn(types(page), "Customer 탐색 시작").click();
  await expect(page).toHaveURL(/objectType=Customer&view=results/);
  await page.getByRole("button", { name: /O Order 탐색/ }).click();
  await expect(page).toHaveURL(/objectType=Order/);
  await page.reload();
  await expect(btn(page, "O Order 탐색")).toBeVisible();
  await expect(page.getByText("Customer 탐색", { exact: true })).toHaveCount(0);
});

test("follow an external group or hide its edges without expanding the selected types", async ({
  page,
}) => {
  const owner = await start(page);
  const other = owner.group + " 대상";
  await saveGroup(page, owner, ["Order"]);
  await saveGroup(page, { ...owner, group: other }, ["Customer"]);
  await page.goto("/objects");
  const active = region(page, owner.group);
  await btn(active, "그래프").click();
  const external = btn(active, other + " 그룹 열기");
  await expect(external).toBeVisible();
  await btn(active, "외부 그룹 숨기기").click();
  await expect(external).toHaveCount(0);
  await expect(btn(active, "Order 객체 메뉴")).toBeVisible();
  await btn(active, "외부 그룹 보기").click();
  await external.click();
  await expect(btn(page, "검색 범위 " + other)).toBeVisible();
  await expect(btn(cards(page), "Customer 탐색 시작")).toHaveCount(1);
  await expect(btn(cards(page), "Order 탐색 시작")).toHaveCount(0);
});

test("select property hints by keyboard and scope a real object search on a narrow screen", async ({
  page,
}) => {
  await actAs(page, fresh());
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/objects");
  const requests: unknown[] = [];
  page.on("request", (r) => {
    if (apiPath(r.url()) === "/api/resources/quicksearch")
      requests.push(r.postDataJSON());
  });
  await expect(btn(types(page), "Order 미리보기")).toBeVisible();
  const field = search(page);
  await field.fill("customer_id");
  await expect(
    page.getByRole("option", { name: /속성 · customerId/ }).first(),
  ).toBeVisible();
  await field.press("ArrowDown");
  await field.press("Enter");
  await expect(dialog(page)).toContainText("연결된 객체 타입");
  expect(requests).toEqual([]);
  await page.keyboard.press("Escape");
  await btn(page, "검색 범위 전체").click();
  await page.getByRole("checkbox", { name: "Order", exact: true }).check();
  await btn(page, "선택한 타입에서 검색").click();
  await field.fill("Blue River");
  await field.press("Enter");
  const matches = region(page, "객체 검색 결과");
  await expect(matches).toContainText("일치하는 객체가 없습니다.");
  expect(requests).toEqual([
    { query: "Blue River", objectTypes: ["Order"], mode: "full", limit: 200 },
  ]);
  await btn(page, "범위 해제").click();
  const result = matches.getByRole("link", { name: /Blue River Retail/ });
  await expect(result).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  expect(await cards(page).evaluate((x) => x.scrollWidth - x.clientWidth)).toBe(
    0,
  );
  await result.click();
  await expect(page).toHaveURL(/objectType=Customer&objectId=C-101/);
  await expect(
    page.getByRole("heading", { name: "Blue River Retail" }),
  ).toBeVisible();
});

test("home reads summaries only and reopening a private list never broadens access", async ({
  page,
}) => {
  const headers = fresh();
  await actAs(page, headers);
  const name = "고객 조건 " + randomUUID().slice(0, 9);
  const created = await page.request.post(api + "/object-sets", {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    data: {
      name,
      objectType: "Order",
      setType: "dynamic",
      filter: { op: "eq", property: "customerId", value: "C-100" },
      visibility: "private",
    },
  });
  expect(created.ok()).toBeTruthy();
  const { id } = await created.json();
  const path = "/objects?objectSet=" + id;
  const reads: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/object-sets"))
      reads.push(new URL(r.url()).search);
  });
  const metadata = page.waitForResponse((r) =>
    r.url().includes("/api/object-sets?view=summary"),
  );
  await page.goto("/objects?view=lists");
  const collection = region(page, "저장한 객체 목록");
  const card = collection.getByRole("link", { name: new RegExp(name) });
  await expect(card).toContainText("동적 목록 · 비공개");
  const row = (await (await metadata).json()).items.find(
    (item: { id: string }) => item.id === id,
  );
  expect(Object.keys(row).sort()).toEqual([
    "accessScope",
    "createdAt",
    "id",
    "lifecycle",
    "name",
    "objectType",
    "setType",
  ]);
  expect(reads.every((x) => x === "?view=summary")).toBe(true);
  await card.click();
  await expect(page).toHaveURL(new RegExp(id + "$"));
  await expect(page.getByText(name, { exact: false }).first()).toBeVisible();
  await page.reload();
  await expect(btn(page, "필터 추가")).toBeVisible();
  await expect(page.getByText(name, { exact: false }).first()).toBeVisible();
  await expect(btn(page, "탐색 탭 닫기")).toHaveCount(1);
  await actAs(page, fresh());
  await page.goto("/objects?view=lists");
  await expect(collection).toBeVisible();
  await expect(card).toHaveCount(0);
  await page.goto(path);
  await expect(
    page.getByRole("link", { name: "기본 탐색 열기" }),
  ).toBeVisible();
  await expect(btn(page, "필터 추가")).toHaveCount(0);
});

test("a delayed object search cannot replace the result of a new query or a cleared form", async ({
  page,
}) => {
  const headers = fresh();
  await actAs(page, headers);
  let notify!: () => void;
  const intercepted = new Promise<void>((r) => {
    notify = r;
  });
  let release!: () => void;
  const resume = new Promise<void>((r) => {
    release = r;
  });
  const path = "/api/resources/quicksearch";
  await page.route("**" + path, async (route) => {
    if (route.request().postDataJSON().query !== "Blue River")
      return route.fallback();
    const response = await route.fetch({
      headers: { ...route.request().headers(), ...headers },
    });
    notify();
    await resume;
    await route.fulfill({ response });
  });
  await page.goto("/objects");
  const field = search(page);
  const result = region(page, "객체 검색 결과");
  await field.fill("Blue River");
  await field.press("Enter");
  await intercepted;
  const late = page.waitForResponse(
    (r) =>
      apiPath(r.url()) === path &&
      r.request().postDataJSON().query === "Blue River",
  );
  try {
    await field.fill("Acme");
    await field.press("Enter");
    await expect(
      result.getByRole("link", { name: /Acme Supply/ }),
    ).toBeVisible();
  } finally {
    release();
  }
  await (await late).finished();
  await expect(result.getByRole("link", { name: /Acme Supply/ })).toBeVisible();
  await expect(
    result.getByRole("link", { name: /Blue River Retail/ }),
  ).toHaveCount(0);
  await btn(page, "검색 지우기").click();
  await expect(result).toHaveCount(0);
  await expect(types(page)).toBeVisible();
});
