import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api/";
const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "data_engineer,ops_manager,finance,aip_prompt_artifact_reader",
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function proposal(page: Page, minimum = 1) {
  const post = async (path: string, data: object) => {
    const response = await page.request.post(api + path, {
      headers: { ...headers, "Idempotency-Key": randomUUID() },
      data,
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const source = async () =>
    (
      await page.request.get(api + "transforms/clean_orders/source", {
        headers,
      })
    ).json();
  const original = await source();
  const start = await post("code/branches", { name: "impact/" + randomUUID() });
  const path = "code/branches/" + start.branchId;
  const { apiName, inputs, outputDatasetRef, sql } = original;
  const edit = await post(path + "/commits", {
    expectedCommit: start.commitId,
    apiName,
    inputs,
    outputDatasetRef,
    sql: sql.replace(
      "order_id,",
      "order_id, case when amount is null then 'UNKNOWN' when cast(amount as double) >= 1000 then 'HIGH' else 'STANDARD' end as order_value_band,",
    ),
    checks: [{ type: "row_count_min", min: minimum }],
    message: "Classify amounts",
  });
  const next = await post(path + "/commits", {
    expectedCommit: edit.commitId,
    apiName: "review_totals",
    inputs: { orders: "clean.orders" },
    sql: "select order_value_band, count(*) as n from {{ input('clean.orders') }} group by order_value_band",
    outputDatasetRef: "reports.review_totals",
    message: "Count by band",
  });
  const head = { expectedCommit: next.commitId };
  const pull = await post(path + "/pull-requests", {
    ...head,
    title: "Review totals",
  });
  await page.goto(
    "/code?view=review&branchId=" +
      start.branchId +
      "&pullId=" +
      pull.resourceId +
      "&tab=impact",
  );
  return { original, source, path, head, post };
}

async function build(page: Page) {
  await button(page, "빌드 설정").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { checked: true })).toHaveCount(2);
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/builds") && r.request().method() === "POST",
  );
  await button(page, "2개 데이터셋 빌드").click();
  const receipt = await (await response).json();
  await expect(page).toHaveURL(new RegExp("buildId=" + receipt.resourceId));
  return receipt;
}

test("pinned full outputs, pipeline navigation and each reviewer's own decision", async ({
  page,
  context,
}) => {
  const { original, source } = await proposal(page);
  const receipt = await build(page);
  expect(receipt.status).toBe("passed");
  await expect(page.getByRole("table", { name: "열 변경 내역" })).toContainText(
    "order_value_band",
  );
  await button(page, "Pipeline review").click();
  const graph = page.getByRole("region", { name: "데이터 흐름" });
  await expect(graph.locator(".react-flow__edge-path")).toHaveCount(2);
  await expect(
    graph.getByLabel("raw.erp_orders → clean.orders · 유지"),
  ).toHaveCount(1);
  await expect(
    graph.getByLabel("clean.orders → reports.review_totals · 추가"),
  ).toHaveCount(1);
  await button(page, "reports.review_totals · 추가 · 미검토").click();
  await expect(button(page, "review_totals.sql")).toBeVisible();
  await button(page, "입력 버전").click();
  await expect(page.getByText("clean.orders · 브랜치 출력")).toBeVisible();
  await button(page, "clean.orders · 변경 · 미검토").click();
  await expect(button(page, "파일 승인")).toHaveCount(0);
  await button(page, "품질 검사").click();
  await expect(page.getByText("PASS", { exact: true })).toBeVisible();
  await button(page, "행 비교").click();
  await expect(page.getByText("차이 3행")).toBeVisible();
  await expect(page.getByRole("table", { name: "행 변경 내역" })).toContainText(
    "HIGH",
  );
  await page
    .getByLabel("비교 대상")
    .selectOption({ label: "입력 · raw.erp_orders" });
  await expect(page.getByText("두 버전의 행이 모두 같습니다.")).toBeVisible();
  await button(page, "변경 후 데이터").click();
  const table = page.getByRole("table", { name: "브랜치 빌드 결과" });
  await expect(table).toContainText("HIGH");
  const amount = button(page, "amount 컬럼 필터 및 정렬");
  await amount.click();
  await page.getByLabel("필터 조건").selectOption("gte");
  await page.getByLabel("필터 값").fill("1000");
  await page.getByText("필터 적용", { exact: true }).click();
  await expect(table.locator("tbody tr")).toHaveCount(1);
  await amount.click();
  await page.getByText("값 분포 및 통계").click();
  await expect(page.getByRole("region", { name: "amount 통계" })).toContainText(
    "1200",
  );
  await button(page, "분기 기준 데이터").click();
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await expect(table).not.toContainText("order_value_band");
  await page.reload();
  await expect(button(page, "clean_orders.sql")).toBeVisible();
  const reviewer = await context.newPage();
  await reviewer.route("**/api/**", (route) =>
    route.continue({
      headers: {
        ...route.request().headers(),
        "x-user-id": "review-operator",
        "x-roles": "ops_manager,finance",
      },
    }),
  );
  await reviewer.goto(page.url());
  await expect(button(reviewer, "빌드 설정")).toBeDisabled();
  await button(reviewer, "파일 승인").click();
  const dialog = reviewer.getByRole("dialog");
  await dialog.getByRole("button", { name: "파일 승인", exact: true }).click();
  await expect(
    button(reviewer, "clean.orders · 변경 · 내가 승인"),
  ).toBeVisible();
  await button(reviewer, "파일 수정 요청").click();
  await dialog.getByLabel("의견").fill("Verify boundary");
  await dialog.getByRole("button", { name: "수정 요청 보내기" }).click();
  await expect(dialog).toHaveCount(0);
  await reviewer.reload();
  await expect(
    button(reviewer, "clean.orders · 변경 · 내가 수정 요청"),
  ).toBeVisible();
  await page.getByTitle("빌드 새로고침").click();
  await expect(button(page, "clean.orders · 변경 · 미검토")).toBeVisible();
  expect(await source()).toEqual(original);
});

test("failed full builds retain evidence without serving partial results and can be retried", async ({
  page,
}) => {
  const { original, source } = await proposal(page, 100);
  const first = await build(page);
  await expect(page.getByRole("alert")).toContainText("row_count_min");
  await expect(button(page, "변경 후 데이터")).toBeDisabled();
  const second = await build(page);
  expect(second.status).toBe("failed");
  expect(second.resourceId).not.toBe(first.resourceId);
  await expect(page.getByRole("button", { name: /· 실패 / })).toHaveCount(2);
  expect(await source()).toEqual(original);
});
test("file conflicts need explicit choices and sync preserves the original review", async ({
  page,
}) => {
  const post = async (path: string, data: object) => {
    const response = await page.request.post(api + path, {
      headers: { ...headers, "Idempotency-Key": randomUUID() },
      data,
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const name = "sync_" + randomUUID().replaceAll("-", "");
  const source = {
    apiName: name,
    inputs: { orders: "clean.orders" },
    outputDatasetRef: "reports." + name,
    sql: "select order_id from {{ input('clean.orders') }}",
  };
  await post("transforms/sql", source);
  const start = await post("code/branches", { name });
  const branch = "code/branches/" + start.branchId;
  const local = source.sql + " limit 2";
  const remote = source.sql + " limit 1";
  const edit = await post(branch + "/commits", {
    ...source,
    sql: local,
    message: "Local limit",
    expectedCommit: start.commitId,
  });
  const pull = await post(branch + "/pull-requests", {
    title: name,
    expectedCommit: edit.commitId,
  });
  await post("transforms/sql", { ...source, sql: remote });
  await page.goto(
    "/code?view=review&branchId=" +
      start.branchId +
      "&pullId=" +
      pull.resourceId,
  );
  await expect(page.getByText("main 충돌", { exact: true })).toBeVisible();
  await button(page, name + " 동기화").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("충돌 1건")).toBeVisible();
  await expect(dialog).toContainText(local);
  await expect(dialog).toContainText(remote);
  await dialog.getByLabel("새 브랜치 이름").fill(name + "_updated");
  const submit = button(page, "동기화한 브랜치 만들기");
  await expect(submit).toBeDisabled();
  await dialog.getByLabel(/내 변경 사용/).check();
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "SQL 편집기" })).toHaveValue(
    local,
  );
  const newId = new URL(page.url()).searchParams.get("branchId");
  expect(newId).toBeTruthy();
  expect(newId).not.toBe(start.branchId);
  const previous = await page.request.get(
    api + "code/pull-requests/" + pull.resourceId,
    { headers },
  );
  expect((await previous.json()).pullRequest.commitId).toBe(edit.commitId);
  const file = await page.request.get(api + "transforms/" + name + "/source", {
    headers,
  });
  expect((await file.json()).sql).toBe(remote);
});
