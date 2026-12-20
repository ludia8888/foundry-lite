"""SQL Studio object mode reads the active ontology and never falls back to a source table."""

from __future__ import annotations

from dataclasses import replace
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from foundry_lite.application.foundry import FoundryLite
from foundry_lite.domain.context import demo_admin_context
from foundry_lite.domain.errors import PermissionDenied
from foundry_lite_api import runtime
from foundry_lite_api.main import app

from tests.conftest import prepare_indexed_demo

CATALOG = "/api/sql/objects"
QUERY = CATALOG + "/query"
HEADERS = {"X-Tenant-ID": "tenant-demo", "X-User-ID": "query-reader", "X-Roles": "viewer"}
FINANCE = {"X-Roles": "finance"}


@pytest.fixture
def client(foundry: FoundryLite, monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setattr(runtime, "foundry", foundry)
    prepare_indexed_demo(foundry)
    return TestClient(app, headers=HEADERS)


def tables(client: TestClient, role: str = "viewer") -> dict[str, dict]:
    response = client.get(CATALOG, headers={"X-Roles": role})
    assert response.status_code == 200, response.text
    return {item["apiName"]: item for item in response.json()["tables"]}


def test_catalog_references_and_object_join_apply_visible_schema(client: TestClient) -> None:
    active = client.get(CATALOG).json()
    objects = tables(client)
    order, customer = objects["Order"], objects["Customer"]
    assert set(objects) == {"Order", "Customer"}
    assert order["primaryKey"] == "orderId" and "order_id" not in order["columns"]
    assert order["rid"].startswith("ri.ontology.main.object-type.")
    assert active["joins"] == [
        {
            "linkName": "OrderCustomer",
            "leftRid": order["rid"],
            "rightRid": customer["rid"],
            "leftKey": "customerId",
            "rightKey": "customerId",
        }
    ]
    sql = f"""WITH visible AS (SELECT customerId, amount FROM `{order["rid"]}`)
        SELECT c.region, SUM(o.amount) AS total FROM visible o
        JOIN `{customer["rid"]}` c ON o.customerId = c.customerId
        GROUP BY c.region ORDER BY total DESC"""
    result = client.post(QUERY, json={"sql": sql, "limit": 1, "ontologyVersionId": active["ontologyVersionId"]})
    assert result.status_code == 200, result.text
    page = result.json()
    assert page["rows"] == [{"region": "NA", "total": 1500}]
    assert page["hasMore"] and not page["canDownload"] and page["sampleRows"] is None
    assert {row["versionId"] for row in page["inputs"]} == {active["ontologyVersionId"]}
    assert {row["datasetRef"] for row in page["inputs"]} == {order["rid"], customer["rid"]}
    assert client.post("/api/sql/query", json={"sql": sql}).status_code in (400, 422)


def test_qualified_ontology_names_use_the_same_authorized_projection_and_version(client: TestClient) -> None:
    catalog = client.get(CATALOG).json()
    assert catalog["ontologyApiName"] == "main"
    sql = """
        SELECT c.name AS customer, SUM(o.amount) AS total
        FROM `main`.`Order` AS o
        JOIN `main`.`Customer` AS c ON o.customerId = c.customerId
        GROUP BY c.name ORDER BY total DESC
    """
    page = client.post(QUERY, json={"sql": sql, "ontologyVersionId": catalog["ontologyVersionId"]})
    ordinary = client.post(QUERY, json={"sql": sql.replace("`main`.", "")})
    assert ordinary.status_code == page.status_code == 200
    assert page.json()["rows"] == ordinary.json()["rows"]
    assert page.json()["rows"][0] == {"customer": "Acme Supply", "total": 1500}
    assert {item["datasetRef"] for item in page.json()["inputs"]} == {"Order", "Customer"}
    assert client.post(QUERY, json={"sql": sql, "ontologyVersionId": "expired"}).status_code == 409
    assert client.post(QUERY, json={"sql": "SELECT margin FROM `main`.`Order`"}).status_code in (400, 422)
    for invalid in (
        sql.replace("`main`", "`other`"),
        sql.replace("`main`", "`other`.`main`"),
        sql.replace("`main`.`Customer`", "clean.customers"),
        "SELECT * FROM `main`.`ri.ontology.main.object-type.order`",
    ):
        assert client.post(QUERY, json={"sql": invalid}).status_code in (400, 404, 422)


def test_alias_filter_and_aggregation_cannot_see_a_hidden_segment(client: TestClient) -> None:
    assert "margin" not in tables(client)["Order"]["columns"]
    assert "margin" in tables(client, "finance")["Order"]["columns"]
    page = client.post(QUERY, json={"sql": "SELECT * FROM `Order`"}).json()
    assert "margin" not in page["rows"][0] and len(page["rows"]) == 3
    for query in (
        "SELECT margin AS m FROM `Order`",
        "SELECT COUNT(*) AS n FROM `Order` WHERE margin>1",
        "SELECT AVG(margin) AS mean FROM `Order`",
    ):
        assert client.post(QUERY, json={"sql": query}).status_code in (400, 422)
    permitted = client.post(QUERY, json={"sql": "SELECT margin AS m FROM `Order`"}, headers=FINANCE)
    assert permitted.status_code == 200 and all(isinstance(x["m"], (float, int)) for x in permitted.json()["rows"])


def test_rejects_stale_version_untrusted_identity_other_tenant_and_mode_mixing(
    client: TestClient, foundry: FoundryLite
) -> None:
    sql = "SELECT orderId FROM `Order`"
    for path in (CATALOG, QUERY):

        def attempt(headers: dict[str, str], path: str = path) -> int:
            if path == QUERY:
                return client.post(path, headers=headers, json={"sql": sql}).status_code
            return client.get(path, headers=headers).status_code

        assert attempt({"X-Roles": "connector_ingest"}) == 403
        assert attempt({"X-Tenant-ID": "another"}) == 404
    for identity in (
        replace(demo_admin_context(), application_id="client"),
        replace(demo_admin_context(), token_scopes=("objects:read:Customer",)),
        replace(demo_admin_context(), actor_user_id=" "),
        replace(demo_admin_context(), is_human_oauth=False),
        replace(demo_admin_context(), originating_service_principal_id="service"),
    ):
        with pytest.raises(PermissionDenied):
            foundry.sql_objects.query_objects_sql(sql, ctx=identity)
        with pytest.raises(PermissionDenied):
            foundry.sql_objects.object_sql_catalog(ctx=identity)
        with pytest.raises(PermissionDenied):
            foundry.transforms.query_datasets("SELECT * FROM clean.orders", ctx=identity)
        with pytest.raises(PermissionDenied):
            foundry.worksheets.list_worksheets(ctx=identity)
    assert client.post(QUERY, json={"sql": sql, "ontologyVersionId": "old"}).status_code == 409
    for overrides in ({"limit": 1001}, {"versions": {"clean.orders": "v1"}}, {"sampleRows": 1}):
        assert client.post(QUERY, json={"sql": sql, **overrides}).status_code == 422
    for invalid in (
        "SELECT * FROM clean.orders",
        "SELECT * FROM `ri.ontology.main.object-type.gone`",
        "SELECT * FROM read_csv('private-value')",
        "SELECT 1",
        "DELETE FROM `Order`",
        sql + ";" + sql,
    ):
        failure = client.post(QUERY, json={"sql": invalid})
        assert failure.status_code in (404, 400, 422) and "private-value" not in failure.text
        assert failure.headers["X-Request-ID"]
    assert client.post(QUERY, json={"sql": sql}).status_code == 200


def test_saved_object_query_does_not_pin_raw_data_or_elevate_a_shared_read(client: TestClient) -> None:
    document = {
        "sql": "SELECT margin FROM `Order`",
        "mode": "object",
        "versions": {},
        "limit": 1000,
        "sampleRows": None,
    }
    path = "/api/sql/worksheets"
    headers = {**FINANCE, "Idempotency-Key": "object-sheet"}
    body = {"name": "Object worksheet", "document": document}
    response = client.post(path, json=body, headers=headers)
    assert response.status_code == 200, response.text
    opened = client.get(path + "/" + response.json()["worksheetId"]).json()
    assert opened["document"] == document
    assert client.post(QUERY, json={"sql": opened["document"]["sql"]}).status_code in (400, 422)
    for changes in ({"mode": "custom"}, {"limit": 1001}, {"sampleRows": 100}, {"versions": {"clean.orders": "v"}}):
        bad = {**body, "document": {**document, **changes}}
        assert client.post(path, json=bad, headers=headers).status_code in (400, 422)


def _prepare_relations(foundry: FoundryLite, path: Path) -> None:
    ctx = demo_admin_context()
    inputs = [
        ("left", "item_id", "item_id,scope\nL1,public\nL2,private\n"),
        ("right", "item_id", "item_id,scope\nR1,public\nR2,private\n"),
        ("pairs", "id", "id,l,r\n1,L1,R1\n2,L1,R2\n3,L2,R1\n4,L2,R2\n"),
    ]
    for name, pk, csv in inputs:
        ref = "relations." + name
        foundry.datasets.ensure(ref, ctx=ctx, primary_key=[pk])
        asset = path / (name + ".csv")
        asset.write_text(csv, encoding="utf8")
        foundry.datasets.upload_csv(ref, asset, ctx=ctx)
    ontology = path / "relations.yaml"
    objects = "".join(
        f"""
  - apiName: {name}
    primaryKey: itemId
    backing: {{dataset: relations.{name.lower()}, mode: snapshot, primaryKeyColumns: [item_id]}}
    properties:
      - {{apiName: itemId, column: item_id, type: string, nullable: false, indexed: true}}
      - {{apiName: scope, column: scope, type: string, indexed: true}}
    rowPolicies:
      - role: viewer
        filter: {{property: scope, op: eq, value: public}}
"""
        for name in ("Left", "Right")
    )
    ontology.write_text(
        "objectTypes:"
        + objects
        + """
linkTypes:
  - apiName: Membership
    displayName: Membership
    from: Left
    to: Right
    cardinality: many_to_many
    backing: {dataset: relations.pairs, fromKey: l, toKey: r}
""",
        encoding="utf8",
    )
    foundry.ontology.apply(str(ontology), ctx=ctx)
    for name in ("Left", "Right"):
        foundry.objects.reindex(name, ctx=ctx)


def test_relation_table_requires_visible_endpoints_before_a_join_or_aggregate(
    foundry: FoundryLite, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(runtime, "foundry", foundry)
    _prepare_relations(foundry, tmp_path)
    client = TestClient(app, headers=HEADERS)
    link = tables(client)["Membership"]
    assert link["kind"] == "relation" and link["rid"].startswith("ri.ontology.main.relation.")
    assert set(link["columns"]) == {"Left_Membership", "Right_Membership"}
    sql = f"SELECT * FROM `{link['rid']}`"
    response = client.post(QUERY, json={"sql": sql})
    assert response.status_code == 200, response.text
    assert response.json()["rows"] == [{"Left_Membership": "L1", "Right_Membership": "R1"}]
    assert response.json()["inputs"][0]["rowCount"] == 1
    count = f"""SELECT COUNT(*) AS n FROM `{link["rid"]}` t
               JOIN `Left` a ON a.itemId=t.Left_Membership
               JOIN `Right` b ON b.itemId=t.Right_Membership"""
    for role, expected in (("viewer", 1), ("finance", 0), ("admin", 4)):
        result = client.post(QUERY, json={"sql": count}, headers={"X-Roles": role})
        assert result.status_code == 200, result.text
        assert result.json()["rows"] == [{"n": expected}]
