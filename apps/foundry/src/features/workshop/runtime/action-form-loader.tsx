import { lazy, Suspense, type ComponentProps } from "react";

const Single = lazy(async () => ({
  default: (await import("./RuntimeActionForm")).RuntimeActionForm,
}));
const Multiple = lazy(async () => ({
  default: (await import("../../objects/components/GroupActionForm"))
    .GroupActionForm,
}));

const loading = (
  <div role="status" className="p-3 text-xs text-slate-600">
    입력 양식 불러오는 중…
  </div>
);

export function RuntimeActionForm(props: ComponentProps<typeof Single>) {
  return (
    <Suspense fallback={loading}>
      <Single {...props} />
    </Suspense>
  );
}

export function GroupActionForm(props: ComponentProps<typeof Multiple>) {
  return (
    <Suspense fallback={loading}>
      <Multiple {...props} />
    </Suspense>
  );
}
