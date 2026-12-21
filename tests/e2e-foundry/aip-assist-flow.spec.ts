import { expect, test, type Page } from "@playwright/test";
const studio = "/workspace/chatbot-studio/";
const panel = (p: Page) => p.getByRole("complementary", { name: "AIP Assist" });
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const text = (p: Page, name: string) =>
  p.getByRole("textbox", { name, exact: true });
const assistant = (p: Page, name: string) =>
  panel(p).getByRole("button", { name, exact: true });

test("keyboard help uses the app type, a verified guide and private conversation history", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/projects?inspect=not-for-the-assistant");
  await expect(button(page, "AIP Assist 열기")).toBeVisible();
  await page.keyboard.press("Control+Shift+u");
  await expect(panel(page)).toBeVisible();
  await assistant(page, "Platform Documentation Assist").click();
  const field = panel(page).getByRole("textbox", { name: "Message" });
  await field.fill("데이터 계보 흐름");
  const sent = page.waitForRequest(
    (r) => r.url().endsWith("/_platform/sessions") && r.method() === "POST",
  );
  await assistant(page, "Send message").click();
  const payload = (await sent).postDataJSON();
  expect(payload.screenId).toBe("projects");
  expect(JSON.stringify(payload)).not.toContain("not-for-the-assistant");
  await expect(panel(page).getByText("echo: 데이터 계보 흐름")).toBeVisible();
  await panel(page)
    .getByText(/조회한 자료/)
    .click();
  await assistant(page, "Data Lineage").click();
  const modal = page.getByRole("dialog");
  await expect(
    modal.getByRole("link", { name: "공식 가이드" }),
  ).toHaveAttribute(
    "href",
    "https://www.palantir.com/docs/foundry/data-lineage/overview/",
  );
  await page.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await expect(panel(page)).toBeVisible();
  await assistant(page, "Conversation history").click();
  await panel(page)
    .getByRole("button", { pressed: true })
    .filter({ hasText: /open/ })
    .click();
  await expect(panel(page).getByText("echo: 데이터 계보 흐름")).toBeVisible();
  await page.keyboard.press("Control+Shift+u");
  await expect(panel(page)).toHaveCount(0);
  await expect(page).toHaveURL(/\/projects/);
});

test("a published chatbot becomes discoverable, records usage and can be withdrawn without republishing", async ({
  page,
}) => {
  test.setTimeout(120000);
  const name = "Assist QA " + Date.now();
  await page.goto(studio);
  await button(page, "New AIP Chatbot").click();
  await text(page, "File name").fill(name);
  await button(page, "Save").click();
  await text(page, "System prompt").fill("Use provided information only");
  const draft = page.url();
  await button(page, "Save").click();
  await expect(page.getByText("Revision 2", { exact: true })).toBeVisible();
  await button(page, "Publish").click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Publish", exact: true })
    .click();
  await expect(page.getByLabel("Published version")).toHaveValue("1");
  await page.goto(draft);
  await button(page, "Usage").click();
  const toggle = page.getByRole("switch", {
    name: "Enable in AIP Assist · " + name,
    exact: true,
  });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByText("Revision 2", { exact: true })).toBeVisible();
  await page.goto("/");
  await button(page, "AIP Assist 열기").click();
  await panel(page).getByRole("searchbox").fill(name);
  await assistant(page, name).click();
  const field = panel(page).getByRole("textbox", { name: "Message" });
  await field.fill("Check routing");
  await field.press("Enter");
  await expect(
    panel(page).getByText("echo: Check routing", { exact: true }),
  ).toBeVisible();
  await assistant(page, "Close AIP Assist").click();
  await page.goto(draft);
  await button(page, "Usage").click();
  await expect(
    page
      .locator(".bot-settings")
      .getByText("AIP Assist", { exact: true })
      .last(),
  ).toBeVisible();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press("Control+Shift+u");
  await panel(page).getByRole("searchbox").fill(name);
  await expect(
    panel(page).getByText("일치하는 챗봇이 없습니다."),
  ).toBeVisible();
  await expect(assistant(page, name)).toHaveCount(0);
  expect(
    await panel(page).evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});
