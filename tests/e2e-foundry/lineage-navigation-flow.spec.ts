import { expect, test, type Page } from "@playwright/test";

const url = "/lineage?ref=clean.orders";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const graphNode = (page: Page, name: string) =>
  page.getByTestId("lineage-graph").getByRole("group", { name, exact: true });
async function expandOrders(page: Page) {
  await button(page, "raw.erp_orders 상위 1개 펼치기").click();
  await expect(graphNode(page, "upload:raw.erp_orders")).toBeVisible();
  // Other isolated integration scenarios may have built additional consumers of the same input.
  const downstream = page.getByRole("button", {
    name: /^raw\.erp_orders 하위 [1-9]\d*개 펼치기$/,
  });
  await expect(downstream).toBeVisible();
  const count = Number(
    (await downstream.getAttribute("aria-label"))?.match(/(\d+)개/)?.[1],
  );
  const nodes = page.getByTestId("lineage-graph").locator(".react-flow__node");
  const before = await nodes.count();
  expect(count).toBeGreaterThan(0);
  await downstream.click();
  await expect(nodes).toHaveCount(before + count);
  await expect(downstream).toHaveCount(0);
  await expect(graphNode(page, "clean.order_finance")).toBeVisible();
}
test("Lineage looks up one graph and proves each column from the version used", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith("/api/")) calls.push(u.pathname);
  });
  await page.goto(url + "&tab=logic");
  await button(page, "risk_score 계산식").click();
  await expect(
    page.getByText(/CASE WHEN CAST\("raw.erp_orders".amount AS DOUBLE\)/),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "사용한 버전" })).toHaveAttribute(
    "href",
    /^\/datasets\?ref=raw.erp_orders&version=dsv_/,
  );
  expect(
    calls.filter((c) => /\/datasets\/.+\/(versions|preview|inspect)$/.test(c)),
  ).toEqual([]);
  expect(calls.filter((c) => c.endsWith("/operations/lineage"))).toEqual([]);
  expect(
    calls.filter((c) => c.endsWith("/lineage/graph")).length,
  ).toBeLessThanOrEqual(2);
  expect(calls.some((c) => c.endsWith("/lineage/graph"))).toBe(true);
  await button(page, "일정").click();
  await expect(page.getByText("빌드 일정", { exact: true })).toBeVisible();
  await expect(
    page.getByText("clean_orders", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText("입력이 최신 상태입니다").first()).toBeVisible();
  expect(calls.some((c) => c.endsWith("/scheduler/tick"))).toBe(false);
  await button(page, "노드 상세").click();
  await button(page, "하단 패널 접기").click();
  await expandOrders(page);
  await button(page, "전체 보기").click();
  const frame = page.getByTestId("lineage-graph");
  for (const name of [
    "clean.orders",
    "raw.erp_orders",
    "upload:raw.erp_orders",
    "clean.order_finance",
  ]) {
    await expect
      .poll(async () => {
        const bounds = await frame.boundingBox();
        const node = await graphNode(page, name).boundingBox();
        return (
          !!bounds &&
          !!node &&
          node.x >= bounds.x &&
          node.y >= bounds.y &&
          node.x + node.width <= bounds.x + bounds.width &&
          node.y + node.height <= bounds.y + bounds.height
        );
      })
      .toBe(true);
  }
});

test("Lineage expands a common input, narrows a histogram and preserves graph history", async ({
  page,
}) => {
  await page.goto(url);
  await expandOrders(page);
  await graphNode(page, "clean.orders").click();
  await graphNode(page, "clean.order_finance").click({
    modifiers: ["ControlOrMeta"],
  });
  await expect(
    page.getByText("2개 리소스 선택", { exact: true }),
  ).toBeVisible();
  await button(page, "정리").click();
  await page.getByRole("button", { name: /선택한 노드만 남기기/ }).click();
  await expect(graphNode(page, "raw.erp_orders")).toHaveCount(0);
  await button(page, "펼치기").click();
  await page.getByRole("button", { name: /공통 상위 입력/ }).click();
  await expect(graphNode(page, "raw.erp_orders")).toBeVisible();
  await expect(graphNode(page, "upload:raw.erp_orders")).toBeVisible();
  await button(page, "선택").click();
  await page.getByRole("button", { name: /화면 전체 선택/ }).click();
  await expect(
    page.getByText("4개 리소스 선택", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: /^입력 데이터\s*1$/ }).click();
  await page.getByRole("button", { name: /선택 업데이트/ }).click();
  await expect(page.getByText("업스트림 출처", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "데이터셋 찾아가기" }),
  ).toHaveValue("dataset:raw.erp_orders");
  await button(page, "제거").click();
  await expect(graphNode(page, "raw.erp_orders")).toHaveCount(0);
  await button(page, "되돌리기").click();
  await expect(graphNode(page, "raw.erp_orders")).toBeVisible();
  await button(page, "다시 실행").click();
  await expect(graphNode(page, "raw.erp_orders")).toHaveCount(0);
  await button(page, "찾기").click();
  await page
    .getByRole("textbox", { name: "리소스 찾기" })
    .fill("erp_orders amount");
  await page.getByRole("button", { name: /^raw.erp_orders.*amount/ }).click();
  await expect(graphNode(page, "raw.erp_orders")).toBeVisible();
});

test("Lineage saves the view locally, shares a filtered graph and exports inert SVG", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(url);
  await expandOrders(page);
  await page
    .getByRole("combobox", { name: "노드 색상 기준" })
    .selectOption("branch");
  await button(page, "색상").click();
  await button(page, "주황으로 강조").click();
  await button(page, "색상별 배치").click();
  const node = graphNode(page, "raw.erp_orders");
  const point = await node.boundingBox();
  expect(point).not.toBeNull();
  const x = point!.x + point!.width / 2,
    y = point!.y + point!.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 40, y + 35, { steps: 12 });
  await page.mouse.up();
  await expect
    .poll(async () => Math.round((await node.boundingBox())!.x - point!.x))
    .toBeGreaterThan(25);
  await button(page, "그래프 저장 및 열기").click();
  await page.getByRole("textbox", { name: "그래프 이름" }).fill("주문 경로");
  await button(page, "저장").click();
  await expect(
    page.getByText("이 브라우저에 그래프를 저장했습니다."),
  ).toBeVisible();
  await page.reload();
  await expect(graphNode(page, "clean.orders")).toBeVisible();
  await expect(graphNode(page, "clean.order_finance")).toHaveCount(0);
  await button(page, "그래프 저장 및 열기").click();
  await page.getByRole("button", { name: /주문 경로.*main/ }).click();
  await expect(graphNode(page, "clean.order_finance")).toBeVisible();
  await expect(
    page.getByRole("combobox", { name: "노드 색상 기준" }),
  ).toHaveValue("branch");
  await button(page, "그래프 링크 복사").click();
  await expect(page.getByText("그래프 링크를 복사했습니다.")).toBeVisible();
  const copy = new URL(
    await page.evaluate(() => navigator.clipboard.readText()),
  );
  const saved = JSON.parse(
    decodeURIComponent(copy.hash.slice("#graph=".length)),
  );
  expect(saved.colors["dataset:raw.erp_orders"]).toEqual("#faad63");
  expect(saved.positions["dataset:raw.erp_orders"].x).toBeGreaterThan(0);
  saved.ids.push("dataset:unknown.does_not_exist");
  saved.selected.push("dataset:unknown.does_not_exist");
  saved.colors["dataset:clean.orders"] = "url(https://invalid.example/img)";
  saved.positions["dataset:clean.orders"] = { x: 1e25, y: 2 };
  copy.hash = "graph=" + encodeURIComponent(JSON.stringify(saved));
  await page.goto(copy.href);
  await expect(graphNode(page, "clean.order_finance")).toBeVisible();
  await expect(graphNode(page, "unknown.does_not_exist")).toHaveCount(0);
  await button(page, "그래프 저장 및 열기").click();
  const download = page.waitForEvent("download");
  await button(page, "SVG로 내보내기").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("data-lineage.svg");
  const stream = await file.createReadStream();
  let svg = "";
  for await (const part of stream) svg += part.toString();
  expect(svg).toContain("clean.order_finance");
  expect(svg).toContain("#faad63");
  expect(svg).not.toContain("invalid.example");
  expect(svg).not.toContain("unknown.does_not_exist");
  expect(svg).not.toContain("<script");
});
