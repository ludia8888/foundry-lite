"""Compare generated CSV against an independent serializer and the real TypeScript reader."""

from __future__ import annotations

import csv
import io
import json
import subprocess
from pathlib import Path

from hypothesis import given, settings
from hypothesis import strategies as st

from tests.unit.test_sdk_request_contract import _node_executable

ROOT = Path(__file__).resolve().parents[2]
NODE_SOURCE = """
import { readFileSync } from 'node:fs';
import { readActionCsv } from './apps/foundry/src/features/objects/lib/action-table-csv.ts';
const texts=JSON.parse(readFileSync(0, 'utf-8'));
process.stdout.write(JSON.stringify(texts.map(readActionCsv)));
"""
CELL = st.text(alphabet='기억0aBc ,"\\\r\n. -+!😀', max_size=55)
RECORDS = st.lists(st.lists(CELL, min_size=1, max_size=8), min_size=1, max_size=16)


def _read(texts: list[str]) -> list[list[list[str]]]:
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
        input=json.dumps(texts),
        capture_output=True,
        text=True,
        check=False,
        timeout=12,
    )
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@settings(max_examples=40, deadline=4000)
@given(RECORDS, st.booleans())
def test_quoted_cells_and_record_boundaries_survive_csv_round_trip(records: list[list[str]], quote_all: bool) -> None:
    stream = io.StringIO(newline="")
    csv.writer(stream, quoting=csv.QUOTE_ALL if quote_all else csv.QUOTE_MINIMAL, lineterminator="\r\n").writerows(
        records
    )
    body = stream.getvalue()
    assert _read([body, "\ufeff" + body, body[:-2]]) == [records, records, records]
