import { getDocument, GlobalWorkerOptions } from "pdfjs-dist";
import workerURL from "pdfjs-dist/build/pdf.worker.min.mjs?url";

GlobalWorkerOptions.workerSrc = workerURL;
export { getDocument };

export async function validateUpload(file: File) {
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    useWasm: false,
    useWorkerFetch: false,
    maxImageSize: 16000000,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 600) throw Error("600페이지 이하의 PDF를 선택하세요.");
    let count = 0;
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      const text = await page.getTextContent();
      count += text.items.reduce(
        (n, part) => n + ("str" in part ? part.str.trim().length : 0),
        0,
      );
      page.cleanup();
      if (count > 1000000) throw Error("100만 자 이하의 PDF를 선택하세요.");
    }
    if (!count)
      throw Error(
        "선택 가능한 글자가 없습니다. 이미지나 스캔본은 지원하지 않습니다.",
      );
  } finally {
    await task.destroy();
  }
}
