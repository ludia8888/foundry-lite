import { expect, test, type Page, type Locator } from "@playwright/test";
import {
  addInput,
  button,
  newBranch,
  nodes,
  routeFor,
  save,
} from "./pipeline-edit-helpers";

const filterName = "행 필터 (Filter)";
const splitName = "조건으로 분기 (Split)";

async function splitMenu(page: Page, label: string, action: string) {
  const trigger = button(page, label + " 다음 단계 추가").first();
  await trigger.hover();
  await trigger.click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
  return page.getByRole("dialog");
}
async function amount(dialog: Locator, value: string) {
  await dialog
    .getByLabel("1번 조건 열", { exact: true })
    .selectOption("amount");
  await dialog.getByLabel("1번 조건 비교", { exact: true }).selectOption("ge");
  await dialog.getByLabel("1번 조건 값", { exact: true }).fill(value);
}
async function preview(dialog: Locator) {
  await dialog.getByRole("button", { name: "적용 전 미리보기" }).click();
  await dialog
    .getByRole("button", { name: "현재 draft 미리보기 실행" })
    .click();
  const table = dialog.getByRole("region", { name: "데이터 표본" });
  await expect(table).toBeVisible();
  return table;
}
test("a multi-condition filter is one draft edit and preserves typed operands after reopening", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  await nodes(page).first().click();
  await button(page, "행 필터 노드 추가").click();
  const dialog = page.getByRole("dialog", { name: filterName, exact: true });
  await dialog.getByLabel("단계 이름").fill("고액 또는 검토");
  await amount(dialog, "1e999");
  await expect(button(page, "단계 적용")).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("숫자");
  await amount(dialog, "1000");
  await button(page, "조건 추가").click();
  await dialog.getByLabel("조건 결합 방식").selectOption("any");
  await dialog
    .getByLabel("2번 조건 열", { exact: true })
    .selectOption("source_status");
  await dialog.getByLabel("2번 조건 비교").selectOption("eq");
  await dialog.getByLabel("2번 조건 값", { exact: true }).fill("REVIEW");
  await dialog.getByLabel("2번 조건 빈 값도 비교").uncheck();
  const table = await preview(dialog);
  await expect(table).toContainText("표본 2 / 2행");
  await expect(table).toContainText("O-1001");
  await expect(table).toContainText("O-1002");
  await expect(table).not.toContainText("O-1003");
  await button(page, "단계 적용").click();
  await expect(nodes(page)).toHaveCount(2);
  await button(page, "실행 취소").click();
  await expect(nodes(page)).toHaveCount(1);
  await button(page, "다시 실행").click();
  const { graph } = await (await save(page, id)).json();
  expect(graph.nodes).toContainEqual(
    expect.objectContaining({
      descriptorId: "transform.filter",
      config: expect.objectContaining({
        match: "any",
        conditions: [
          {
            column: "amount",
            operator: "ge",
            valueType: "number",
            value: 1000,
          },
          {
            column: "source_status",
            operator: "eq",
            valueType: "string",
            value: "REVIEW",
            nullSafe: false,
          },
        ],
      }),
    }),
  );
  await page.reload();
  await splitMenu(page, "고액 또는 검토", "필터 조건 편집");
  await expect(dialog.getByLabel("1번 조건 값", { exact: true })).toHaveValue(
    "1000",
  );
  await expect(dialog.getByLabel("2번 조건 빈 값도 비교")).not.toBeChecked();
  await dialog.getByLabel("2번 조건 삭제").click();
  await dialog.getByLabel("1번 조건 비교").selectOption("not_null");
  await expect(dialog.getByLabel("1번 조건 값", { exact: true })).toHaveCount(
    0,
  );
  await button(page, "취소").click();
  await expect(button(page, "저장")).toBeDisabled();
});

test("split previews both sides of one run and keeps routed output edges when the threshold changes", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  const dialog = await splitMenu(page, "erp_orders", splitName);
  await dialog.getByLabel("단계 이름").fill("금액 분기");
  await amount(dialog, "1000");
  const table = await preview(dialog);
  await expect(table).toContainText("표본 1 / 1행");
  await expect(table).toContainText("O-1001");
  await expect(dialog.getByRole("button", { name: "거짓 2행" })).toBeVisible();
  await dialog.getByLabel("분기 결과").selectOption("false");
  await expect(table).toContainText("표본 2 / 2행");
  await expect(table).toContainText("O-1002");
  await expect(table).toContainText("O-1003");
  await expect(table).not.toContainText("O-1001");
  await button(page, "단계 적용").click();
  const split = nodes(page).filter({ hasText: "금액 분기" });
  await expect(split.locator(".react-flow__handle-right")).toHaveCount(2);
  for (const [port, name, order] of [
    ["false", "일반 주문", "O-1002"],
    ["true", "고액 주문", "O-1001"],
  ]) {
    const step = await splitMenu(page, "금액 분기", "새 출력 데이터셋");
    await step.getByLabel("금액 분기 입력 갈래").selectOption(port);
    await step.getByLabel("단계 이름").fill(name);
    const result = await preview(step);
    await expect(result).toContainText(order);
    await expect(result).not.toContainText(
      port === "false" ? "O-1001" : "O-1002",
    );
    await button(page, "단계 적용").click();
  }
  const { graph } = await (await save(page, id)).json();
  expect(graph.nodes).toHaveLength(4);
  const paths = graph.edges
    .map((edge: { sourcePortId: string }) => edge.sourcePortId)
    .sort();
  expect(paths).toEqual(["dataset", "false", "true"]);
  await page.reload();
  await expect(nodes(page)).toHaveCount(4);
  const change = await splitMenu(page, "금액 분기", "분기 조건 편집");
  await amount(change, "800");
  await preview(change);
  await expect(change.getByRole("button", { name: "참 2행" })).toBeVisible();
  const newThreshold = change.getByLabel("1번 조건 값", { exact: true });
  await newThreshold.fill("5000");
  await expect(change.getByRole("region", { name: "데이터 표본" })).toHaveCount(0);
  await expect(change.getByRole("button", { name: "참 2행" })).toHaveCount(0);
  await newThreshold.fill("800");
  await button(page, "현재 draft 미리보기 실행").click();
  await expect(change.getByRole("button", { name: "참 2행" })).toBeVisible();
  await expect(change.getByRole("button", { name: "거짓 1행" })).toBeVisible();
  await button(page, "단계 적용").click();
  const updated = await (await save(page, id)).json();
  expect(updated.graph.edges).toEqual(graph.edges);
  await page.reload();
  await expect(nodes(page).filter({ hasText: "amount ≥ 800" })).toBeVisible();
});
