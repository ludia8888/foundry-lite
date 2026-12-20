import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pipelineGraph } from "../../apps/foundry/src/features/code/pipeline-graph";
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

type ReviewFile = Parameters<typeof pipelineGraph>[0][number];

test("before and after graphs preserve every directed connection and keep all cards separate", () => {
  function node(
    datasetRef: string,
    inputs: string[],
    baseDatasetRef: string | null = datasetRef,
    baseInputs = inputs,
  ): ReviewFile {
    return {
      apiName: "file_" + datasetRef,
      datasetRef,
      inputs,
      baseDatasetRef,
      baseInputs,
      isDirect: true,
      isStale: false,
      mode: "snapshot",
      revision: "review",
      checks: [],
    };
  }
  function inspect(files: ReviewFile[], vertical: boolean) {
    const graph = pipelineGraph(files, vertical);
    const endpoints = new Set(graph.vertices.map((v) => v.ref));
    const relations = (base: boolean) =>
      new Set(
        files.flatMap((n) =>
          (base ? n.baseInputs : n.inputs).map((source) =>
            JSON.stringify([source, base ? n.baseDatasetRef : n.datasetRef]),
          ),
        ),
      );
    const before = relations(true),
      after = relations(false);
    const remaining = new Set([...before, ...after]);
    for (const { source, target, change } of graph.links) {
      const key = JSON.stringify([source, target]);
      assert(remaining.delete(key));
      assert(endpoints.has(source) && endpoints.has(target));
      assert.equal(
        change,
        before.has(key) ? (after.has(key) ? "same" : "removed") : "added",
      );
    }
    assert.equal(remaining.size, 0);
    const { vertices } = graph;
    assert.equal(vertices.length, endpoints.size);
    for (const [i, a] of vertices.entries()) {
      for (const b of vertices.slice(i + 1)) {
        assert(
          Math.abs(a.position.x - b.position.x) >= 206 ||
            Math.abs(a.position.y - b.position.y) >= 56,
        );
      }
    }
    return vertices;
  }
  for (let length = 1; length <= 30; length++) {
    for (const vertical of [true, false]) {
      const chain = Array.from({ length }, (_, i) =>
        node("out" + i, [i ? "out" + (i - 1) : "input"]),
      );
      const axis = vertical ? "y" : "x";
      const ordered = inspect(chain, vertical).map((v) => v.position[axis]);
      for (let i = 1; i < ordered.length; i++)
        assert(ordered[i] > ordered[i - 1]);
      inspect(
        chain.map((f, i) =>
          i % 3 === 0 ? node(f.datasetRef, ["sales", "orders"], null, []) : f,
        ),
        vertical,
      );
      inspect(
        chain.map((f, i) =>
          node(f.datasetRef, f.inputs, "previous" + i, ["old" + (i % 3)]),
        ),
        vertical,
      );
      inspect(
        chain.map((f) => node(f.datasetRef, ["common"], f.datasetRef, ["old"])),
        vertical,
      );
      // The two acyclic snapshots can form a cycle when drawn together.
      inspect(
        chain.map((f, i) =>
          node(
            f.datasetRef,
            f.inputs,
            f.datasetRef,
            i === length - 1 ? ["input"] : ["out" + (i + 1)],
          ),
        ),
        vertical,
      );
    }
  }
});

async function expectGraphAxis(page: Page, axis: "vertical" | "horizontal") {
  const graph = page.getByRole("region", { name: "데이터 흐름" });
  await expect
    .poll(async () => {
      const pane = await graph.locator(".react-flow").boundingBox();
      if (!pane) return false;
      const nodes = await Promise.all(
        [
          "raw.erp_orders · 유지",
          "clean.orders · 변경 · 미검토",
          "reports.review_totals · 추가 · 미검토",
        ].map((name) => button(page, name).boundingBox()),
      );
      if (
        nodes.some(
          (n) =>
            !n ||
            n.width < 1 ||
            n.x < pane.x - 1 ||
            n.y < pane.y - 1 ||
            n.x + n.width > pane.x + pane.width + 1 ||
            n.y + n.height > pane.y + pane.height + 1,
        )
      )
        return false;
      const [input, changed, output] = nodes;
      if (!input || !changed || !output) return false;
      return axis === "vertical"
        ? input.y + input.height < changed.y &&
            changed.y + changed.height < output.y
        : input.x + input.width < changed.x &&
            changed.x + changed.width < output.x;
    })
    .toBe(true);
}

test("review graph fits narrow screens and finds only columns from the pinned build", async ({
  page,
}) => {
  const { path } = await proposal(page);
  await button(page, "Pipeline review").click();
  const find = button(page, "그래프에서 찾기");
  const filter = page.getByRole("searchbox", {
    name: "데이터셋, 파일 또는 열",
  });
  await find.click();
  await filter.fill("order_value_band");
  await expect(page.getByText("일치하는 데이터셋이 없습니다.")).toBeVisible();
  await page.keyboard.press("Escape");
  const receipt = await build(page);
  const result = await page.request.get(
    api + path + "/builds/" + receipt.resourceId,
    { headers },
  );
  expect(result.ok()).toBeTruthy();
  const input = (await result.json()).inputs["raw.erp_orders"];
  await expect(button(page, "clean_orders.sql")).toBeVisible();
  const schema = page.getByRole("region", { name: "코드와 함께 보는 열 변경" });
  await expect(schema).toContainText("order_value_band");
  await button(page, "열 변경 1개").click();
  await expect(page.getByRole("table", { name: "열 변경 내역" })).toContainText(
    "order_value_band",
  );
  await button(page, "코드").click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectGraphAxis(page, "vertical");
  const tab = button(page, "코드");
  await expect
    .poll(async () => {
      const box = await tab.boundingBox();
      return Boolean(box && box.x >= 48 && box.x + box.width <= 390);
    })
    .toBe(true);
  const zoomed = button(page, "clean.orders · 변경 · 미검토");
  const initialWidth = (await zoomed.boundingBox())!.width;
  await button(page, "그래프 확대").click();
  await expect
    .poll(async () => (await zoomed.boundingBox())!.width)
    .toBeGreaterThan(initialWidth);
  await button(page, "그래프 축소").click();
  await expectGraphAxis(page, "vertical");
  await button(page, "raw.erp_orders · 유지").click();
  const summary = page.getByRole("region", { name: "고정 입력 정보" });
  await expect(summary).toContainText("amount");
  await expect(summary).not.toContainText("order_value_band");
  await expect(
    summary.getByRole("link", { name: "이 버전 열기" }),
  ).toHaveAttribute(
    "href",
    "/datasets?" +
      new URLSearchParams({ ref: "raw.erp_orders", version: input.versionId }),
  );
  await expect(button(page, "clean_orders.sql")).toHaveCount(0);
  await find.click();
  await filter.fill("ORDER_VALUE_BAND");
  const dialog = page.getByRole("dialog", { name: "그래프에서 찾기" });
  await expect(dialog.getByRole("button")).toHaveCount(2);
  await expect(dialog).not.toContainText("raw.erp_orders");
  await dialog.getByRole("button", { name: /reports\.review_totals/ }).click();
  await expect(summary).toHaveCount(0);
  await expect(button(page, "review_totals.sql")).toBeVisible();
  await find.click();
  await filter.fill("clean_orders.sql");
  await filter.press("Enter");
  await expect(button(page, "clean_orders.sql")).toBeVisible();
  await button(page, "전체 흐름 맞추기").click();
  await expectGraphAxis(page, "vertical");
  await button(page, "범례 표시").click();
  await expect(page.getByLabel("그래프 범례")).toHaveCount(0);
  await page.setViewportSize({ width: 1500, height: 950 });
  await expectGraphAxis(page, "horizontal");
  await button(page, "그래프 배치").click();
  await button(page, "위에서 아래").click();
  await expectGraphAxis(page, "vertical");
  await button(page, "범례 표시").click();
  await expect(page.getByLabel("그래프 범례")).toBeVisible();
  await expect(button(page, "clean.orders · 변경 · 미검토")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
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

test("review identifies repeated customers with two keys and opens exact input snapshots from the graph", async ({
  page,
}) => {
  const { path } = await proposal(page);
  const receipt = await build(page);
  const result = await page.request.get(
    api + path + "/builds/" + receipt.resourceId,
    { headers },
  );
  const pin = (await result.json()).inputs["raw.erp_orders"].versionId;
  await button(page, "Pipeline review").click();
  await button(page, "clean.orders · 변경 · 미검토").click();
  await button(page, "행 비교").click();
  await page.getByLabel("기준 열", { exact: true }).selectOption("customer_id");
  await expect(page.getByRole("alert")).toContainText("같은 기준값");
  await expect(page.getByRole("table", { name: "행 변경 내역" })).toHaveCount(
    0,
  );
  await button(page, "기준 열 추가").click();
  await expect(page.getByLabel("기준 열 2", { exact: true })).toHaveValue(
    "order_id",
  );
  const table = page.getByRole("table", { name: "행 변경 내역" });
  await expect(table).toContainText("customer_id + order_id");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await page.getByLabel("변경된 열").selectOption("order_value_band");
  await expect(table).toContainText("HIGH");
  await page.getByLabel("변경 유형").selectOption("added");
  await expect(table.locator("tbody tr")).toHaveCount(0);
  await page.getByLabel("변경 유형").selectOption("modified");
  await expect(table.locator("tbody tr")).toHaveCount(3);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      table.evaluate(
        (el) => el.getBoundingClientRect().right <= window.innerWidth,
      ),
    )
    .toBe(true);
  await expect(table.getByText("이전", { exact: true }).first()).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 720 });
  await button(page, "customer_id 기준에서 제거").click();
  await expect(page.getByLabel("기준 열", { exact: true })).toHaveValue(
    "order_id",
  );
  await button(page, "raw.erp_orders · 유지").click();
  await button(page, "입력 행 비교").click();
  const input = page.getByRole("region", { name: "고정 입력 행 비교" });
  await expect(input).toContainText("두 버전의 행이 모두 같습니다.");
  const request = page.waitForRequest(
    (r) => new URL(r.url()).searchParams.get("inputVersion") === pin,
  );
  await input.getByLabel("비교할 입력 버전").selectOption(pin);
  await request;
  await expect(
    input.getByRole("link", { name: /선택한 입력 열기/ }),
  ).toHaveAttribute(
    "href",
    "/datasets?" + new URLSearchParams({ ref: "raw.erp_orders", version: pin }),
  );
  const openSql = input.getByRole("link", {
    name: "비교 입력 SQL Studio에서 열기",
  });
  const pinnedSql =
    "/sql-studio?" +
    new URLSearchParams({ ref: "raw.erp_orders", version: pin });
  await expect(
    input.getByRole("link", { name: "빌드 입력 SQL Studio에서 열기" }),
  ).toHaveAttribute("href", pinnedSql);
  await expect(openSql).toHaveAttribute("href", pinnedSql);
  await expect(
    input.getByRole("link", { name: /선택한 입력 열기/ }),
  ).toContainText(pin.slice(-8));
  const opened = page.waitForEvent("popup");
  await openSql.click();
  const sql = await opened;
  try {
    const editor = sql.getByRole("textbox", { name: "SQL 쿼리 편집기" });
    await expect(editor).toHaveValue("SELECT *\nFROM raw.erp_orders;");
    const run = sql.waitForResponse((r) => r.url().endsWith("/api/sql/query"));
    await button(sql, "실행").click();
    const answer = await run;
    expect(answer.request().postDataJSON().versions).toEqual({
      "raw.erp_orders": pin,
    });
    expect((await answer.json()).inputs[0].versionId).toBe(pin);
    await expect(
      sql.getByRole("region", { name: "SQL 실행 결과" }),
    ).toContainText("O-1001");
  } finally {
    await sql.close();
  }
  await expect(input.getByLabel("비교할 입력 버전")).toHaveValue(pin);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() => input.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    .toBe(true);
  await button(page, "행 비교 새로고침").click();
  await expect(input).toContainText("두 버전의 행이 모두 같습니다.");
  await button(page, "입력 행 비교").click();
  await expect(input).toHaveCount(0);
});
