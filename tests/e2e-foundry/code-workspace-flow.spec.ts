import { test, expect, type Page } from "@playwright/test";

const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};
const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api/transforms/";
const SQL =
  "SELECT order_id, amount FROM {{input('clean.orders')}} ORDER BY order_id";
const sql = (page: Page) => page.getByRole("textbox", { name: "SQL 편집기" });
const save = (page: Page) =>
  page.getByRole("button", { name: "저장", exact: true });
const unique = () =>
  "code_browser_" + Date.now() + "_" + Math.random().toString(16).slice(2, 7);
async function newDraft(page: Page, name: string) {
  await page.goto("/code");
  await page.getByLabel("API 이름").fill(name);
  await page.getByLabel("출력 데이터셋 ref").fill("reports." + name);
  await sql(page).fill(SQL);
}

test("file tabs restore complete registered SQL, preserve drafts and compare changes", async ({
  page,
}) => {
  await page.goto("/code");
  await sql(page).fill("SELECT 42 AS original");
  await page.getByLabel("파일 이름 검색").fill("clean_orders");
  await page
    .getByRole("button", { name: "clean_orders.sql", exact: true })
    .click();
  await expect(sql(page)).toHaveValue(/raw\.erp_orders/);
  await expect(page.getByLabel("출력 데이터셋 ref")).toHaveValue(
    "clean.orders",
  );
  await expect(page.getByTitle("orders → raw.erp_orders")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "저장", exact: true }),
  ).toBeDisabled();
  await sql(page).fill("SELECT 1 AS draft");
  await page.getByRole("button", { name: "변경 내용", exact: true }).click();
  await expect(
    page.locator("pre").filter({ hasText: "SELECT 1 AS draft" }).last(),
  ).toBeVisible();
  await page.getByRole("tab", { name: /orders_over_500/ }).click();
  await expect(sql(page)).toHaveValue("SELECT 42 AS original");
  await page.getByRole("tab", { name: /clean_orders/ }).click();
  await expect(sql(page)).toHaveValue("SELECT 1 AS draft");
  await page.getByTitle("clean_orders 탭 닫기").click();
  await page.getByRole("button", { name: "계속 편집" }).click();
  await page.getByRole("button", { name: "변경 되돌리기" }).click();
  await expect(sql(page)).toHaveValue(/raw\.erp_orders/);
  await page.keyboard.press("F1");
  await page.getByLabel("명령 검색").fill("사본");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("API 이름")).toHaveValue("clean_orders_copy");
  await expect(sql(page)).toHaveValue(/raw\.erp_orders/);
});

test("sample output and actual inputs are browsable without materialization", async ({
  page,
}) => {
  const post: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/transforms/"))
      post.push(new URL(r.url()).pathname);
  });
  await page.goto("/code?file=clean_orders");
  await expect(sql(page)).toHaveValue(/raw\.erp_orders/);
  await page.keyboard.press("Control+Enter");
  const table = page.getByRole("table");
  await expect(table).toContainText("O-1001");
  await expect(table).toContainText("TIMESTAMP");
  await page.getByLabel("결과 열 검색").fill("amount");
  await expect(table.locator("th")).toHaveCount(2);
  await page.getByLabel("결과 열 검색").clear();
  await page.getByRole("button", { name: /raw.erp_orders.*3.*3/ }).click();
  await expect(table).toContainText("O-1001");
  await expect(table).not.toContainText("risk_score");
  await page.getByTitle("이번 입력 버전 고정").click();
  await page.getByLabel("입력 샘플 행 수").selectOption("1");
  await page.getByRole("button", { name: "다시 실행", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /raw.erp_orders.*1.*3/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: /clean.orders.*입력 샘플/ }).click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table).toContainText("risk_score");
  expect(post).toEqual([
    "/api/transforms/sql/preview",
    "/api/transforms/sql/preview",
  ]);
});

test("save, version-bound build and read-only historical source form a continuous workflow", async ({
  page,
}) => {
  const name = unique();
  await newDraft(page, name);
  await save(page).click();
  await expect(page.getByText(/SQL 저장됨/)).toBeVisible();
  const read = () =>
    page.request.get(api + name + "/source", { headers }).then((r) => r.json());
  const saved = await read();
  expect(saved.history).toEqual([]);
  expect(saved.sql).toBe(SQL);
  const run = page.waitForRequest((r) => r.url().includes(name + "/run"));
  await page.getByRole("button", { name: "빌드", exact: true }).click();
  expect(new URL((await run).url()).searchParams.get("expectedRevision")).toBe(
    saved.revision,
  );
  await expect(page.getByText(/빌드 성공/)).toBeVisible();
  await sql(page).fill(SQL + " LIMIT 1");
  await page.keyboard.press("Control+s");
  await expect(page.getByText(/SQL 저장됨/)).toBeVisible();
  await page.getByRole("button", { name: "빌드 이력", exact: true }).click();
  await page.getByRole("button", { name: "빌드 SQL 열기 1" }).click();
  await expect(sql(page)).toHaveValue(SQL);
  await expect(sql(page)).toHaveJSProperty("readOnly", true);
  await expect(
    page.getByRole("button", { name: "빌드", exact: true }),
  ).toBeDisabled();
  const historical = await read();
  expect(historical.sql).toBe(SQL + " LIMIT 1");
  await expect(page).toHaveURL(
    new RegExp("runId=" + historical.history[0].runId),
  );
  await expect(page.getByRole("table").getByRole("link")).toHaveAttribute(
    "href",
    new RegExp("version=" + historical.history[0].outputVersionId),
  );
});

test("two editors cannot overwrite each other and the rejected draft survives", async ({
  page,
  context,
}) => {
  const name = unique();
  await newDraft(page, name);
  await save(page).click();
  await expect(page.getByText(/SQL 저장됨/)).toBeVisible();
  const other = await context.newPage();
  await other.goto("/code?file=" + name);
  await expect(sql(other)).toHaveValue(SQL);
  await sql(page).fill(SQL + " LIMIT 1");
  await sql(other).fill(SQL + " LIMIT 2");
  const first = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && r.url().endsWith("/transforms/sql"),
  );
  await save(page).click();
  expect((await first).status()).toBe(200);
  await save(other).click();
  await expect(other.getByText(/다른 사용자가 먼저 저장/)).toBeVisible();
  await expect(sql(other)).toHaveValue(SQL + " LIMIT 2");
  await other.getByRole("button", { name: "최신 파일 열기" }).click();
  await expect(sql(other)).toHaveValue(SQL + " LIMIT 1");
  expect(
    (await (await page.request.get(api + name + "/source", { headers })).json())
      .sql,
  ).toBe(SQL + " LIMIT 1");
});
