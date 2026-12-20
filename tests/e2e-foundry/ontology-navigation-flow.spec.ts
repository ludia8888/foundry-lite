import { expect, test, type Page } from "@playwright/test";

const search = (page: Page) =>
  page.getByRole("combobox", { name: "온톨로지 리소스 찾기" });
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "온톨로지 검색" });
const find = (page: Page) =>
  page.getByRole("button", { name: "온톨로지 검색", exact: true });
const options = (page: Page) => dialog(page).getByRole("option");
const panel = (page: Page) =>
  page.getByRole("region", { name: "선택 리소스 미리보기" });
const allResults = (page: Page) =>
  page.getByRole("region", { name: "전체 검색 결과" });

test("keyboard search previews matching fields and opens the exact property on reload", async ({
  page,
}) => {
  await page.goto("/ontology");
  await find(page).waitFor();
  await page.keyboard.press("Control+k");
  await expect(search(page)).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await search(page).fill("customer_id");
  await expect(options(page)).toHaveCount(2);
  const first = await options(page).nth(0).innerText();
  await search(page).press("ArrowDown");
  await expect(options(page).nth(1)).toHaveAttribute("aria-selected", "true");
  await expect(panel(page)).toContainText("원본 열");
  await expect(panel(page).locator("mark").first()).toContainText(
    "customer_id",
  );
  await search(page).press("ArrowUp");
  await expect(options(page).first()).toHaveAttribute("aria-selected", "true");
  expect(await options(page).first().innerText()).toEqual(first);
  await search(page).fill("Order.customerId");
  await expect(options(page)).toHaveCount(1);
  await search(page).press("Enter");
  await expect(page).toHaveURL(
    /\/ontology\?objectType=Order&property=customerId$/,
  );
  await expect(
    page.getByRole("button", { name: "속성 편집 닫기" }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "속성 편집 닫기" }),
  ).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/ontology$/);
  await expect(find(page)).toBeEnabled();
});

test("the header resolves versioned object identifiers and navigates across kinds", async ({
  page,
}) => {
  const res = page.waitForResponse((r) => r.url().endsWith("/api/sql/objects"));
  await page.goto("/ontology?objectType=Order");
  const tables = (await (await res).json()).tables as {
    rid: string;
    apiName: string;
  }[];
  const rid = tables.find((t) => t.apiName === "Order")!.rid;
  await expect(page.getByText(rid, { exact: true })).toBeVisible();
  await find(page).click();
  await search(page).fill(rid);
  await expect(options(page)).toHaveCount(1);
  await search(page).press("Escape");
  await expect(find(page)).toBeFocused();
  for (const [query, kind] of [
    ["ApproveOrder", "actionType"],
    ["OrderCustomer", "linkType"],
    ["Asset", "interface"],
    ["orderRiskSummary", "functionType"],
  ]) {
    await find(page).click();
    await search(page).fill(query);
    await expect(options(page).first()).toContainText(new RegExp(query, "i"));
    await dialog(page)
      .getByRole("button", { name: "열기", exact: true })
      .click();
    await expect(page).toHaveURL("/ontology?" + kind + "=" + query);
    await expect(
      page.getByRole("button", { name: "상세 패널 닫기" }),
    ).toBeVisible();
    if (kind === "actionType")
      await expect(
        page.getByText("액션 타입 개요", { exact: true }),
      ).toBeVisible();
  }
  await page.goBack();
  await expect(page).toHaveURL("/ontology?interface=Asset");
  await page.goto("/ontology?linkType=missing");
  await expect(
    page.getByRole("alert").filter({ hasText: "현재 버전에서" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "목록으로", exact: true }).click();
  await expect(page).toHaveURL("/ontology?section=linkTypes");
});

test("full results narrow by resource kind and the global search stays available", async ({
  page,
}) => {
  await page.goto("/ontology");
  await find(page).click();
  await search(page).fill("Order");
  await dialog(page).getByRole("button", { name: "모든 결과 보기" }).click();
  await expect(allResults(page)).toContainText("Approve order");
  await expect(allResults(page)).toContainText("orderRiskSummary");
  const total = Number(
    await page.getByTestId("ontology-nav-match-total").innerText(),
  );
  expect(total).toBeGreaterThan(2);
  await page.getByTestId("ontology-nav-match-functionTypes").click();
  await expect(allResults(page).getByRole("listitem")).toHaveCount(1);
  await expect(allResults(page)).not.toContainText("Approve order");
  await page.getByTestId("ontology-nav-match-total").click();
  await expect(allResults(page).getByRole("listitem")).toHaveCount(total);
  await page.getByRole("button", { name: "목록 필터 지우기" }).click();
  await expect(allResults(page)).toHaveCount(0);
  await find(page).click();
  await search(page).fill("a[()]not-in-the-catalog");
  await expect(dialog(page)).toContainText("일치하는 리소스가 없습니다.");
  await expect(
    dialog(page).getByRole("button", { name: "열기", exact: true }),
  ).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+j");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(dialog(page)).toHaveCount(0);
});

test("a narrow viewport keeps the resource menu, search trigger and property editor within reach", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 845 });
  const within = async (name: string) => {
    const b = page.getByRole("button", { name, exact: true });
    await expect(b).toBeVisible();
    const rect = await b.boundingBox();
    expect(rect).not.toBeNull();
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(390);
    expect(rect!.width).toBeGreaterThan(10);
    expect(rect!.height).toBeLessThan(55);
  };
  await page.goto("/ontology?objectType=Order");
  await within("브랜치 만들기");
  const title = page
    .locator("header")
    .getByText("Ontology Manager", { exact: true })
    .first();
  await expect(title).toBeVisible();
  expect(await title.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await within("온톨로지 검색");
  await page.getByLabel("객체 세부 화면").selectOption("properties");
  await page
    .getByRole("button", { name: /^customerId\s+string$/ })
    .first()
    .click();
  await within("속성 편집 닫기");
  await find(page).click();
  await search(page).fill("ApproveOrder");
  await options(page).first().click();
  await within("상세 패널 닫기");
  await page.getByRole("button", { name: "상세 패널 닫기" }).click();
  await page.getByRole("button", { name: /리소스 메뉴/ }).click();
  await page
    .getByRole("button", { name: /객체 타입/ })
    .filter({ has: page.locator("svg") })
    .first()
    .click();
  await expect(page).toHaveURL(/section=objectTypes/);
});

test("object details link to action, interface and relationship endpoints", async ({
  page,
}) => {
  await page.goto("/ontology?objectType=Order");
  await page.getByRole("link", { name: "Approve order", exact: true }).click();
  await expect(page).toHaveURL("/ontology?actionType=ApproveOrder");
  await page.getByRole("link", { name: "Order", exact: true }).click();
  await expect(page).toHaveURL("/ontology?objectType=Order");
  await page.goto("/ontology?linkType=OrderCustomer");
  await page.getByRole("link", { name: "Customer", exact: true }).click();
  await expect(page).toHaveURL("/ontology?objectType=Customer");
  await page.goto("/ontology?interface=Asset");
  await page.getByRole("link", { name: "Order", exact: true }).click();
  await expect(page).toHaveURL("/ontology?objectType=Order");
});
