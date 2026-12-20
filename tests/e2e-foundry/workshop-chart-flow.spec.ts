import { expect, test, type Page } from "@playwright/test";
import {
  createPage,
  DEFAULT_MODULE_HEADER,
} from "../../apps/foundry/src/features/workshop/lib/app-model";
import {
  btn,
  check,
  moduleUrl,
  orderScreen,
  orders,
  row,
  show,
  widget,
} from "./workshop-orders";

async function reference(page: Page) {
  const all = await orders(page);
  const amount = (customer?: string) =>
    all
      .filter((row) => !customer || row.properties.customerId === customer)
      .reduce((sum, row) => sum + Number(row.properties.amount), 0);
  return {
    total: amount().toLocaleString("en-US"),
    count: String(all.length),
    customer: amount("C-100").toLocaleString("en-US"),
    percentage: ((1200 / amount("C-100")) * 100).toLocaleString("en-US", {
      maximumFractionDigits: 2,
    }),
  };
}

function chartScreen() {
  const s = orderScreen();
  const { definition, table } = s;
  definition.header.module = { ...DEFAULT_MODULE_HEADER };
  definition.header.slots.left.widgets = [
    s.widget("search", "searchBar", { title: "고객 검색" }),
  ];
  const page = definition.page;
  page.name = "고객별 주문";
  page.intent = "overview";
  const chart = s.widget("amounts", "barChart", {
    title: "고객별 주문 금액",
    metric: "sum",
    metricProperty: "amount",
    chartType: "horizontalBar",
    groupByProperty: "customerId",
    seriesProperty: "orderId",
    chartOptions: {
      segmentMode: "stacked",
      showLabels: true,
      filterWidgetIds: ["inbox", "total"],
    },
  });
  const total = s.widget("total", "metricCard", {
    title: "선택 금액",
    metric: "sum",
    metricProperty: "amount",
  });
  const count = s.widget("all", "metricCard", {
    title: "전체 주문 수",
    metric: "count",
  });
  page.sections = [
    s.section("", 6, [chart, count]),
    s.section("", 6, [total, table]),
  ];
  const other = createPage("전체 목록", false);
  other.intent = "records";
  other.sections = [
    s.section("", 12, [
      s.widget("second", "objectList", {
        propertyApiNames: table.config.propertyApiNames,
      }),
    ]),
  ];
  definition.pages = [page, other];
  return { ...s, chart };
}

const chart = (p: Page) => widget(p, "amounts");
const bar = (p: Page, name: string) => btn(chart(p), name);
const total = (p: Page) => widget(p, "total");
const first = "C-100 · O-1001 · 1,200";
const second = "C-101 · O-1002 · 800";
const third = "C-100 · O-1003 · 300";

test("a chart filters only connected widgets by exact pairs, preserves its domain and drops hidden checks", async ({
  page,
}) => {
  const expected = await reference(page);
  const screen = chartScreen();
  await show(page, screen);
  await expect(total(page)).toContainText(expected.total);
  await check(page, 1002).check();
  await bar(page, first).click();
  await expect(bar(page, first)).toHaveAttribute("aria-pressed", "true");
  await expect(total(page)).toContainText("1,200");
  await expect(row(page, 1002)).toHaveCount(0);
  await expect(row(page, 1003)).toHaveCount(0);
  await expect(widget(page, "all")).toContainText(expected.count);
  await bar(page, third).press("Space");
  await expect(total(page)).toContainText("1,500");
  await expect(row(page, 1003)).toBeVisible();
  await bar(page, first).press("Enter");
  await expect(total(page)).toContainText("300");
  await expect(row(page, 1001)).toHaveCount(0);
  await bar(page, second).click();
  await expect(check(page, 1002)).not.toBeChecked();
  await expect(total(page)).toContainText("1,100");
  await expect(row(page, 1001)).toHaveCount(0);
  await btn(chart(page), "선택 해제").click();
  await expect(total(page)).toContainText(expected.total);
  await expect(bar(page, first)).toHaveAttribute("aria-pressed", "false");
});

test("independent chart constraints intersect and can be reset even if the selected cell is outside the search", async ({
  page,
}) => {
  const expected = await reference(page);
  const screen = chartScreen();
  const secondChart = screen.widget("customers", "barChart", {
    ...screen.chart.config,
    seriesProperty: null,
    chartType: "bar",
    title: "고객 주문 합계",
  });
  screen.definition.page.sections[0].widgets.push(secondChart);
  await show(page, screen);
  const customers = widget(page, "customers");
  await btn(customers, "C-100 · " + expected.customer).click();
  await bar(page, second).click();
  await expect(
    widget(page, "inbox").locator("tbody tr").filter({ hasText: "O-" }),
  ).toHaveCount(0);
  await expect(total(page).getByText("0", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "고객 검색" }).fill("C-100");
  await expect(chart(page)).toContainText("현재 범위 밖 1개");
  await btn(chart(page), "선택 해제").click();
  await expect(total(page)).toContainText(expected.customer);
  await page.getByRole("textbox", { name: "고객 검색" }).clear();
  await expect(row(page, 1002)).toHaveCount(0);
  await btn(page, "전체 목록").click();
  await expect(widget(page, "second")).toBeVisible();
  await btn(page, "고객별 주문").click();
  await expect(row(page, 1002)).toBeVisible();
  await expect(btn(customers, "선택 해제")).toBeDisabled();
});

test("the editor publishes segment and label options plus explicit targets, never the transient selection", async ({
  page,
}) => {
  const expected = await reference(page);
  const s = chartScreen();
  delete s.chart.config.chartOptions;
  const url = await moduleUrl(page, s);
  await page.goto(url);
  const open = btn(page, "비교 차트 설정 열기");
  await open.click();
  const panel = page.getByRole("region", { name: "차트 표시 및 선택" });
  await btn(panel, "비율").click();
  await panel.getByLabel("범례 위치").selectOption("right");
  await panel.getByLabel("값 표시").uncheck();
  await panel.getByLabel("주문 목록").check();
  await panel.getByLabel("선택 금액").check();
  await btn(page, "변경사항 게시").click();
  await expect(page.getByText("게시 버전 2", { exact: true })).toBeVisible();
  await page.reload();
  await open.click();
  await expect(btn(panel, "비율")).toHaveAttribute("aria-pressed", "true");
  await expect(panel.getByLabel("값 표시")).not.toBeChecked();
  await expect(panel.getByLabel("전체 주문 수")).not.toBeChecked();
  await page.goto(url + "?view=published");
  await expect(chart(page).getByRole("list", { name: "범례" })).toHaveAttribute(
    "data-position",
    "right",
  );
  const mark = bar(page, first + " (" + expected.percentage + "%)");
  await mark.click();
  await expect(mark.locator("text")).toHaveCount(0);
  await expect(total(page)).toContainText("1,200");
  await expect(row(page, 1003)).toHaveCount(0);
  await page.reload();
  await expect(mark).toHaveAttribute("aria-pressed", "false");
  await expect(total(page)).toContainText(expected.total);
});

test("adjacent bars, sparse combinations and a small viewport keep the correct interactive marks", async ({
  page,
}) => {
  const expected = await reference(page);
  const s = chartScreen();
  s.chart.config.chartOptions!.segmentMode = "grouped";
  await page.setViewportSize({ width: 390, height: 844 });
  await show(page, s);
  const a = bar(page, first).locator("rect").first();
  const b = bar(page, third).locator("rect").first();
  await expect(a).toBeVisible();
  await expect(chart(page).locator('svg [role="button"]')).toHaveCount(
    Number(expected.count),
  );
  const svg = chart(page)
    .locator("svg")
    .filter({ has: page.locator("[aria-pressed]") });
  await expect
    .poll(() =>
      svg.evaluate(
        (el) =>
          el.getBoundingClientRect().width /
          (el as SVGSVGElement).viewBox.baseVal.width,
      ),
    )
    .toBeGreaterThan(0.88);
  const boxA = (await a.boundingBox())!,
    boxB = (await b.boundingBox())!;
  expect(Math.abs(boxA.x - boxB.x)).toBeLessThan(1);
  expect(Math.abs(boxA.y - boxB.y)).toBeGreaterThanOrEqual(boxA.height - 1);
  await bar(page, third).click();
  await expect(widget(page, "inbox")).toContainText("O-1003");
  await expect(widget(page, "inbox")).not.toContainText("O-1001");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
});
