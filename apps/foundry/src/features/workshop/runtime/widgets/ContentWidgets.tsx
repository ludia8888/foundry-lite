import { WidgetFrame, type WidgetRuntimeProps } from "./widget-kit";

/** `**bold**` 인라인 마크업을 <strong>으로 렌더한다. */
function renderInline(text: string) {
  const segments = text.split("**");
  return segments.map((segment, index) =>
    index % 2 === 1 ? (
      <strong key={index} className="font-semibold text-[#1c2127]">
        {segment}
      </strong>
    ) : (
      <span key={index}>{segment}</span>
    ),
  );
}

type MarkdownBlock =
  | { kind: "h1" | "h2" | "h3" | "p"; text: string }
  | { kind: "ul"; items: string[] };

/** 마크다운 문자열을 블록 배열로 파싱한다 (의존성 없는 경량 파서). */
function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.split("\n");
  const blocks: MarkdownBlock[] = [];
  let listItems: string[] = [];

  const flushList = () => {
    if (listItems.length > 0) {
      blocks.push({ kind: "ul", items: listItems });
      listItems = [];
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.startsWith("- ")) {
      listItems.push(line.slice(2));
      continue;
    }
    flushList();
    if (line.trim() === "") continue;
    if (line.startsWith("### ")) {
      blocks.push({ kind: "h3", text: line.slice(4) });
    } else if (line.startsWith("## ")) {
      blocks.push({ kind: "h2", text: line.slice(3) });
    } else if (line.startsWith("# ")) {
      blocks.push({ kind: "h1", text: line.slice(2) });
    } else {
      blocks.push({ kind: "p", text: line });
    }
  }
  flushList();
  return blocks;
}

/** 마크다운 텍스트를 sanitized JSX로 렌더하는 위젯. */
export function MarkdownWidget(props: WidgetRuntimeProps) {
  const text = props.widget.config.text;

  if (!text || text.trim() === "") {
    return (
      <WidgetFrame borderless>
        <div className="p-3 text-[12px] text-[#8f99a8]">
          마크다운 텍스트를 입력하세요.
        </div>
      </WidgetFrame>
    );
  }

  const blocks = parseMarkdown(text);

  return (
    <WidgetFrame borderless>
      <div className="space-y-2 p-3">
        {blocks.map((block, index) => {
          if (block.kind === "h1") {
            return (
              <h1 key={index} className="text-[16px] font-bold text-[#1c2127]">
                {renderInline(block.text)}
              </h1>
            );
          }
          if (block.kind === "h2") {
            return (
              <h2
                key={index}
                className="text-[14px] font-semibold text-[#1c2127]"
              >
                {renderInline(block.text)}
              </h2>
            );
          }
          if (block.kind === "h3") {
            return (
              <h3
                key={index}
                className="text-[13px] font-semibold text-[#1c2127]"
              >
                {renderInline(block.text)}
              </h3>
            );
          }
          if (block.kind === "ul") {
            return (
              <ul
                key={index}
                className="list-disc pl-4 text-[12px] text-[#404854]"
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>{renderInline(item)}</li>
                ))}
              </ul>
            );
          }
          return (
            <p
              key={index}
              className="text-[12px] leading-relaxed text-[#404854]"
            >
              {renderInline(block.text)}
            </p>
          );
        })}
      </div>
    </WidgetFrame>
  );
}

/** 섹션 제목 헤딩 위젯 (프레임/보더 없음). */
export function SectionHeaderWidget(props: WidgetRuntimeProps) {
  const text = props.widget.config.text || "섹션 제목";
  return (
    <div className="px-1 py-1">
      <h3 className="text-[15px] font-bold text-[#1c2127]">{text}</h3>
    </div>
  );
}

/** 수평 구분선 위젯 (프레임 없음). */
export function DividerWidget(_props: WidgetRuntimeProps) {
  return (
    <div className="py-2">
      <div className="h-px w-full bg-[#d5dce1]" />
    </div>
  );
}

export {AipChatbotWidget} from "./AipChatbotWidget";
