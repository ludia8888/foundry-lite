import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const base = "/workspace/threads";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const textbox = (page: Page, name: string) =>
  page.getByRole("textbox", { name, exact: true });
const config = (page: Page) =>
  page.getByRole("button", { name: /^Thread configuration/ });
const dialog = (page: Page) => page.getByRole("dialog");

async function createSource(page: Page, title: string) {
  const pdf = await page.context().newPage();
  try {
    await pdf.setContent(
      '<h1>Order handbook</h1><p>Summary of terms</p><p style="break-before:page">Returns are accepted for 14 days.</p>',
    );
    const buffer = await pdf.pdf({ format: "A4", printBackground: true });
    return { name: title, mimeType: "application/pdf", buffer };
  } finally {
    await pdf.close();
  }
}

async function upload(page: Page, title: string) {
  const file = await createSource(page, title);
  await button(page, "Upload documents").click();
  await dialog(page).locator("input[type=file]").setInputFiles(file);
  await dialog(page)
    .getByRole("button", { name: "Upload", exact: true })
    .click();
  await expect(dialog(page)).toHaveCount(0, { timeout: 40000 });
  await expect(button(page, title + " 제거")).toBeVisible();
}

async function ask(page: Page, question: string) {
  await textbox(page, "Message").fill(question);
  await button(page, "Send message").click();
  await expect(page.locator(".thread-interaction .aip-messages")).toContainText(
    "echo: " + question,
    { timeout: 30000 },
  );
  await expect(textbox(page, "Message")).toBeEnabled();
  await expect(page).toHaveURL(/\/workspace\/threads\?thread=studio-/);
}

async function download(page: Page, kind: "JSON" | "PDF") {
  const next = page.waitForEvent("download");
  await page.getByLabel("Export", { exact: true }).click();
  await button(page, "Download " + kind).click();
  const item = await next;
  expect(item.suggestedFilename()).toMatch(
    new RegExp("\\." + kind.toLowerCase() + "$"),
  );
  return readFile(await item.path());
}

test("native PDF upload, page evidence, history replay, export and deletion", async ({
  page,
}) => {
  const name = "order-policy-" + Date.now() + ".pdf";
  await page.goto(base);
  await upload(page, name);
  await config(page).click();
  await textbox(page, "Instructions").fill(
    "Only use authorized handbook pages.",
  );
  await page.getByText("Indefinite retention", { exact: true }).click();
  await config(page).click();
  await button(page, "Relevant document chunks").click();
  const question = "Returns " + Date.now();
  await ask(page, question);
  await expect(button(page, "Full document text")).toBeDisabled();
  await page
    .getByText(/조회한 자료/)
    .first()
    .click();
  await button(page, name + " · 2쪽").click();
  await expect(dialog(page).locator('canvas[data-page="2"]')).toBeVisible();
  await expect(dialog(page)).toContainText("Returns are accepted for 14 days.");
  await button(page, "이전 페이지").click();
  await expect(dialog(page).locator('canvas[data-page="1"]')).toBeVisible();
  await textbox(page, "문서 검색").fill("Returns");
  await expect(dialog(page).locator('canvas[data-page="2"]')).toBeVisible();
  await button(page, "확대").click();
  await expect(dialog(page)).toContainText("125%");
  await page.keyboard.press("Escape");
  await button(page, "Reasoning").click();
  await expect(
    page.getByRole("region", { name: "Thread context" }),
  ).toContainText("thread_pdf_hybrid");
  await page.reload();
  await expect(page.locator(".thread-interaction .aip-messages")).toContainText(
    question,
  );
  await config(page).click();
  await expect(textbox(page, "Instructions")).toHaveValue(
    "Only use authorized handbook pages.",
  );
  await expect(textbox(page, "Instructions")).toHaveAttribute("readonly", "");
  await page.keyboard.press("Escape");
  const json = (await download(page, "JSON")).toString("utf8");
  expect(JSON.parse(json).messages).toHaveLength(2);
  expect(json).not.toContain("Only use authorized");
  expect((await download(page, "PDF")).subarray(0, 5).toString()).toBe("%PDF-");
  await button(page, "같은 설정으로 시작").click();
  await expect(page).toHaveURL(/\/workspace\/threads$/);
  await expect(button(page, name + " 제거")).toBeVisible();
  await textbox(page, "대화 검색").fill(question);
  await page
    .getByRole("button", { name: new RegExp(question + " 2 messages") })
    .click();
  await expect(page.locator(".thread-interaction .aip-messages")).toContainText(
    question,
  );
  await button(page, question + " 삭제").click();
  await button(page, "Delete thread").click();
  await expect(page).toHaveURL(/\/workspace\/threads$/);
  await expect(page.getByText("일치하는 대화가 없습니다.")).toBeVisible();
});

test("upgrade a document configuration, publish, select its version and start a new thread using a default", async ({
  page,
}) => {
  const name = "Manual " + Date.now();
  const pdf = "terms-" + Date.now() + ".pdf";
  await page.goto(base);
  await upload(page, pdf);
  await config(page).click();
  await textbox(page, "Instructions").fill("Find the response in this manual.");
  await button(page, "Upgrade to an AIP Chatbot").click();
  await textbox(page, "File name").fill(name);
  await button(page, "Save").click();
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page
    .getByLabel("Chatbot studio settings")
    .getByRole("button", { name: /^Context/ })
    .click();
  await expect(button(page, pdf + " 제거")).toBeVisible();
  await button(page, "Publish").click();
  await dialog(page)
    .getByRole("textbox", { name: "File name" })
    .fill(name + " published");
  await dialog(page)
    .getByRole("button", { name: "Publish", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: name + " published", exact: true }),
  ).toBeVisible();
  await page.goto(base);
  await config(page).click();
  await button(page, "AIP Chatbot").click();
  await textbox(page, "챗봇 검색").fill(name);
  await page
    .locator(".threads-bots")
    .getByRole("button", { name: new RegExp(name + " published") })
    .click();
  await config(page).click();
  await button(page, "Set as default").click();
  await config(page).click();
  await page.reload();
  await expect(config(page)).toContainText(name + " published");
  await ask(page, "Handbook query");
  await page
    .getByText(/조회한 자료/)
    .first()
    .click();
  await expect(button(page, pdf + " · 2쪽")).toBeVisible();
});

test("mobile thread drawers, theme and guard against non-text files", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(base);
  await button(page, "Toggle thread history").click();
  await page.getByLabel("Threads theme").selectOption("dark");
  await expect(page.locator(".threads-root")).toHaveClass(/dark/);
  await button(page, "기록 닫기").click();
  await button(page, "Toggle context panel").click();
  await button(page, "Upload").click();
  await dialog(page)
    .locator("input[type=file]")
    .setInputFiles({
      name: "image.png",
      mimeType: "image/png",
      buffer: Buffer.from("not a document"),
    });
  await expect(dialog(page).getByRole("alert")).toContainText("PDF");
  await page.keyboard.press("Escape");
  await button(page, "Close context").click();
  await config(page).click();
  await expect(textbox(page, "Instructions")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.keyboard.press("Escape");
  await ask(page, "small display");
  await page.reload();
  await expect(page.locator(".threads-root")).toHaveClass(/dark/);
  await expect(page.locator(".thread-interaction .aip-messages")).toContainText(
    "small display",
  );
});

test("a delayed reply shows the question immediately and a faster poll never duplicates it", async ({
  page,
}) => {
  await page.goto(base);
  const message = "Check the status " + Date.now();
  await textbox(page, "Message").fill(message);
  let post: (() => void) | undefined;
  let deliver: (() => void) | undefined;
  const holdRequest = new Promise<void>((resolve) => {
    post = resolve;
  });
  const holdResponse = new Promise<void>((resolve) => {
    deliver = resolve;
  });
  await page.route("**/api/aip/studio/sessions/*/events", async (route) => {
    await holdRequest;
    const response = await route.fetch();
    await holdResponse;
    await route.fulfill({ response });
  });
  try {
    await button(page, "Send message").click();
    await expect(
      page.locator(".thread-interaction article[data-sending]"),
    ).toContainText(message);
    post?.();
    await expect(
      page.locator(".thread-interaction .aip-msg:not(.user)"),
    ).toContainText("echo: " + message, { timeout: 20000 });
    const finished = page.waitForResponse(
      (r) => r.url().endsWith("/events") && r.request().method() === "POST",
    );
    deliver?.();
    await finished;
    await expect(textbox(page, "Message")).toHaveValue("");
    await expect(page.locator(".thread-interaction article.user")).toHaveCount(
      1,
    );
    await expect(
      page.locator(".thread-interaction article[data-sending]"),
    ).toHaveCount(0);
  } finally {
    post?.();
    deliver?.();
  }
});
