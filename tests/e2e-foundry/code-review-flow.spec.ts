import { test, expect, type Page } from "@playwright/test";

const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};
const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api/";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const sql = (page: Page) => page.getByRole("textbox", { name: "SQL 편집기" });
const unique = () =>
  "review_" + Date.now() + "_" + Math.random().toString(16).slice(2, 7);
const statement =
  "SELECT order_id, amount, amount * 2 AS doubled FROM {{ input('clean.orders') }}";

async function branch(page: Page, name: string) {
  await page.goto("/code?view=branches");
  await page.getByRole("button", { name: "새 브랜치", exact: true }).click();
  await page.getByLabel("브랜치 이름", { exact: false }).fill(name);
  await button(page, "브랜치 만들기").click();
  await expect(page).toHaveURL(/branchId=branch_.*&file=/);
  await expect(sql(page)).toBeEditable();
  return new URL(page.url()).searchParams.get("branchId")!;
}
async function commit(page: Page, message: string) {
  await expect(button(page, "커밋")).toBeEnabled();
  await sql(page).press("Control+s");
  await page.getByLabel("커밋 메시지").fill(message);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "커밋", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(button(page, "커밋")).toBeDisabled();
}
async function file(page: Page, name: string) {
  await page.getByTitle("새 SQL 파일", { exact: true }).click();
  await page.getByLabel("API 이름").fill(name);
  await page.getByLabel("출력 데이터셋 ref").fill("reports." + name);
  await sql(page).fill(statement);
  await expect(button(page, "커밋")).toBeDisabled();
  await button(page, "누락된 입력 1개 연결").click();
  await commit(page, "First SQL");
}
test("SQL change stays isolated through review and only an independent reviewer can approve", async ({
  page,
  context,
}) => {
  const name = unique();
  const id = await branch(page, name);
  await file(page, name);
  const source = () =>
    page.request.get(api + "transforms/" + name + "/source", { headers });
  expect((await source()).status()).toBe(404);
  await expect(button(page, "빌드")).toHaveCount(0);
  await expect(button(page, "스케줄러")).toHaveCount(0);
  await button(page, "검사 실행").click();
  await expect(page.getByText("+ doubled", { exact: true })).toBeVisible();
  await expect(page.getByText("3행 중 3행 사용")).toBeVisible();
  await button(page, "Code").click();
  await expect(sql(page)).toHaveValue(statement);
  await button(page, "검토 요청").click();
  await page.getByLabel("요청 제목").fill(name + " PR");
  await button(page, "검토 요청 만들기").click();
  await expect(button(page, "main으로 병합")).toBeDisabled();
  await expect(button(page, "승인")).toHaveCount(0);
  const reviewer = await context.newPage();
  await reviewer.route("**/api/**", async (route) => {
    await route.continue({
      headers: {
        ...route.request().headers(),
        "x-user-id": "review-user",
        "x-roles": "ops_manager,finance",
      },
    });
  });
  await reviewer.goto(page.url());
  await reviewer.getByTitle(name + ".sql 1행 댓글", { exact: true }).click();
  await reviewer.getByLabel("의견").fill("Check order values");
  await button(reviewer, "댓글 남기기").click();
  await expect(
    reviewer.getByText("Check order values", { exact: true }).first(),
  ).toBeVisible();
  await button(reviewer, "승인").click();
  await reviewer
    .getByRole("dialog")
    .getByRole("button", { name: "승인", exact: true })
    .click();
  await expect(reviewer.getByText("승인됨", { exact: true })).toBeVisible();
  await page.reload();
  await expect(button(page, "main으로 병합")).toBeEnabled();
  await button(page, "main으로 병합").click();
  await button(page, "병합").click();
  await expect(page.getByText("병합됨", { exact: true })).toBeVisible();
  await expect(page.getByText("main 충돌", { exact: true })).toHaveCount(0);
  expect((await (await source()).json()).sql).toBe(statement);
  await button(page, "Pull requests").click();
  await button(page, "Closed").click();
  await page
    .getByRole("searchbox", { name: "제목 또는 author:작성자" })
    .fill(name + " author:web-demo");
  await expect(page.getByText(name + " PR", { exact: true })).toBeVisible();
  await page.goto("/code?branchId=" + id + "&file=" + name);
  await expect(sql(page)).toHaveValue(statement);
  await expect(sql(page)).toHaveJSProperty("readOnly", true);
});
test("unsaved tabs stay on their branch and a tag can pin a past commit", async ({
  page,
}) => {
  const name = unique();
  const id = await branch(page, name);
  const savedFileLocations: string[] = [];
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    const url = new URL(frame.url());
    if (
      url.searchParams.get("branchId") === id &&
      url.searchParams.get("file") === name &&
      !url.searchParams.has("view")
    )
      savedFileLocations.push(url.href);
  });
  await file(page, name);
  await sql(page).fill(statement + " LIMIT 1");
  await button(page, "Branches").first().click();
  await page
    .getByRole("row")
    .filter({ has: button(page, "main") })
    .getByRole("button", { name: "코드 보기" })
    .click();
  await expect(sql(page)).not.toHaveValue(statement + " LIMIT 1");
  expect(savedFileLocations).toHaveLength(1);
  await sql(page).fill("SELECT 42 AS draft");
  await page.getByTitle("브랜치 전환").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name, exact: true })
    .click();
  await expect(sql(page)).toHaveValue(statement + " LIMIT 1");
  await commit(page, "Limit to one row");
  await page.getByTitle("커밋 이력", { exact: true }).click();
  await page
    .getByText("First SQL", { exact: true })
    .locator("../..")
    .getByRole("button", { name: "태그 만들기" })
    .click();
  await page.getByLabel("태그 이름", { exact: false }).fill("tag-" + name);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "태그 만들기" })
    .click();
  await button(page, "tag-" + name).click();
  await expect(page).toHaveURL(
    new RegExp("branchId=" + id + "&commitId=commit_"),
  );
  await expect(sql(page)).toHaveValue(statement);
  await expect(sql(page)).toHaveJSProperty("readOnly", true);
  await expect(button(page, "커밋")).toBeDisabled();
  await button(page, "최신 코드 열기").click();
  await expect(sql(page)).toHaveValue(statement + " LIMIT 1");
  await page.getByTitle("브랜치 전환").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "main", exact: true })
    .click();
  await expect(sql(page)).toHaveValue("SELECT 42 AS draft");
});
