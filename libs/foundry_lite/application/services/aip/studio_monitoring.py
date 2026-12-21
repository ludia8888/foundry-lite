"""Author monitoring is aggregate-only. No conversation content or user labels are read."""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from foundry_lite.application.ports import TransactionContext
from foundry_lite.application.ports.aip_studio_repository import AipStudioRepository, StudioSignal
from foundry_lite.application.services.aip.studio_validation import Payload, number

MAX_SESSIONS = 1000


@dataclass(frozen=True)
class Usage:
    user: str
    date: str
    origin: str
    version: int
    responses: int
    failures: int
    input_tokens: int
    output_tokens: int
    rating: str


def _usage(signals: list[StudioSignal]) -> Usage:
    first = signals[0]
    ratings: dict[int, str] = {}
    replies = failures = inputs = outputs = 0
    for signal in signals:
        kind = signal["event_type"]
        data = signal["summary"]
        if kind == "feedback" and "target" in data:
            target = number(data["target"], "feedback target")
            ratings.pop(target, None)
            if data.get("rating") in ("negative", "positive"):
                ratings[target] = str(data["rating"])
        if kind == "assistantMessage":
            replies += 1
        if kind == "runFailed":
            failures += 1
        inputs += number(data.get("inputTokens", 0), "input tokens", 0)
        outputs += number(data.get("outputTokens", 0), "output tokens", 0)
    return Usage(
        first["actor_user_id"],
        first["created_at"][:10],
        first["origin"],
        first["version"],
        replies,
        failures,
        inputs,
        outputs,
        next(reversed(ratings.values()), ""),
    )


def _rollup(sessions: list[Usage]) -> Payload:
    return {
        "sessions": len(sessions),
        "users": len({s.user for s in sessions}),
        "responses": sum(s.responses for s in sessions),
        "failures": sum(s.failures for s in sessions),
        "inputTokens": sum(s.input_tokens for s in sessions),
        "outputTokens": sum(s.output_tokens for s in sessions),
        "helpful": sum(s.rating == "positive" for s in sessions),
        "unhelpful": sum(s.rating == "negative" for s in sessions),
    }


def _timeline(sessions: list[Usage], start: date, days: int) -> list[Payload]:
    buckets: defaultdict[str, list[Usage]] = defaultdict(list)
    for item in sessions:
        buckets[item.date].append(item)
    dates = [(start + timedelta(days=i)).isoformat() for i in range(days)]
    return [{"date": day, **_rollup(buckets[day])} for day in dates]


def _segments(sessions: list[Usage]) -> Payload:
    origins: defaultdict[str, list[Usage]] = defaultdict(list)
    versions: defaultdict[int, list[Usage]] = defaultdict(list)
    for item in sessions:
        origins[item.origin].append(item)
        versions[item.version].append(item)
    return {
        "byOrigin": [{"origin": k, **_rollup(origins[k])} for k in sorted(origins)],
        "byVersion": [{"version": v, **_rollup(versions[v])} for v in sorted(versions, reverse=True)],
    }


def monitoring(repo: AipStudioRepository, conn: TransactionContext, tenant: str, resource: str, days: int) -> Payload:
    """Summarize sessions by creation time in UTC, disclosing the aggregation limit."""
    today = datetime.now(UTC).date()
    first = today - timedelta(days=number(days, "days", 1, 90) - 1)
    signals = repo.session_signals(
        transaction=conn, tenant_id=tenant, resource_id=resource, since=first.isoformat(), limit=MAX_SESSIONS + 1
    )
    grouped: defaultdict[str, list[StudioSignal]] = defaultdict(list)
    for item in signals:
        grouped[item["session_id"]].append(item)
    sessions = [_usage(rows) for rows in list(grouped.values())[:MAX_SESSIONS]]
    return {
        "from": first.isoformat(),
        "through": today.isoformat(),
        "isTruncated": len(grouped) > MAX_SESSIONS,
        "limit": MAX_SESSIONS,
        "overall": _rollup(sessions),
        "daily": _timeline(sessions, first, days),
        **_segments(sessions),
    }
