export function safeCastTypeFor(sourceType: string): string {
  const normalized = sourceType.trim().toLowerCase();
  if (["string", "text", "utf8"].includes(normalized)) return "VARCHAR";
  if (["int", "integer", "int32", "int64", "long"].includes(normalized))
    return "BIGINT";
  if (["number", "float", "float32", "float64", "double"].includes(normalized))
    return "DOUBLE";
  if (["bool", "boolean"].includes(normalized)) return "BOOLEAN";
  if (normalized === "date") return "DATE";
  if (
    ["datetime", "timestamp", "timestamp with time zone"].includes(normalized)
  )
    return "TIMESTAMP";
  const upper = sourceType.trim().toUpperCase();
  return /^[A-Z][A-Z0-9_]*(\([0-9]+(,[0-9]+)?\))?$/.test(upper)
    ? upper
    : "VARCHAR";
}
