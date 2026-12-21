import { PDFDocument } from "pdf-lib";
import type { transcript } from "./export";

type DocumentText = ReturnType<typeof transcript>;
const width = 1240;
const height = 1754;
const margin = 98;

function lines(ctx: CanvasRenderingContext2D, text: string) {
  const list: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let carry = "";
    for (const token of line.split(/(\s+)/)) {
      if (carry && ctx.measureText(carry + token).width > width - margin * 2) {
        list.push(carry);
        carry = "";
      }
      if (ctx.measureText(token).width <= width - margin * 2) {
        carry += token;
        continue;
      }
      for (const char of token) {
        if (ctx.measureText(carry + char).width > width - margin * 2) {
          list.push(carry);
          carry = "";
        }
        carry += char;
      }
    }
    list.push(carry);
  }
  return list;
}

export async function exportPdf(value: DocumentText) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(value.name);
  const sheet = document.createElement("canvas");
  sheet.width = width;
  sheet.height = height;
  const ctx = sheet.getContext("2d")!;
  let y = 0;
  function reset() {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.font = "bold 24px sans-serif";
    ctx.fillStyle = "#285f9c";
    ctx.fillText(
      value.application + "  /  " + value.model,
      margin,
      90,
      width - 2 * margin,
    );
    ctx.font = "21px sans-serif";
    ctx.fillText(String(pdf.getPageCount() + 1), width - margin, height - 54);
    ctx.fillStyle = "#d9e3ee";
    ctx.fillRect(margin, 113, width - 2 * margin, 2);
    y = 177;
  }
  async function page() {
    const image = await pdf.embedJpg(sheet.toDataURL("image/jpeg", 0.92));
    pdf
      .addPage([620, 877])
      .drawImage(image, { x: 0, y: 0, width: 620, height: 877 });
    reset();
  }
  async function write(text: string, style: "label" | "body" | "source") {
    const font =
      style === "body"
        ? "25px sans-serif"
        : style === "label"
          ? "bold 24px sans-serif"
          : "22px sans-serif";
    ctx.font = font;
    for (const line of lines(ctx, text)) {
      if (y > height - margin) await page();
      ctx.fillStyle =
        style === "body"
          ? "#182331"
          : style === "label"
            ? "#334e7d"
            : "#566880";
      ctx.font = font;
      ctx.fillText(line, margin, y);
      y += style === "body" ? 39 : 35;
    }
  }
  reset();
  for (const msg of value.messages) {
    if (y > height - 200) await page();
    await write(
      (msg.role === "user" ? "나" : value.name) +
        "   ·   " +
        new Date(msg.at).toLocaleString("ko-KR"),
      "label",
    );
    await write(msg.text, "body");
    if (msg.output) await write(JSON.stringify(msg.output, null, 2), "body");
    for (const [i, source] of msg.citations.entries())
      await write("[" + String(i + 1) + "] " + source.label, "source");
    y += 37;
  }
  await page();
  return new Blob([new Uint8Array(await pdf.save())], {
    type: "application/pdf",
  });
}
