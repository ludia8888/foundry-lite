import { expect, test, type Page, type Locator } from "@playwright/test";

const results = "/objects?objectType=Order&view=results";
const path = "**/api/objects/Order/query";
const btn = (p: Page | Locator, name: string) =>
  p.getByRole("button", { name, exact: true });
const check = (p: Page, id: string) =>
  p.getByRole("checkbox", { name: id + " 선택", exact: true });
const preview = (p: Page) =>
  p.getByRole("complementary", { name: "선택 미리보기" });
const group = (p: Page, label: string) =>
  preview(p).getByRole("group", { name: label, exact: true });
const value = (p: Page, name: string) => group(p, name + " 속성");
const right = (p: Page) => group(p, "오른쪽 객체");
const left = (p: Page) => group(p, "왼쪽 객체");

async function compare(page: Page) {
  await btn(preview(page), "미리보기 방식").click();
  await page.getByRole("menuitem", { name: "객체 비교" }).click();
  await expect(right(page)).toBeVisible();
}

test("non-title cells select in order, swap sides, focus on different properties and collapse independently", async ({
  page,
}) => {
  await page.goto(results);
  const first = page.getByRole("row").filter({ has: check(page, "O-1003") });
  await first.getByRole("cell", { name: "C-100", exact: true }).click();
  await expect(check(page, "O-1003")).toBeChecked();
  await expect(first).toHaveAttribute("aria-selected", "true");
  await expect(value(page, "amount")).toContainText("300");
  await check(page, "O-1001").check();
  await compare(page);
  await expect(btn(left(page), "O-1003")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(btn(right(page), "O-1001")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(value(page, "amount")).toContainText(/300.*1,200/);
  await expect(value(page, "customerId")).toContainText("C-100");
  await preview(page)
    .getByRole("checkbox", { name: /다른 값만 보기/ })
    .check();
  await expect(value(page, "customerId")).toHaveCount(0);
  await expect(value(page, "amount")).toContainText("다름");
  await btn(right(page), "O-1003").click();
  await expect(value(page, "amount")).toContainText(/1,200.*300/);
  await check(page, "O-1002").check();
  await btn(right(page), "O-1002").click();
  await expect(value(page, "customerId")).toContainText(/C-100.*C-101/);
  await check(page, "O-1001").uncheck();
  await expect(value(page, "amount")).toContainText(/300.*800/);
  await btn(page, "미리보기 접기").click();
  await expect(preview(page)).toHaveCount(0);
  await expect(btn(page, "선택 해제")).toContainText("2개 선택");
  await btn(page, "선택 미리보기 펼치기").click();
  await expect(right(page)).toBeVisible();
  await expect(
    preview(page).getByRole("checkbox", { name: /다른 값만 보기/ }),
  ).toBeChecked();
  await check(page, "O-1003").uncheck();
  await expect(group(page, "미리볼 객체")).toContainText("O-1002");
  await btn(page, "선택 해제").click();
  await expect(preview(page)).toHaveCount(0);
});

test("titles open an independent detail tab and restore the original checked set and cursor", async ({
  page,
}) => {
  await page.route(path, (r) =>
    r.continue({
      postData: JSON.stringify({ ...r.request().postDataJSON(), limit: 1 }),
    }),
  );
  await page.goto(results);
  await check(page, "O-1001").check();
  await btn(page, "다음 페이지").click();
  await check(page, "O-1002").check();
  await compare(page);
  await expect(value(page, "amount")).toContainText(/1,200.*800/);
  await btn(page, "O-1002 상세 탭 열기").click();
  await expect(page).toHaveURL(/view=object$/);
  await expect(btn(page, "탐색 탭 닫기")).toHaveCount(2);
  await expect(page.getByText("Order › O-1002", { exact: true })).toBeVisible();
  await btn(page, "목록으로").click();
  await expect(btn(page, "탐색 탭 닫기")).toHaveCount(1);
  await expect(check(page, "O-1002")).toBeChecked();
  await expect(check(page, "O-1001")).toHaveCount(0);
  await expect(btn(preview(page), "O-1001")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await btn(page, "이전 페이지").click();
  await expect(check(page, "O-1001")).toBeChecked();
  await btn(preview(page), "O-1002").click();
  await btn(preview(page), "O-1002 새 탭에서 열기").click();
  await expect(page.getByText("Order › O-1002", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(check(page, "O-1001")).toBeChecked();
  await expect(btn(page, "선택 해제")).toContainText("2개 선택");
});

test("masked properties are excluded from comparison and each individual action targets only its card", async ({
  page,
}) => {
  await page.route("**/api/**", (r) =>
    r.continue({
      headers: {
        ...r.request().headers(),
        "x-roles": "ops_manager",
        "x-user-id": "preview-without-finance",
      },
    }),
  );
  await page.goto(results);
  await check(page, "O-1001").check();
  await check(page, "O-1002").check();
  await compare(page);
  await expect(value(page, "margin")).toContainText(/열람 제한.*열람 제한/);
  await expect(value(page, "margin")).not.toContainText("다름");
  await expect(value(page, "margin")).not.toContainText("230");
  await btn(right(page), "O-1002 작업").click();
  await expect(
    page.getByRole("menuitem", { name: /Adjust margin/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("menuitem", { name: /목록으로 저장/ }),
  ).toHaveCount(0);
  await page.getByRole("menuitem", { name: /주문 점검 메모/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Order / O-1002");
  await expect(dialog).not.toContainText("O-1001");
  await dialog
    .getByRole("textbox", { name: "note", exact: true })
    .fill("선택한 한 건만 검토");
  await btn(dialog, "사전 검증").click();
  await expect(dialog).toContainText("검증 통과");
  await btn(dialog, "닫기").click();
  await expect(btn(page, "선택 해제")).toContainText("2개 선택");
});

test("an out-of-date or incomplete response cannot reveal a prior selection and can be retried", async ({
  page,
}) => {
  let slow = false,
    missing = false;
  let unblock!: () => void;
  const delayed = new Promise<void>((resolve) => {
    unblock = resolve;
  });
  await page.route(path, async (route) => {
    const filter = route.request().postDataJSON().filter;
    if (filter?.op !== "in") return route.continue();
    const response = await route.fetch();
    expect(response.ok()).toBeTruthy();
    if (filter.value.length === 1 && filter.value[0] === "O-1001") {
      slow = true;
      await delayed;
    }
    if (missing) {
      missing = false;
      const body = await response.json();
      return route.fulfill({
        response,
        json: { ...body, items: body.items.slice(1) },
      });
    }
    return route.fulfill({ response });
  });
  await page.goto(results);
  await check(page, "O-1001").check();
  await expect.poll(() => slow).toBe(true);
  await check(page, "O-1002").check();
  await check(page, "O-1001").uncheck();
  await expect(value(page, "amount")).toContainText("800");
  const oldReply = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/objects/Order/query") &&
      r.request().postDataJSON()?.filter?.value?.length === 1 &&
      r.request().postDataJSON().filter.value[0] === "O-1001",
  );
  unblock();
  await oldReply;
  await expect(preview(page)).not.toContainText("O-1001");
  missing = true;
  await check(page, "O-1003").check();
  await expect(preview(page).getByRole("alert")).toContainText(
    "모두 확인할 수 없습니다",
  );
  await expect(preview(page)).not.toContainText("O-1002");
  await btn(preview(page), "선택 다시 확인").click();
  await expect(btn(preview(page), "O-1002")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(btn(preview(page), "O-1003")).toBeVisible();
  await btn(page, "선택 항목 새로고침").click();
  await expect(value(page, "amount")).toContainText("800");
});

test("a large selection limits only the cards to the first twenty checked identifiers", async ({
  page,
}) => {
  // Exercise the browser cap without inserting test rows into shared API state.
  const ids = Array.from(
    { length: 23 },
    (_, i) => "PREVIEW-" + String(i + 1).padStart(2, "0"),
  );
  const requests: string[][] = [];
  await page.route(path, async (route) => {
    const filter = route.request().postDataJSON().filter;
    const response = await route.fetch({ postData: { limit: 1 } });
    const body = await response.json();
    const template = body.items[0];
    const selected: string[] = filter?.value ?? ids;
    if (filter) requests.push(selected);
    await route.fulfill({
      response,
      json: {
        ...body,
        nextCursor: null,
        items: selected.map((objectId) => ({
          ...template,
          objectId,
          properties: { ...template.properties, orderId: objectId },
        })),
      },
    });
  });
  await page.goto(results);
  await page.getByRole("checkbox", { name: "현재 페이지 전체 선택" }).check();
  await expect(btn(page, "선택 해제")).toContainText("23개 선택");
  await expect(preview(page)).toContainText("처음 20개");
  await expect(btn(preview(page), "PREVIEW-20")).toBeAttached();
  await expect(btn(preview(page), "PREVIEW-21")).toHaveCount(0);
  expect(requests.at(-1)).toEqual(ids.slice(0, 20));
  await check(page, ids[0]).uncheck();
  await expect(btn(preview(page), "PREVIEW-21")).toBeAttached();
  expect(requests.at(-1)).toEqual(ids.slice(1, 21));
  await check(page, ids[0]).check();
  await expect(btn(preview(page), "PREVIEW-01")).toHaveCount(0);
  await expect(btn(page, "선택 해제")).toContainText("23개 선택");
});

test("a narrow screen keeps selection and the property comparison inside the results area", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(results);
  await check(page, "O-1001").check();
  await check(page, "O-1002").check();
  await compare(page);
  await expect(value(page, "amount")).toContainText(/1,200.*800/);
  await expect(btn(left(page), "O-1001 새 탭에서 열기")).toBeInViewport();
  await expect(btn(right(page), "O-1002 작업")).toBeInViewport();
  const picker = right(page).getByRole("combobox", {
    name: "오른쪽 객체 선택",
  });
  await expect(picker).toHaveValue("O-1002");
  await picker.selectOption("O-1001");
  await expect(value(page, "amount")).toContainText(/800.*1,200/);
  await expect(left(page).getByRole("combobox")).toHaveValue("O-1002");
  await btn(preview(page), "미리보기 크게 보기").click();
  await expect(
    page.getByRole("dialog", { name: "선택한 항목 크게 보기" }),
  ).toBeVisible();
  await expect(value(page, "amount")).toBeInViewport();
  await preview(page)
    .getByRole("checkbox", { name: /다른 값만 보기/ })
    .check();
  await btn(preview(page), "원래 크기로").click();
  await expect(
    preview(page).getByRole("checkbox", { name: /다른 값만 보기/ }),
  ).toBeChecked();
  await btn(page, "탐색 도구").click();
  await expect(btn(page, "필터 다시 실행")).toBeVisible();
  await btn(page, "탐색 도구").click();
  expect(
    await preview(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  ).toBe(true);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await btn(page, "미리보기 접기").click();
  await expect(check(page, "O-1002")).toBeChecked();
});

test("related cards open the linked customer in a separate tab without dropping the orders", async ({
  page,
}) => {
  await page.goto(results);
  await check(page, "O-1001").check();
  await check(page, "O-1002").check();
  await compare(page);
  await btn(preview(page), "연결 객체").click();
  await expect(btn(preview(page), "Blue River Retail")).toBeVisible();
  await btn(preview(page), "Acme Supply").click();
  await expect(page.getByText(/Customer › C-100/).first()).toBeVisible();
  await expect(page).toHaveURL(/view=object$/);
  await expect(btn(page, "탐색 탭 닫기")).toHaveCount(2);
  await btn(page, "목록으로").click();
  await expect(check(page, "O-1001")).toBeChecked();
  await expect(check(page, "O-1002")).toBeChecked();
  await expect(page).toHaveURL(/objectType=Order/);
});
