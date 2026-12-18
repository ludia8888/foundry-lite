import { PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";
import type {
  AppDefinition,
  AppPage,
  AppSection,
  AppWidget,
  ModuleHeaderOptions,
} from "../lib/app-model";
import { ModuleHeaderProvider } from "./module-header-context";

type Props = {
  definition: AppDefinition;
  options: ModuleHeaderOptions;
  page: AppPage;
  onSelect: (id: string) => void;
  iconFor: (intent: AppPage["intent"]) => LucideIcon;
  renderWidget: (widget: AppWidget) => ReactNode;
  children: ReactNode;
};

const wide = "(min-width: 64rem)";
function observeWidth(update: () => void) {
  const query = window.matchMedia(wide);
  query.addEventListener("change", update);
  return () => query.removeEventListener("change", update);
}

const isDesktop = () => window.matchMedia(wide).matches;

function Pages({
  definition,
  page,
  iconFor,
  onSelect,
  vertical,
  icons,
}: Pick<Props, "definition" | "page" | "iconFor" | "onSelect"> & {
  vertical: boolean;
  icons: boolean;
}) {
  if (definition.pages.length < 2) return null;
  return (
    <nav
      aria-label="모듈 페이지"
      className={cn(
        "flex min-w-0 text-[13px] font-medium",
        vertical
          ? "w-full flex-col"
          : "max-w-full flex-nowrap self-stretch overflow-x-auto max-sm:text-xs",
      )}
    >
      {definition.pages.map((item) => {
        const Icon = iconFor(item.intent);
        const selected = item.id === page.id;
        return (
          <button
            type="button"
            key={item.id}
            onClick={() => onSelect(item.id)}
            title={item.name}
            aria-label={item.name}
            aria-current={selected ? "page" : undefined}
            className={cn(
              "flex min-h-10 shrink-0 items-center gap-2 border-transparent px-3 py-2 text-start focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-blue-500",
              vertical
                ? "border-l-[3px]"
                : "border-b-[3px] pt-[11px] max-sm:gap-1 max-sm:px-1.5",
              icons && "justify-center px-0",
              selected
                ? "border-blue-600 bg-blue-100 text-blue-900"
                : "hover:bg-slate-400/15",
            )}
          >
            <Icon size={17} className="shrink-0" />
            {!icons && (
              <span className={vertical ? "truncate" : "whitespace-nowrap"}>
                {item.name}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

function HeaderSlot({
  section,
  vertical,
  icons,
  renderWidget,
}: Pick<Props, "renderWidget"> & {
  section: AppSection;
  vertical: boolean;
  icons: boolean;
}) {
  const items = section.widgets.filter(
    (item) => !icons || item.kind === "buttonGroup",
  );
  if (!items.length) return null;
  return (
    <div
      className={cn(
        "flex min-w-0 max-w-full gap-2 text-slate-800",
        vertical
          ? "w-full flex-col px-2 py-2"
          : "flex-wrap items-center px-1 py-1",
        icons && "items-center px-0",
      )}
    >
      {items.map((widget) => (
        <div
          key={widget.id}
          className={cn(
            "min-w-0 max-w-full",
            !vertical && widget.kind === "searchBar" && "w-[min(16rem,50vw)]",
            vertical && !icons && "w-full",
          )}
        >
          {renderWidget(widget)}
        </div>
      ))}
    </div>
  );
}

function Header({
  definition,
  page,
  options,
  onSelect,
  iconFor,
  renderWidget,
  vertical,
}: Omit<Props, "children"> & { vertical: boolean }) {
  const { header } = definition;
  const [folded, setFolded] = useState(options.collapsedByDefault);
  const icons = vertical && options.collapsible && folded;
  const title = header.title.trim() || definition.name;
  const dark = options.tone === "navy";
  if (!header.visible)
    return definition.pages.length < 2 ? null : (
      <nav
        aria-label="모듈 페이지"
        className="flex shrink-0 justify-end border-b bg-white px-2 py-1"
      >
        <select
          className="max-w-full rounded border px-2 py-1 text-xs"
          aria-label="페이지 이동"
          value={page.id}
          onChange={(e) => onSelect(e.target.value)}
        >
          {definition.pages.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </nav>
    );
  const Toggle = icons ? PanelLeftOpen : PanelLeftClose;
  const slot = (section: AppSection) => (
    <HeaderSlot
      key={section.id}
      section={section}
      vertical={vertical}
      icons={icons}
      renderWidget={renderWidget}
    />
  );
  return (
    <header
      role="region"
      aria-label="모듈 헤더"
      data-orientation={vertical ? "vertical" : "horizontal"}
      className={cn(
        "flex shrink-0 overflow-auto border-slate-200 shadow-sm",
        vertical
          ? "flex-col border-r"
          : "max-h-[45%] flex-wrap items-center justify-between gap-x-2 border-b px-2",
        dark
          ? "bg-slate-900 text-white"
          : options.tone === "mist"
            ? "bg-slate-100 text-slate-800"
            : "bg-white text-slate-800",
      )}
      style={
        vertical
          ? { width: icons ? 48 : options.widthPx }
          : { minHeight: options.heightPx }
      }
    >
      <div
        className={cn(
          "flex min-w-0 max-w-full items-center gap-1",
          vertical ? "min-h-12 shrink-0 px-2" : "px-2 py-1",
          icons && "justify-center px-0",
        )}
      >
        {!icons && (
          <h1
            className={cn(
              "min-w-0 truncate text-base font-semibold tracking-tight",
              !vertical && "max-w-[min(22rem,68vw)]",
            )}
            title={title}
          >
            {title}
          </h1>
        )}
        {vertical && options.collapsible && (
          <button
            type="button"
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded hover:bg-slate-400/20",
              !icons && "ml-auto",
            )}
            aria-label={icons ? "헤더 펼치기" : "헤더 접기"}
            aria-expanded={!icons}
            title={icons ? title : "헤더 접기"}
            onClick={() => setFolded(!folded)}
          >
            <Toggle size={17} />
          </button>
        )}
      </div>
      <ModuleHeaderProvider value={icons ? "icons" : "full"}>
        {slot(header.slots.left)}
        <Pages
          definition={definition}
          page={page}
          onSelect={onSelect}
          iconFor={iconFor}
          vertical={vertical}
          icons={icons}
        />
        {slot(header.slots.center)}
        {vertical && <div className="flex-1" />}
        {slot(header.slots.right)}
      </ModuleHeaderProvider>
    </header>
  );
}

export function ModuleLayout({ children, ...props }: Props) {
  const { definition, page } = props;
  const desktop = useSyncExternalStore(observeWidth, isDesktop, () => true);
  const vertical =
    desktop &&
    definition.header.visible &&
    definition.shell.navigation === "sidebar";
  const title = definition.header.title.trim() || definition.name;
  useEffect(() => {
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
  return (
    <div className={cn("flex min-h-0 min-w-0 flex-1", !vertical && "flex-col")}>
      <Header {...props} vertical={vertical} />
      <div
        key={page.id}
        role="region"
        aria-label={page.name + " 내용"}
        className="min-h-0 min-w-0 flex-1 overflow-auto"
        style={{ backgroundColor: page.backgroundColor }}
      >
        <div
          className={cn(
            "mx-auto w-full",
            definition.shell.pageWidth === "contained" && "max-w-[1360px]",
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
