import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import { Link, Navigate } from "react-router";
import { ShieldAlert } from "lucide-react";
import { LoadingState } from "@/components/shared/LoadingState";
import { useProjectsQuery } from "./use-projects-query";

export function ResolveReference({ rid }: { rid: string }) {
  const client = useFoundryLiteClient();
  const query = useProjectsQuery(["resolve-reference", rid], () =>
    client.resources.items.getReference(rid),
  );
  if (query.error)
    return (
      <div className="mx-auto mt-14 w-full max-w-md rounded-sm border bg-white p-6 text-sm">
        <h1 className="flex items-center gap-2 font-semibold">
          <ShieldAlert className="size-4 text-amber-600" />
          원본을 열 수 없습니다
        </h1>
        <p className="my-2 text-xs leading-relaxed">
          참조와 원본이 모두 사용 중이고 열람 권한이 있어야 합니다. 휴지통과
          원본 접근 권한을 확인해 주세요.
        </p>
        <div className="mt-4 flex gap-4 text-xs text-primary">
          <button type="button" onClick={() => void query.reload()}>
            다시 확인
          </button>
          <Link to="/projects">전체 파일</Link>
        </div>
      </div>
    );
  if (!query.data)
    return (
      <div className="p-4">
        <LoadingState rowCount={4} />
      </div>
    );
  const result = query.data;
  return (
    <Navigate
      replace
      to={
        result.kind === "dataset"
          ? "/datasets?ref=" + encodeURIComponent(result.datasetRef)
          : "/projects?lookup=" + encodeURIComponent(result.rid)
      }
    />
  );
}
