import { expect, test, type Page } from "@playwright/test";

async function openCustomers(page: Page) {
  await page.goto("/objects?objectType=Customer");
  await expect(
    page.getByRole("button", {
      name: "객체 열기: Customer Blue River Retail C-101",
    }),
  ).toBeVisible();
}

test("Chart selections compare full groups, filter both sets, and restore the comparison link", async ({
  page,
}) => {
  await openCustomers(page);
  await page.getByRole("button", { name: "EU", exact: true }).click();
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "비교하기" }).click();
  await page.getByRole("button", { name: "전체 Customer와 비교" }).click();
  const left = page.getByRole("button", { name: /기준 · region = EU/ });
  const right = page.getByRole("button", { name: /비교 · 전체 Customer/ });
  await expect(left).toHaveText(/1개/);
  await expect(right).toHaveText(/2개/);
  const region = page.getByRole("region", { name: "Customer region 차트" });
  await expect(
    region.getByRole("button", { name: /region NA .* 비교 1/ }),
  ).toBeVisible();
  await expect(
    region.getByRole("button", { name: /region NA .* 기준/ }),
  ).toHaveCount(0);
  await right.click();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Acme Supply/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "공유", exact: true }).click();
  const url = await page.getByLabel("탐색 링크", { exact: true }).inputValue();
  expect(new URL(url).hash).toMatch(/^#explore=/);
  await page.goto(url);
  await expect(right).toHaveAttribute("aria-pressed", "true");
  await expect(left).toHaveText(/1개/);
  await region.getByRole("button", { name: "NA", exact: true }).click();
  await expect(left).toHaveText(/0개/);
  await expect(right).toHaveText(/1개/);
  await page.getByRole("button", { name: "필터 되돌리기" }).click();
  await expect(right).toHaveText(/2개/);
  await page.getByRole("button", { name: "비교 종료" }).click();
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Acme Supply/ }),
  ).toHaveCount(0);
});

test("Keyword search and real links scope both the linked chart and the next tab, even for zero matches", async ({
  page,
}) => {
  await openCustomers(page);
  const search = page.getByRole("textbox", { name: "객체 검색" });
  await search.fill("blue river");
  await search.press("Enter");
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  const orders = page.getByRole("region", { name: "Order status 차트" });
  await expect(orders.getByText("1개 그룹", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /O Order many_to_one/ }).click();
  await expect(
    page.getByRole("button", { name: /객체 열기: Order .*O-1002/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Order .*O-1001/ }),
  ).toHaveCount(0);
  await page.getByTitle("OrderCustomer 링크로 순회한 탐색").click();
  await expect(page.getByText('"blue river"', { exact: true })).toBeVisible();
  await search.fill("none-such-customer");
  await search.press("Enter");
  await expect(page.getByText("0개 결과", { exact: true })).toBeVisible();
  await expect(
    orders.getByText("선택한 조건에 맞는 객체가 없습니다."),
  ).toBeVisible();
  await page.getByRole("button", { name: /O Order many_to_one/ }).click();
  await expect(
    page.getByText("Order 탐색", { exact: true }).last(),
  ).toBeVisible();
  await expect(page.getByText("0개 결과", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Order/ }),
  ).toHaveCount(0);
});

test("Static lists reopen and compare with a new condition, independent of the original page", async ({
  page,
}) => {
  await openCustomers(page);
  await page.getByRole("button", { name: "EU", exact: true }).click();
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Acme Supply/ }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "목록", exact: true }).click();
  await page
    .getByRole("button", { name: "기존 목록 관리", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  const name = `고객 그룹 ${Date.now()}`;
  await dialog.getByPlaceholder("ObjectSet 이름").fill(name);
  await dialog.getByText(/정적 · 현재 페이지/).click();
  await dialog.getByRole("button", { name: "저장", exact: true }).click();
  const row = dialog.getByText(name, { exact: true }).locator("../..");
  await row.getByRole("button", { name: "목록 열기" }).click();
  await expect(page.getByTitle("저장한 목록 해제")).toHaveText(name);
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "비교하기" }).click();
  await page.getByRole("button", { name: "새 조건으로 비교" }).click();
  await page.getByLabel("비교 속성").selectOption("region");
  await page.getByLabel("비교 조건 값").fill("NA");
  await page.getByRole("button", { name: "비교 시작" }).click();
  await page.getByRole("button", { name: /비교 · region = NA/ }).click();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Acme Supply/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "비교 대상 변경" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp(name) })
    .click();
  await expect(
    page.getByRole("button", { name: new RegExp("비교 · " + name) }),
  ).toHaveText(/1개/);
});

test("Layout changes keep filters and malformed comparison links never open an unfiltered list", async ({
  page,
}) => {
  await openCustomers(page);
  await page.getByRole("button", { name: "EU", exact: true }).click();
  await page.getByRole("button", { name: "차트 추가" }).click();
  await page.getByRole("button", { name: "segment", exact: true }).click();
  const chart = page.getByRole("region", { name: "Customer segment 차트" });
  await expect(
    chart.getByRole("button", { name: "segment midmarket 기준 1" }),
  ).toBeVisible();
  await chart.getByRole("button", { name: "차트 위로" }).click();
  await chart.getByRole("button", { name: "차트 삭제" }).click();
  await expect(chart).toHaveCount(0);
  await expect(page.getByText("1개 결과", { exact: true })).toBeVisible();
  await page.goto("/objects?objectType=Customer#explore=bad");
  await expect(page.getByText(/공유 조건을 확인할 수 없습니다/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer/ }),
  ).toHaveCount(0);
});
