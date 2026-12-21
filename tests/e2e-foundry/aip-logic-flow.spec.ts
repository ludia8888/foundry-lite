import { expect, test, type Page } from "@playwright/test";

const root = "/workspace/logic";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const field = (p: Page, name: string) =>
  p.getByRole("textbox", { name, exact: true });
const input = (p: Page) => p.locator(".lg-deck .lg-entry").getByRole("textbox");
const revision = (p: Page) => p.locator(".lg-revision");
const answer = (p: Page) => p.locator(".lg-answer");

async function create(p: Page, template: string) {
  const label = "Logic " + Date.now() + "-" + test.info().workerIndex;
  await p.goto(root + "/");
  await p.getByRole("button", { name: new RegExp(template) }).click();
  await field(p, "File name").fill(label);
  await button(p, "Save").click();
  await expect(p.locator(".lg-name")).toHaveText(label);
  await expect(revision(p)).toHaveText("Draft · 1");
  return label;
}

async function save(p: Page, n: number) {
  await button(p, "Save").click();
  await expect(revision(p)).toHaveText("Draft · " + n);
}

async function publish(p: Page, name: string) {
  await button(p, "Publish").click();
  const modal = p.getByRole("dialog");
  await modal.getByRole("textbox", { name: "File name" }).fill(name);
  await modal.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(revision(p)).toHaveText("Published v1");
  await expect(p.locator(".lg-name")).toHaveText(name);
}

async function run(p: Page, value: string, expected: string) {
  await input(p).fill(value);
  await button(p, "Run function").click();
  await expect(answer(p)).toHaveText(expected);
}

async function fits(p: Page) {
  await expect
    .poll(() =>
      p
        .locator("body, .lg-layout, .lg-scroll:visible, .lg-toolbar")
        .evaluateAll((nodes) =>
          Math.max(...nodes.map((e) => e.scrollWidth - e.clientWidth)),
        ),
    )
    .toBeLessThanOrEqual(1);
}

test("conditional paths, saved tests, publication guard and pinned release", async ({
  page,
}) => {
  const label = await create(page, "주문 금액 분류");
  await run(page, "1000", "HIGH");
  await expect(page.locator(".lg-trace")).toHaveCount(2);
  await run(page, "999", "STANDARD");
  await run(page, "", "UNKNOWN");
  await expect(page.locator(".lg-trace")).toHaveCount(1);
  await button(page, "Publish").click();
  await expect(page.getByText(/현재 버전의 모든 시험/)).toBeVisible();
  await button(page, "Run all").click();
  await expect(page.getByText(/3 \/ 3 passed/)).toBeVisible();
  await page.reload();
  await button(page, "Unit tests").click();
  await expect(page.getByText(/3 \/ 3 passed/)).toBeVisible();
  await publish(page, label + " stable");
  await expect(button(page, "Publish")).toHaveCount(0);
  await run(page, "1420", "HIGH");
  await page.reload();
  await button(page, "Run history").click();
  await page.locator(".lg-history-row").first().click();
  await expect(input(page)).toHaveValue("1420");
  await expect(answer(page)).toHaveText("HIGH");
});

test("loop handles lists, saves new assertions and invalidates previous test evidence", async ({
  page,
}) => {
  await create(page, "할인 금액 합산");
  await run(page, "1000, 800", "1620");
  await expect(page.locator(".lg-trace")).toHaveCount(4);
  await run(page, "[500,2500]", "2700");
  await button(page, "Save inputs as a test").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Test name").fill("Second order");
  await dialog.getByLabel("Expected result").selectOption("between");
  await dialog.getByLabel("Minimum").fill("2699");
  await dialog.getByLabel("Maximum").fill("2701");
  await dialog.getByRole("button", { name: "Save test" }).click();
  await expect(page.locator(".lg-unit")).toHaveCount(2);
  await button(page, "Run all").click();
  await expect(page.locator(".lg-unit .lg-ok")).toHaveCount(2);
  await save(page, 2);
  await expect(page.getByText(/0 \/ 2 passed/)).toBeVisible();
  await button(page, "Run all").click();
  await expect(page.getByText(/2 \/ 2 passed/)).toBeVisible();
  await fits(page);
});

test("author from scratch, slash insertion, undo and redo, preview and recover history", async ({
  page,
}) => {
  await create(page, "Blank function");
  await button(page, "Add function inputs").click();
  await field(page, "Input name 1").fill("question");
  await button(page, "Use LLM").click();
  const instructions = field(page, "Instructions (System prompt)");
  await instructions.fill("");
  await expect(button(page, "Run function")).toBeDisabled();
  await instructions.fill("Use only the order number.");
  const prompt = field(page, "Task prompt");
  await prompt.fill("Look up ");
  await prompt.press("/");
  await expect(
    page.getByRole("listbox", { name: "Insert variable" }),
  ).toBeVisible();
  await prompt.press("Enter");
  await expect(prompt).toHaveValue("Look up {{question}}");
  await button(page, "Undo").click();
  await expect(prompt).toHaveValue("Look up /");
  await button(page, "Redo").click();
  await run(page, "order", "echo: Look up order");
  await expect(page.locator(".lg-results")).toContainText("Preview");
  await expect(page.locator(".lg-results .lg-warning")).toHaveCount(0);
  await save(page, 2);
  await expect(page.locator(".lg-results")).toContainText("편집기와 다른 버전");
  await prompt.fill("Updated {{question}}");
  await page.keyboard.press("Control+s");
  await expect(revision(page)).toHaveText("Draft · 3");
  await button(page, "Version history").click();
  await page
    .locator(".lg-part")
    .filter({ hasText: "Draft 2" })
    .getByText("Restore to editor")
    .click();
  await expect(prompt).toHaveValue("Look up {{question}}");
  await save(page, 4);
  await page.reload();
  await expect(prompt).toHaveValue("Look up {{question}}");
});

test("mobile object picker, restricted model inputs and restored trace", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await create(page, "AI 주문 요약");
  await fits(page);
  await page.locator(".lg-mobile-tabs").getByText("Run").click();
  // The approval flow in the same browser suite can transition the seeded order.
  const lookup = page.waitForResponse(
    (r) =>
      r.url().endsWith("/api/objects/Order/query") &&
      r.request().method() === "POST",
  );
  await button(page, "Choose Order").click();
  const data = (await (await lookup).json()) as {
    items: Array<{
      objectId: string;
      properties: { amount: number; status: string };
    }>;
  };
  const original = data.items.find(
    (row) => row.objectId === "O-1001",
  )?.properties;
  expect(original?.amount).toBe(1200);
  expect(original?.status).toBeTruthy();
  await field(page, "Find Order").fill("O-1001");
  await button(page, "O-1001").click();
  await button(page, "Run function").click();
  await expect(answer(page)).toContainText(/echo: 주문 금액 1200(\.0)?, 상태 /);
  await expect(answer(page)).toContainText(
    "상태 " + original!.status + ", 금액 분류 HIGH",
  );
  await expect(answer(page)).not.toContainText("margin");
  await fits(page);
  await button(page, "Open debugger").click();
  await expect(page.locator(".lg-debug")).toBeVisible();
  await expect(page.locator(".lg-trace").last()).toContainText("LLM output");
  await fits(page);
  await page
    .locator(".lg-trace")
    .last()
    .getByRole("button", { name: "Show block" })
    .click();
  await expect(field(page, "Task prompt")).toBeInViewport();
  await page.reload();
  await page.locator(".lg-mobile-tabs").getByText("Run").click();
  await button(page, "Run history").click();
  await page.locator(".lg-history-row").first().click();
  await expect(answer(page)).toContainText(
    "상태 " + original!.status + ", 금액 분류 HIGH",
  );
});

test("renaming updates scoped expressions, inputs, branch assertions and immutable prompt instructions", async ({
  page,
}) => {
  await create(page, "AI 주문 요약");
  await button(page, "Choose Order").click();
  await button(page, "O-1001").click();
  const order = field(page, "Input name 1");
  const staticText = field(page, "Instructions (System prompt)");
  await staticText.fill("Read {{order}} literally. Use only supplied facts.");
  await expect(page.getByText(/변수는 아래 Task prompt/)).toBeVisible();
  await expect(button(page, "Run function")).toBeDisabled();
  await staticText.fill("Read order literally. Use only supplied facts.");
  await order.fill("amount");
  await expect(order).toHaveAttribute("aria-invalid", "true");
  await order.press("Escape");
  await expect(order).toHaveValue("order");
  await order.fill("purchase");
  await expect(input(page)).toHaveValue("O-1001");
  const task = field(page, "Task prompt");
  await expect(task).toHaveValue(/purchase\.status/);
  const title = page
    .locator("[data-block=property]")
    .getByRole("textbox", { name: "Variable name", exact: true });
  await title.fill("price");
  await expect(task).toHaveValue(/\{\{price\}\}/);
  await expect(staticText).toHaveValue(
    "Read order literally. Use only supplied facts.",
  );
  await button(page, "Undo").click();
  await expect(title).toHaveValue("amount");
  await button(page, "Redo").click();
  await save(page, 2);
  await button(page, "Run function").click();
  await expect(answer(page)).toContainText("HIGH");
  await page.setViewportSize({ width: 940, height: 760 });
  await fits(page);
  await page
    .locator(".lg-trace")
    .last()
    .getByRole("button", { name: "Show block" })
    .click();
  await expect(task).toBeInViewport();
  await fits(page);
  await create(page, "할인 금액 합산");
  await field(page, "Input name 1").fill("totals");
  await field(page, "Element").fill("item");
  await save(page, 2);
  await button(page, "Unit tests").click();
  await button(page, "Run all").click();
  await expect(page.getByText(/1 \/ 1 passed/)).toBeVisible();
});

test("stale draft in a second tab retains edits until explicit reload", async ({
  page,
  context,
}) => {
  await create(page, "주문 금액 분류");
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(revision(other)).toHaveText("Draft · 1");
  await field(page, "Input name 1").fill("newPrice");
  await save(page, 2);
  await field(other, "Input name 1").fill("otherPrice");
  await button(other, "Save").click();
  await expect(other.getByRole("alert")).toContainText(
    "데이터가 바뀌었습니다.",
  );
  await expect(field(other, "Input name 1")).toHaveValue("otherPrice");
  await other.locator(".lg-title summary").click();
  await button(other, "Reload").click();
  await button(other, "불러오기").click();
  await expect(field(other, "Input name 1")).toHaveValue("newPrice");
  await expect(revision(other)).toHaveText("Draft · 2");
  await button(other, "Unit tests").click();
  await button(other, "Run all").click();
  await expect(other.getByText(/3 \/ 3 passed/)).toBeVisible();
  await other.close();
});

test("failed calculation, bounded error, explicit retry and corrected unsaved preview", async ({
  page,
}) => {
  await create(page, "Blank function");
  await button(page, "Transform").click();
  const mode = page.getByRole("combobox", { name: "Transform", exact: true });
  await mode.selectOption("divide");
  const numerator = page.getByRole("spinbutton", {
    name: "Argument 1",
    exact: true,
  });
  const divisor = page.getByRole("spinbutton", {
    name: "Argument 2",
    exact: true,
  });
  await numerator.fill("50");
  await divisor.fill("0");
  await save(page, 2);
  await button(page, "Run function").click();
  await expect(page.locator(".lg-results")).toContainText(
    "0으로 나눌 수 없습니다",
  );
  await expect(page.locator(".lg-debug")).toContainText(
    "0으로 나눌 수 없습니다",
  );
  await button(page, "Retry").click();
  await expect(page.locator(".lg-results")).toContainText(
    "0으로 나눌 수 없습니다",
  );
  await divisor.fill("5");
  await button(page, "Run function").click();
  await expect(answer(page)).toHaveText("10");
  await button(page, "Run history").click();
  await expect(page.locator(".lg-history-row")).toHaveCount(3);
  await expect(page.locator(".lg-stats")).toContainText("P95 time");
  await expect(page.locator(".lg-stats")).toContainText("Failed2");
  await page.getByLabel("Filter by status").selectOption("failed");
  await expect(page.locator(".lg-history-row")).toHaveCount(2);
  await expect(
    page.locator(".lg-history-row").filter({ hasText: "Failed" }),
  ).toHaveCount(2);
  await page.reload();
  await expect(divisor).toHaveValue("0");
});
