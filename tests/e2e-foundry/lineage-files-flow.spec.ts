import { expect, test, type Page } from "@playwright/test";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const node = (page: Page, name: string) =>
  page.getByTestId("lineage-graph").getByRole("group", { name, exact: true });
const mode = (page: Page) =>
  page.getByRole("combobox", { name: "노드 색상 기준" });
async function openMenu(page: Page, action: string) {
  await button(page, "그래프 저장 및 열기").click();
  await button(page, action).click();
}

async function createGraph(page: Page, branch = "main") {
  const suffix = crypto.randomUUID().slice(0, 8);
  const title = "정산 흐름 " + suffix,
    project = "주문 관리 " + suffix,
    folder = "운영 " + suffix;
  await page.goto("/lineage?ref=clean.orders&branch=" + branch);
  await button(page, "raw.erp_orders 상위 1개 펼치기").click();
  await expect(node(page, "upload:raw.erp_orders")).toBeVisible();
  await mode(page).selectOption("branch");
  await openMenu(page, "프로젝트에 다른 이름으로 저장…");
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("저장할 이름").fill(title);
  await button(page, "새 프로젝트").click();
  await dialog.getByLabel("새 프로젝트 이름").fill(project);
  await button(page, "만들기").click();
  await expect(
    dialog.getByRole("navigation", { name: "파일 경로" }),
  ).toContainText(project);
  await button(page, "새 폴더").click();
  await dialog.getByLabel("새 폴더 이름").fill(folder);
  await button(page, "만들기").click();
  await expect(
    dialog.getByRole("navigation", { name: "파일 경로" }),
  ).toContainText(folder);
  await button(page, "이전 위치").click();
  await expect(
    dialog.getByRole("navigation", { name: "파일 경로" }),
  ).not.toContainText(folder);
  await button(page, "다음 위치").click();
  await expect(
    dialog.getByRole("navigation", { name: "파일 경로" }),
  ).toContainText(folder);
  await button(page, "여기에 저장").click();
  await expect(page.getByRole("heading", { name: title })).toBeVisible();
  const url = page.url();
  const rid = new URL(url).searchParams.get("graphRid");
  expect(rid).toMatch(/^ri\.foundry-lite\.data-lineage\./);
  return { rid: rid!, url, title, project, folder };
}

test("graph file persists across a fresh browser, Compass, clipboard and a branch change", async ({
  page,
  browser,
}) => {
  const { url, rid, title } = await createGraph(page, "finance");
  await expect(node(page, "upload:raw.erp_orders")).toBeVisible();
  const recipient = await browser.newContext();
  try {
    const second = await recipient.newPage();
    await second.goto(url);
    await expect(second.getByRole("heading", { name: title })).toBeVisible();
    await expect(node(second, "upload:raw.erp_orders")).toBeVisible();
    await expect(mode(second)).toHaveValue("branch");
    await expect(button(second, "브랜치 설정")).toContainText("finance");
    await expect(second.getByText("읽기 전용", { exact: true })).toHaveCount(0);
  } finally {
    await recipient.close();
  }
  await page.goto("/projects");
  await page.getByPlaceholder(/모든 프로젝트/).fill(title);
  await page.getByRole("row").filter({ hasText: title }).dblclick();
  await expect(page).toHaveURL(url);
  await page.goto("/lineage");
  await openMenu(page, "프로젝트 그래프 열기…");
  await page.getByLabel("저장 위치 및 파일 검색").fill(title);
  await page.getByRole("button", { name: new RegExp(title) }).click();
  await button(page, "열기").click();
  await expect(page.getByText("저장된 브랜치로 전환할까요?")).toBeVisible();
  await button(page, "취소").click();
  await button(page, "클립보드").click();
  await page.getByLabel("그래프 또는 데이터셋 식별자").fill(rid);
  await button(page, "붙여넣은 항목 열기").click();
  await button(page, "전환하고 열기").click();
  await expect(page).toHaveURL(url);
  await expect(node(page, "upload:raw.erp_orders")).toBeVisible();
});

test("optimistic replacement rejects stale clients, preserves current work and supports saving a copy", async ({
  page,
  context,
}) => {
  const { url, title } = await createGraph(page);
  const other = await context.newPage();
  await other.goto(url);
  await expect(mode(other)).toHaveValue("branch");
  await mode(page).selectOption("size");
  await openMenu(page, "프로젝트 파일 저장");
  await expect(
    page.getByText("그래프 변경 사항을 저장했습니다."),
  ).toBeVisible();
  await page.reload();
  await expect(mode(page)).toHaveValue("size");
  await mode(other).selectOption("build");
  await openMenu(other, "프로젝트 파일 저장");
  await expect(other.getByRole("alert")).toContainText("다른 사람이");
  await button(other, "다른 이름으로 저장").click();
  await expect(other.getByLabel("저장할 이름")).toHaveValue(title + " 사본");
  await button(other, "여기에 저장").click();
  await expect(
    other.getByRole("heading", { name: title + " 사본" }),
  ).toBeVisible();
  expect(other.url()).not.toBe(url);
  await expect(mode(other)).toHaveValue("build");
  await page.reload();
  await expect(mode(page)).toHaveValue("size");
  await other.close();
});

test("clipboard accepts known datasets only and does not follow outside URLs or fake graph RIDs", async ({
  page,
}) => {
  await page.goto("/lineage?ref=clean.orders");
  await openMenu(page, "프로젝트 그래프 열기…");
  await button(page, "클립보드").click();
  const input = page.getByLabel("그래프 또는 데이터셋 식별자");
  for (const value of [
    "https://example.invalid/lineage?graphRid=fake",
    "clean.orders,missing.source",
    "ri.unknown.fake",
  ]) {
    await input.fill(value);
    await button(page, "붙여넣은 항목 열기").click();
    await expect(page.getByRole("alert")).toContainText("현재 열 수 있는");
  }
  await input.fill("clean.orders, clean.customers\nclean.orders");
  await button(page, "붙여넣은 항목 열기").click();
  await button(page, "데이터셋 열기").click();
  await expect(node(page, "clean.orders")).toBeVisible();
  await expect(node(page, "clean.customers")).toBeVisible();
  await expect(node(page, "raw.erp_orders")).toHaveCount(0);
  await page.goto("/lineage?graphRid=private_missing");
  await expect(
    page.getByRole("heading", { name: "이 그래프를 열 수 없습니다" }),
  ).toBeVisible();
  await expect(page.getByTestId("lineage-graph")).toHaveCount(0);
});
