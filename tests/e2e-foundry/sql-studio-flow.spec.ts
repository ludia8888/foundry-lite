import { expect, test, type Page } from "@playwright/test";

function input(page: Page) {
  return page.getByRole("textbox", { name: "SQL 쿼리 편집기" });
}
function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}
function results(page: Page) {
  return page.getByRole("region", { name: "SQL 실행 결과" });
}
const grouped =
  "SELECT region, COUNT(*) AS orders, SUM(amount) AS total_amount\nFROM clean.orders GROUP BY region ORDER BY total_amount DESC;";
const studio = "/sql-studio?ref=clean.orders";
const post = "/api/sql/query";

test("console expands a pinned dataset and returns the same authorized version in SQL Studio", async ({
  page,
}) => {
  await page.goto("/datasets?ref=clean.orders");
  await button(page, "SQL 콘솔").click();
  await expect(input(page)).toHaveValue("SELECT *\nFROM clean.orders;");
  const read = page.waitForResponse((r) => r.url().endsWith(post));
  await button(page, "실행").click();
  const first = await read;
  expect(first.status()).toBe(200);
  const version = (await first.json()).inputs[0].versionId;
  expect(first.request().postDataJSON().versions).toEqual({
    "clean.orders": version,
  });
  await expect(results(page).getByText("O-1001")).toBeVisible();
  await input(page).fill(grouped);
  await expect(results(page).getByText(/이전 결과/)).toBeVisible();
  await page.getByTitle("SQL 콘솔 접기").click();
  await button(page, "SQL 콘솔").click();
  await expect(input(page)).toHaveValue(grouped);
  await button(page, "SQL Studio에서 열기").click();
  await expect(
    page.getByRole("heading", { name: "SQL Studio", exact: true }),
  ).toBeVisible();
  await expect(input(page)).toHaveValue(grouped);
  expect(new URL(page.url()).search).toBe("");
  expect(
    await page.evaluate(() =>
      JSON.stringify([history.state, localStorage, sessionStorage]),
    ),
  ).not.toContain("total_amount");
  const second = page.waitForRequest((r) => r.url().endsWith(post));
  await input(page).press("Control+Enter");
  expect((await second).postDataJSON().versions).toEqual({
    "clean.orders": version,
  });
  await expect(results(page).getByText("1500", { exact: true })).toBeVisible();
  await button(page, "차트").click();
  await page.getByLabel("차트 값").selectOption("total_amount");
  await expect(results(page).getByRole("figure")).toContainText("1500");
  await expect(results(page).getByRole("figure")).toContainText("800");
  await button(page, "표").click();
  await results(page).getByLabel("결과 열 검색").fill("total");
  await expect(results(page).getByRole("columnheader")).toHaveCount(2);
  await results(page).getByRole("link").first().click();
  await expect(page).toHaveURL(new RegExp("version=" + version));
});

test("uses only the current statement or selection and stops a batch at the first error", async ({
  page,
}) => {
  const sql =
    "SELECT 'a;''b' AS marker;\n-- skip ;\nSELECT 23 AS amount;\nSELECT missing FROM clean.orders;\nSELECT 99 AS unreachable";
  await page.goto(studio);
  const requests: string[] = [];
  page.on("request", (req) => {
    if (req.url().endsWith(post)) requests.push(req.postDataJSON().sql);
  });
  const edit = input(page);
  await edit.fill(sql);
  await edit.press("Control+Home");
  await edit.press("Control+Enter");
  await expect(results(page).getByText("a;'b", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  await edit.evaluate((e: HTMLTextAreaElement) =>
    e.setSelectionRange(
      e.value.indexOf("SELECT 23"),
      e.value.indexOf("SELECT missing"),
    ),
  );
  await button(page, "실행").click();
  await expect(results(page).getByText("23", { exact: true })).toBeVisible();
  expect(requests.at(-1)).toBe("SELECT 23 AS amount");
  await page.getByTitle("전체 문장 순서대로 실행 (Ctrl+Shift+Enter)").click();
  await expect(
    results(page).getByRole("tab", { name: /쿼리 3.*오류/ }),
  ).toBeVisible();
  await expect(results(page).getByText(/request_id=/)).toBeVisible();
  expect(requests).toHaveLength(5);
  expect(requests.join(" ")).not.toContain("unreachable");
  await results(page).getByRole("tab", { name: "쿼리 1" }).click();
  await expect(results(page).getByText("a;'b", { exact: true })).toBeVisible();
  await edit.fill("SELECT 7 AS recovered");
  await button(page, "실행").click();
  await expect(results(page).getByText("7", { exact: true })).toBeVisible();
});

test("typed completion, dataset insertion and per-tab edits keep the result sample explicit", async ({
  page,
}) => {
  await page.goto(studio);
  const edit = input(page);
  await expect(page.getByTitle("amount 열 삽입")).toBeVisible();
  await edit.fill("SELECT am");
  await edit.press("Control+Space");
  await page
    .getByRole("option", { name: /amount/ })
    .first()
    .click();
  await expect(edit).toHaveValue("SELECT amount");
  await edit.press("End");
  await edit.pressSequentially(" FROM clean.or");
  await edit.press("Control+Space");
  await page.getByRole("option", { name: /clean\.orders/ }).click();
  await expect(edit).toHaveValue("SELECT amount FROM clean.orders");
  await button(page, "실행").click();
  await expect(results(page).getByText("1200", { exact: true })).toBeVisible();
  await button(page, "입력 버전 고정").click();
  await expect(button(page, "입력 고정됨")).toBeDisabled();
  await page.getByTitle("실행 설정").click();
  await page.getByLabel("표당 최대 입력").selectOption("50");
  await page.getByTitle("raw.erp_orders 새 쿼리").click();
  await expect(edit).toHaveValue("SELECT *\nFROM raw.erp_orders;");
  await page.getByRole("tab", { name: "스크래치패드 1" }).click();
  await expect(edit).toHaveValue("SELECT amount FROM clean.orders");
  await expect(page.getByText(/입력별 50행/)).toBeVisible();
  await page.getByTitle("새 스크래치패드").click();
  await edit.fill("SELECT * FROM ");
  await page.getByTitle("raw.erp_orders 이름 삽입").click();
  await expect(edit).toHaveValue("SELECT * FROM raw.erp_orders");
});

test("lineage follows the selected dataset and never interleaves duplicate query results", async ({
  page,
}) => {
  await page.goto("/lineage?ref=clean.orders&tab=sql");
  await expect(input(page)).toHaveValue("SELECT *\nFROM clean.orders;");
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  await page.route("**/api/sql/query", async (route) => {
    count++;
    await wait;
    await route.continue();
  });
  const first = page.waitForRequest((r) => r.url().endsWith(post));
  await input(page).press("Control+Enter");
  expect((await first).postDataJSON().versions["clean.orders"]).toBeTruthy();
  await expect(button(page, "실행")).toBeDisabled();
  await input(page).press("Control+Enter");
  await input(page).fill("SELECT 'edited' AS draft");
  release();
  await expect(results(page).getByText("O-1001")).toBeVisible();
  expect(count).toBe(1);
  await expect(results(page).getByText(/이전 결과/)).toBeVisible();
  await button(page, "실행").click();
  await expect(
    results(page).getByText("edited", { exact: true }),
  ).toBeVisible();
  expect(count).toBe(2);
});
