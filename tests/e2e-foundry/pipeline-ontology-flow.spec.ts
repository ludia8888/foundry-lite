import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import {
  addInput,
  author,
  button,
  newBranch,
  routeFor,
} from "./pipeline-edit-helpers";

const ontology =
  (process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000") +
  "/api/ontology";
const name = () => "Orders" + randomUUID().replaceAll("-", "");
const panel = (page: Page) =>
  page.getByRole("region", { name: "파이프라인 출력", exact: true });

async function openOutputs(page: Page) {
  const { id } = await newBranch(page);
  await page.goto(routeFor(id));
  await addInput(page, "clean.orders");
  await button(page, "파이프라인 출력 열기").click();
  await panel(page).getByRole("tab", { name: "객체 타입" }).click();
  await expect(
    panel(page).getByRole("link", { name: /Order/ }).first(),
  ).toHaveAttribute("href", /objectType=Order/);
}

async function edit(page: Page, objectName: string) {
  const pane = panel(page);
  await button(page, "객체 타입 추가").click();
  await expect(pane.getByLabel("연결할 데이터셋")).toHaveValue("clean.orders");
  await pane.getByLabel("새 온톨로지 브랜치 이름").fill("map-" + objectName);
  const creation = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/ontology/branches") &&
      r.request().method() === "POST",
  );
  await button(page, "온톨로지 브랜치 만들기").click();
  const branch = await (await creation).json();
  await pane.getByLabel("객체 이름", { exact: true }).fill(objectName);
  await pane.getByLabel("기본 키", { exact: true }).selectOption("order_id");
  await pane.getByLabel("제목", { exact: true }).selectOption("order_id");
  await expect(
    pane.getByLabel("order_id 연결", { exact: true }),
  ).toBeDisabled();
  await button(page, "매핑 검증").click();
  await expect(pane).toContainText("검증 통과");
  return branch as { id: string; contentFingerprint: string };
}

test("map a graph dataset to a draft object, validate the exact properties and review the saved branch in Ontology Manager", async ({
  page,
}) => {
  const objectName = name();
  await openOutputs(page);
  const pane = panel(page);
  await pane.getByRole("tab", { name: "링크 타입" }).click();
  await expect(pane.getByRole("link").first()).toHaveAttribute(
    "href",
    /linkType=/,
  );
  await pane.getByRole("tab", { name: "객체 타입" }).click();
  const branch = await edit(page, objectName);
  const save = pane.getByRole("button", { name: "브랜치에 저장" });
  await expect(save).toBeEnabled();
  await pane.getByLabel("amount 속성 이름").fill("orderValue");
  await expect(save).toBeDisabled();
  await button(page, "매핑 검증").click();
  await expect(save).toBeEnabled();
  const update = page.waitForResponse((r) =>
    r.url().endsWith("/branches/" + branch.id + "/update"),
  );
  await save.click();
  const response = await update;
  expect(response.ok()).toBeTruthy();
  const request = response.request().postDataJSON();
  expect(request.expectedFingerprint).toBe(branch.contentFingerprint);
  const again = await page.request.post(
    ontology + "/branches/" + branch.id + "/update",
    { headers: author, data: request },
  );
  expect((await again.json()).contentFingerprint).toBe(
    (await response.json()).contentFingerprint,
  );
  const diff = await page.request.get(
    ontology + "/branches/" + branch.id + "/diff",
    { headers: author },
  );
  expect((await diff.json()).resources).toContainEqual(
    expect.objectContaining({ apiName: objectName, branchChange: "added" }),
  );
  const active = await page.request.get(ontology + "/catalog", {
    headers: author,
  });
  expect(
    (await active.json()).objectTypes.map(
      (o: { apiName: string }) => o.apiName,
    ),
  ).not.toContain(objectName);
  const opened = page.waitForEvent("popup");
  await pane.getByRole("link", { name: /변경 내용 열기/ }).click();
  const manager = await opened;
  await expect(manager.getByTestId("ontology-branch-topbar")).toContainText(
    "map-" + objectName,
  );
  await expect(
    manager.getByText(objectName, { exact: true }).first(),
  ).toBeVisible();
  const detail = await page.request.get(ontology + "/branches/" + branch.id, {
    headers: author,
  });
  const data = JSON.parse((await detail.json()).yamlText);
  const mapped = data.objectTypes.find(
    (item: { apiName: string }) => item.apiName === objectName,
  );
  expect(mapped.backing.dataset).toBe("clean.orders");
  expect(mapped.properties).toContainEqual(
    expect.objectContaining({ apiName: "orderValue", column: "amount" }),
  );
});

test("a second editor cannot overwrite an intervening ontology change and can revalidate the same mapping", async ({
  page,
}) => {
  const objectName = name();
  await openOutputs(page);
  const branch = await edit(page, objectName);
  const url = ontology + "/branches/" + branch.id;
  const state = await (await page.request.get(url, { headers: author })).json();
  const next = JSON.parse(state.yamlText);
  next.objectTypes[0].displayName = "Prior editor";
  const other = await page.request.post(url + "/update", {
    headers: { ...author, "X-User-ID": "second-editor" },
    data: {
      expectedFingerprint: state.contentFingerprint,
      yamlText: JSON.stringify(next),
    },
  });
  expect(other.ok()).toBeTruthy();
  const save = panel(page).getByRole("button", { name: "브랜치에 저장" });
  await save.click();
  await expect(panel(page)).toContainText("다른 변경이 먼저 저장됐습니다");
  await expect(save).toBeDisabled();
  await button(page, "브랜치 다시 읽기").click();
  await expect(panel(page).getByText(/다른 변경이 먼저/)).toHaveCount(0);
  await expect(
    panel(page).getByLabel("객체 이름", { exact: true }),
  ).toHaveValue(objectName);
  await expect(save).toBeDisabled();
  await button(page, "매핑 검증").click();
  await save.click();
  await expect(panel(page)).toContainText("초안 저장됨");
  const restored = JSON.parse(
    (await (await page.request.get(url, { headers: author })).json()).yamlText,
  );
  expect(restored.objectTypes[0].displayName).toBe("Prior editor");
  expect(restored.objectTypes).toContainEqual(
    expect.objectContaining({ apiName: objectName }),
  );
});

test("viewer cannot save a reviewed object, and the author can retry the unchanged draft", async ({
  page,
}) => {
  await openOutputs(page);
  const branch = await edit(page, name());
  const update = "**/api/ontology/branches/" + branch.id + "/update";
  await page.route(
    update,
    (route) =>
      route.continue({
        headers: {
          ...route.request().headers(),
          "x-roles": "viewer",
          "x-user-id": "view-only",
        },
      }),
    { times: 1 },
  );
  const denied = page.waitForResponse(update);
  await button(page, "브랜치에 저장").click();
  expect((await denied).status()).toBe(403);
  await expect(panel(page)).toContainText("저장하지 못했습니다");
  const state = await page.request.get(ontology + "/branches/" + branch.id, {
    headers: author,
  });
  expect((await state.json()).contentFingerprint).toBe(
    branch.contentFingerprint,
  );
  await button(page, "브랜치에 저장").click();
  await expect(panel(page)).toContainText("초안 저장됨");
});

test("reopen the saved branch, stop duplicate API names and keep the validation controls reachable", async ({
  page,
}) => {
  const objectName = name();
  await openOutputs(page);
  const branch = await edit(page, objectName);
  await button(page, "브랜치에 저장").click();
  const pane = panel(page);
  await expect(pane).toContainText("초안 저장됨");
  await button(page, "파이프라인 출력 접기").click();
  await button(page, "파이프라인 출력 열기").click();
  await pane.getByRole("tab", { name: "객체 타입" }).click();
  await button(page, "객체 타입 추가").click();
  await pane
    .getByLabel("온톨로지 브랜치", { exact: true })
    .selectOption(branch.id);
  await expect(pane.getByRole("link", { name: objectName })).toHaveAttribute(
    "href",
    new RegExp("branchId=" + branch.id),
  );
  await pane.getByLabel("객체 이름", { exact: true }).fill(objectName);
  await expect(pane).toContainText("이미 있는 객체 타입");
  await expect(button(page, "매핑 검증")).toBeDisabled();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      pane.evaluate(
        (el) =>
          el.getBoundingClientRect().right <= window.innerWidth &&
          el.getBoundingClientRect().left >= 0,
      ),
    )
    .toBe(true);
  await expect(button(page, "브랜치에 저장")).toBeInViewport();
});
