import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const edit = (p: Page) => p.getByRole("textbox", { name: "SQL 쿼리 편집기" });
const panel = (p: Page) => p.getByRole("region", { name: "SQL 실행 결과" });
const run = (p: Page) => button(p, "실행");
const path = "/sql-studio?ref=clean.orders";
const csv = (p: Page) => button(p, "결과 CSV 다운로드");
const api =
  process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000";

async function largeTable(page: Page) {
  const suffix = randomUUID().slice(0, 10).replaceAll("-", "");
  const ref = "raw.sql_page_" + suffix;
  const sourceName = "sql_studio_" + suffix;
  const content =
    "order_id,unit\n" +
    Array.from({ length: 12500 }, (_, i) => i + 1 + "," + (i + 1)).join("\n") +
    "\n";
  const response = await page.request.post(api + "/api/sources/csv/uploads", {
    headers: {
      "X-Tenant-ID": "tenant-demo",
      "X-User-ID": "web-demo-operator",
      "X-Roles": "data_engineer,ops_manager,finance",
      "Idempotency-Key": randomUUID(),
    },
    multipart: {
      sourceName,
      displayName: "SQL pagination " + suffix,
      datasetRef: ref,
      primaryKey: JSON.stringify(["order_id"]),
      file: {
        name: "rows.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(content),
      },
    },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return ref;
}

async function settings(page: Page) {
  await page.getByTitle("실행 설정").click();
}
async function selectQuery(page: Page, limit: number) {
  const pending = page.waitForResponse((r) =>
    r.url().endsWith("/api/sql/query"),
  );
  await run(page).click();
  const response = await pending;
  expect(response.status(), (await response.text()).slice(0, 200)).toBe(200);
  expect(response.request().postDataJSON().limit).toBe(limit);
  return response.json();
}

test("full inputs, explicit samples, pagination, server-verified CSV and extended results", async ({
  page,
}) => {
  const ref = await largeTable(page);
  await page.goto("/sql-studio?ref=" + ref);
  await edit(page).fill(
    "SELECT count(*) AS n, SUM(CAST(unit AS BIGINT)) AS total FROM " + ref,
  );
  const aggregate = await selectQuery(page, 1000);
  expect(aggregate.rows).toEqual([{ n: 12500, total: 78131250 }]);
  await edit(page).fill(
    "SELECT CAST(order_id AS BIGINT) AS n FROM " + ref + " ORDER BY n",
  );
  await settings(page);
  await expect(page.getByLabel("표당 최대 입력")).toHaveValue("all");
  await expect(page.getByLabel("결과 행 상한")).toHaveValue("1000");
  await settings(page);
  const normal = await selectQuery(page, 1000);
  expect(normal.rows).toHaveLength(1000);
  expect(normal.hasMore).toBeTruthy();
  expect(normal.sampleRows).toBeNull();
  await expect(panel(page).locator("tbody tr")).toHaveCount(250);
  await settings(page);
  await page.getByLabel("결과 행 상한").selectOption("10000");
  await settings(page);
  const extended = await selectQuery(page, 10000);
  expect(extended.rows).toHaveLength(10000);
  expect(extended.hasMore).toBeTruthy();
  await expect(panel(page).getByText(/10,000\+행/)).toBeVisible();
  await button(page, "다음 결과 페이지").click();
  await expect(
    panel(page).getByLabel("결과 페이지", { exact: true }),
  ).toHaveValue("2");
  await expect(
    panel(page).locator("tbody tr").first().locator("td").nth(1),
  ).toHaveText("251");
  await panel(page).getByLabel("결과 페이지", { exact: true }).fill("40");
  await expect(
    panel(page).locator("tbody tr").last().locator("td").nth(1),
  ).toHaveText("10000");
  await expect(button(page, "다음 결과 페이지")).toBeDisabled();
  const file = page.waitForEvent("download");
  const preview = page.waitForRequest((r) =>
    r.url().endsWith("/api/sql/download"),
  );
  await csv(page).click();
  const request = await preview;
  expect(request.postDataJSON().expectedChecksum).toBe(extended.checksum);
  expect(request.postDataJSON().versions[ref]).toBe(
    extended.inputs[0].versionId,
  );
  expect(request.headers()["idempotency-key"]).toBeTruthy();
  const download = await file;
  expect(download.suggestedFilename()).toBe("sql-result.csv");
  const chunks: Buffer[] = [];
  for await (const chunk of await download.createReadStream())
    chunks.push(Buffer.from(chunk));
  const lines = Buffer.concat(chunks).toString("utf8").trim().split("\r\n");
  expect(lines).toHaveLength(1001);
  expect(lines[0]).toBe('"n"');
  expect(lines.at(-1)).toBe('"1000"');
  await edit(page).fill("SELECT count(*) AS n FROM " + ref);
  await expect(csv(page)).toBeDisabled();
  await settings(page);
  await page.getByLabel("표당 최대 입력").selectOption("50");
  await settings(page);
  const sample = await selectQuery(page, 10000);
  expect(sample.sampleRows).toBe(50);
  expect(sample.rows).toEqual([{ n: 50 }]);
  await expect(panel(page).getByText("일부 입력 행만 계산")).toBeVisible();
});

test("viewer has only a 1,000 row preview and cannot download even via a masked alias", async ({
  page,
}) => {
  await page.route("**/api/**", (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        "x-user-id": "sql-reader",
        "x-roles": "viewer",
      },
    }),
  );
  await page.goto(path);
  await edit(page).fill("SELECT margin AS redacted FROM clean.orders");
  const result = await selectQuery(page, 1000);
  expect(result.canDownload).toBe(false);
  expect(result.rows.map((row: { redacted: string }) => row.redacted)).toEqual(
    Array(3).fill("***MASKED***"),
  );
  await expect(csv(page)).toHaveCount(0);
  await expect(button(page, "워크시트 저장")).toHaveCount(0);
  await settings(page);
  await expect(
    page.getByLabel("결과 행 상한").locator('option[value="10000"]'),
  ).toHaveCount(0);
  await expect(panel(page).getByText("***MASKED***").first()).toBeVisible();
});

test("download refuses changed results and recovers only after the page is executed again", async ({
  page,
}) => {
  await page.goto(path);
  await edit(page).fill("SELECT order_id FROM clean.orders ORDER BY order_id");
  await selectQuery(page, 1000);
  let downloads = 0;
  page.on("download", () => downloads++);
  await page.route(
    "**/api/sql/download",
    (route) =>
      route.continue({
        postData: JSON.stringify({
          ...route.request().postDataJSON(),
          expectedChecksum: "0".repeat(64),
        }),
      }),
    { times: 1 },
  );
  await csv(page).click();
  await expect(panel(page).getByRole("alert")).toContainText("다시 실행하세요");
  expect(downloads).toBe(0);
  await expect(csv(page)).toBeDisabled();
  await selectQuery(page, 1000);
  const file = page.waitForEvent("download");
  await csv(page).click();
  expect((await file).suggestedFilename()).toBe("sql-result.csv");
  expect(downloads).toBe(1);
});

test("a lost export response retries the same operation and an edit cancels late delivery", async ({
  page,
}) => {
  await page.goto(path);
  const sql = "SELECT order_id, amount FROM clean.orders ORDER BY order_id";
  await edit(page).fill(sql);
  await selectQuery(page, 1000);
  const keys: string[] = [];
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/sql/download", async (route) => {
    keys.push(route.request().headers()["idempotency-key"]);
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    if (keys.length === 1) return route.abort("failed");
    if (keys.length === 3) await hold;
    await route.fulfill({ response });
  });
  let downloads = 0;
  page.on("download", () => downloads++);
  const file = page.waitForEvent("download");
  await csv(page).click();
  expect((await file).suggestedFilename()).toBe("sql-result.csv");
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[0]).toBe(keys[1]);
  const pending = page.waitForRequest((r) =>
    r.url().endsWith("/api/sql/download"),
  );
  await csv(page).click();
  await pending;
  try {
    await expect(csv(page)).toBeDisabled();
    await edit(page).fill(sql + " DESC");
    await expect(panel(page)).toContainText("이전 결과를 보고 있습니다.");
  } finally {
    release();
  }
  await expect(csv(page)).toHaveAttribute("aria-busy", "false");
  await expect(csv(page)).toBeDisabled();
  expect(downloads).toBe(1);
  expect(keys).toHaveLength(3);
  expect(keys[2]).not.toBe(keys[1]);
});
