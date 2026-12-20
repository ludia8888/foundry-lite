import { randomUUID } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { layoutChanges } from "../../apps/foundry/src/features/workshop/lib/version-changes";

const isolated = () => "/workshop/order-" + randomUUID();

function workshop(page: Page) {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const click = (name: string) => button(name).click();
  const dialog = page.getByRole("dialog");
  const confirm = (name: string) =>
    dialog.getByRole("button", { name, exact: true }).click();
  const title = page.getByRole("textbox", { name: "페이지 이름", exact: true });
  const note = dialog.getByRole("textbox", { name: "버전 설명" });
  const row = (n: number) =>
    dialog.getByRole("region", { name: "버전 " + n, exact: true });
  const diff = dialog.getByRole("table", { name: "설정 변경 전후" });
  const menu = async (version: number, name: string) => {
    await click("버전 " + version + " 작업");
    await page.getByRole("menuitem", { name, exact: true }).click();
  };
  const open = async (url: string) => {
    await page.goto(url);
    await expect(title).toBeEditable();
  };
  const template = async () => {
    await click("AI FDE 추천 구성 적용");
    await page.getByRole("button", { name: /운영 대시보드/ }).click();
    await expect(title).toHaveValue("대시보드");
  };
  const enable = async (name: string) => {
    const control = dialog.getByRole("switch", { name, exact: true });
    await control.click();
    await expect(control).toBeChecked();
    await expect(control).toBeEnabled();
  };
  return {
    button,
    click,
    confirm,
    dialog,
    title,
    note,
    row,
    diff,
    menu,
    open,
    template,
    enable,
  };
}

test("draft, publication, version notes and comparison survive reload and stay separate for viewers", async ({
  page,
  context,
}) => {
  const url = isolated();
  const w = workshop(page);
  await w.open(url);
  await w.template();
  await w.title.fill("주문 현황");
  await w.click("초안 저장");
  await expect(w.button("초안 게시")).toBeEnabled();
  const viewer = await context.newPage();
  await viewer.goto(url + "?view=published");
  await expect(
    viewer.getByText("사용자에게 게시된 버전이 없습니다."),
  ).toBeVisible();
  await w.click("초안 게시");
  await w.confirm("이 버전 게시");
  await expect(w.row(1)).toContainText("게시됨");
  await w.menu(1, "버전 설명 편집");
  await w.note.fill("주문 건수 대시보드");
  await w.confirm("저장");
  await expect(w.row(1)).toContainText("주문 건수 대시보드");
  await w.enable("저장할 때마다 버전 설명 요청");
  await w.confirm("닫기");
  await page.reload();
  await expect(w.title).toHaveValue("주문 현황");
  await w.title.fill("출고 전 확인");
  await page.getByText("비교 차트", { exact: true }).first().click();
  await page.getByPlaceholder("(기본 라벨)").fill("상태별 주문 금액");
  await page
    .locator("label")
    .filter({ hasText: "집계" })
    .last()
    .getByRole("combobox")
    .click();
  await page.getByRole("option", { name: "합계", exact: true }).click();
  await w.click("초안 저장");
  await w.note.fill("상태별 금액 합계로 변경");
  await w.confirm("저장");
  await expect(w.button("초안 게시")).toBeEnabled();
  await w.click("버전");
  await expect(w.row(2)).toContainText("상태별 금액 합계로 변경");
  await expect(w.row(1)).toContainText("게시됨");
  await w.confirm("변경 내역");
  await expect(w.dialog.getByText("변경 항목 2개")).toBeVisible();
  await w.dialog.getByRole("button", { name: /상태별 주문 금액/ }).click();
  await expect(w.dialog.getByText("합계", { exact: true })).toBeVisible();
  await expect(w.diff).toContainText('"metric": "sum"');
  await expect(w.diff).not.toContainText("actionApiName");
  await w.confirm("비교 방향 바꾸기");
  await expect(w.dialog.getByLabel("기준 버전")).toHaveValue("2");
  await expect(w.dialog.getByLabel("비교 버전")).toHaveValue("1");
  await expect(w.diff).toContainText("출고 전 확인");
  await w.confirm("닫기");
  await w.click("버전");
  await w.click("버전 1 보기");
  await expect(page.getByText(/버전 1 · 현재 게시된 버전입니다/)).toBeVisible();
  await expect(w.button("초안 저장")).toHaveCount(0);
  await w.click("편집으로 돌아가기");
  await expect(w.title).toHaveValue("출고 전 확인");
  await viewer.setViewportSize({ width: 390, height: 844 });
  await viewer.reload();
  await expect(
    viewer.getByRole("heading", { name: "주문 현황", exact: true }),
  ).toBeVisible();
  await expect(viewer.getByText("상태별 주문 금액")).toHaveCount(0);
  await expect(workshop(viewer).button("버전")).toHaveCount(0);
  expect(
    await viewer
      .locator("[data-workshop-runtime]")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});

test("publish and restore point to different revisions until automatic publication is explicitly enabled", async ({
  page,
}) => {
  const w = workshop(page);
  await w.open(isolated());
  await w.title.fill("최초 화면");
  await w.click("변경사항 게시");
  await expect(page.getByText("게시 버전 1", { exact: true })).toBeVisible();
  await w.title.fill("다음 화면");
  await w.click("초안 저장");
  await expect(w.button("초안 게시")).toBeEnabled();
  await w.click("버전");
  await w.menu(2, "이 버전 게시");
  await w.confirm("이 버전 게시");
  await expect(w.row(2)).toContainText("게시됨");
  await w.menu(1, "이 버전으로 복원");
  await w.confirm("복원");
  await expect(w.title).toHaveValue("최초 화면");
  await w.click("버전");
  await expect(w.row(3)).toContainText("버전 1에서 복원");
  await expect(w.row(2)).toContainText("게시됨");
  await w.enable("저장할 때 자동 게시");
  await w.confirm("닫기");
  await expect(w.button("초안 저장")).toHaveCount(0);
  await w.title.fill("네 번째 화면");
  await w.click("변경사항 게시");
  await expect(page.getByText("게시 버전 4", { exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await w.click("버전");
  await expect(w.row(4)).toContainText("게시됨");
  await expect(
    w.dialog.getByRole("switch", { name: "저장할 때 자동 게시" }),
  ).toBeChecked();
  await w.confirm("변경 내역");
  await expect(w.diff).toContainText("네 번째 화면");
  expect(
    await w.dialog.evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
});

test("page widgets share one live read, show no placeholder totals, and never publish on preview", async ({
  page,
}) => {
  const w = workshop(page);
  await w.open(isolated());
  await w.template();
  const writes: string[] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (
      request.method() === "POST" &&
      (path.includes("/workshop/") || path.endsWith("/resources/register"))
    )
      writes.push(path);
  });
  let calls = 0;
  let release!: () => void;
  const latch = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/objects/Order/query", async (route) => {
    calls++;
    if (calls === 1) await latch;
    if (calls === 2) {
      return route.fulfill({
        status: 403,
        json: {
          detail: {
            code: "PERMISSION_DENIED",
            message: "forbidden",
            details: {},
            request_id: "test-denied",
          },
        },
      });
    }
    await route.continue();
  });
  const metric = page.locator('[data-workshop-widget="metricCard"]').first();
  const table = page.locator('[data-workshop-widget="objectTable"]').first();
  await w.click("사용자 화면 보기");
  try {
    await expect(metric).toContainText("업무를 불러오고 있습니다");
    await expect(metric).not.toContainText("합계");
    await expect.poll(() => calls).toBe(1);
  } finally {
    release();
  }
  await expect(table).toContainText(/총 [1-9]\d*건/);
  await expect(metric).toContainText("합계");
  expect(calls).toBe(1);
  await w.click("AI FDE 검토");
  await w.click("사용자 미리보기");
  await expect(metric).toContainText("이 업무를 볼 권한이 없습니다");
  await expect(metric).not.toContainText("합계");
  await expect(table).not.toContainText(/총 [1-9]\d*건/);
  await metric.getByRole("button", { name: "다시 시도" }).click();
  await expect(table).toContainText(/총 [1-9]\d*건/);
  await expect(metric).toContainText("합계");
  expect(calls).toBe(3);
  expect(writes).toEqual([]);
});

test("two tabs keep the rejected local draft until the editor explicitly discards it", async ({
  page,
  context,
}) => {
  const url = isolated();
  const a = workshop(page);
  const b = workshop(await context.newPage());
  await a.open(url);
  await a.title.fill("공통 시작점");
  await a.click("초안 저장");
  await expect(a.button("초안 게시")).toBeEnabled();
  await b.open(url);
  await expect(b.title).toHaveValue("공통 시작점");
  await b.title.fill("내 미저장 화면");
  await a.title.fill("다른 창에서 저장한 화면");
  await a.click("초안 저장");
  await expect(a.button("초안 저장")).toBeDisabled();
  await expect(a.button("초안 게시")).toBeEnabled();
  await b.click("초안 저장");
  await b.click("최신 버전과 비교");
  await expect(b.diff).toContainText("내 미저장 화면");
  await expect(b.diff).toContainText("다른 창에서 저장한 화면");
  await b.confirm("닫기");
  await expect(b.title).toHaveValue("내 미저장 화면");
  await expect(b.button("초안 저장")).toBeDisabled();
  await b.click("최신 버전과 비교");
  await b.confirm("최신 버전 불러오기");
  await b.confirm("내 편집본 버리고 불러오기");
  await expect(b.title).toHaveValue("다른 창에서 저장한 화면");
  await b.click("버전");
  await expect(b.row(2)).toContainText("최신");
  await expect(b.row(3)).toHaveCount(0);
});

test("a lost save response is retried exactly while later changes remain editable", async ({
  page,
}) => {
  const w = workshop(page);
  await w.open(isolated());
  const sends: { key: string; body: string | null }[] = [];
  await page.route("**/api/workshop/modules/*/versions", async (route) => {
    const request = route.request();
    sends.push({
      key: request.headers()["idempotency-key"],
      body: request.postData(),
    });
    if (sends.length === 1) {
      const result = await route.fetch();
      expect(result.ok()).toBeTruthy();
      return route.abort("failed");
    }
    await route.continue();
  });
  await w.title.fill("저장한 내용");
  await w.click("초안 저장");
  await expect(w.button("같은 요청 다시 확인")).toBeEnabled();
  await w.title.fill("응답을 기다리는 동안 수정");
  await w.click("같은 요청 다시 확인");
  await expect(w.button("초안 저장")).toBeEnabled();
  await expect(w.title).toHaveValue("응답을 기다리는 동안 수정");
  expect(sends).toHaveLength(2);
  expect(sends[0].key).toBeTruthy();
  expect(sends[1]).toEqual(sends[0]);
  await w.click("초안 저장");
  await expect(w.button("초안 게시")).toBeEnabled();
  expect(sends[2].key).not.toEqual(sends[0].key);
  await w.click("버전");
  await expect(w.row(2)).toContainText("최신");
  await expect(w.row(3)).toHaveCount(0);
  await w.confirm("변경 내역");
  await expect(w.diff).toContainText("저장한 내용");
  await expect(w.diff).toContainText("응답을 기다리는 동안 수정");
});

test("a template round trip and sibling insertion do not mark retained widgets as changed or moved", () => {
  const first = {
    id: "chart",
    kind: "barChart",
    config: { objectApiName: "Order", metric: "count" },
  };
  const table = { id: "table", kind: "objectTable", objectApiName: "Order" };
  const layout = (items: unknown[]) => ({
    pages: [{ id: "orders", sections: [{ id: "left", widgets: items }] }],
  });
  const base = layout([first, table]);
  const alias = { ...first, objectApiName: "Order", actionApiName: null };
  const migrated = {
    id: "table",
    kind: "objectTable",
    config: { objectApiName: "Order" },
  };
  const added = { id: "total", kind: "metricCard", config: {} };
  const after = layout([added, alias, migrated]);
  expect(layoutChanges(base, after).map((c) => [c.key, c.kinds])).toEqual([
    ["widgets/total", ["added"]],
  ]);
  expect(layoutChanges(after, base).map((c) => [c.key, c.kinds])).toEqual([
    ["widgets/total", ["removed"]],
  ]);
  expect(
    layoutChanges(base, layout([migrated, alias])).map((c) => c.kinds),
  ).toEqual([["moved"], ["moved"]]);
  const changed = {
    ...alias,
    config: { objectApiName: "Customer", metric: "count" },
  };
  expect(
    layoutChanges(base, layout([changed, table])).map((c) => c.fields),
  ).toEqual([["config"]]);
});

test("rechecking a confirmed save only reloads, and a later history denial clears the private editor", async ({
  page,
}) => {
  const w = workshop(page);
  const url = isolated();
  await w.open(url);
  let reloading = false;
  let saves = 0;
  let blockHistory = false;
  await page.route("**/api/workshop/modules/**", async (route) => {
    const request = route.request();
    const endpoint = new URL(request.url());
    if (request.method() === "POST") {
      saves++;
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      if (saves === 1) reloading = true;
      return route.fulfill({ response });
    }
    if (reloading) {
      reloading = false;
      return route.abort("failed");
    }
    if (blockHistory && endpoint.searchParams.has("version")) {
      return route.fulfill({
        status: 403,
        json: {
          detail: {
            code: "PERMISSION_DENIED",
            message: "editor access revoked",
            details: {},
            request_id: "test-revocation",
          },
        },
      });
    }
    return route.continue();
  });
  await w.title.fill("편집자 한정 첫 화면");
  await w.click("초안 저장");
  await w.click("같은 요청 다시 확인");
  await expect(w.button("초안 게시")).toBeEnabled();
  expect(saves).toBe(1);
  await w.title.fill("편집자 한정 두 번째 화면");
  await w.click("초안 저장");
  await expect(w.button("초안 게시")).toBeEnabled();
  expect(saves).toBe(2);
  await w.click("버전");
  await expect(w.row(2)).toContainText("최신");
  blockHistory = true;
  await w.confirm("변경 내역");
  await expect(
    page.getByText("현재 이 앱을 열 수 있는 권한이 없습니다."),
  ).toBeVisible();
  await expect(w.dialog).toHaveCount(0);
  await expect(w.title).toHaveCount(0);
  await expect(page.getByText(/편집자 한정/)).toHaveCount(0);
  await expect(w.button("버전")).toHaveCount(0);
});
