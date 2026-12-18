import {
  foundryLiteActionInputText,
  foundryLiteActionInputType,
  foundryLiteActionInputValue,
} from "@foundry-lite/sdk/action-values";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { FoundryLiteActionParameterField } from "@foundry-lite/sdk/react";

function SelectField({
  field,
  change,
}: {
  field: FoundryLiteActionParameterField;
  change: (value: unknown) => void;
}) {
  const index = field.options.findIndex((value) =>
    Object.is(value, field.value),
  );
  return (
    <select
      aria-label={field.label}
      className="w-full rounded border bg-white px-2 py-1.5 text-xs"
      value={index < 0 ? "" : String(index)}
      onChange={(event) =>
        change(
          event.currentTarget.value === ""
            ? undefined
            : field.options[Number(event.currentTarget.value)],
        )
      }
    >
      <option value="">선택하세요</option>
      {field.options.map((value, i) => (
        <option key={i} value={i}>
          {String(value)}
        </option>
      ))}
    </select>
  );
}

export function ActionParameterInput({
  field,
  onChange,
}: {
  field: FoundryLiteActionParameterField;
  onChange: (value: unknown) => void;
}) {
  if (field.inputKind === "select")
    return <SelectField field={field} change={onChange} />;
  if (field.inputKind === "checkbox") {
    return (
      <Checkbox
        aria-label={field.label}
        checked={field.value === true}
        onCheckedChange={(checked) => onChange(checked === true)}
      />
    );
  }
  if (field.inputKind === "number" || field.dataType === "double") {
    return (
      <Input
        aria-label={field.label}
        type="number"
        className="h-8 text-xs"
        value={field.hasValue ? String(field.value) : ""}
        onChange={(event) =>
          onChange(
            event.target.value === "" ? undefined : Number(event.target.value),
          )
        }
      />
    );
  }
  if (field.dataType === "decimal") {
    return (
      <Input
        aria-label={field.label}
        type="text"
        inputMode="decimal"
        className="h-8 text-xs"
        value={typeof field.value === "string" ? field.value : ""}
        onChange={(event) =>
          onChange(
            foundryLiteActionInputValue(field.dataType, event.target.value),
          )
        }
      />
    );
  }
  if (
    field.dataType === "string" &&
    typeof field.value === "string" &&
    /[\r\n]/.test(field.value)
  ) {
    return (
      <Textarea
        aria-label={field.label}
        value={field.value}
        onChange={(event) => onChange(event.target.value || undefined)}
        className="min-h-16 text-xs"
      />
    );
  }
  if (field.inputKind === "json") {
    return (
      <Textarea
        aria-label={field.label}
        className="min-h-16 font-mono text-[11px]"
        value={
          typeof field.value === "string"
            ? field.value
            : JSON.stringify(field.value ?? "")
        }
        onChange={(event) => onChange(event.target.value)}
        placeholder="JSON 값"
      />
    );
  }
  return (
    <Input
      aria-label={field.label}
      type={foundryLiteActionInputType(field.dataType)}
      className="h-8 text-xs"
      value={foundryLiteActionInputText(field.dataType, field.value)}
      onChange={(event) =>
        onChange(
          foundryLiteActionInputValue(field.dataType, event.target.value),
        )
      }
    />
  );
}
