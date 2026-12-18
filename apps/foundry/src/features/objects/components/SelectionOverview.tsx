import type { GenericObject } from "@foundry-lite/sdk";
import { ArrowUpRight, Link2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useObjectLinks } from "../hooks/use-object-links";
import { objectTitle } from "../lib/explorer-model";
import {
  previewValues,
  isUnavailable,
  type PreviewData,
} from "../lib/selection-preview";
import { LinksSection } from "./LinksSection";
import { SelectionValues, showValue } from "./SelectionValues";

const sections = { overview: "개요", properties: "속성", links: "연결 객체" };
type Section = keyof typeof sections;
type Props = {
  data: PreviewData;
  rows: GenericObject[];
  section: Section;
  setSection: (section: Section) => void;
  onlyDifferent: boolean;
  setDifferent: (selected: boolean) => void;
};
function Related({ row, data }: { row: GenericObject; data: PreviewData }) {
  const links = useObjectLinks(row, data.view);
  return (
    <section className="min-w-0 space-y-1.5">
      <button
        type="button"
        className="flex w-full items-center gap-1 text-left text-xs font-medium text-blue-700 hover:underline"
        onClick={() => data.onOpen(row)}
      >
        <span className="truncate">{objectTitle(row, data.view)}</span>
        <ArrowUpRight size={13} />
      </button>
      <LinksSection linksState={links} onOpenLinked={data.onOpen} />
    </section>
  );
}
function Summary({ rows, data }: Pick<Props, "rows" | "data">) {
  const items = previewValues(rows, data.view)
    .filter(
      ({ property, values }) =>
        !property.isPrimaryKey &&
        property.apiName !== data.view.objectType.titleProperty &&
        values.every(
          (v) =>
            v != null && typeof v !== "object" && v !== "" && !isUnavailable(v),
        ),
    )
    .slice(0, 3);
  if (!items.length) return null;
  return (
    <div className="@container">
      <div
        className={cn(
          "mx-2.5 mb-3 grid gap-3",
          rows.length === 2 && "grid-cols-2 @max-[590px]:hidden",
        )}
      >
        {rows.map((row, i) => (
          <dl
            key={row.objectId}
            className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded border border-slate-200 bg-[#e9f1f7] px-3 py-2.5"
          >
            {items.map(({ property, values }) => (
              <div key={property.apiName} className="min-w-0 flex-1">
                <dt
                  className="truncate text-[11px] text-[#526282]"
                  title={property.displayName}
                >
                  {property.displayName}
                </dt>
                <dd
                  title={showValue(values[i])}
                  className="truncate pt-0.5 text-[15px] font-medium tabular-nums text-[#1c2733] @[650px]:text-lg"
                >
                  {showValue(values[i])}
                </dd>
              </div>
            ))}
          </dl>
        ))}
      </div>
    </div>
  );
}

export function SelectionOverview({
  data,
  rows,
  section,
  setSection,
  onlyDifferent,
  setDifferent,
}: Props) {
  return (
    <>
      <div
        className="mx-2.5 mb-2 flex gap-4 border-b border-slate-300"
        role="group"
        aria-label="미리보기 정보"
      >
        {(Object.keys(sections) as Section[]).map((key) => (
          <button
            className={cn(
              "flex items-center gap-1 border-b-2 border-transparent py-1.5 text-xs font-medium hover:text-blue-700",
              key === section
                ? "border-blue-600 text-blue-700"
                : "text-slate-600",
            )}
            key={key}
            type="button"
            aria-pressed={section === key}
            onClick={() => setSection(key)}
          >
            {key === "links" && <Link2 size={13} />} {sections[key]}
          </button>
        ))}
      </div>
      {section === "links" ? (
        <div className="@container">
          <div
            className={cn(
              "grid gap-3 px-2.5 pb-4",
              rows.length === 2 && "@[545px]:grid-cols-2",
            )}
          >
            {rows.map((row) => (
              <Related key={row.objectId} row={row} data={data} />
            ))}
          </div>
        </div>
      ) : (
        <>
          {section === "overview" && !(onlyDifferent && rows.length === 2) && (
            <Summary rows={rows} data={data} />
          )}
          <SelectionValues
            data={data}
            rows={rows}
            onlyDifferent={onlyDifferent}
            setDifferent={setDifferent}
          />
        </>
      )}
    </>
  );
}
