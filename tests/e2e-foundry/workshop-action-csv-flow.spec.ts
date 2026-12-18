import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  actionCsvTemplate,
  parseActionTable,
  readActionCsv,
} from "../../apps/foundry/src/features/objects/lib/action-table-csv";
import {
  batch,
  btn,
  buttonText,
  check,
  dialog,
  orders,
  path,
  show,
} from "./workshop-orders";

const two = [1001, 1002];
const review = (page: Page) => btn(dialog(page), "실행 조건 확인");
const open = (page: Page) => btn(dialog(page), "CSV 불러오기");
const popup = (page: Page) =>
  page.getByRole("dialog", { name: "CSV에서 값 가져오기" });
const picker = (page: Page) => popup(page).getByLabel("CSV 파일 선택");
const change = (page: Page) => btn(popup(page), "입력표에 반영");
const cell = (page: Page, index: number) =>
  dialog(page).getByRole("textbox", { name: "O-" + index + " · note" });
const choose = (page: Page, text: string | Buffer) =>
  picker(page).setInputFiles({
    name: "orders.csv",
    mimeType: "text/csv",
    buffer: typeof text === "string" ? Buffer.from(text) : text,
  });

async function loadSheet(page: Page) {
  const before = await orders(page);
  await show(page);
  for (const id of two) await check(page, id).check();
  await btn(batch(page), buttonText).click();
  await btn(dialog(page), "행마다 입력").click();
  const ids = two.map(
    (n) => before.find((item) => item.objectId === "O-" + n)!,
  );
  const version = ids.map((item) => item.objectVersion);
  return { before, ids, version };
}

function target(id: string, version: number, types: Record<string, string>) {
  return {
    object: { objectId: id, objectVersion: version },
    form: {
      parameterFields: Object.entries(types).map(([name, dataType]) => ({
        name,
        label: name,
        dataType,
        isVisible: true,
        isEditable: true,
      })),
    },
  };
}

test("CSV matches versions and canonical field types, preserves decimal strings and rejects unsafe templates", () => {
  const types = {
    label: "string",
    enabled: "boolean",
    units: "long",
    price: "decimal",
    rate: "double",
    day: "date",
    at: "timestamp",
  };
  const records = [target('O,"1"', 5, types)];
  const [columns, first] = readActionCsv(actionCsvTemplate(records));
  expect(first).toEqual(['O,"1"', "5", ...Array(7).fill("")]);
  const values = [
    '"O,""1"""',
    "5",
    '"new, label"',
    "False",
    "42",
    "000.0100",
    "-1.25",
    "2024-02-29",
    "2024-02-29T00:00:00Z",
  ];
  const parse = (fields: string[]) =>
    parseActionTable(columns.join(",") + "\n" + fields.join(","), records).get(
      'O,"1"',
    );
  expect(parse(values)).toEqual({
    label: "new, label",
    enabled: false,
    units: 42,
    price: "000.0100",
    rate: -1.25,
    day: "2024-02-29",
    at: "2024-02-29T00:00:00Z",
  });
  for (const [i, value] of [
    [3, "off"],
    [4, "3.2"],
    [4, "9007199254740993"],
    [5, "1..2"],
    [6, "Infinity"],
    [6, "0x01"],
    [7, "2026-02-29"],
    [8, "2026-03-01T10:00:00"],
  ] as const) {
    const invalid = [...values];
    invalid[i] = value;
    expect(() => parse(invalid)).toThrow(/2번째 행/);
  }
  for (const unsafe of ["=1+1", "  +1", "@formula", "-1", "\t", "－2", "X\nX"])
    expect(() => actionCsvTemplate([target(unsafe, 1, types)])).toThrow(
      /스프레드시트/,
    );
  for (const input of [
    'word"quote',
    '"closed"text',
    '"not closed',
    "note\0bad",
    Array(67).fill("cell").join(","),
    Array(502).fill("row").join("\n"),
  ])
    expect(() => readActionCsv(input)).toThrow();
});
test("a local file previews only changed cells, maps reversed ids and columns, invalidates a plan and commits once", async ({
  page,
}) => {
  const { before, ids, version } = await loadSheet(page);
  const nonce = randomUUID().slice(0, 6);
  const original = "기존 입력 " + nonce;
  for (const id of two) await cell(page, id).fill(original);
  await review(page).click();
  await expect(btn(dialog(page), "2개에 적용")).toBeEnabled();
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    btn(dialog(page), "CSV 양식").click(),
  ]);
  expect(file.suggestedFilename()).toBe("action-inputs.csv");
  const template = await readFile(await file.path(), "utf-8");
  expect(template.charCodeAt(0)).toBe(0xfeff);
  expect(template).not.toContain(original);
  expect(readActionCsv(template)).toEqual([
    ["objectId", "expectedObjectVersion", "note"],
    ...ids.map((o) => [o.objectId, String(o.objectVersion), ""]),
  ]);
  const outbound: string[] = [];
  page.on("request", (request) => {
    if (
      (request.postData() ?? "").includes(nonce) ||
      request.url().includes(path)
    )
      outbound.push(request.url());
  });
  await open(page).click();
  const left = '창고 A, 택배 "직송" ' + nonce,
    right = "오전 확인\n담당자 점검 " + nonce;
  const text = [
    "note,objectId,expectedObjectVersion",
    '"' + right + '",O-1002,' + version[1],
    '"' + left.replaceAll('"', '""') + '",O-1001,' + version[0],
  ].join("\r\n");
  await choose(page, text);
  const d = popup(page);
  await expect(d).toContainText("2개 항목 · 2칸 변경");
  const row = d.getByRole("row").filter({ hasText: "O-1001" });
  await expect(row).toContainText(original);
  await expect(row).toContainText(left);
  await change(page).click();
  await expect(d).toHaveCount(0);
  await expect(cell(page, 1001)).toHaveValue(left);
  await expect(cell(page, 1002)).toHaveValue(right);
  await expect(btn(dialog(page), "2개에 적용")).toHaveCount(0);
  expect(outbound).toEqual([]);
  expect(await orders(page)).toEqual(before);
  const plan = page.waitForRequest((r) =>
    r.url().endsWith(path + "preview-batch"),
  );
  await review(page).click();
  expect((await plan).postDataJSON().targets).toEqual(
    ids.map((o, i) => ({
      objectId: o.objectId,
      expectedObjectVersion: o.objectVersion,
      params: { note: i === 0 ? left : right },
    })),
  );
  await btn(dialog(page), "2개에 적용").click();
  await expect(dialog(page)).toContainText("2개 항목에 적용했습니다.");
  expect(
    outbound.filter((url) => url.endsWith(path + "apply-batch")),
  ).toHaveLength(1);
  const after = await orders(page);
  for (const [i, id] of ids.entries()) {
    const row = after.find((o) => o.objectId === id.objectId)!;
    expect(row.objectVersion).toBe(id.objectVersion + 1);
    expect(row.properties.operatorNote).toBe(i === 0 ? left : right);
  }
  expect(
    after.filter((o) => !ids.find((id) => id.objectId === o.objectId)),
  ).toEqual(
    before.filter((o) => !ids.find((id) => id.objectId === o.objectId)),
  );
});

test("structural, duplicate, stale, empty and malformed file errors keep the entire previous draft local", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const {
    before,
    version: [a, b],
  } = await loadSheet(page);
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(path)) writes.push(req.url());
  });
  await cell(page, 1001).fill("그대로 유지");
  const header = "objectId,expectedObjectVersion,note\n";
  const first = "O-1001," + a + ",첫 주문\n";
  const second = "O-1002," + b + ",다음 주문";
  await open(page).click();
  const d = popup(page);
  await choose(page, header + first + second);
  await expect(change(page)).toBeEnabled();
  const values: [string | Buffer, string][] = [
    [header + first + "O-1001," + a + ",다른 메모", "중복된 ID"],
    [header + first + "O-1003," + b + ",모르는 주문", "선택한 항목이 아닙니다"],
    [header + first + "O-1002," + (b + 1) + ",바뀐 주문", "버전이 다릅니다"],
    [header + first, "각각 한 번씩"],
    [header + first + "O-1002," + b + ",", "필수값과 입력 조건"],
    [header + first + "O-1002," + b + ",셀,초과", "열 개수"],
    [header + first + "O-1002," + b + ',"미완성', "따옴표"],
    ["objectId,note,note\n" + first + second, "열 이름"],
    [Buffer.from([255, 254, 208]), "UTF-8"],
    [Buffer.alloc(1024 * 1024 + 1, 65), "1MB"],
  ];
  for (const [content, message] of values) {
    await choose(page, content);
    await expect(d.getByRole("alert")).toContainText(message);
    await expect(change(page)).toBeDisabled();
    await expect(d.getByRole("table")).toHaveCount(0);
  }
  await choose(page, header + first + second);
  await expect(change(page)).toBeEnabled();
  expect(
    await d.evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBeLessThanOrEqual(1);
  await btn(d, "취소").click();
  await expect(cell(page, 1001)).toHaveValue("그대로 유지");
  await expect(cell(page, 1002)).toHaveValue("");
  expect(await orders(page)).toEqual(before);
  expect(writes).toEqual([]);
});
