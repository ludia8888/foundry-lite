import { useState } from "react";
import { useFoundryLiteClient } from "@foundry-lite/sdk/react";
import type { ResourceItem } from "@foundry-lite/sdk";
import { Link } from "react-router";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { fileUrl, Issue, useCommandKey } from "./common";

export function AssistSwitch({
  release,
  refresh,
}: {
  release: ResourceItem;
  refresh: () => Promise<void>;
}) {
  const client = useFoundryLiteClient();
  const [busy, set] = useState(false);
  const [error, report] = useState<unknown>(null);
  const keys = useCommandKey();
  const enabled = release.metadata.assistEnabled === true;
  const version = Number(release.metadata.publishedVersion);
  async function toggle() {
    if (busy) return;
    set(true);
    report(null);
    const cmd = {
      expectedVersion: version,
      expectedRevision: Number(release.metadata.assistRevision ?? 0),
      isEnabled: !enabled,
    };
    try {
      await client.aip.studio.setAssist(
        release.sourceRef,
        cmd,
        keys.key("assist", [release.id, cmd]),
      );
      keys.reset();
      await refresh();
    } catch (e) {
      report(e);
    } finally {
      set(false);
    }
  }
  return (
    <section className="bot-release">
      <Link className="bot-wide" to={fileUrl(release)}>
        {release.displayName} · v{version}
        <ArrowUpRight className="aip-end" size={14} />
      </Link>
      <div className="aip-row">
        <Sparkles size={15} /> AIP Assist
        <button
          className="aip-end bot-switch"
          type="button"
          role="switch"
          aria-label={"Enable in AIP Assist · " + release.displayName}
          aria-checked={enabled}
          disabled={busy}
          onClick={() => void toggle()}
        >
          <i />
        </button>
      </div>
      <p>
        {enabled
          ? "공개본을 읽을 수 있는 사용자가 AIP Assist에서 이 챗봇을 선택할 수 있습니다. 끄면 사용 중인 Assist 대화도 열 수 없습니다."
          : "켜면 최신 공개본이 AIP Assist에 표시됩니다. 프로젝트 권한은 유지됩니다."}
      </p>
      <Issue
        error={error}
        onRetry={async () => {
          report(null);
          await refresh();
        }}
      />
    </section>
  );
}
