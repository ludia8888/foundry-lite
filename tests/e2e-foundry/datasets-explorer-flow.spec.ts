import { expect, type Page, test } from "@playwright/test";

const DEMO_HEADERS = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};
const API_BASE_URL =
  process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000";

type PreviewRow = Record<string, unknown>;
type QualitySummary = {
  totalResults: number;
  latestResults: Record<string, unknown>[];
};

async function apiGet<T>(page: Page, path: string): Promise<T> {
  const response = await page.request.get(`${API_BASE_URL}${path}`, {
    headers: DEMO_HEADERS,
  });
  expect(response.ok(), `${path} should return ok`).toBe(true);
  return (await response.json()) as T;
}

test("Datasets screen opens clean.orders with preview, version, quality, and lineage evidence", async ({
  page,
}) => {
  const previewRows = await apiGet<PreviewRow[]>(
    page,
    "/api/datasets/clean/orders/preview?limit=10",
  );
  expect(previewRows.map((row) => row.order_id ?? row.ORDER_ID)).toEqual([
    "O-1001",
    "O-1002",
    "O-1003",
  ]);

  const qualitySummary = await apiGet<QualitySummary>(
    page,
    "/api/datasets/clean/orders/quality-contract/results/summary",
  );
  expect(qualitySummary.totalResults).toBeGreaterThan(0);
  expect(qualitySummary.latestResults.length).toBeGreaterThan(0);

  await page.goto("/datasets?ref=clean.orders");
  await expect(page.locator("body")).toContainText("Dataset / Media Set");
  await expect(page.locator("body")).toContainText("clean.orders");
  await expect(page.locator("body")).toContainText("8개 컬럼");
  await expect(page.locator("body")).toContainText("3행");
  await expect(page.locator("body")).toContainText("O-1001");
  await expect(page.locator("body")).toContainText("risk_score");

  await page.getByRole("button", { name: "시스템 컬럼 표시" }).click();
  await expect(page.locator("body")).toContainText("version=");
  await page.getByRole("button", { name: /Manifest evidence/ }).click();
  await expect(page.locator("body")).toContainText("schema_hash=");
  await expect(page.locator("body")).toContainText("version_id=");

  await page.getByRole("button", { name: "버전" }).click();
  await expect(page.locator("body")).toContainText("트랜잭션");
  await expect(page.locator("body")).toContainText("active");
  await expect(page.locator("body")).toContainText("schema_v");

  await page.getByRole("button", { name: "품질" }).click();
  await expect(page.locator("body")).toContainText("결과 요약");
  await expect(page.locator("body")).toContainText("품질 체크");
  await expect(page.locator("body")).toContainText("unique");
  await expect(page.locator("body")).toContainText("not_null");
  await expect(page.locator("body")).toContainText("PASS");

  await page.getByRole("button", { name: "리니지" }).click();
  await expect(page.locator("body")).toContainText("resource=clean.orders");
  await expect(page.locator("body")).toContainText("전체 그래프 보기");
});

test("Dataset Preview pins history, orders and filters the full commit, and compares column distributions", async ({
  page,
}) => {
  const versions = await apiGet<{ id: string; version_number: number }[]>(
    page,
    "/api/datasets/clean/orders/versions",
  );
  const initial = versions.find((item) => item.version_number === 1);
  expect(initial).toBeDefined();
  const version = initial!.id;
  await page.goto("/datasets/clean/orders");
  await expect(page.getByText("clean.orders", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "버전", exact: true }).click();
  await page.getByRole("button", { name: "v1", exact: true }).click();
  await expect(page).toHaveURL(new RegExp("version=" + version));
  const preview = page.waitForRequest((request) =>
    request.url().includes("/clean/orders/preview?"),
  );
  await page.reload();
  expect(new URL((await preview).url()).searchParams.get("version")).toBe(
    version,
  );
  const table = page.getByRole("table");
  const amount = page.getByRole("button", { name: "amount 컬럼 필터 및 정렬" });
  await amount.click();
  const query = page.waitForRequest((request) =>
    request.url().endsWith("/clean/orders/explore"),
  );
  await page.getByText("오름차순 정렬", { exact: true }).click();
  expect((await query).postDataJSON()).toMatchObject({
    version,
    sort: { column: "amount", direction: "asc" },
  });
  await expect(table.locator("tbody tr").first()).toContainText("O-1003");
  await table.getByRole("button", { name: "EU", exact: true }).click();
  await page.getByText("이 값 제외").click();
  await expect(table.locator("tbody tr")).toHaveCount(2);
  await amount.click();
  await page.getByLabel("필터 조건").selectOption("gte");
  await page.getByLabel("필터 값").fill("500");
  await page.getByText("필터 적용", { exact: true }).click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await expect(table).toContainText("O-1001");
  await page.getByText("전체 초기화").click();
  await amount.click();
  await page.getByText("값 분포 및 통계").click();
  await expect(page.getByRole("region", { name: "amount 통계" })).toContainText(
    "766.6667",
  );
  await page.getByRole("button", { name: "비교", exact: true }).click();
  const datasets = await apiGet<
    { id: string; namespace: string; name: string }[]
  >(page, "/api/datasets");
  const raw = datasets.find(
    (d) => d.namespace === "raw" && d.name === "erp_orders",
  )!;
  await page.getByLabel("비교 데이터셋").selectOption(raw.id);
  await page.getByRole("button", { name: "order_id 분포 비교" }).click();
  await expect(page.getByRole("region", { name: "order_id 통계" })).toHaveCount(
    2,
  );
  await page.getByRole("button", { name: "미리보기", exact: true }).click();
  await expect(page.getByRole("region", { name: "amount 통계" })).toBeVisible();
});
