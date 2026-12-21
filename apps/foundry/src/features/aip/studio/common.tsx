import {
  useCallback,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Link } from "react-router";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Clipboard,
  LoaderCircle,
  Sparkles,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  idempotencyKey,
  normalizeFoundryLiteError,
  type ResourceItem,
} from "@foundry-lite/sdk";
import {
  builderHome,
  logicHome,
  managerHome,
  chatbotHome,
  studioPath,
} from "@/lib/aip-paths";

export type StudioMode = "agent" | "manager" | "chatbot";
export const modes = {
  agent: { name: "Agent Builder", path: builderHome, noun: "agent" },
  manager: { name: "Agent Manager", path: managerHome, noun: "agent" },
  chatbot: {
    name: "AIP Chatbot Studio",
    path: chatbotHome,
    noun: "AIP Chatbot",
  },
};
export function fileUrl(item: ResourceItem) {
  return (
    studioPath(item.resourceType, item.sourceRef, item.operationsPath) ??
    "/projects?rid=" + encodeURIComponent(item.rid)
  );
}
export function timeLabel(raw?: string) {
  if (!raw) return "–";
  return new Date(raw).toLocaleString("ko-KR", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function errorText(error: unknown) {
  const e = normalizeFoundryLiteError(error);
  const messages: Record<number, string> = {
    401: "로그인이 필요합니다.",
    403: "현재 권한으로 열거나 변경할 수 없습니다.",
    404: "파일이나 기록을 찾지 못했습니다.",
    409: "데이터가 바뀌었습니다. 새로고침해 최신 상태를 확인하세요.",
    429: "요청이 많습니다. 잠시 후 다시 시도해 주세요.",
  };
  const detail = Array.isArray(e.details?.problems)
    ? e.details.problems.join(" ")
    : e.message;
  return (
    [messages[e.status], detail].filter(Boolean).join(" ") ||
    "처리 도중 오류가 발생했습니다."
  );
}

export function useCommandKey() {
  const last = useRef<{ payload: string; idempotencyKey: string } | null>(null);
  const key = useCallback((action: string, request: unknown) => {
    const payload = JSON.stringify([action, request]);
    if (last.current?.payload !== payload)
      last.current = {
        payload,
        idempotencyKey: idempotencyKey("studio", action),
      };
    return { idempotencyKey: last.current.idempotencyKey };
  }, []);
  const reset = useCallback(() => {
    last.current = null;
  }, []);
  return { key, reset };
}

export function Mark({ small = false }: { small?: boolean }) {
  return (
    <Link
      to="/aip"
      title="AIP 홈"
      aria-label="AIP 홈"
      className={"aip-mark " + (small ? "small" : "")}
    >
      <Sparkles size={small ? 15 : 19} strokeWidth={2.1} />
    </Link>
  );
}

export function IconButton({
  icon: Icon,
  label,
  ...rest
}: { icon: LucideIcon; label: string } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      {...rest}
      className={"aip-icon " + (rest.className ?? "")}
    >
      <Icon size={16} />
    </button>
  );
}

export function Copy({
  text,
  label = "Copy",
}: {
  text: string;
  label?: string;
}) {
  const [state, set] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <>
      <IconButton
        icon={state === "copied" ? Check : Clipboard}
        label={state === "copied" ? "Copied" : label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            set("copied");
            setTimeout(() => set("idle"), 1800);
          } catch {
            set("failed");
          }
        }}
      />
      {state === "failed" && (
        <input
          aria-label={label}
          readOnly
          value={text}
          onFocus={(e) => e.target.select()}
        />
      )}
    </>
  );
}

export function Busy({ children = "불러오는 중" }: { children?: ReactNode }) {
  return (
    <div role="status" className="aip-busy">
      <LoaderCircle size={16} className="animate-spin" />
      {children}
    </div>
  );
}

export function Issue({
  error,
  onRetry,
  onClose,
}: {
  error: unknown;
  onRetry?: () => void;
  onClose?: () => void;
}) {
  if (!error) return null;
  return (
    <div className="aip-issue" role="alert">
      <span>{typeof error === "string" ? error : errorText(error)}</span>
      {onRetry && (
        <button type="button" className="aip-link" onClick={onRetry}>
          다시 시도
        </button>
      )}
      {onClose && <IconButton icon={X} label="닫기" onClick={onClose} />}
    </div>
  );
}

export function Modal({
  title,
  detail,
  children,
  onClose,
  wide = false,
}: {
  title: string;
  detail?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        className={
          "aip-ui aip-modal " + (wide ? "sm:max-w-2xl" : "sm:max-w-md")
        }
      >
        <DialogTitle className="text-[15px] font-semibold">{title}</DialogTitle>
        <DialogDescription className={detail ? "text-xs" : "sr-only"}>
          {detail ?? title}
        </DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export function AppMenu({ mode }: { mode: StudioMode }) {
  return (
    <details className="aip-popup">
      <summary>
        {modes[mode].name}
        <ChevronDown size={13} />
      </summary>
      <nav className="aip-menu">
        {Object.values(modes).map((item) => (
          <Link key={item.path} to={item.path}>
            {item.name}
            <ArrowUpRight size={13} />
          </Link>
        ))}
        <Link to={logicHome}>
          AIP Logic
          <ArrowUpRight size={13} />
        </Link>
        <Link to="/aip">AIP 홈</Link>
        <Link to="/">전체 앱</Link>
      </nav>
    </details>
  );
}

export function CodeView({ value }: { value: unknown }) {
  return <pre className="aip-code">{JSON.stringify(value, null, 2)}</pre>;
}

export function FileHeader({
  mode,
  children,
  actions,
}: {
  mode: StudioMode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="aip-header">
      <Mark />
      <AppMenu mode={mode} />
      <div className="aip-breadcrumb">{children}</div>
      <div className="aip-row aip-h-actions">{actions}</div>
    </header>
  );
}

export function clockTime(at: string) {
  const date = new Date(at);
  return (
    date.toLocaleTimeString("en-GB", { hour12: false }) +
    "." +
    String(date.getMilliseconds()).padStart(3, "0")
  );
}
