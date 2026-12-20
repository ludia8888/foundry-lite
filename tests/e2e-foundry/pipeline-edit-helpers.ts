import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";

export const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api/pipelines/branches";
export const author = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};
export const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
export const nodes = (page: Page) => page.locator(".react-flow__node");
export const routeFor = (id: string) => "/pipelines?branchId=" + id;
export const endpoint = (id: string) =>
  "**/api/pipelines/branches/" + id + "/graph";

export async function newBranch(page: Page) {
  const name = "save_" + randomUUID().replaceAll("-", "");
  const response = await page.request.post(api, {
    headers: { ...author, "Idempotency-Key": randomUUID() },
    data: { name, pipelineId: name },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as { id: string; name: string };
}

export async function addInput(page: Page, name: string) {
  await button(page, "데이터셋 추가").click();
  await button(page, name + " 선택").click();
  await button(page, "선택한 입력 추가 (1)").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

export async function save(page: Page, id: string) {
  const response = page.waitForResponse(endpoint(id));
  await button(page, "저장").click();
  const result = await response;
  expect(result.ok(), await result.text()).toBeTruthy();
  return result;
}
