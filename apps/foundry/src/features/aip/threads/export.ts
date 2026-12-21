import type { AipSessionView } from "@foundry-lite/sdk";

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name.replace(/[\\/\u0000-\u001f]/g, "_");
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 20000);
}

// Export the visible exchange. Keep tool arguments, model traces and user instructions out.
export function transcript(view: AipSessionView) {
  const messages = view.events
    .filter((e) => e.type === "userMessage" || e.type === "assistantMessage")
    .map(({ type, data, createdAt }) => ({
      role: type === "assistantMessage" ? "assistant" : "user",
      at: createdAt,
      text: data.message || "",
      ...(data.output ? { output: data.output } : {}),
      citations: (data.references || []).flatMap((id) => {
        const item = data.sources?.find((s) => s.contextId === id);
        if (!item) return [];
        return [
          {
            label: item.pdf
              ? item.pdf.title + " · p. " + item.pdf.page
              : item.ref,
            version: item.version,
          },
        ];
      }),
    }));
  return {
    application:
      view.session.origin === "workshop"
        ? "Workshop AIP Chatbot"
        : "AIP Threads",
    name: view.name,
    model: view.model.alias,
    updatedAt: view.session.updatedAt,
    messages,
  };
}

export async function exportThread(view: AipSessionView, type: "json" | "pdf") {
  const value = transcript(view);
  const prefix =
    view.session.origin === "workshop" ? "workshop-chat-" : "thread-";
  const name = prefix + view.session.id.slice(-10);
  if (type === "json") {
    saveBlob(
      new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
      name + ".json",
    );
    return;
  }
  const { exportPdf } = await import("./export-pdf");
  saveBlob(await exportPdf(value), name + ".pdf");
}
