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
  await expect(button(page, "단계 적용")).toBeDisabled();
  await button(page, "취소").click();
  await addInput(page, "raw.erp_orders");
  dialog = await choose(page, "erp_orders", step);
  await dialog.getByLabel("두 번째 입력").selectOption({ index: 2 });
  const sample = await preview(page, 6);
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
