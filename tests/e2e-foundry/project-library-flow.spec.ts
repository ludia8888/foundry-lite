import { expect, type Page, test } from "@playwright/test";

const api =
  process.env.FOUNDRY_LITE_E2E_API_BASE_URL ?? "http://127.0.0.1:8000";
const headers = {
  "X-Tenant-ID": "tenant-demo",
  "X-User-ID": "web-demo-operator",
  "X-Roles": "ops_manager,data_engineer,finance,aip_prompt_artifact_reader",
};

async function workspace(page: Page) {
  const key = "library-" + crypto.randomUUID();
  const setup = async (path: string, data: object) => {
    const response = await page.request.post(api + "/api/" + path, {
      headers: { ...headers, "Idempotency-Key": crypto.randomUUID() },
      data,
    });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  const { project } = await setup("projects", {
    displayName: "개인별 집계 " + key,
  });
  const folders = "projects/" + project.id + "/folders";
  const { folder: parent } = await setup(folders, {
    displayName: "주문 보고서",
  });
  const { folder: child } = await setup(folders, {
    displayName: "이번 주",
    parentFolderId: parent.id,
  });
  const { resource: file } = await setup("resources/register", {
    projectId: project.id,
    folderId: child.id,
    displayName: "주문 분석 " + key,
    resourceType: "report",
    sourceSurface: "workshop",
    sourceRef: key,
    metadata: {},
  });
  const projectUrl = "/projects?projectId=" + project.id;
  const parentUrl = projectUrl + "&folderId=" + parent.id;
  const fileUrl = projectUrl + "&folderId=" + child.id + "&rid=" + file.rid;
  const visitor = async () => {
    const response = await page.request.get(api + "/api/resources/browser", {
      headers: { ...headers, "X-User-ID": key },
    });
    expect(response.ok(), await response.text()).toBe(true);
    const data = await response.json();
    return data.items.some((r: { rid: string }) => r.rid === file.rid);
  };
  return { key, project, child, file, projectUrl, parentUrl, fileUrl, visitor };
}

test("project cover, tagged pinned files and user-specific access persist across navigation", async ({
  page,
}) => {
  const { key, projectUrl, fileUrl, file, visitor } = await workspace(page);
  const external: string[] = [];
  await page.route("https://example.invalid/**", (route) => {
    external.push(route.request().url());
    return route.abort();
  });
  await page.goto(projectUrl);
  await page
    .getByRole("button", { name: "프로젝트 편집", exact: true })
    .click();
  const editor = page.getByRole("dialog");
  await editor
    .getByLabel(/표지.*Markdown/)
    .fill(
      "# 주별 주문 분석\n\n[수익](https://example.invalid/report)\n\n![외부 이미지](https://example.invalid/track.png)\n\n<img src='https://example.invalid/raw'>\n\n[위험](javascript:alert(1))",
    );
  await editor.getByRole("button", { name: "미리보기" }).click();
  await expect(
    editor.getByRole("heading", { name: "주별 주문 분석" }),
  ).toBeVisible();
  await expect(editor.locator("img")).toHaveCount(0);
  await editor.getByRole("button", { name: "변경 사항 저장" }).click();
  await expect(editor).toHaveCount(0);
  await page.getByRole("button", { name: "표지", exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "주별 주문 분석" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "수익" })).toHaveAttribute(
    "href",
    "https://example.invalid/report",
  );
  await expect(page.locator("a[href^='javascript:']")).toHaveCount(0);
  expect(external).toEqual([]);
  await page.goto(fileUrl);
  await page.getByRole("button", { name: "정보 편집", exact: true }).click();
  await editor.getByPlaceholder("쉼표로 구분해 입력").fill(key + ",주문");
  await editor.getByLabel("프로젝트 상단에 고정").check();
  await editor.getByRole("button", { name: "변경 사항 저장" }).click();
  await expect(editor).toHaveCount(0);
  await page.goto("/projects");
  await page.getByPlaceholder(/모든 프로젝트/).fill(key);
  await page.getByRole("button", { name: /고정 항목/ }).click();
  const row = page.getByRole("row").filter({ hasText: file.displayName });
  await expect(row).toBeVisible();
  await expect(row.getByLabel("고정됨")).toBeVisible();
  await page.goto(fileUrl);
  await expect(
    page.getByRole("button", { name: "고정 해제", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "공유", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "프로젝트 공유" }),
  ).toBeVisible();
  expect(await visitor()).toBe(false);
  await page.getByLabel("공유 대상 ID").fill(key);
  await page.getByRole("button", { name: "권한 부여", exact: true }).click();
  const revoke = page.getByRole("button", { name: key + " 권한 회수" });
  await expect(revoke).toBeVisible();
  expect(await visitor()).toBe(true);
  await revoke.click();
  await page.getByRole("button", { name: "회수 확인" }).click();
  await expect(revoke).toHaveCount(0);
  expect(await visitor()).toBe(false);
});

test("nested folders exclude cyclic destinations and restore their original contents", async ({
  page,
}) => {
  const { parentUrl, fileUrl, file } = await workspace(page);
  await page.goto(parentUrl);
  await page.getByRole("button", { name: "폴더 이동", exact: true }).click();
  const modal = page.getByRole("dialog");
  await expect(
    modal.getByRole("option", { name: /이번 주|주문 보고서/ }),
  ).toHaveCount(0);
  await modal.getByRole("button", { name: "취소" }).click();
  await page.getByRole("button", { name: "폴더 휴지통으로" }).click();
  await expect(modal).toContainText("파일 1개");
  await modal.getByRole("button", { name: "폴더와 내용 이동" }).click();
  await expect(modal).toHaveCount(0);
  await page.getByRole("button", { name: /^휴지통/ }).click();
  const removed = page.getByRole("row").filter({ hasText: file.displayName });
  await expect(removed).toBeVisible();
  await page
    .getByRole("row")
    .filter({ hasText: "주문 보고서" })
    .getByRole("button", { name: "복원" })
    .click();
  await expect(removed).toHaveCount(0);
  await page.goto(fileUrl);
  await expect(
    page.getByRole("button", { name: "정보 편집", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("row").filter({ hasText: file.displayName }),
  ).toBeVisible();
});

test("saved object set links stay within the selected scope on reload", async ({
  page,
}) => {
  const name = "북부 고객 " + Date.now();
  const response = await page.request.post(api + "/api/object-sets", {
    headers,
    data: { name, objectType: "Customer", setType: "static", ids: ["C-101"] },
  });
  expect(response.ok(), await response.text()).toBe(true);
  const { id } = await response.json();
  const views: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname === "/api/object-sets")
      views.push(url.searchParams.get("view") ?? "");
  });
  await page.goto("/projects");
  const file = page.getByRole("row").filter({ hasText: name });
  await expect(file).toBeVisible();
  expect(new Set(views)).toEqual(new Set(["summary"]));
  await file.getByRole("button", { name }).press("Enter");
  await expect(page).toHaveURL(/\/objects\?objectSet=/);
  expect(new URL(page.url()).searchParams.get("objectSet")).toBe(id);
  await page.reload();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Blue River Retail/ }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /객체 열기: Customer Acme Supply/ }),
  ).toHaveCount(0);
  await page.goto("/objects?objectSet=no-such-set");
  await expect(
    page.getByText(/해당 객체 유형이나 공유 조건을 확인할 수 없습니다/),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /객체 열기:/ })).toHaveCount(0);
});

test("dataset bookmark uses the selected folder and opens only its checked destination", async ({
  page,
}) => {
  const { projectUrl, parentUrl, child } = await workspace(page);
  await page.goto(parentUrl);
  await page.getByRole("button", { name: "참조 추가", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("searchbox")
    .or(dialog.getByLabel("참조할 원본 검색"))
    .fill("clean.orders");
  await dialog.getByRole("button", { name: /clean\.orders/ }).click();
  await dialog.getByLabel("저장할 폴더").selectOption(child.id);
  await dialog.getByLabel("표시 이름").fill("동기화한 주문");
  await dialog.getByRole("button", { name: "참조 추가" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "원본 데이터셋 열기" }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get("folderId")).toBe(child.id);
  await page.getByRole("button", { name: "원본 데이터셋 열기" }).click();
  await expect(page).toHaveURL(/\/datasets\?ref=clean\.orders/);
  await page.goto(projectUrl + "&view=references");
  const table = page.getByRole("table");
  const link = table.getByRole("button", { name: "동기화한 주문" });
  await expect(link).toBeVisible();
  await expect(table.getByRole("row")).toHaveCount(2);
  await link.dblclick();
  await expect(page).toHaveURL(/\/datasets\?ref=clean\.orders/);
  await page.goBack();
  await expect(link).toBeVisible();
  await page.goto("/projects?reference=unavailable");
  await expect(
    page.getByRole("heading", { name: "원본을 열 수 없습니다" }),
  ).toBeVisible();
});

test("a project file reference survives reload and detects a trashed origin", async ({
  page,
}) => {
  const src = await workspace(page);
  const dst = await workspace(page);
  await page.goto(dst.projectUrl);
  await page.getByRole("button", { name: /^참조 \d+/ }).click();
  // Both panels offer the same trigger. Wait for the references panel to own it.
  await expect(page.getByRole("heading", { name: "참조", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "참조 추가" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "다른 프로젝트의 파일" }).click();
  await dialog.getByLabel("참조할 원본 검색").fill(src.key);
  await dialog
    .getByRole("button", { name: new RegExp(src.file.displayName) })
    .click();
  await dialog.getByLabel("표시 이름").fill("다른 팀의 주문 자료");
  await dialog.getByRole("button", { name: "참조 추가" }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const open = page.getByRole("button", { name: "원본 파일 열기" });
  await open.click();
  await expect(
    page.getByRole("row").filter({ hasText: src.file.displayName }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get("rid")).toBe(src.file.rid);
  const response = await page.request.post(
    api + "/api/resources/" + src.file.rid + "/trash",
    { headers: { ...headers, "Idempotency-Key": crypto.randomUUID() } },
  );
  expect(response.ok(), await response.text()).toBe(true);
  await page.goto(dst.projectUrl + "&view=references");
  await page
    .getByRole("row")
    .filter({ hasText: "다른 팀의 주문 자료" })
    .click();
  await open.click();
  await expect(
    page.getByRole("heading", { name: "원본을 열 수 없습니다" }),
  ).toBeVisible();
});

test("access graph reflects live grants, keyboard navigation, search and inherited file visibility", async ({
  page,
}) => {
  const { projectUrl, key, file } = await workspace(page);
  await page.goto(projectUrl);
  await page
    .getByRole("button", { name: "접근 권한 그래프", exact: true })
    .click();
  const graph = page.getByRole("region", { name: "접근 권한 그래프" });
  const details = graph.getByRole("region", { name: "선택한 연결 정보" });
  await graph
    .getByRole("button", { name: "사용자 web-demo-operator" })
    .press("Enter");
  await expect(details).toContainText("web-demo-operator · 소유자");
  await details.getByRole("button", { name: "권한 관리" }).click();
  await page.getByLabel("공유 대상 ID").fill(key);
  await page.getByRole("button", { name: "권한 부여", exact: true }).click();
  await expect(
    graph.getByRole("button", { name: "사용자 " + key }),
  ).toBeVisible();
  await page.getByRole("button", { name: "공유 닫기" }).click();
  const search = graph.getByLabel("권한 그래프에서 찾기");
  await search.fill("뷰어");
  await graph.getByRole("button", { name: "사용자 " + key }).click();
  await expect(details).toContainText(key + " · 뷰어");
  await expect(
    graph.getByRole("button", { name: "사용자 web-demo-operator" }),
  ).toHaveCount(0);
  await details.getByRole("button", { name: "권한 관리" }).click();
  await page.getByRole("button", { name: key + " 권한 회수" }).click();
  await page.getByRole("button", { name: "회수 확인" }).click();
  await expect(graph.getByText("표시할 연결이 없습니다.")).toBeVisible();
  await expect(details).not.toContainText(key + " · 뷰어");
  await page.getByRole("button", { name: "공유 닫기" }).click();
  await graph.getByRole("button", { name: "연결된 파일" }).click();
  await graph.getByRole("button", { name: "파일 " + file.displayName }).click();
  await expect(details).toContainText("권한 상속");
  await details.getByRole("link", { name: "파일 보기" }).click();
  await expect(
    page.getByRole("button", { name: "정보 편집", exact: true }),
  ).toBeVisible();
  expect(new URL(page.url()).searchParams.get("rid")).toBe(file.rid);
});
