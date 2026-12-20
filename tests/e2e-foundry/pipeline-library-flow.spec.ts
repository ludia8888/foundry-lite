import { test, expect, type Page } from "@playwright/test";
import {
  newBranch,
  button,
  routeFor,
  save,
  nodes,
  addInput,
} from "./pipeline-edit-helpers";

async function library(page: Page) {
  await button(page, "재사용").click();
  await page.getByRole("menuitem", { name: "학습된 모델" }).click();
  return page.getByRole("dialog", { name: /학습된 모델/ });
}

test("the model library searches real versions, saves imports, protects in-use mappings and supports removal", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  const dialog = await library(page);
  await button(page, "모델 가져오기").click();
  const search = dialog.getByLabel("모델 검색");
  await search.fill("unknown-model");
  await expect(dialog).toContainText("검색 조건에 맞는 모델이 없습니다");
  await search.fill("transaction-risk");
  await expect(dialog).toContainText("2026.07.1");
  await dialog.getByText("입출력 열 및 실행 설정").click();
  await expect(dialog.getByText(/8192 MiB/)).toBeVisible();
  await button(page, "초안에 가져오기").click();
  await button(page, "목록에서 제거").click();
  await expect(dialog).toContainText("아직 가져온 모델이 없습니다");
  await button(page, "모델 가져오기").click();
  await button(page, "초안에 가져오기").click();
  await button(page, "닫기").click();
  const branch = await (await save(page, id)).json();
  expect(branch.graph.metadata.reusables.trainedModels).toEqual([
    "demo.transaction-risk",
  ]);
  await page.reload();
  await library(page);
  await button(page, "모델 단계 추가").click();
  const board = page.getByRole("region", {
    name: "Transaction risk scorer configuration board",
  });
  await expect(board.getByText("master → 2026.07.1")).toBeVisible();
  await board.getByRole("button", { name: "그래프로 돌아가기" }).click();
  await library(page);
  await expect(button(page, "사용 중 1개")).toBeDisabled();
  await button(page, "닫기").click();
  const graph = (await (await save(page, id)).json()).graph;
  expect(graph.nodes[0].config.modelRef).toBe("demo.transaction-risk");
  expect(graph.nodes[0].config.modelBranch).toBe("master");
});

test("selection opens the inspector on release without moving the card under a held pointer", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  await save(page, id);
  await page.reload();
  const node = nodes(page).filter({ hasText: "erp_orders" });
  await expect(node).toBeInViewport();
  await node.hover();
  await page.mouse.down();
  await expect(node.locator("[data-selected]")).toHaveAttribute(
    "data-selected",
    "false",
  );
  await page.mouse.up();
  await expect(node.locator("[data-selected]")).toHaveAttribute(
    "data-selected",
    "true",
  );
  await expect(page.getByTitle("제거할 노드를 먼저 선택하세요")).toHaveCount(0);
});
