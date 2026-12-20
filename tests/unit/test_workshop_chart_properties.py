"""Generate signed chart rows and compare the real TypeScript layout with Python reference totals."""

from __future__ import annotations

import json
import math
import subprocess
from pathlib import Path

from hypothesis import given, settings
from hypothesis import strategies as st

from tests.unit.test_sdk_request_contract import _node_executable

ROOT = Path(__file__).resolve().parents[2]
NODE_SOURCE = """
import {readFileSync} from 'node:fs';
import {chartLayout} from './apps/foundry/src/features/workshop/lib/chart-layout.ts';
import {chartCellKey,chartMatches,crossAggregate} from './apps/foundry/src/features/workshop/lib/aggregate.ts';
const rows=JSON.parse(readFileSync(0,'utf-8'));
const source=rows.map(([g,s,v])=>({properties:{g,s,v}}));
const agg=metric=>crossAggregate(source,"g","s",metric,"v");
const data=agg("sum");
const cells=(type,mode)=>{
  const plot=chartLayout(data,type,mode);
  return plot.rows.flat().filter(Boolean).map(m=>({
    start:m.start,end:m.end,lo:plot.fraction(m.start),hi:plot.fraction(m.end),
    members:source.flatMap((item,i)=>chartMatches(item,{
       groupBy:"g",series:"s",keys:new Set([chartCellKey(data.categoryKeys[m.row],data.seriesKeys[m.series])])
    })?[i]:[])
  }));
};
process.stdout.write(JSON.stringify({
   stacked:cells("bar","stacked"),horizontal:cells("horizontalBar","stacked"),dots:cells("scatter","stacked"),
   grouped:cells("horizontalBar","grouped"),percentage:cells("bar","percentage"),averages:agg("avg").categoryTotals
}));
"""
KEY = st.sampled_from([None, "—", "1", 1, "null", False, "false", "__proto__", "고객", ""])
RECORDS = st.lists(st.tuples(KEY, KEY, st.integers(min_value=-100000, max_value=100000)), min_size=1, max_size=20)


def _read(rows: list[tuple]) -> dict:
    result = subprocess.run(
        [
            _node_executable(),
            "--disable-warning=ExperimentalWarning",
            "--experimental-strip-types",
            "--input-type=module",
            "-e",
            NODE_SOURCE,
        ],
        cwd=ROOT,
        input=json.dumps(rows),
        capture_output=True,
        text=True,
        check=False,
        timeout=12,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


def _key(value: object) -> tuple[type, object]:
    return type(value), value


@settings(max_examples=48, deadline=6000)
@given(RECORDS)
def test_signed_marks_preserve_distinct_raw_pairs_and_area(rows: list[tuple]) -> None:
    result = _read(rows)
    groups: dict[tuple, list[int]] = {}
    splits: dict[tuple, list[int]] = {}
    for i, (group, series, _) in enumerate(rows):
        groups.setdefault(_key(group), []).append(i)
        splits.setdefault((_key(group), _key(series)), []).append(i)
    nets = {key: sum(rows[i][2] for i in indices) for key, indices in splits.items()}
    avg = sorted((sum(rows[i][2] for i in indices) / len(indices) for indices in groups.values()), reverse=True)
    assert result["averages"] == avg
    assert result["stacked"] == result["horizontal"]
    assert result["grouped"] == result["dots"]
    for mode in ("stacked", "grouped", "percentage"):
        marks = result[mode]
        assert sorted(m["members"] for m in marks) == sorted(splits.values())
        cursors: dict[tuple, float] = {}
        for mark in marks:
            assert 0 <= mark["lo"] <= 1 and 0 <= mark["hi"] <= 1
            group, series, _ = rows[mark["members"][0]]
            key = _key(group)
            value = nets[(key, _key(series))]
            total = sum(abs(v) for (category, _), v in nets.items() if category == key)
            delta = 100 * value / total if mode == "percentage" and total else value
            sign = (key, value < 0)
            start = 0.0 if mode == "grouped" else cursors.get(sign, 0.0)
            assert math.isclose(mark["start"], start, abs_tol=1e-9)
            assert math.isclose(mark["end"], start + delta, abs_tol=1e-9)
            cursors[sign] = start + delta
