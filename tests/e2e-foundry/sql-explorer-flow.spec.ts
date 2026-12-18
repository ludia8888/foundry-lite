import { expect, test, type Page, type Locator } from "@playwright/test";

const button = (p: Page | Locator, name: string) =>
  p.getByRole("button", { name, exact: true });
const input = (page: Page) =>
  page.getByRole("textbox", { name: "SQL 쿼리 편집기" });
const panel = (page: Page) =>
  page.getByRole("region", { name: "SQL 미리보기" });
const result = (page: Page) =>
  page.getByRole("region", { name: "SQL 실행 결과" });
const target = "/api/sql/objects/query";
const base = "/objects?objectType=Order&view=results";
const starter = "SELECT *\nFROM \x60Order\x60;";
const firstOrder = (p: Page) =>
  p.getByRole("checkbox", { name: "O-1001 선택", exact: true });
async function run(page: Page, code = 200) {
  const query = page.waitForResponse((r) => r.url().endsWith(target));
  await button(panel(page), "실행").click();
  const response = await query;
  expect(response.status(), (await response.text()).slice(0, 160)).toBe(code);
  expect(response.request().postDataJSON().ontologyVersionId).toBeTruthy();
  return response.json();
}

test("Explorer SQL uses an authorized whole type, keeps selected objects and recovers the executed text without running it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const submitted: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith(target)) submitted.push(r.postDataJSON().sql);
  });
  await page.goto(base);
  await firstOrder(page).check();
  await button(page, "SQL로 분석").click();
  await expect(panel(page)).toBeVisible();
  await expect(input(page)).toHaveValue(starter);
  await expect(result(page)).toContainText(
    "검색 조건과 체크 선택은 적용되지 않습니다.",
  );
  expect(submitted).toEqual([]);
  const sql = "SELECT orderId, amount FROM \x60Order\x60 ORDER BY amount DESC";
  const initial = sql + ";\nSELECT 999 AS should_not_run";
  await input(page).fill(initial);
  await input(page).evaluate(
    (e, n) => (e as HTMLTextAreaElement).setSelectionRange(0, n),
    sql.length,
  );
  const query = page.waitForResponse((r) => r.url().endsWith(target));
  await input(page).press("Control+Enter");
  const response = await query;
  expect(response.status()).toBe(200);
  const rows = (await response.json()).rows;
  expect(rows.length).toBeGreaterThanOrEqual(3);
  expect(rows).toEqual(
    expect.arrayContaining([
      { orderId: "O-1001", amount: 1200 },
      { orderId: "O-1002", amount: 800 },
    ]),
  );
  expect(submitted).toEqual([sql]);
  await expect(result(page).getByText("O-1002", { exact: true })).toBeVisible();
  await expect(firstOrder(page)).toBeChecked();
  await button(panel(page), "SQL 복사").click();
  await expect(panel(page)).toContainText("SQL을 복사했습니다.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    initial,
  );
  await button(panel(page), "SQL 초기화").click();
  await expect(input(page)).toHaveValue(starter);
  await button(panel(page), "초기화 되돌리기").click();
  await expect(input(page)).toHaveValue(initial);
  await button(panel(page), "실행 기록").click();
  const list = page.getByRole("region", { name: "이 탐색의 SQL 실행 기록" });
  await expect(list).toContainText(sql);
  await expect(list).not.toContainText("should_not_run");
  await button(list, "기록 1 불러오기").click();
  await expect(input(page)).toHaveValue(sql);
  await button(panel(page), "SQL 미리보기 닫기").click();
  await expect(panel(page)).toHaveCount(0);
  await button(page, "SQL로 분석").click();
  await expect(input(page)).toHaveValue(sql);
  await expect(firstOrder(page)).toBeChecked();
  await button(panel(page), "SQL Studio에서 열기").click();
  await expect(page).toHaveURL(/\/sql-studio$/);
  await expect(input(page)).toHaveValue(sql);
  expect(submitted).toEqual([sql]);
  expect(page.url()).not.toContain("SELECT");
});

test("an unfinished backtick opens the object catalog, inserts the actual RID and sizes the dock and output columns", async ({
  page,
}) => {
  await page.goto(base + "&sql=open");
  await expect(input(page)).toHaveValue(starter);
  await expect(button(panel(page), "실행")).toBeEnabled();
  const separator = page.getByRole("separator", { name: "SQL 미리보기 높이" });
  const before = await panel(page).boundingBox();
  await separator.press("ArrowUp");
  await expect
    .poll(async () => (await panel(page).boundingBox())!.height)
    .toBeGreaterThan(before!.height);
  await input(page).fill("SELECT customerId FROM ");
  await input(page).pressSequentially("\x60Cus");
  const options = page.getByRole("listbox", { name: "자동 완성 후보" });
  await expect(options.getByRole("option", { name: /Customer/ })).toBeVisible();
  const aside = page.getByRole("complementary", {
    name: "자동 완성 객체 정보",
  });
  await expect(aside).toContainText("customerId");
  await expect(aside).toContainText("ri.ontology.");
  await input(page).press("Enter");
  await expect(input(page)).toHaveValue(
    /^SELECT customerId FROM \x60ri\.ontology\.main\.object-type\.[^\x60]+\x60$/,
  );
  const data = await run(page);
  expect(data.rows).toEqual(
    expect.arrayContaining([{ customerId: "C-100" }, { customerId: "C-101" }]),
  );
  const width = result(page).getByRole("separator", {
    name: "customerId 열 너비",
    exact: true,
  });
  const old = Number(await width.getAttribute("aria-valuenow"));
  await width.press("ArrowRight");
  await expect(width).toHaveAttribute("aria-valuenow", String(old + 12));
  const box = await width.boundingBox();
  const x = box!.x + box!.width / 2,
    y = box!.y + box!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y, { steps: 5 });
  await page.mouse.up();
  await expect(width).toHaveAttribute("aria-valuenow", String(old + 57));
  await width.dblclick();
  await expect(width).toHaveAttribute("aria-valuenow", String(old));
  await button(panel(page), "SQL 화면 확대").click();
  await expect(button(panel(page), "탐색과 함께 보기")).toBeVisible();
  await button(panel(page), "탐색과 함께 보기").click();
  await expect(firstOrder(page)).toBeVisible();
  await input(page).fill("SELECT amount FROM \x60main\x60.");
  await input(page).pressSequentially("\x60Ord");
  await page.getByRole("option", { name: /Order/ }).first().click();
  await expect(input(page)).toHaveValue(
    "SELECT amount FROM \x60main\x60.\x60Order\x60",
  );
  expect((await run(page)).rows.length).toBeGreaterThanOrEqual(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await separator.dblclick();
  await expect(separator).toHaveAttribute("aria-valuenow", "68");
});

test("temporary history and SQL stay with their exploration and never auto-run", async ({
  page,
}) => {
  await page.goto(base);
  await firstOrder(page).waitFor();
  await button(page, "SQL로 분석").click();
  const invalid = "SELECT missing_private_column FROM \x60Order\x60";
  await input(page).fill(invalid);
  await run(page, 400);
  await button(panel(page), "실행 기록").click();
  await expect(panel(page)).toContainText("실행 실패");
  await button(panel(page), "코드").click();
  const draft = "SELECT count(*) AS checked FROM \x60Order\x60";
  await input(page).fill(draft);
  await button(page, "탐색 시작 화면").click();
  await button(page, "표로 보기").click();
  await button(
    page.getByRole("region", { name: "전체 객체 타입" }),
    "Customer 탐색 시작",
  ).click();
  await expect(page).toHaveURL(/objectType=Customer/);
  await expect(panel(page)).toHaveCount(0);
  await button(page, "SQL로 분석").click();
  await expect(input(page)).toHaveValue("SELECT *\nFROM \x60Customer\x60;");
  await button(panel(page), "실행 기록").click();
  await expect(panel(page)).toContainText("실행한 문장이 없습니다.");
  await page.getByRole("button", { name: /O Order 탐색/ }).click();
  await expect(input(page)).toHaveValue(draft);
  await button(panel(page), "실행 기록").click();
  await expect(panel(page)).toContainText(invalid);
  await button(panel(page), "기록 지우기").click();
  await expect(panel(page)).not.toContainText(invalid);
  await button(panel(page), "코드").click();
  expect((await run(page)).rows[0].checked).toBeGreaterThanOrEqual(3);
  expect(page.url()).not.toContain("SELECT");
  expect(
    await page.evaluate(() =>
      [
        location.href,
        JSON.stringify(localStorage),
        JSON.stringify(sessionStorage),
      ].join("|"),
    ),
  ).not.toContain("missing_private_column");
  await page.reload();
  await expect(firstOrder(page)).toBeVisible();
  await expect(panel(page)).toHaveCount(0);
});
test("a mobile exploration opens and closes read-only SQL without widening the screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await expect(firstOrder(page)).toBeVisible();
  await button(page, "SQL로 분석").click();
  await input(page).fill("SELECT orderId FROM \x60Order\x60 ORDER BY orderId");
  await run(page);
  await expect(result(page).getByText("O-1001", { exact: true })).toBeVisible();
  for (const node of [
    panel(page),
    button(panel(page), "SQL 미리보기 닫기"),
    button(panel(page), "실행"),
    input(page),
  ]) {
    const box = await node.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  }
  await button(panel(page), "SQL 미리보기 닫기").click();
  await expect(firstOrder(page)).toBeVisible();
});
