import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";

const api =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api/pipelines/branches";
const author = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const nodes = (page: Page) => page.locator(".react-flow__node");
const routeFor = (id: string) => "/pipelines?branchId=" + id;
const endpoint = (id: string) => "**/api/pipelines/branches/" + id + "/graph";

async function newBranch(page: Page) {
  const name = "save_" + randomUUID().replaceAll("-", "");
  const response = await page.request.post(api, {
    headers: { ...author, "Idempotency-Key": randomUUID() },
    data: { name, pipelineId: name },
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return (await response.json()) as { id: string; name: string };
}

async function addInput(page: Page, name: string) {
  await button(page, "데이터셋 추가").click();
  await button(page, name + " 선택").click();
  await button(page, "선택한 입력 추가 (1)").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function save(page: Page, id: string) {
  const response = page.waitForResponse(endpoint(id));
  await button(page, "저장").click();
  const result = await response;
  expect(result.ok(), await result.text()).toBeTruthy();
  return result;
}

test("a lost graph response can be retried with the same key and a later edit gets a new key", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  let firstFingerprint = "";
  let firstKey = "";
  await page.route(
    endpoint(id),
    async (route) => {
      const accepted = await route.fetch();
      expect(accepted.ok()).toBeTruthy();
      firstFingerprint = (await accepted.json()).graphFingerprint;
      firstKey = route.request().headers()["idempotency-key"];
      await route.fulfill({
        status: 503,
        json: {
          detail: {
            message: "Graph response interrupted",
            code: "SERVICE_UNAVAILABLE",
          },
        },
      });
    },
    { times: 1 },
  );
  await button(page, "저장").click();
  await expect(page.getByText("Graph response interrupted")).toBeVisible();
  const retry = await save(page, id);
  expect(firstKey).toBeTruthy();
  expect(retry.request().headers()["idempotency-key"]).toBe(firstKey);
  expect((await retry.json()).graphFingerprint).toBe(firstFingerprint);
  await expect(button(page, "저장")).toBeDisabled();
  await addInput(page, "clean.orders");
  const next = await save(page, id);
  expect(next.request().headers()["idempotency-key"]).not.toBe(firstKey);
  await page.reload();
  await expect(nodes(page)).toHaveCount(2);
});

test("a late graph save preserves edits made while the response was in flight", async ({
  page,
}) => {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "raw.erp_orders");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let recorded!: () => void;
  const received = new Promise<void>((resolve) => {
    recorded = resolve;
  });
  await page.route(
    endpoint(id),
    async (route) => {
      const response = await route.fetch();
      recorded();
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await button(page, "저장").click();
  await received;
  await addInput(page, "clean.orders");
  await expect(nodes(page)).toHaveCount(2);
  const refreshed = page.waitForResponse("**/api/pipelines/branches/" + id);
  release();
  await (await refreshed).finished();
  await expect(nodes(page)).toHaveCount(2);
  await expect(button(page, "저장")).toBeEnabled();
  const latest = await save(page, id);
  expect((await latest.json()).graph.nodes).toHaveLength(2);
  await page.reload();
  await expect(nodes(page)).toHaveCount(2);
});

test("a parked draft survives branch switching and another editor cannot be overwritten", async ({
  page,
}) => {
  const first = await newBranch(page);
  const second = await newBranch(page);
  await page.goto(routeFor(first.id));
  await addInput(page, "raw.erp_orders");
  await page.getByLabel("파이프라인 브랜치").click();
  await page.getByRole("option", { name: second.name, exact: true }).click();
  await expect(page.getByText("빈 그래프입니다")).toBeVisible();
  await expect(nodes(page)).toHaveCount(0);
  await page.getByLabel("파이프라인 브랜치").click();
  await page.getByRole("option", { name: first.name, exact: true }).click();
  await expect(nodes(page)).toHaveCount(1);
  await expect(button(page, "저장")).toBeEnabled();
  const other = await page.context().newPage();
  await other.goto(routeFor(first.id));
  await addInput(other, "clean.orders");
  const accepted = await save(other, first.id);
  const saved = await accepted.json();
  await other.close();
  const rejected = page.waitForResponse(endpoint(first.id));
  await button(page, "저장").click();
  expect((await rejected).status()).toBe(409);
  await expect(page.getByText(/서버에 다른 변경이 있습니다/)).toBeVisible();
  await expect(nodes(page).filter({ hasText: "erp_orders" })).toHaveCount(1);
  await expect(button(page, "저장")).toBeDisabled();
  const server = await page.request.get(api + "/" + first.id, {
    headers: author,
  });
  expect((await server.json()).graphFingerprint).toBe(saved.graphFingerprint);
  page.once("dialog", (dialog) => dialog.dismiss());
  await button(page, "초안 버리고 최신 버전 열기").click();
  await expect(nodes(page).filter({ hasText: "erp_orders" })).toHaveCount(1);
  page.once("dialog", (dialog) => dialog.accept());
  await button(page, "초안 버리고 최신 버전 열기").click();
  await expect(nodes(page).filter({ hasText: "erp_orders" })).toHaveCount(0);
  await expect(nodes(page)).toHaveCount(1);
});
