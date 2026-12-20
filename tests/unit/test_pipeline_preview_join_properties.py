"""Equijoin behavior against an independent in-memory SQL engine."""

from __future__ import annotations

import sqlite3
from collections import Counter
from contextlib import closing

from foundry_lite.application.services.pipeline_join_options import join_options
from foundry_lite.application.services.pipeline_preview_joins import join_rows
from hypothesis import given
from hypothesis import strategies as st

_QUERIES = {
    "inner": "SELECT l.pos, r.pos FROM l JOIN r ON l.k=r.k",
    "left": "SELECT l.pos, r.pos FROM l LEFT JOIN r ON l.k=r.k",
    "right": "SELECT l.pos, r.pos FROM l RIGHT JOIN r ON l.k=r.k",
    "full outer": "SELECT l.pos, r.pos FROM l FULL OUTER JOIN r ON l.k=r.k",
}
_KEYS = st.lists(st.one_of(st.none(), st.integers(-1, 3)), max_size=10)


@given(_KEYS, _KEYS, st.integers(0, 15))
def test_bounded_preview_matches_sql_nulls_duplicates_and_unmatched_rows(
    lhs: list[int | None], rhs: list[int | None], limit: int
) -> None:
    left: list[dict[str, object]] = [{"key": key, "a": pos} for pos, key in enumerate(lhs)]
    right: list[dict[str, object]] = [{"key": key, "b": pos} for pos, key in enumerate(rhs)]
    with closing(sqlite3.connect(":memory:")) as conn:
        conn.executescript("CREATE TABLE l(pos, k); CREATE TABLE r(pos, k);")
        conn.executemany("INSERT INTO l VALUES (?,?)", enumerate(lhs))
        conn.executemany("INSERT INTO r VALUES (?,?)", enumerate(rhs))
        for kind, sql in _QUERIES.items():
            expected = Counter(conn.execute(sql).fetchall())
            result = join_rows(left, right, join_options({"key": "key"}), kind)
            assert Counter((row.get("a"), row.get("b")) for row in result) == expected
            assert join_rows(left, right, join_options({"key": "key"}), kind, limit=limit) == result[:limit]


def test_missing_join_key_is_not_a_match_and_duplicate_names_preserve_both_sides() -> None:
    left = [{"id": 1, "region": "EU", "region_1": "APAC"}, {"empty": True}]
    right = [{"id": 1, "REGION": "NA"}, {"id": None, "REGION": "LATAM"}, {"missing": True}]
    assert join_rows(left, right, join_options({"key": "id"}), "full outer") == [
        {"id": 1, "region": "EU", "region_1": "APAC", "id_1": 1, "REGION_2": "NA"},
        {"empty": True},
        {"id_1": None, "REGION_2": "LATAM"},
        {"missing": True},
    ]


def test_high_fanout_stops_when_the_requested_preview_is_full() -> None:
    class Sentinel(dict[str, object]):
        def get(self, key: str, default: object = None) -> object:
            raise AssertionError("the preview read beyond the requested match limit")

    right = [{"key": 0}, Sentinel(key=0)]
    assert join_rows([{"key": 0}], right, join_options({"key": "key"}), "inner", limit=1) == [{"key": 0, "key_1": 0}]
