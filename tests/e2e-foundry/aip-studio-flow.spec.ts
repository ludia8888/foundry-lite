import { expect, test, type Page } from "@playwright/test";

const builder = "/workspace/agent-builder";
const manager = "/workspace/agent-manager";
const studio = "/workspace/chatbot-studio";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const textbox = (p: Page, name: string) =>
  p.getByRole("textbox", { name, exact: true });
function unique(label: string) {
  return label + " " + Date.now() + "-" + test.info().workerIndex;
}

async function newFile(p: Page, label: string, root = builder) {
  await p.goto(root + "/");
  await p
    .getByRole("button", {
      name: root === builder ? /New agent/ : /New AIP Chatbot/,
    })
    .click();
  await textbox(p, "File name").fill(label);
  await button(p, "Save").click();
  if (root === builder)
    await expect(textbox(p, "Agent name")).toHaveValue(label);
  else await expect(p.getByRole("heading", { name: label })).toBeVisible();
  await expect(p.getByText("Revision 1", { exact: true })).toBeVisible();
}

async function setupOrder(p: Page) {
  await button(p, "Add input").click();
  await textbox(p, "Field name").fill("orderId");
  await button(p, "Apply").click();
  await button(p, "Add variable").click();
  await textbox(p, "Field name").fill("order");
  const form = p.getByRole("dialog");
  await form.getByLabel("Object type").selectOption("Order");
  await form.getByLabel("Object ID from").selectOption("orderId");
  await form.getByText("Properties", { exact: false }).first().click();
  await form.getByRole("checkbox", { name: /amount/ }).check();
  await form.getByRole("checkbox", { name: /status/ }).check();
  await button(p, "Apply").click();
  const prompt = textbox(p, "System prompt");
  await prompt.fill("Read only from ");
  await prompt.press("/");
  await p
    .locator(".aip-slash")
    .getByRole("button", { name: "Variables" })
    .hover();
  await p
    .locator(".aip-slash")
    .getByRole("button", { name: "order", exact: true })
    .click();
  await expect(prompt).toHaveValue("Read only from {{order}}");
  await button(p, "Initial user message").click();
  await textbox(p, "Initial user message").fill("Check {{orderId}}");
  await button(p, "Save").click();
  await expect(p.getByText("Revision 2", { exact: true })).toBeVisible();
}

async function publish(p: Page, name: string) {
  await button(p, "Publish").click();
  const dialog = p.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "File name" }).fill(name);
  await dialog.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(p.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(p.getByLabel("Published version")).toHaveValue("1");
}

test("agent authoring, pinned preview, publication, follow-up and point-in-time inspection", async ({
  page,
}) => {
  test.setTimeout(90000);
  const label = unique("Order lookup");
  const published = label + " released";
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await newFile(page, label);
  await expect(button(page, "Publish")).toBeDisabled();
  await setupOrder(page);
  await page.reload();
  await expect(textbox(page, "System prompt")).toHaveValue(
    "Read only from {{order}}",
  );
  await textbox(page, "orderId").fill("O-1001");
  await button(page, "Start session").click();
  await expect(
    page.getByText("echo: Check O-1001", { exact: true }),
  ).toBeVisible();
  await button(page, "Debug").click();
  await page.getByText("Computed · order", { exact: true }).click();
  await page
    .getByRole("button", { name: "Order · O-1001", exact: true })
    .click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("1200", { exact: true })).toBeVisible();
  await expect(modal.getByText("margin", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await button(page, "Preview").click();
  await button(page, "Helpful").click();
  await page.getByRole("dialog").getByRole("textbox").fill("Correct order");
  await button(page, "Submit feedback").click();
  await expect(button(page, "Helpful")).toHaveAttribute("aria-pressed", "true");
  await publish(page, published);
  await button(page, "New session").click();
  await textbox(page, "orderId").fill("O-1001");
  await button(page, "Start session").click();
  await expect(
    page.getByText("echo: Check O-1001", { exact: true }),
  ).toBeVisible();
  await textbox(page, "Message").fill("Continue");
  await button(page, "Send message").click();
  await expect(
    page.getByText("echo: Check O-1001 Continue", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Inspect session" }).click();
  await expect(page.getByText("2 model calls", { exact: true })).toBeVisible();
  await button(page, "Select event 2").click();
  await expect(page.getByText("Through #2")).toBeVisible();
  await expect(
    page.getByText("echo: Check O-1001", { exact: true }),
  ).toHaveCount(0);
  await button(page, "Raw").click();
  await expect(page.locator(".aip-state pre")).toContainText("userMessage");
  await expect(page.locator(".aip-state pre")).not.toContainText(
    "assistantMessage",
  );
  await button(page, "Unpin event").click();
  await button(page, "Trace").click();
  await expect(page.locator(".aip-span")).toHaveCount(2);
  await button(page, "Logs").click();
  await page
    .getByRole("searchbox", { name: "Search logs" })
    .fill("model_running");
  await expect(page.locator(".aip-logs tbody tr")).toHaveCount(2);
  await page.getByRole("link", { name: "Back to sessions" }).click();
  await page.getByLabel("Origin filter").selectOption("manager");
  await expect(page.locator(".aip-sessions tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: /Open chat studio-/ }).click();
  await button(page, "Cancel session").click();
  await expect(page.getByText("이 대화가 취소되었습니다.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("이 대화가 취소되었습니다.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("concurrent edits preserve local work, versions restore as new drafts", async ({
  page,
  context,
}) => {
  const label = unique("Concurrent");
  await newFile(page, label);
  const second = await context.newPage();
  await second.goto(page.url());
  await textbox(second, "System prompt").fill("unsaved in second");
  await textbox(page, "System prompt").fill("first revision");
  await button(page, "Save").click();
  await expect(page.getByText("Revision 2", { exact: true })).toBeVisible();
  await button(second, "Save").click();
  await expect(second.getByRole("alert")).toContainText("새로고침");
  await expect(textbox(second, "System prompt")).toHaveValue(
    "unsaved in second",
  );
  await second.getByText("File", { exact: true }).click();
  await button(second, "Reload latest").click();
  await button(second, "Reload").click();
  await expect(textbox(second, "System prompt")).toHaveValue("first revision");
  await button(second, "Version history").click();
  await button(second, "Restore as draft").click();
  await expect(textbox(second, "System prompt")).toHaveValue("");
  await button(second, "Save").click();
  await expect(second.getByText("Revision 3", { exact: true })).toBeVisible();
  await second.close();
});

function setting(p: Page, name: string) {
  return p
    .getByLabel("Chatbot studio settings")
    .getByRole("button", { name, exact: true });
}

test("preview unsaved chatbot settings, inspect real steps, measure sessions and find favorites on mobile", async ({
  page,
}) => {
  const name = unique("Customer support");
  await newFile(page, name, studio);
  const preview = page.getByLabel("Agent preview");
  const prompt = textbox(page, "System prompt");
  await prompt.fill("Use the selected orders /");
  await expect(page.locator(".aip-slash")).toBeVisible();
  await prompt.press("Escape");
  await prompt.fill("Use the selected orders");
  await setting(page, "Conversation settings").click();
  await textbox(page, "Welcome message").fill("Welcome to operations");
  await textbox(page, "Input placeholder").fill("Ask about orders…");
  await button(page, "Add suggested prompt").click();
  await textbox(page, "Suggested prompt 1").fill("Find my order");
  await expect(preview.getByText("Unsaved preview")).toBeVisible();
  await expect(
    preview.getByRole("textbox", { name: "Message" }),
  ).toHaveAttribute("placeholder", "Ask about orders…");
  await button(page, "Find my order").click();
  await expect(
    preview.getByText("echo: Find my order", { exact: true }),
  ).toBeVisible();
  await textbox(page, "Message").fill("Where is it?");
  await button(page, "Send message").click();
  await expect(
    preview.getByText("echo: Find my order Where is it?", { exact: true }),
  ).toBeVisible();
  await button(page, "View steps").last().click();
  await expect(button(page, "Steps")).toHaveAttribute("aria-pressed", "true");
  await expect(preview.getByText("User query", { exact: true })).toBeVisible();
  await preview
    .getByLabel("Response", { exact: true })
    .selectOption({ index: 0 });
  await expect(
    preview.locator("aside").getByText("Find my order", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Revision 1", { exact: true })).toBeVisible();
  await setting(page, "Monitoring").click();
  await expect(page.getByText(/미평가 1건/)).toBeVisible();
  await button(page, "30d").click();
  await expect(page.getByLabel("Activity measure")).toBeVisible();
  await button(page, "Save").click();
  await expect(page.getByText("Revision 2", { exact: true })).toBeVisible();
  await button(page, "Add favorite").click();
  await expect(button(page, "Remove favorite")).toBeVisible();
  await page.goto(studio);
  await button(page, "Created by me").click();
  const file = page.getByRole("link", { name: new RegExp(name) });
  await expect(file).toBeVisible();
  await page.getByLabel("Search chatbots").fill("missing-" + name);
  await expect(file).toHaveCount(0);
  await page.getByLabel("Search chatbots").fill(name);
  await button(page, "Recents").click();
  await expect(file).toBeVisible();
  await button(page, "Favorites").click();
  await file.click();
  await page.setViewportSize({ width: 390, height: 844 });
  await button(page, "Preview").click();
  await expect(
    preview.getByText("Welcome to operations", { exact: true }),
  ).toBeVisible();
  await button(page, "Find my order").click();
  await expect(page.getByText("echo: Find my order")).toBeVisible();
  await button(page, "New conversation").click();
  await expect(
    preview.getByText("Find my order", { exact: true }),
  ).toBeVisible();
  for (const selector of [".aip-workspace", ".bot-surface", ".bot-answer"]) {
    expect(
      await page
        .locator(selector)
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
  }
  await page.goto(manager);
  await expect(
    page.getByRole("heading", { name: "Agent Manager" }),
  ).toBeVisible();
});

test("preview external object IDs as a Chatbot Studio application set", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const name = unique("Order selection");
  await newFile(page, name, studio);
  await textbox(page, "System prompt").fill("Verify {{orders}}");
  await setting(page, "Application state").click();
  await button(page, "Add variable").click();
  const form = page.getByRole("dialog");
  await textbox(page, "Field name").fill("orders");
  await form.getByLabel("Operation").selectOption("selection");
  await form.getByLabel("Object type").selectOption("Order");
  await form.getByText("Properties", { exact: false }).first().click();
  await form.getByRole("checkbox", { name: /amount/ }).check();
  await expect(button(page, "Apply")).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 940, height: 500 });
  await expect(button(page, "Apply")).toBeInViewport({ ratio: 1 });
  await button(page, "Apply").click();
  await page.setViewportSize({ width: 1280, height: 720 });
  const preview = page.getByLabel("Agent preview");
  const ids = textbox(page, "orders object IDs");
  if (!(await ids.isVisible()))
    await button(page, "Application variables").click();
  await ids.fill("O-1001\nO-1002");
  await button(page, "Close details").click();
  const start = page.waitForResponse(
    (res) =>
      res.url().endsWith("/sessions") && res.request().method() === "POST",
  );
  await expect(textbox(page, "Message")).toBeEnabled();
  await textbox(page, "Message").fill("Check both orders");
  await button(page, "Send message").click();
  const response = await start;
  expect(response.ok(), await response.text()).toBeTruthy();
  expect(response.request().postDataJSON().selections).toEqual({
    orders: ["O-1001", "O-1002"],
  });
  const result = await response.json();
  expect(result.events[0].data.sources).toHaveLength(2);
  await expect(
    preview.getByText("echo: Check both orders", { exact: true }),
  ).toBeVisible();
  await button(page, "Application variables").click();
  await expect(ids).toBeDisabled();
  await expect(ids).toHaveValue("O-1001\nO-1002");
});
