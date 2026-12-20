import { expect, test, type Page } from "@playwright/test";
import {
  api,
  author,
  button,
  addInput,
  newBranch,
  nodes,
  routeFor,
  save,
} from "./pipeline-edit-helpers";

async function choose(page: Page, label: string, step: string) {
  const trigger = button(page, label + " 다음 단계 추가").first();
  await trigger.hover();
  await trigger.click();
  await page.getByRole("menuitem", { name: step, exact: true }).click();
  return page.getByRole("dialog", { name: step, exact: true });
}
async function preview(page: Page, count: number) {
  await button(page, "적용 전 미리보기").click();
  await button(page, "현재 draft 미리보기 실행").click();
  const sample = page.getByRole("region", { name: "데이터 표본" });
  await expect(sample).toContainText("표본 " + count + " / " + count + "행");
  return sample;
}

test("a new transform can be previewed without changing the draft, applied with its edge and undone in one step", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  await save(page, id);
  const step = "열 선택 및 이름 변경";
  let dialog = await choose(page, "erp_orders", step);
  await dialog.getByLabel("amount 새 이름").fill("order_id");
  await expect(dialog.getByRole("alert")).toContainText("같은 이름");
  await expect(button(page, "단계 적용")).toBeDisabled();
  await button(page, "취소").click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(button(page, "저장")).toBeDisabled();
  dialog = await choose(page, "erp_orders", step);
  await dialog.getByLabel("단계 이름").fill("주문 금액 정리");
  await dialog.getByLabel("변환할 열 검색").fill("order_ts");
  await button(page, "검색한 열 모두 해제").click();
  await dialog.getByLabel("변환할 열 검색").clear();
  await dialog.getByLabel("amount 새 이름").fill("order_amount");
  await dialog.getByLabel("amount 변환 유형").selectOption("DOUBLE");
  const sample = await preview(page, 3);
  await expect(sample).toContainText("order_amount");
  await expect(sample).not.toContainText("order_ts");
  await expect(sample).toContainText("O-1001");
  const original = await page.request.get(api + "/" + id, { headers: author });
  expect((await original.json()).graph.nodes).toHaveLength(1);
  await button(page, "단계 적용").click();
  await expect(nodes(page)).toHaveCount(2);
  await button(page, "실행 취소").click();
  await expect(nodes(page)).toHaveCount(1);
  await button(page, "다시 실행").click();
  await expect(nodes(page)).toHaveCount(2);
  await choose(page, "주문 금액 정리", "새 출력 데이터셋");
  await button(page, "단계 적용").click();
  const { graph } = await (await save(page, id)).json();
  expect(graph.nodes).toHaveLength(3);
  expect(graph.edges).toHaveLength(2);
  expect(
    graph.edges.map((e: { targetPortId: string }) => e.targetPortId),
  ).toEqual(["input", "input"]);
  await page.reload();
  await expect(nodes(page)).toHaveCount(3);
  await expect(nodes(page).filter({ hasText: "주문 금액 정리" })).toBeVisible();
});

test("join keeps the chosen keys, left and right ports and previewed customer data", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  await addInput(page, "raw.crm_customers");
  const orders = await nodes(page)
    .filter({ hasText: "erp_orders" })
    .boundingBox();
  const customers = await nodes(page)
    .filter({ hasText: "crm_customers" })
    .boundingBox();
  expect(orders).not.toBeNull();
  expect(customers).not.toBeNull();
  expect(Math.abs(orders!.x - customers!.x)).toBeLessThan(2);
  expect(customers!.y).toBeGreaterThan(orders!.y + orders!.height);
  const dialog = await choose(page, "erp_orders", "데이터 결합 (Join)");
  await expect(button(page, "단계 적용")).toBeDisabled();
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 1 });
  await dialog.getByLabel("왼쪽 기준 열").selectOption("customer_id");
  await dialog.getByLabel("오른쪽 기준 열").selectOption("customer_id");
  await dialog.getByLabel("결합 방식").selectOption("left");
  const sample = await preview(page, 3);
  await expect(sample).toContainText("Acme Supply");
  await expect(sample).toContainText("region_1");
  await expect(sample).toContainText("customer_id_1");
  await expect(sample).toContainText("O-1001");
  await button(page, "단계 적용").click();
  const { graph } = await (await save(page, id)).json();
  expect(graph.nodes).toContainEqual(
    expect.objectContaining({
      config: expect.objectContaining({
        leftKey: "customer_id",
        rightKey: "customer_id",
        joinType: "left",
      }),
    }),
  );
  expect(
    graph.edges.map((e: { targetPortId: string }) => e.targetPortId).sort(),
  ).toEqual(["left", "right"]);
  await page.reload();
  await expect(nodes(page)).toHaveCount(3);
  const positions = graph.layout.positions;
  const left =
    positions[
      graph.edges.find(
        (edge: { targetPortId: string }) => edge.targetPortId === "left",
      ).sourceNodeId
    ];
  const right =
    positions[
      graph.edges.find(
        (edge: { targetPortId: string }) => edge.targetPortId === "right",
      ).sourceNodeId
    ];
  const joined = positions[graph.edges[0].targetNodeId];
  expect(joined.x).toBeGreaterThan(left.x + 176);
  expect(joined.y).toBeGreaterThan(left.y);
  expect(joined.y).toBeLessThan(right.y);
});

test("union rejects mismatched schemas, and keeps both compatible inputs including repeated rows", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  await addInput(page, "raw.crm_customers");
  const step = "행 합치기 (Union)";
  let dialog = await choose(page, "erp_orders", step);
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 1 });
  await expect(dialog.getByRole("alert")).toContainText(
    "열의 이름, 순서와 유형",
  );
  const comparison = dialog.getByRole("table", { name: "행 합치기 열 비교" });
  await expect(comparison.getByRole("row", { name: /order_id/ })).toContainText(
    "누락",
  );
  await expect(
    comparison.getByRole("row", { name: /customer_name/ }),
  ).toContainText("추가");
  await dialog.getByLabel("합칠 열 검색").fill("ORDER_ID");
  await expect(comparison.getByRole("row")).toHaveCount(2);
  await dialog.getByLabel("합칠 열 검색").clear();
  await expect(button(page, "적용 전 미리보기")).toBeDisabled();
  await expect(button(page, "단계 적용")).toBeDisabled();
  await button(page, "취소").click();
  await addInput(page, "raw.erp_orders");
  dialog = await choose(page, "erp_orders", step);
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 2 });
  const crm = dialog.getByRole("checkbox", { name: /crm_customers/ });
  await crm.check();
  await expect(
    dialog.getByRole("button", { name: /3.*crm_customers/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "단계 적용")).toBeDisabled();
  await dialog.getByRole("button", { name: /2.*erp_orders/ }).click();
  await expect(dialog.getByLabel("다른 열만")).not.toBeChecked();
  await expect(comparison.getByRole("row", { name: /order_id/ })).toContainText(
    "일치",
  );
  await crm.uncheck();
  const sample = await preview(page, 6);
  const headers = sample.getByRole("columnheader");
  await expect(headers.nth(1)).toContainText("order_id");
  await expect(headers.nth(2)).toContainText("customer_id");
  await expect(headers.nth(4)).toContainText("amount");
  await expect(sample.getByText("O-1001", { exact: true })).toHaveCount(2);
  await button(page, "단계 적용").click();
  const { graph } = await (await save(page, id)).json();
  expect(
    graph.edges.map((e: { targetPortId: string }) => e.targetPortId),
  ).toEqual(["inputs", "inputs"]);
  expect(
    new Set(graph.edges.map((e: { sourceNodeId: string }) => e.sourceNodeId))
      .size,
  ).toBe(2);
});

test("a second join condition, switched inputs and selected right columns survive editing and reload", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  await addInput(page, "raw.crm_customers");
  const name = "데이터 결합 (Join)";
  const dialog = await choose(page, "erp_orders", name);
  await dialog.getByLabel("단계 이름").fill("지역별 구매자");
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 1 });
  await dialog.getByLabel("왼쪽 기준 열").selectOption("customer_id");
  await dialog.getByLabel("오른쪽 기준 열").selectOption("customer_id");
  await button(page, "좌우 바꾸기").click();
  await expect(dialog).toContainText("왼쪽 · crm_customers");
  await button(page, "좌우 바꾸기").click();
  await button(page, "결합 조건 추가").click();
  await dialog.getByLabel("왼쪽 기준 열 2").selectOption("customer_id");
  await dialog.getByLabel("오른쪽 기준 열 2").selectOption("customer_id");
  await expect(dialog.getByRole("alert")).toContainText("이미 추가한");
  await dialog.getByLabel("왼쪽 기준 열 2").selectOption("region");
  await dialog.getByLabel("오른쪽 기준 열 2").selectOption("region");
  await dialog.getByLabel("빈 값 처리 1").selectOption("safe");
  await button(page, "고급 설정").click();
  await dialog.getByLabel("오른쪽 열 이름 접두사").fill("client_");
  await dialog
    .getByRole("region", { name: "오른쪽 출력 열" })
    .getByRole("button", { name: "전체 해제" })
    .click();
  await dialog.getByLabel("오른쪽 customer_name 포함").check();
  const sample = await preview(page, 3);
  await expect(sample).toContainText("client_customer_name");
  await expect(sample).not.toContainText("risk_score");
  await button(page, "오른쪽 입력").click();
  await button(page, "현재 draft 미리보기 실행").click();
  await expect(sample).toContainText("표본 2 / 2행");
  await expect(sample).toContainText("risk_score");
  await expect(sample).not.toContainText("order_id");
  await button(page, "단계 적용").click();
  await choose(page, "지역별 구매자", "새 출력 데이터셋");
  await button(page, "단계 적용").click();
  const { graph } = await (await save(page, id)).json();
  const first = graph.nodes.find(
    (n: { descriptorId: string }) => n.descriptorId === "transform.join",
  );
  expect(first.config.nullSafe).toBe(true);
  expect(first.config.additionalKeys).toEqual([
    { leftKey: "region", rightKey: "region" },
  ]);
  expect(
    first.config.joinColumns.filter(
      (c: { side: string }) => c.side === "right",
    ),
  ).toEqual([
    { side: "right", source: "customer_name", name: "client_customer_name" },
  ]);
  await page.reload();
  await expect(nodes(page)).toHaveCount(4);
  await choose(page, "지역별 구매자", "이 결합 편집");
  await expect(dialog.getByLabel("오른쪽 열 이름 접두사")).toHaveValue(
    "client_",
  );
  await expect(dialog.getByLabel("왼쪽 기준 열 2")).toHaveValue("region");
  await expect(dialog.getByLabel("오른쪽 risk_score 포함")).not.toBeChecked();
  await expect(dialog.getByLabel("빈 값 처리 1")).toHaveValue("safe");
  await button(page, "조건 2 삭제").click();
  await dialog.getByLabel("오른쪽 열 이름 접두사").fill("buyer_");
  await button(page, "단계 적용").click();
  const edited = await (await save(page, id)).json();
  expect(edited.graph.nodes).toHaveLength(4);
  expect(edited.graph.edges).toEqual(graph.edges);
  const changed = edited.graph.nodes.find(
    (n: { id: string }) => n.id === first.id,
  );
  expect(changed.config.additionalKeys).toBeUndefined();
  expect(changed.config.joinColumns).toContainEqual({
    side: "right",
    source: "customer_name",
    name: "buyer_customer_name",
  });
});

test("union three repeated inputs in one step and remove just the third after a reload", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  for (let i = 0; i < 3; i += 1) await addInput(page, "raw.erp_orders");
  const dialog = await choose(page, "erp_orders", "행 합치기 (Union)");
  await dialog.getByLabel("단계 이름").fill("주문 세 묶음");
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 1 });
  await dialog.getByRole("checkbox", { name: /erp_orders/ }).check();
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 2 });
  await expect(
    dialog.getByRole("checkbox", { name: /erp_orders/ }),
  ).toBeChecked();
  const sample = await preview(page, 9);
  await expect(sample.getByText("O-1001", { exact: true })).toHaveCount(3);
  await button(page, "단계 적용").click();
  const result = await (await save(page, id)).json();
  expect(result.graph.edges).toHaveLength(3);
  await page.reload();
  await expect(nodes(page)).toHaveCount(4);
  await choose(page, "주문 세 묶음", "행 합치기 편집");
  await expect(
    dialog.getByRole("checkbox", { name: /erp_orders/ }),
  ).toBeChecked();
  await dialog.getByRole("checkbox", { name: /erp_orders/ }).uncheck();
  await button(page, "단계 적용").click();
  const next = await (await save(page, id)).json();
  expect(next.graph.edges).toHaveLength(2);
  expect(next.graph.nodes).toHaveLength(4);
});
