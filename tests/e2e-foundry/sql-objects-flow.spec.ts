import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const input = (p: Page) => p.getByRole("textbox", { name: "SQL 쿼리 편집기" });
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const results = (p: Page) => p.getByRole("region", { name: "SQL 실행 결과" });
const browser = (p: Page) => p.getByRole("region", { name: "SQL 객체 탐색기" });
const mode = (p: Page) => p.getByLabel("SQL 조회 모드");
const studio = "/sql-studio?objectType=Order";
const consoleUrl = "/ontology?objectType=Order&tab=sql";
const starter = "SELECT *\nFROM `Order`;";
const sql = "SELECT orderId, amount FROM `Order` ORDER BY amount DESC";

async function execute(page: Page, object = true) {
  const response = page.waitForResponse((r) =>
    r.url().endsWith(object ? "/api/sql/objects/query" : "/api/sql/query"),
  );
  await button(page, "실행").click();
  const r = await response;
  expect(r.status(), (await r.text()).slice(0, 180)).toBe(200);
  if (object) {
    expect(r.request().postDataJSON().ontologyVersionId).toBeTruthy();
    expect(r.request().postDataJSON().sampleRows).toBeUndefined();
  }
  return r.json();
}

test("a published object and each source keep separate edits and expand into the corresponding SQL Studio tab", async ({
  page,
}) => {
  await page.goto(consoleUrl);
  const select = page.getByLabel("SQL 콘솔 리소스");
  await expect(select).toHaveValue("@object");
  await expect(input(page)).toHaveValue(starter);
  await input(page).fill(sql);
  const live = await execute(page);
  expect(live.rows[0]).toEqual({ orderId: "O-1001", amount: 1200 });
  await expect(
    results(page).getByText("O-1001", { exact: true }),
  ).toBeVisible();
  await select.selectOption("clean.orders");
  await expect(input(page)).toHaveValue("SELECT *\nFROM clean.orders;");
  const raw = "SELECT SUM(amount) AS total FROM clean.orders";
  await input(page).fill(raw);
  expect((await execute(page, false)).rows).toEqual([{ total: 2300 }]);
  await select.selectOption("clean.order_finance");
  await expect(input(page)).toHaveValue("SELECT *\nFROM clean.order_finance;");
  await select.selectOption("clean.orders");
  await expect(input(page)).toHaveValue(raw);
  await select.selectOption("@object");
  await expect(input(page)).toHaveValue(sql);
  await page.getByTitle("SQL 콘솔 접기").click();
  await button(page, "SQL 콘솔").click();
  await expect(input(page)).toHaveValue(sql);
  await button(page, "SQL Studio에서 열기").click();
  await expect(page).toHaveURL(/\/sql-studio$/);
  await expect(mode(page)).toHaveValue("object");
  await expect(input(page)).toHaveValue(sql);
  await expect(browser(page)).toBeVisible();
  expect((await execute(page)).rows).toEqual(live.rows);
  expect(page.url()).not.toContain("SELECT");
});

test("the object catalog builds a real order-customer join and opens the linked Object Explorer", async ({
  page,
}) => {
  await page.goto(studio);
  await expect(input(page)).toHaveValue(starter);
  const initial = await execute(page);
  await browser(page).getByLabel("SQL 객체 검색").fill("customerId");
  await expect(button(page, "Order")).toBeVisible();
  await expect(button(page, "Customer")).toBeVisible();
  await button(page, "Customer 조인 쿼리 열기").click();
  await expect(input(page)).toHaveValue(
    /LEFT JOIN `ri\.ontology\.main\.object-type\./,
  );
  await expect(input(page)).toHaveValue(/a\.`customerId` = b\.`customerId`/);
  const joined = await execute(page);
  const ids = (rows: { orderId: string }[]) =>
    rows.map((row) => row.orderId).sort();
  expect(ids(joined.rows)).toEqual(ids(initial.rows));
  expect(joined.inputs).toHaveLength(2);
  expect(joined.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        orderId: "O-1001",
        customerId: "C-100",
        Customer_region: "NA",
      }),
      expect.objectContaining({
        orderId: "O-1002",
        customerId: "C-101",
        Customer_region: "EU",
      }),
      expect.objectContaining({
        orderId: "O-1003",
        customerId: "C-100",
        Customer_region: "NA",
      }),
    ]),
  );
  await expect(button(page, "결과 CSV 다운로드")).toHaveCount(0);
  await expect(button(page, "입력 버전 고정")).toHaveCount(0);
  await button(page, "차트").click();
  await expect(page.getByRole("figure")).toBeVisible();
  await results(page)
    .getByRole("link", { name: /Customer/ })
    .click();
  await expect(page).toHaveURL(/\/objects\?objectType=Customer/);
});

test("object autocomplete and worksheet history preserve mode without running a shared draft on open", async ({
  page,
}) => {
  let executions = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/api/sql/objects/query")) executions++;
  });
  await page.goto(studio);
  await expect(browser(page).getByTitle("orderId 속성 삽입")).toBeVisible();
  await input(page).fill("SELECT orderI");
  await input(page).press("Control+Space");
  await page
    .getByRole("option", { name: /orderId/ })
    .first()
    .click();
  await expect(input(page)).toHaveValue("SELECT `orderId`");
  await input(page).press("End");
  await input(page).pressSequentially(" FROM Ord");
  await input(page).press("Control+Space");
  await page.getByRole("option", { name: /Order/ }).first().click();
  const text = await input(page).inputValue();
  expect(text).toContain("FROM `ri.ontology.main.object-type.");
  await page.getByTitle("실행 설정").click();
  await expect(page.getByLabel("표당 최대 입력")).toHaveCount(0);
  await page.getByLabel("결과 행 상한").selectOption("10");
  await page.getByTitle("실행 설정").click();
  await button(page, "워크시트 저장").click();
  await page
    .getByLabel("워크시트 이름")
    .fill("객체 주문 " + randomUUID().slice(0, 7));
  await button(page, "개인 워크시트 저장").click();
  await expect(button(page, "버전 기록")).toHaveText("v1");
  await page.reload();
  await expect(mode(page)).toHaveValue("object");
  await expect(input(page)).toHaveValue(text);
  expect(executions).toBe(0);
  expect((await execute(page)).outputLimit).toBe(10);
  await button(page, "버전 기록").click();
  await expect(page.getByText(/객체 · 현재 온톨로지/)).toBeVisible();
});

test("switching modes preserves the data scratchpad and does not mix restricted properties into SQL", async ({
  page,
}) => {
  await page.route("**/api/**", (r) =>
    r.continue({
      headers: {
        ...r.request().headers(),
        "x-user-id": "object-viewer",
        "x-roles": "viewer",
      },
    }),
  );
  await page.goto("/sql-studio?ref=clean.orders");
  await input(page).fill("SELECT order_id FROM clean.orders");
  await mode(page).selectOption("object");
  await browser(page).getByTitle("Order 새 쿼리").click();
  const pageData = await execute(page);
  expect(pageData.columns.map((x: { name: string }) => x.name)).not.toContain(
    "margin",
  );
  await expect(browser(page).getByTitle("margin 속성 삽입")).toHaveCount(0);
  await input(page).fill("SELECT margin AS copy FROM `Order`");
  const denied = page.waitForResponse((r) =>
    r.url().endsWith("/api/sql/objects/query"),
  );
  await button(page, "실행").click();
  expect([400, 422]).toContain((await denied).status());
  await expect(results(page)).toContainText("속성과 버전");
  await page.getByRole("tab", { name: "스크래치패드 1", exact: true }).click();
  await expect(input(page)).toHaveValue("SELECT order_id FROM clean.orders");
  await expect(mode(page)).toHaveValue("data");
});

test("object SQL binds to the catalog version and recovers after a failed run", async ({
  page,
}) => {
  await page.goto(studio);
  await expect(input(page)).toHaveValue(starter);
  await page.route(
    "**/api/sql/objects/query",
    (route) =>
      route.continue({
        postData: JSON.stringify({
          ...route.request().postDataJSON(),
          ontologyVersionId: "old",
        }),
      }),
    { times: 1 },
  );
  const failed = page.waitForResponse((r) =>
    r.url().endsWith("/api/sql/objects/query"),
  );
  await button(page, "실행").click();
  expect((await failed).status()).toBe(409);
  await expect(results(page)).toContainText("속성과 버전");
  const fresh = page.waitForResponse((r) =>
    r.url().endsWith("/api/sql/objects"),
  );
  await page.getByTitle("객체 목록 새로고침").click();
  expect((await fresh).ok()).toBeTruthy();
  const recovered = await execute(page);
  expect(recovered.rows).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ orderId: "O-1001" }),
      expect.objectContaining({ orderId: "O-1002" }),
      expect.objectContaining({ orderId: "O-1003" }),
    ]),
  );
  await expect(results(page)).not.toContainText("속성과 버전");
});
