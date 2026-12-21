import { createContext, useContext, useState } from "react";
import { validName } from "./values";

export const Reserved = createContext<ReadonlySet<string>>(new Set());

export function VariableName({
  value,
  change,
  label,
}: {
  value: string;
  change: (next: string) => void;
  label?: string;
}) {
  const taken = useContext(Reserved);
  const [pending, hold] = useState<string>();
  const error =
    pending !== undefined &&
    (validName(pending)
      ? "이미 쓰는 이름입니다."
      : "영문자로 시작하고 영문, 숫자와 밑줄만 사용하세요.");
  return (
    <>
      <input
        aria-label={label}
        maxLength={64}
        aria-invalid={!!error}
        value={pending ?? value}
        onKeyDown={(event) => {
          if (event.key === "Escape") hold(undefined);
        }}
        onBlur={() => hold(undefined)}
        onChange={(event) => {
          const name = event.target.value;
          if (!validName(name) || (name !== value && taken.has(name))) {
            hold(name);
            return;
          }
          hold(undefined);
          if (value !== name) change(name);
        }}
      />
      {error && (
        <small className="lg-error" role="alert">
          {error}
        </small>
      )}
    </>
  );
}
