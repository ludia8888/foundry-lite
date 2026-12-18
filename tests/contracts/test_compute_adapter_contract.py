from __future__ import annotations

import json
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pytest
from foundry_lite.application.ports import ComputeAdapter
from foundry_lite.application.ports.adapter_failure import AdapterError
from foundry_lite.application.ports.compute_adapter import (
    DatasetExplorationPlan,
    DatasetExplorationQuery,
    PreviewFilter,
    PreviewSort,
    PythonTransformPlan,
    SqlLineagePlan,
    SqlPreviewPage,
    SqlPreviewPlan,
    SqlSample,
    SqlTableScan,
    SqlTransformPlan,
    TransformExecutionResult,
)
from foundry_lite.application.ports.dataset_aggregation import DatasetAggregationPlan
from foundry_lite.domain.errors import ValidationFailed
from foundry_lite.infrastructure.adapters import DuckDBComputeAdapter, FakeComputeAdapter
from foundry_lite.infrastructure.adapters import compute as compute_module


@pytest.fixture(params=[DuckDBComputeAdapter, FakeComputeAdapter])
def adapter(request: pytest.FixtureRequest) -> ComputeAdapter:
    adapter_type = request.param
    return adapter_type()


def test_ontology_sql_rewrites_only_object_sources_and_preserves_spark_identifiers(adapter: ComputeAdapter) -> None:
    sql = """
        WITH totals AS (SELECT customerId, SUM(amount) AS total FROM `ri.ontology.main.object-type.orders_2`
        GROUP BY customerId)
        SELECT c.`displayName`, t.total FROM totals t
        JOIN `Customer` c ON c.customerId=t.customerId
    """
    template = adapter.prepare_object_query(sql)
    assert "{{ input('ri.ontology.main.object-type.orders_2') }}" in template
    assert "{{ input('Customer') }}" in template
    assert "{{ input('totals') }}" not in template
    orders = SqlSample(
        "ri.ontology.main.object-type.orders_2",
        "v2",
        2,
        {"customerId": "string", "amount": "integer"},
        [{"customerId": "A", "amount": 25}, {"customerId": "A", "amount": 31}],
    )
    customers = SqlSample(
        "Customer",
        "v2",
        1,
        {"customerId": "string", "displayName": "string"},
        [{"customerId": "A", "displayName": "Alpha"}],
    )
    page = adapter.preview_sql_samples(SqlPreviewPlan(template, (orders, customers), 1000, is_studio=True))
    assert page["rows"] == [{"displayName": "Alpha", "total": 56}]


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT * FROM clean.orders",
        "SELECT * FROM `clean.orders`",
        "SELECT * FROM read_csv('temp.csv')",
        "SELECT * FROM `ri.ontology.main.object-type.bad/path`",
        "SELECT * FROM input_0",
        "SELECT * FROM {{input('Order')}}",
        "SELECT * FROM `Order`; DELETE FROM `Order`",
        "SELECT * FROM `Order` JOIN clean.orders q ON true",
        "SELECT * FROM table_function(1)",
        "SELECT * FROM `ri.ontology.main.object-type.private'name`",
    ],
)
def test_ontology_sql_rejects_dataset_names_paths_and_template_input(adapter: ComputeAdapter, sql: str) -> None:
    with pytest.raises(ValidationFailed):
        adapter.prepare_object_query(sql)


def test_sql_full_scanner_projects_before_join_filter_and_limit(adapter: ComputeAdapter, tmp_path: Path) -> None:
    parts = (tmp_path / "base.parquet", tmp_path / "append.parquet")
    for i, path in enumerate(parts):
        values = {"n": [1 + i * 2, 2 + i * 2], "hidden": [37, 38], "margin": [0.4, 0.2]}
        if i:
            values["extra"] = [4, 8]
        pq.write_table(pa.table(values), path)
    source = SqlTableScan("raw.a", "v2", 4, parts, ("n", "margin", "extra"), {"margin": "***MASKED***"})

    def run(text: str, limit: int = 10) -> SqlPreviewPage:
        return adapter.preview_sql_samples(SqlPreviewPlan(text, (), limit, scans=(source,), is_studio=True))

    sql = "select a.n,a.margin,b.extra from {{input('raw.a')}} a join {{input('raw.a')}} b on a.n=b.n"
    query = sql + " where a.margin='***MASKED***' order by a.n"
    page = run(query, 3)
    assert page["hasMore"] and page["rows"] == [
        {"n": 1, "margin": "***MASKED***", "extra": None},
        {"n": 2, "margin": "***MASKED***", "extra": None},
        {"n": 3, "margin": "***MASKED***", "extra": 4},
    ]
    assert run("select sum(n) as total from {{input('raw.a')}}")["rows"] == [{"total": 10}]
    for text in ("select hidden from {{input('raw.a')}}", "select * from other", "select 1; select 2"):
        with pytest.raises(ValidationFailed):
            run(text)
    with pytest.raises(ValidationFailed):
        adapter.preview_sql_samples(SqlPreviewPlan(query, (), 10, scans=(source,)))
    with pytest.raises(ValidationFailed):
        run(query, 10_001)


def test_sql_preview_limits_rows_preserves_empty_schema_and_executes_ctes(adapter: ComputeAdapter) -> None:
    sample = SqlSample("clean.orders", "v1", 5, {"amount": "integer"}, [{"amount": 5}, {"amount": 8}])
    select = (
        "WITH data AS (SELECT * FROM {{input('clean.orders')}}) SELECT amount * 2 AS total FROM data ORDER BY total;"
    )
    page = adapter.preview_sql_samples(SqlPreviewPlan(select, (sample,), 1))
    assert page == {"columns": [{"name": "total", "type": "BIGINT"}], "rows": [{"total": 10}], "hasMore": True}
    empty = SqlSample("clean.orders", "v2", 0, {"amount": "integer"}, [])
    assert adapter.preview_sql_samples(SqlPreviewPlan(select, (empty,), 5)) == {
        "columns": page["columns"],
        "rows": [],
        "hasMore": False,
    }


@pytest.mark.parametrize(
    "sql",
    [
        "SELECT 1; SELECT 2",
        "COPY (SELECT 1) TO 'not-a-preview'",
        "SELECT * FROM missing",
        "SELECT * FROM read_parquet('not-a-dataset')",
        "SELECT * FROM information_schema.tables",
        "SELECT * FROM {{ input('undeclared') }}",
        "SELECT * FROM range(10)",
        "WITH RECURSIVE x(i) AS (SELECT 1) SELECT * FROM x",
        "SELECT * FROM 'other.csv'",
        "SELECT * FROM duckdb_settings()",
        "SELECT nonsense FROM {{input('clean.orders')}}",
    ],
)
def test_sql_preview_rejects_non_select_and_undeclared_relations(adapter: ComputeAdapter, sql: str) -> None:
    sample = SqlSample("clean.orders", "v1", 1, {"amount": "integer"}, [{"amount": 5}])
    with pytest.raises(ValidationFailed):
        adapter.preview_sql_samples(SqlPreviewPlan(sql, (sample,), 10))


def test_named_dataset_query_uses_only_physical_sources_including_self_joins(adapter: ComputeAdapter) -> None:
    sql = """
        WITH base AS (SELECT orders.amount FROM clean.orders WHERE amount > 5)
        SELECT base.amount, 'FROM private.data' AS label
        FROM base JOIN "clean"."orders" b ON b.amount=base.amount -- FROM other.table
    """
    template = adapter.prepare_dataset_query(sql)
    assert template.count("{{ input('clean.orders') }}") == 2
    assert "FROM base" in template and "-- FROM other.table" in template
    sample = SqlSample("clean.orders", "v1", 2, {"amount": "integer"}, [{"amount": 3}, {"amount": 8}])
    result = adapter.preview_sql_samples(SqlPreviewPlan(template, (sample,), 10))
    assert result["rows"] == [{"amount": 8, "label": "FROM private.data"}]
    single = adapter.prepare_dataset_query('select amount from "clean.orders" order by amount')
    assert adapter.preview_sql_samples(SqlPreviewPlan(single, (sample,), 1))["rows"] == [{"amount": 3}]


@pytest.mark.parametrize(
    "sql",
    [
        "select * from orders",
        "select * from extra.clean.orders",
        "select * from read_csv('file.csv')",
        "select * from {{ input('raw.unknown') }}",
        "delete from clean.orders",
        "select * from clean.orders; select 1",
        "with input_0 as (select 1) select * from clean.orders",
        "select * from " + ", ".join(f"data.item{i}" for i in range(13)),
        "SELECT " + "a" * 50000,
    ],
)
def test_sql_studio_rejects_unresolved_and_unsupported_inputs(adapter: ComputeAdapter, sql: str) -> None:
    with pytest.raises(ValidationFailed):
        adapter.prepare_dataset_query(sql)


def test_sql_projection_explains_actual_columns_in_joins_and_ctes_without_running_sql(adapter: ComputeAdapter) -> None:
    plan = SqlLineagePlan(
        template="""with priced as (
           select order_id, price * quantity as total from {{ input('shop.lines') }}
        )
        select p.order_id, p.total, upper(c.name) as customer, 'private literal' as region
        from priced p join {{ input('shop.people') }} c on p.order_id=c.id -- do not expose
        """,
        inputs={"shop.lines": ["order_id", "price", "quantity"], "shop.people": ["id", "name"]},
        outputs=["order_id", "total", "customer", "region"],
        masked=frozenset(),
    )
    report = adapter.explain_sql_columns(plan)
    assert report is not None
    columns = {item["column"]: item for item in report["columns"]}
    assert columns["total"]["inputs"] == [
        {"datasetRef": "shop.lines", "column": "price"},
        {"datasetRef": "shop.lines", "column": "quantity"},
    ]
    assert columns["customer"]["inputs"] == [{"datasetRef": "shop.people", "column": "name"}]
    assert columns["region"]["inputs"] == []
    assert "private literal" not in str(report)
    assert "do not expose" not in str(report)
    assert "shop.lines" in report["sql"]


@pytest.mark.parametrize(
    "sql",
    [
        "select margin from {{ input('shop.orders') }}",
        "select * from {{ input('shop.orders') }}",
        "select id from {{ input('other.tenant') }}",
        "select id from {{ input('shop.orders') }}; drop table users",
        "select id from read_csv_auto('secret.csv')",
        "select e'private value' as id from {{ input('shop.orders') }}",
        "select $$private value$$ as id from {{ input('shop.orders') }}",
        "with lineage_input_0 as (select 42 as id) select id from lineage_input_0",
        "select id from {{ input('shop.orders') }} where id in (select id from unexpected_table)",
        "select this_is_invalid from {{ input('shop.orders') }}",
        "select id from {{ input('shop.orders') }} where margin > 5",
        "select " + "(" * 2000,
        "select " + "x" * 66_000,
    ],
)
def test_sql_projection_is_fail_closed_for_masked_unknown_or_unsafe_inputs(adapter: ComputeAdapter, sql: str) -> None:
    plan = SqlLineagePlan(
        template=sql, inputs={"shop.orders": ["id", "margin"]}, outputs=["id", "margin"], masked=frozenset({"margin"})
    )
    assert adapter.explain_sql_columns(plan) is None


def test_compute_adapter_contract_csv_parquet_preview_inspect_and_rows(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    csv_path = tmp_path / "orders.csv"
    csv_path.write_text("order_id,status,amount\nO-1,PENDING,10\nO-2,APPROVED,20\n", encoding="utf-8")
    parquet_path = tmp_path / "orders.parquet"

    adapter.csv_to_parquet(csv_path, parquet_path)
    preview = adapter.preview_parquet(parquet_path, limit=1)
    rows = adapter.rows_from_parquet(parquet_path)
    bounded = adapter.rows_from_parquet_bounded(
        parquet_path,
        max_rows=2,
        max_decoded_bytes=10_000,
    )
    stats = adapter.inspect_parquet(parquet_path, ["order_id"])

    assert preview == [{"order_id": "O-1", "status": "PENDING", "amount": 10}]
    assert [row["order_id"] for row in rows] == ["O-1", "O-2"]
    assert bounded.rows == tuple(rows)
    assert bounded.decoded_byte_count > 0
    assert stats.row_count == 2
    assert stats.schema_json["primary_key"] == ["order_id"]
    columns = stats.schema_json["columns"]
    assert isinstance(columns, list) and columns[0]["nullable"] is False


def test_exploration_across_files_keeps_ties_stable_and_treats_values_as_literals(
    adapter: ComputeAdapter, tmp_path: Path
) -> None:
    paths = [tmp_path / f"part-{i}.parquet" for i in range(2)]
    for i, path in enumerate(paths):
        pq.write_table(pa.table({"a.b": [i, i + 5], "region": ["O'Hare", None]}), path)
    plan = DatasetExplorationPlan(
        DatasetExplorationQuery(
            filters=(PreviewFilter("region", "contains", "'"),),
            sort=PreviewSort("region", "desc"),
            profile="a.b",
            offset=1,
            limit=1,
        ),
        is_numeric_profile=True,
    )
    page = adapter.explore_parquet(paths, plan)
    assert page["rowCount"] == 4 and page["filteredRowCount"] == 2
    assert page["rows"] == [{"a.b": 1, "region": "O'Hare"}]
    assert page["profile"] and page["profile"]["mean"] == 0.5
    assert adapter.explore_parquet([], plan)["rows"] == []


def test_exploration_represents_non_finite_values_without_breaking_json(
    adapter: ComputeAdapter, tmp_path: Path
) -> None:
    import json

    path = tmp_path / "measurements.parquet"
    pq.write_table(pa.table({"x": [float("nan"), float("inf"), 1.0, None]}), path)
    plan = DatasetExplorationPlan(DatasetExplorationQuery(profile="x"), is_numeric_profile=True)
    result = adapter.explore_parquet([path], plan)
    assert json.dumps(result, allow_nan=False)
    assert [row["x"] for row in result["rows"]] == ["nan", "inf", 1.0, None]
    assert result["profile"] and result["profile"]["nullCount"] == 1
    assert result["profile"]["mean"] is None


def test_csv_primary_key_preserves_leading_zeroes(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    csv_path = tmp_path / "leading_zero_orders.csv"
    csv_path.write_text("order_id,amount\n00123,100\n", encoding="utf-8")
    parquet_path = tmp_path / "leading_zero_orders.parquet"

    adapter.csv_to_parquet(csv_path, parquet_path)
    rows = adapter.rows_from_parquet(parquet_path)
    stats = adapter.inspect_parquet(parquet_path, ["order_id"])

    assert rows == [{"order_id": "00123", "amount": 100}]
    columns = stats.schema_json["columns"]
    assert isinstance(columns, list) and columns[0] == {"name": "order_id", "type": "string", "nullable": False}


def test_compute_adapter_contract_rows_to_parquet_and_health_checks(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "rows.parquet"
    adapter.rows_to_parquet(
        [
            {"order_id": "O-1", "status": "PENDING"},
            {"order_id": "O-1", "status": "REJECTED"},
            {"order_id": None, "status": "REVIEW"},
        ],
        parquet_path,
        ["order_id", "status"],
    )

    row_count = adapter.inspect_parquet(parquet_path, ["order_id"]).row_count
    min_check = adapter.execute_check(parquet_path, row_count, {"type": "row_count_min", "min": 4})
    not_null = adapter.execute_check(parquet_path, row_count, {"type": "not_null", "columns": ["order_id"]})
    unique = adapter.execute_check(parquet_path, row_count, {"type": "unique", "column": "order_id"})
    unique_tuple = adapter.execute_check(
        parquet_path,
        row_count,
        {"type": "unique_tuple", "columns": ["order_id", "status"]},
    )
    accepted_values = adapter.execute_check(
        parquet_path,
        row_count,
        {"type": "accepted_values", "column": "status", "values": ["PENDING", "APPROVED"]},
    )
    assert min_check["status"] == "failed"
    assert not_null == {"check": "not_null", "status": "failed", "failures": {"order_id": 1}}
    assert unique["status"] == "failed"
    assert unique["duplicate_groups"] == 1
    assert unique_tuple["status"] == "passed"
    assert accepted_values["status"] == "failed"
    assert accepted_values["invalid_count"] == 2
    invalid_values = accepted_values["sample_invalid_values"]
    assert isinstance(invalid_values, list) and "REVIEW" in invalid_values
    with pytest.raises(ValidationFailed, match="unsupported dataset quality check type"):
        adapter.execute_check(parquet_path, row_count, {"type": "custom"})


def test_compute_adapter_contract_preserves_null_only_column_type(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "null-only.parquet"
    adapter.rows_to_parquet([{"id": "A", "note": None}], parquet_path, ["id", "note"])

    stats = adapter.inspect_parquet(parquet_path, ["id"])

    columns = stats.schema_json["columns"]
    assert isinstance(columns, list) and columns[1] == {"name": "note", "type": "null", "nullable": True}


def test_compute_adapter_contract_applies_declared_type_to_null_only_column(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "declared-null-only.parquet"
    adapter.rows_to_parquet(
        [{"id": "A", "lag_seconds": None}],
        parquet_path,
        ["id", "lag_seconds"],
        field_types={"id": "string", "lag_seconds": "float64"},
    )

    stats = adapter.inspect_parquet(parquet_path, ["id"])

    assert stats.schema_json["columns"] == [
        {"name": "id", "type": "string", "nullable": False},
        {"name": "lag_seconds", "type": "float", "nullable": True},
    ]


def test_compute_adapter_contract_rows_to_parquet_preserves_nested_json_values(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "nested-rows.parquet"
    rows = [
        {
            "order_id": "O-1",
            "amount": 10,
            "analysis": {"category": "payment", "risk": 2},
            "evidence": {"tokens": {"input": 23, "output": 7}, "mediaIds": []},
            "labels": ["finance", "review"],
            "emptyLabels": [],
            "emptyContext": {},
        },
        {
            "order_id": "O-2",
            "amount": 20.5,
            "analysis": {"category": "shipping", "risk": 1},
            "evidence": {"tokens": {"input": 17, "output": 5}, "mediaIds": ["media-version-1"]},
            "labels": [],
            "emptyLabels": [],
            "emptyContext": {},
        },
    ]

    adapter.rows_to_parquet(
        rows,
        parquet_path,
        ["order_id", "amount", "analysis", "evidence", "labels", "emptyLabels", "emptyContext"],
    )

    assert adapter.rows_from_parquet(parquet_path) == rows
    assert adapter.preview_parquet(parquet_path, limit=1) == rows[:1]
    assert not parquet_path.with_suffix(".csv").exists()


def test_compute_adapter_contract_rows_to_parquet_rejects_incompatible_nested_shapes(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "invalid-nested-rows.parquet"

    with pytest.raises(ValidationFailed, match="typed parquet"):
        adapter.rows_to_parquet(
            [{"analysis": {"risk": 2}}, {"analysis": "not-an-object"}],
            parquet_path,
            ["analysis"],
        )

    assert not parquet_path.exists()


def test_duckdb_rows_to_parquet_validates_shape_and_cleans_partial_output(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    adapter = DuckDBComputeAdapter()
    scalar_path = tmp_path / "typed-scalars.parquet"
    large_integer = 2**80
    adapter.rows_to_parquet(
        [{"none": None, "approved": True, "large": large_integer}],
        scalar_path,
        ["none", "approved", "large"],
    )
    assert adapter.rows_from_parquet(scalar_path) == [{"none": None, "approved": True, "large": large_integer}]

    invalid_cases: tuple[tuple[object, list[str]], ...] = (
        ([{"value": 1}], []),
        ([{"value": 1}], ["value", "value"]),
        ([{"value": 1}], [""]),
        ([["not-a-row"]], ["value"]),
        ([{"value": 10**39}], ["value"]),
    )
    for rows, fieldnames in invalid_cases:
        with pytest.raises(ValidationFailed, match="typed parquet"):
            adapter.rows_to_parquet(rows, tmp_path / "invalid.parquet", fieldnames)  # type: ignore[arg-type]

    partial_path = tmp_path / "partial.parquet"

    def fail_write(*_args: object, **_kwargs: object) -> None:
        partial_path.write_bytes(b"partial")
        raise compute_module.pa.ArrowInvalid("injected write failure")

    monkeypatch.setattr(compute_module.pq, "write_table", fail_write)
    with pytest.raises(ValidationFailed, match="typed parquet") as captured:
        adapter.rows_to_parquet([{"value": 1}], partial_path, ["value"])
    assert captured.value.details["errorType"] == "ArrowInvalid"
    assert not partial_path.exists()


def test_duckdb_bounded_parquet_read_rejects_highly_compressed_decoded_payload(
    tmp_path: Path,
) -> None:
    adapter = DuckDBComputeAdapter()
    parquet_path = tmp_path / "compressed.parquet"
    adapter.rows_to_parquet(
        rows := [{"payload": "x" * 100_000} for _ in range(20)],
        parquet_path,
        ["payload"],
    )
    metadata = pq.ParquetFile(parquet_path).metadata
    metadata_bytes = (
        sum(
            metadata.row_group(group).column(column).total_uncompressed_size
            for group in range(metadata.num_row_groups)
            for column in range(metadata.num_columns)
        )
        + metadata.num_rows * metadata.num_columns * 16
    )
    decoded_bytes = sum(len(json.dumps(row, sort_keys=True, separators=(",", ":")).encode()) for row in rows)
    decoded_limit = (metadata_bytes + decoded_bytes) // 2
    assert metadata_bytes < decoded_limit < decoded_bytes

    with pytest.raises(ValidationFailed, match="read bound") as raised:
        adapter.rows_from_parquet_bounded(
            parquet_path,
            max_rows=100,
            max_decoded_bytes=decoded_limit,
        )

    assert raised.value.details["limitKind"] == "decoded_bytes"
    actual = raised.value.details["actual"]
    maximum = raised.value.details["maximum"]
    compressed = raised.value.details["compressedByteCount"]
    assert isinstance(actual, int) and isinstance(maximum, int) and isinstance(compressed, int)
    assert compressed < actual and actual > maximum


def test_duckdb_bounded_parquet_read_rejects_nested_values_before_decode(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    parquet_path = tmp_path / "nested.parquet"
    pq.write_table(
        pa.Table.from_pylist([{"payload": ["x" * 1_000 for _ in range(1_000)]}]),
        parquet_path,
        use_dictionary=True,
        compression="zstd",
    )
    monkeypatch.setattr(
        compute_module,
        "_tabular_row",
        lambda _value: pytest.fail("nested values must be rejected before Python row materialization"),
    )

    with pytest.raises(ValidationFailed, match="flat scalar columns") as raised:
        DuckDBComputeAdapter().rows_from_parquet_bounded(
            parquet_path,
            max_rows=10,
            max_decoded_bytes=256 * 1024 * 1024,
        )

    assert raised.value.details["limitKind"] == "nested_values"
    assert raised.value.details["columns"] == ["payload"]


def test_duckdb_bounded_parquet_read_allows_pinned_geojson_geometry(
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "geojson.parquet"
    row = {
        "asset_id": "A-1",
        "geometry": {"type": "Point", "coordinates": [127.0, 37.5]},
    }
    pq.write_table(pa.Table.from_pylist([row]), parquet_path)

    read = DuckDBComputeAdapter().rows_from_parquet_bounded(
        parquet_path,
        max_rows=10,
        max_decoded_bytes=1024 * 1024,
        allowed_nested_columns=("geometry",),
    )

    assert read.rows == (row,)
    assert 0 < read.decoded_byte_count <= 1024 * 1024


def test_duckdb_bounded_geojson_rejects_metadata_limit_before_decode(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    parquet_path = tmp_path / "large-geojson.parquet"
    pq.write_table(
        pa.Table.from_pylist(
            [{"geometry": {"type": "LineString", "coordinates": [[float(index), 0.0] for index in range(1_000)]}}]
        ),
        parquet_path,
        compression="zstd",
    )
    monkeypatch.setattr(
        compute_module,
        "_tabular_row",
        lambda _value: pytest.fail("over-limit GeoJSON must fail before Python row materialization"),
    )

    with pytest.raises(ValidationFailed, match="read bound") as raised:
        DuckDBComputeAdapter().rows_from_parquet_bounded(
            parquet_path,
            max_rows=10,
            max_decoded_bytes=1024,
            allowed_nested_columns=("geometry",),
        )

    assert raised.value.details["limitKind"] == "decoded_bytes"
    assert raised.value.details["maximum"] == 1024


def test_compute_adapter_contract_detects_duplicate_composite_tuple(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    parquet_path = tmp_path / "composite.parquet"
    adapter.rows_to_parquet(
        [
            {"order_id": "O-1", "line_id": "1", "amount": 10},
            {"order_id": "O-1", "line_id": "2", "amount": 20},
            {"order_id": "O-1", "line_id": "1", "amount": 30},
        ],
        parquet_path,
        ["order_id", "line_id", "amount"],
    )

    row_count = adapter.inspect_parquet(parquet_path, ["order_id", "line_id"]).row_count
    result = adapter.execute_check(
        parquet_path,
        row_count,
        {"type": "unique_tuple", "columns": ["order_id", "line_id"]},
    )

    assert result["status"] == "failed"
    assert result["duplicate_groups"] == 1


def test_compute_adapter_contract_aggregates_parquet_with_filters_and_group_limit(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    first_path = tmp_path / "orders-a.parquet"
    second_path = tmp_path / "orders-b.parquet"
    adapter.rows_to_parquet(
        [
            {"order_id": "O-1", "status": "PENDING", "region": "APAC", "amount": 100},
            {"order_id": "O-2", "status": "APPROVED", "region": "APAC", "amount": 50},
        ],
        first_path,
        ["order_id", "status", "region", "amount"],
    )
    adapter.rows_to_parquet(
        [{"order_id": "O-3", "status": "PENDING", "region": "EMEA", "amount": 200}],
        second_path,
        ["order_id", "status", "region", "amount"],
    )

    result = adapter.aggregate_parquet(
        [first_path, second_path],
        DatasetAggregationPlan(
            group_by=("region",),
            filters=({"column": "status", "operator": "eq", "value": "PENDING"},),
            metrics=(
                {"function": "count", "name": "count", "property": None},
                {"function": "sum", "name": "amount", "property": "amount"},
            ),
            group_limit=10,
        ),
    )

    assert result["rowCount"] == 3
    assert result["filteredRowCount"] == 2
    assert result["groups"] == [
        {"key": {"region": "APAC"}, "metrics": {"count": 1, "amount": 100.0}},
        {"key": {"region": "EMEA"}, "metrics": {"count": 1, "amount": 200.0}},
    ]

    with pytest.raises(ValidationFailed, match="exceeds the group limit"):
        adapter.aggregate_parquet(
            [first_path, second_path],
            DatasetAggregationPlan(
                group_by=("order_id",),
                filters=(),
                metrics=({"function": "count", "name": "count", "property": None},),
                group_limit=2,
            ),
        )


def test_projected_branch_build_streams_full_input_files_without_storage_only_fields(
    adapter: ComputeAdapter, tmp_path: Path
) -> None:
    parts = (tmp_path / "first.parquet", tmp_path / "second.parquet")
    for path in parts:
        adapter.rows_to_parquet([{"id": i, "hidden": "x"} for i in range(5000)], path, ["id", "hidden"])
    output = tmp_path / "branch.parquet"

    def build(query: str) -> None:
        adapter.execute_transform(SqlTransformPlan(query, {"raw.a": parts}, output, {"raw.a": ("id",)}))

    build("select * from {{input('raw.a')}}")
    stats = adapter.inspect_parquet(output, [])
    assert stats.row_count == 10000 and adapter.preview_parquet(output, limit=1) == [{"id": 0}]
    build("select count(*) as total from {{input('raw.a')}} a join {{input('raw.a')}} b using (id)")
    assert adapter.rows_from_parquet(output) == [{"total": 20000}]
    for sql in ("select hidden from {{input('raw.a')}}", "select * from another_table", "select 1;select 2"):
        with pytest.raises(ValidationFailed):
            build(sql)
    with pytest.raises(ValidationFailed):
        adapter.execute_transform(SqlTransformPlan("select 1", {"raw.a": parts}, output, {}))


def test_compute_adapter_contract_sql_transform_and_unresolved_inputs(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    source_path = tmp_path / "source.parquet"
    target_path = tmp_path / "target.parquet"
    adapter.rows_to_parquet(
        [
            {"order_id": "O-1", "amount": 10},
            {"order_id": "O-2", "amount": 20},
        ],
        source_path,
        ["order_id", "amount"],
    )

    adapter.execute_transform(
        SqlTransformPlan(
            sql_template="select order_id, amount * 2 as doubled from {{ input('raw.orders') }}",
            input_paths_by_ref={"raw.orders": source_path},
            target_path=target_path,
        )
    )

    assert adapter.rows_from_parquet(target_path) == [
        {"order_id": "O-1", "doubled": 20},
        {"order_id": "O-2", "doubled": 40},
    ]
    with pytest.raises(ValidationFailed):
        adapter.execute_transform(
            SqlTransformPlan(
                sql_template="select * from {{ input('missing.dataset') }}",
                input_paths_by_ref={"raw.orders": source_path},
                target_path=tmp_path / "missing.parquet",
            )
        )


def test_compute_adapter_contract_sql_transform_reads_multiple_input_files(
    adapter: ComputeAdapter,
    tmp_path: Path,
) -> None:
    first_path = tmp_path / "source-a.parquet"
    second_path = tmp_path / "source-b.parquet"
    target_path = tmp_path / "target.parquet"
    adapter.rows_to_parquet([{"order_id": "O-1", "amount": 10}], first_path, ["order_id", "amount"])
    adapter.rows_to_parquet([{"order_id": "O-2", "amount": 20}], second_path, ["order_id", "amount"])

    adapter.execute_transform(
        SqlTransformPlan(
            sql_template="select order_id, amount from {{ input('raw.orders') }} order by order_id",
            input_paths_by_ref={"raw.orders": (first_path, second_path)},
            target_path=target_path,
        )
    )

    assert adapter.rows_from_parquet(target_path) == [
        {"order_id": "O-1", "amount": 10},
        {"order_id": "O-2", "amount": 20},
    ]


def test_duckdb_sql_transform_cannot_read_files_outside_declared_inputs(tmp_path: Path) -> None:
    """Transform SQL is user-supplied via the HTTP API, so DuckDB must run it with filesystem
    access disabled. A replacement scan (bare path in FROM) and glob() both bypass the guard
    regex, so this pins the runtime sandbox that actually stops cross-tenant file exfiltration."""
    import duckdb

    adapter = DuckDBComputeAdapter()
    declared = tmp_path / "declared.parquet"
    adapter.rows_to_parquet([{"order_id": "O-1", "amount": 10}], declared, ["order_id", "amount"])
    victim = tmp_path / "other-tenant.parquet"
    adapter.rows_to_parquet([{"secret": "OTHER_TENANT_ROW"}], victim, ["secret"])

    for sql in (f"select * from '{victim}'", "select count(*) from glob('/etc/*')"):
        target_path = tmp_path / "exfiltrated.parquet"
        with pytest.raises(duckdb.Error):
            adapter.execute_transform(
                SqlTransformPlan(sql_template=sql, input_paths_by_ref={}, target_path=target_path)
            )
        assert not target_path.exists()


def test_compute_adapter_contract_unsupported_transform_plan_raises_typed_error(
    adapter: ComputeAdapter,
) -> None:
    """Future TransformPlan kinds must raise a typed ValidationFailed rather
    than silently degrade. This pins the Sprint 02A boundary semantic:
    'adapter failures are typed; no silent vendor coercion'."""
    from dataclasses import dataclass
    from pathlib import Path as _Path

    @dataclass(frozen=True)
    class _UnsupportedPlan:
        target_path: _Path

    with pytest.raises(ValidationFailed):
        adapter.execute_transform(_UnsupportedPlan(target_path=_Path("/tmp/never.parquet")))  # type: ignore[arg-type]


def test_duckdb_compute_adapter_python_transform_fails_closed_without_isolation_adapter(tmp_path: Path) -> None:
    adapter = DuckDBComputeAdapter()
    marker = tmp_path / "api-process-marker"
    plan = PythonTransformPlan(
        entrypoint=str(tmp_path / "unsafe.py"),
        source_code=f"open({str(marker)!r}, 'w').write('executed')\n",
        function_name=None,
        input_refs_by_alias={},
        input_paths_by_ref={},
        output_dataset_ref="clean.orders",
        target_path=tmp_path / "target.parquet",
    )

    with pytest.raises(AdapterError) as captured:
        adapter.execute_transform(plan)

    assert captured.value.failure.details["codeExecution"] == {
        "failureType": "runtime_unavailable",
        "executionAttempted": False,
    }
    assert not marker.exists()
    assert not plan.target_path.exists()


def test_duckdb_compute_adapter_delegates_python_plan_to_code_execution_boundary(tmp_path: Path) -> None:
    delegated: list[PythonTransformPlan] = []

    class _RecordingCodeExecutionAdapter:
        def execute_python_transform(self, plan: PythonTransformPlan) -> TransformExecutionResult:
            delegated.append(plan)
            return TransformExecutionResult()

    adapter = DuckDBComputeAdapter(code_execution_adapter=_RecordingCodeExecutionAdapter())  # type: ignore[arg-type]
    plan = PythonTransformPlan(
        entrypoint=str(tmp_path / "delegated.py"),
        source_code="def compute():\n    return [{'ok': True}]\n",
        function_name="compute",
        input_refs_by_alias={},
        input_paths_by_ref={},
        output_dataset_ref="clean.orders",
        target_path=tmp_path / "delegated.parquet",
    )

    assert adapter.execute_transform(plan) == TransformExecutionResult()
    assert delegated == [plan]


def test_duckdb_compute_adapter_helper_edges() -> None:
    with pytest.raises(ValidationFailed, match="row must be a mapping"):
        compute_module._tabular_row(["bad"])
    with pytest.raises(ValidationFailed, match="unique tuple check requires columns"):
        compute_module._check_columns({"type": "unique_tuple", "columns": "order_id"})
    with pytest.raises(ValidationFailed, match="unique tuple check requires string columns"):
        compute_module._check_columns({"type": "unique_tuple", "columns": ["order_id", 1]})
    with pytest.raises(ValidationFailed, match="accepted values check requires values"):
        compute_module._check_values({"type": "accepted_values", "values": []})
    with pytest.raises(ValidationFailed, match="accepted values check requires scalar values"):
        compute_module._check_values({"type": "accepted_values", "values": [["nested"]]})


@pytest.mark.parametrize("business_columns", [False, True])
def test_explicit_parquet_files_never_derive_columns_from_storage_paths(
    adapter: ComputeAdapter, tmp_path: Path, business_columns: bool
) -> None:
    """A version folder is storage metadata, including when its names are real fields."""
    source = tmp_path / "branch=main" / "version=internal_1" / "part.parquet"
    other = tmp_path / "branch=main" / "version=internal_2" / "part.parquet"
    dest = tmp_path / "branch=results" / "version=internal_3" / "result.parquet"
    row: dict[str, object] = {"id": 1}
    if business_columns:
        row.update(branch="sales", version=42)
    for path in (source, other):
        path.parent.mkdir(parents=True)
        pq.write_table(pa.Table.from_pylist([row]), path)
    assert adapter.rows_from_parquet(source) == [row]
    assert adapter.rows_from_parquet_bounded(source, max_rows=2, max_decoded_bytes=65536).rows == (row,)
    assert adapter.preview_parquet(source, limit=5) == [row]
    stats = adapter.inspect_parquet(source, [])
    columns = stats.schema_json["columns"]
    assert isinstance(columns, list)
    assert [column["name"] for column in columns] == list(row)
    for files, count in ((source, 1), ((source, other), 2)):
        adapter.execute_transform(
            SqlTransformPlan("SELECT * FROM {{ input('raw.orders') }}", {"raw.orders": files}, dest)
        )
        assert pq.ParquetFile(dest).schema_arrow.names == list(row)
        assert adapter.rows_from_parquet(dest) == [row] * count
        if business_columns:
            plan = DatasetAggregationPlan(
                group_by=("branch",),
                metrics=({"name": "n", "function": "count", "property": None},),
                filters=(),
                group_limit=3,
            )
            result = adapter.aggregate_parquet([source] if count == 1 else [source, other], plan)
            assert result["groups"] == [{"key": {"branch": "sales"}, "metrics": {"n": count}}]
