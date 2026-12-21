import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test, expect, type Page, type Locator } from "@playwright/test";
import {
  api,
  btn,
  headers,
  moduleUrl,
  check,
  row,
  widget,
  orderScreen,
} from "./workshop-orders";

const files = "/aip/studio/files/";
const title = "주문 상담";
const textbox = (p: Locator, name: string) =>
  p.getByRole("textbox", { name, exact: true });
const message = (p: Page) =>
  widget(p, "support").getByRole("textbox", { name: "Message", exact: true });

async function submit(page: Page, route: string, body: object) {
  const response = await page.request.post(api + route, {
    headers: { ...headers, "Idempotency-Key": randomUUID() },
    data: body,
  });
  expect(response.ok(), await response.text()).toBeTruthy();
  return response.json();
}
async function chatbot(page: Page, definition: object = {}) {
  const draft = "draft-" + randomUUID();
  const ref = "chat-" + randomUUID();
  const name = "Check orders " + ref.slice(-6);
  await submit(page, files + draft + "/versions", {
    name: title,
    kind: "chatbot",
    expectedRevision: 0,
    definition: {
      systemPrompt: "Review only the selected orders.",
      modelAlias: "default-completion",
      citations: true,
      ...definition,
    },
  });
  await submit(page, files + ref + "/publish", {
    sourceRef: draft,
    sourceRevision: 1,
    expectedVersion: 0,
    name,
  });
  return { ref, name };
}

function setup() {
  const app = orderScreen();
  app.definition.page.sections[1].widgets = [
    app.widget("support", "aipChatbot", { title }),
  ];
  return app;
}
async function ask(page: Page, text: string) {
  await message(page).fill(text);
  await btn(widget(page, "support"), "Send message").click();
  await expect(
    widget(page, "support").locator(".aip-msg:not(.user)").last(),
  ).toContainText("echo: " + text);
}

test("connect a published bot in the inspector and bind the current order to the pinned version", async ({
  page,
}) => {
  const bot = await chatbot(page, {
    inputs: [{ name: "orderId", type: "string" }],
    variables: [
      {
        name: "order",
        kind: "object",
        objectType: "Order",
        input: "orderId",
        properties: ["amount", "status"],
      },
    ],
  });
  const app = setup();
  const url = await moduleUrl(page, app);
  await page.goto(url + "?view=published");
  await expect(widget(page, "support")).toContainText("게시된 챗봇을 연결");
  await page.goto(url);
  await btn(page, "AI 업무 도우미 설정 열기").click();
  const panel = page.getByRole("region", { name: "AIP Chatbot configuration" });
  await panel
    .getByLabel("Published chatbot", { exact: true })
    .selectOption(bot.ref);
  await panel
    .getByLabel("Published version", { exact: true })
    .selectOption("1");
  await panel.getByLabel("Show reasoning", { exact: true }).check();
  await panel.getByLabel("orderId input").selectOption("row:inbox");
  await panel.getByText("Message input and output variables").click();
  await panel.getByLabel("Agent output variable").selectOption("__create__");
  await btn(page, "사용자 미리보기").click();
  await expect(widget(page, "support")).toContainText("저장한 후");
  await btn(page, "AI FDE 검토").click();
  await btn(page, "변경사항 게시").click();
  await expect(page.getByText("게시 버전 2", { exact: true })).toBeVisible();
  await page.goto(url + "?view=published");
  const chat = widget(page, "support");
  await expect(chat).toContainText("orderId · O-1001");
  const request = page.waitForRequest(
    (req) =>
      req.url().endsWith(files + bot.ref + "/sessions") &&
      req.method() === "POST",
  );
  await ask(page, "이 주문의 금액을 알려 주세요");
  const sent = (await request).postDataJSON();
  expect(sent.workshop).toMatchObject({
    widgetId: "support",
    version: 2,
    sourceRef: url.split("/").at(-1),
    isPreview: false,
  });
  expect(sent.version).toBe(1);
  expect(sent.inputs).toEqual({ orderId: "O-1001" });
  await chat.getByText("Reasoning · 실행 기록").click();
  await expect(chat.locator(".aip-trace")).toContainText("succeeded");
  await row(page, 1002).click();
  await expect(chat).toContainText("orderId · O-1002");
  await expect(chat.locator(".aip-msg")).toHaveCount(0);
  const begin = page.waitForResponse(
    (res) =>
      res.url().endsWith(files + bot.ref + "/sessions") &&
      res.request().method() === "POST",
  );
  await ask(page, "이제 어떤 주문인가요?");
  const data = await (await begin).json();
  const source = data.events[0].data.sources[0].object;
  expect(source.objectId).toBe("O-1002");
  expect(source.properties.amount).toBe(800);
  expect(Object.keys(source.properties).sort()).toEqual(["amount", "status"]);
  const module = await page.request.get(
    api + "/workshop/modules/" + sent.workshop.sourceRef + "?published=true",
    { headers },
  );
  const saved = (await module.json()).definition;
  expect(saved.variables.at(-1).name).toBe("Agent output variable");
  expect(JSON.stringify(saved)).not.toContain("O-1001");
  expect(JSON.stringify(saved)).not.toContain("이제 어떤 주문인가요?");
  await page.reload();
  await expect(chat).toContainText("orderId · O-1001");
  await btn(chat, "Workshop session history").click();
  const dialog = page.getByRole("dialog", { name: "Sessions" });
  await expect(
    dialog.getByRole("button", { name: /Open session/ }),
  ).toHaveCount(1);
  await expect(
    dialog.getByRole("button", { name: "Open session " + data.session.id }),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: /Open session/ }).click();
  await expect(chat).toContainText("이 주문의 금액을 알려 주세요");
  await expect(chat).not.toContainText("이제 어떤 주문인가요?");
  await btn(chat, "Download workshop conversation").click();
  const file = page.waitForEvent("download");
  await btn(page, "Download JSON").click();
  const transcript = await readFile(await (await file).path(), "utf8");
  expect(JSON.parse(transcript).application).toBe("Workshop AIP Chatbot");
  expect(transcript).toContain("이 주문의 금액을 알려 주세요");
  expect(transcript).not.toContain("이제 어떤 주문인가요?");
  expect(transcript).not.toContain("Review only the selected orders.");
  await row(page, 1002).click();
  await btn(chat, "Workshop session history").click();
  await dialog
    .getByRole("button", { name: "Open session " + data.session.id })
    .click();
  await expect(chat).toContainText("이제 어떤 주문인가요?");
  await expect(chat).not.toContainText("이 주문의 금액을 알려 주세요");
  const continued = page.waitForRequest(
    (req) =>
      req.url().endsWith("/sessions/" + data.session.id + "/events") &&
      req.method() === "POST",
  );
  await message(page).fill("같은 주문으로 대화를 계속합니다");
  await btn(chat, "Send message").click();
  expect((await continued).postDataJSON().expectedRevision).toBe(3);
  await expect(chat.locator(".aip-msg:not(.user)")).toHaveCount(2);
});

test("checked objects flow through an application object set, including an authorized total", async ({
  page,
}) => {
  const bot = await chatbot(page, {
    variables: [
      {
        name: "orders",
        kind: "selection",
        objectType: "Order",
        properties: ["amount"],
        limit: 2,
      },
      { name: "total", kind: "sum", source: "orders", property: "amount" },
    ],
  });
  const app = setup();
  app.definition.page.sections[1].widgets[0].config.chatbot = {
    sourceRef: bot.ref,
    selections: { orders: { tableId: "inbox", output: "selected" } },
  };
  const url = await moduleUrl(page, app);
  await page.goto(url + "?view=published");
  const chat = widget(page, "support");
  await expect(chat).toContainText("대상 행을 체크");
  await expect(message(page)).toHaveCount(0);
  await check(page, 1001).check();
  await check(page, 1003).check();
  const ready = page.waitForResponse(
    (r) =>
      r.url().endsWith(files + bot.ref + "/sessions") &&
      r.request().method() === "POST",
  );
  await expect(chat).toContainText("Order · O-1001, O-1003");
  await ask(page, "선택한 두 건의 합계");
  const event = (await (await ready).json()).events[0].data;
  expect(event.variables.total).toBe(1500);
  expect(event.sources).toHaveLength(2);
  expect(Object.keys(event.sources[0].object.properties)).toEqual(["amount"]);
  await check(page, 1002).check();
  await expect(chat).toContainText("최대 2개");
  await expect(message(page)).toHaveCount(0);
  await check(page, 1001).uncheck();
  await expect(chat).toContainText("O-1002, O-1003");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(message(page)).toBeVisible();
  expect(
    await chat.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
});

test("a separate control can send once, typing into the textbox never auto-sends", async ({
  page,
}) => {
  const bot = await chatbot(page);
  const app = setup();
  app.definition.variables.push({
    name: "request",
    id: "request",
    type: "string",
    defaultValue: "Do not run this default",
  });
  const control = app.widget("pick", "objectDropdown", {
    title: "Order question",
    filterProperty: "orderId",
    setsVariableId: "request",
  });
  app.definition.page.sections[0].widgets.unshift(control);
  app.definition.page.sections[1].widgets[0].config.chatbot = {
    sourceRef: bot.ref,
    textbox: "request",
  };
  let requests = 0;
  page.on("request", (req) => {
    if (req.url().endsWith("/events") && req.method() === "POST") requests++;
  });
  await page.goto((await moduleUrl(page, app)) + "?view=published");
  await expect(message(page)).toBeEnabled();
  await message(page).fill("typing a question");
  expect(requests).toBe(0);
  await widget(page, "pick").getByRole("combobox").click();
  await page.getByRole("option", { name: /O-1002/ }).click();
  const chat = widget(page, "support");
  await expect(chat.locator(".aip-msg:not(.user)")).toContainText(
    "echo: O-1002",
  );
  await expect(message(page)).toHaveValue("");
  await message(page).fill("Another question");
  await btn(chat, "Send message").click();
  await expect(chat.locator(".aip-msg:not(.user)").last()).toContainText(
    "echo: O-1002 Another question",
  );
  await expect(chat.locator(".aip-msg.user")).toHaveCount(2);
  expect(requests).toBe(2);
});
