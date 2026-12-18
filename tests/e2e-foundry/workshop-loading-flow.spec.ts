import { expect, test } from "@playwright/test";
import { btn, moduleUrl, orderScreen, widget, row } from "./workshop-orders";

test("a published module fetches its definition and catalog once and skips editor and history code", async ({
  page,
}) => {
  const url = await moduleUrl(page, orderScreen());
  const loaded: string[] = [];
  const endpoints = () =>
    loaded.filter((p) => p.startsWith("/api/workshop/modules/"));
  const catalog = () => loaded.filter((p) => p === "/api/ontology/catalog");
  page.on("request", (req) => loaded.push(new URL(req.url()).pathname));
  await page.goto(url + "?view=published");
  await expect(row(page, 1001)).toBeVisible();
  await expect(
    widget(page, "single").getByRole("button").first(),
  ).toBeEnabled();
  expect(endpoints()).toHaveLength(1);
  expect(catalog()).toHaveLength(1);
  expect(
    loaded.some((path) =>
      /\/workshop\/(builder\/|components\/(WorkshopToolbar|Version))/.test(
        path,
      ),
    ),
  ).toBe(false);
  expect(
    loaded.some((path) =>
      /\/(RuntimeActionForm|GroupActionForm|ActionTableCsv)\.tsx/.test(path),
    ),
  ).toBe(false);
  await expect(btn(page, "버전")).toHaveCount(0);
  await page.reload();
  await expect(row(page, 1001)).toBeVisible();
  expect(endpoints()).toHaveLength(2);
  expect(catalog()).toHaveLength(2);
});

test("the editor defers history until requested and preview still opens the runtime", async ({
  page,
}) => {
  const url = await moduleUrl(page, orderScreen());
  const loaded: string[] = [];
  page.on("request", (req) => loaded.push(new URL(req.url()).pathname));
  await page.goto(url);
  await expect(btn(page, "업무 목록 설정 열기").first()).toBeVisible();
  expect(
    loaded.some((path) => /\/workshop\/components\/Version/.test(path)),
  ).toBe(false);
  expect(
    loaded.some((path) => path.includes("/workshop/runtime/RuntimeMode.")),
  ).toBe(false);
  await btn(page, "버전").click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("region", { name: "버전 1", exact: true }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await btn(page, "사용자 미리보기").click();
  await expect(widget(page, "inbox")).toBeVisible();
  await expect(btn(page, "편집으로 돌아가기")).toBeVisible();
  await btn(page, "편집으로 돌아가기").click();
  await expect(btn(page, "업무 목록 설정 열기").first()).toBeVisible();
});
