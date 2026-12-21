import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const BASE_URL = "https://foundry.example";
const REQUEST_ID = "sdk-request-id";
const RESPONSE_REQUEST_ID = "api-response-id";
const REQUIRED_TEST_NAME = "test_sdk_request_contract_covers_all_frontend_surface_routes";
const REQUIRED_HELPER_TEST_NAME = "test_sdk_request_contract_covers_frontend_foundation_helpers";

// The generated TypeScript source is imported directly under Node's type
// stripping. Exercising the shipped source keeps this proof on the artifact the
// frontend actually consumes, with no build step to drift from it.
const sdkSource = join(ROOT, "packages/sdk-ts/src/generated.ts");
const sdk = await import(pathToFileURL(sdkSource).href);
const matrix = JSON.parse(readFileSync(join(ROOT, "docs/frontend-api-sdk-surface-matrix.json"), "utf8"));
const calls = [];
const telemetry = [];
const responseQueue = [];
const coveredSurfaceIds = new Set();
const coveredHelperIds = new Set();
const coveredMissingIdempotencySurfaceIds = new Set();

function responseHeaders(values) {
  const normalized = new Map(Object.entries(values).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    get(name) {
      return normalized.get(name.toLowerCase()) ?? null;
    },
  };
}

function okResponse(body = {}) {
  return {
    ok: true,
    status: 200,
    headers: responseHeaders({ "X-Request-ID": RESPONSE_REQUEST_ID }),
    json: async () => body,
    blob: async () => new Blob([JSON.stringify(body)], { type: "application/json" }),
  };
}

function streamResponse(chunks, headers = {}) {
  return {
    ok: true,
    status: 200,
    headers: responseHeaders({ "X-Request-ID": "stream-response-id", ...headers }),
    body: new ReadableStream({
      start(controller) {
        const encoder = new TextEncoder();
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    json: async () => ({}),
  };
}

function errorResponse(status, body, headers = {}) {
  return {
    ok: false,
    status,
    headers: responseHeaders(headers),
    json: async () => body,
  };
}

async function fetchImpl(url, init = {}) {
  calls.push({ url, init });
  return responseQueue.shift() ?? okResponse({ ok: true });
}

const client = sdk.createFoundryLiteClient({
  baseUrl: BASE_URL,
  token: "token-a",
  headers: { "X-Static-Header": "static-a" },
  context: {
    tenantId: "tenant-a",
    userId: "user-a",
    roles: ["operator", "admin"],
    userAttributes: { department: "sales", region: "apac" },
    applicationId: "osdk-app-orders",
    clientId: "client-orders",
    scopes: ["osdk:object:Order:read", "osdk:object:Order:subscribe"],
  },
  requestIdFactory: () => REQUEST_ID,
  fetchImpl,
  onResponse: (metadata) => telemetry.push(metadata),
});
coveredHelperIds.add("helpers.createFoundryLiteClient");
const osdk = sdk.createFoundryLiteOsdkClient(client);
assert.deepEqual(osdk.requestContext, {
  tenantId: "tenant-a",
  userId: "user-a",
  roles: ["operator", "admin"],
  userAttributes: { department: "sales", region: "apac" },
  applicationId: "osdk-app-orders",
  clientId: "client-orders",
  scopes: ["osdk:object:Order:read", "osdk:object:Order:subscribe"],
});
assert.equal(sdk.Order.kind, "object");
assert.equal(sdk.Order.apiName, "Order");
assert.equal(sdk.Order.primaryKey, "orderId");
assert.deepEqual(sdk.$Ontology.objectApiNames, ["Order", "Customer"]);
assert.deepEqual(sdk.$Ontology.actionApiNames, ["ApproveOrder"]);
assert.deepEqual(sdk.$Ontology.linkApiNames, ["OrderCustomer"]);
assert.equal(osdk.objects.Order, sdk.Order);
assert.equal(osdk.actions.ApproveOrder, sdk.ApproveOrder);
assert.equal(osdk.functions.orderRiskSummary, sdk.orderRiskSummary);
assert.equal(sdk.getObjectType("Order"), sdk.Order);
assert.equal(sdk.getActionType("ApproveOrder"), sdk.ApproveOrder);
const sdkManifest = sdk.sdkPackageManifest();
assert.equal(sdkManifest.packageName, "@foundry-lite/sdk");
assert.equal(sdkManifest.packageVersion, "0.1.0");
assert.equal(sdkManifest.ontologyFingerprint, sdk.ONTOLOGY_CONTRACT_FINGERPRINT);
assert.deepEqual(sdkManifest.objectApiNames, ["Order", "Customer"]);
assert.deepEqual(sdkManifest.linkApiNames, ["OrderCustomer"]);
const staticOntologyIndex = sdk.createFoundryLiteOntologyIndex();
assert.equal(staticOntologyIndex.objectCount, 2);
assert.equal(staticOntologyIndex.getObjectView("Order").generatedObjectType, sdk.Order);
assert.equal(staticOntologyIndex.actionsForObjectType("Order")[0].apiName, "ApproveOrder");
assert.deepEqual(staticOntologyIndex.findObjectTypes("customer").map((view) => view.apiName), [
  "Customer",
  "Order",
]);
const liveOntologyCatalog = {
  ontologyVersionId: "ontology/1",
  versionNumber: 7,
  status: "active",
  createdAt: "2026-06-28T00:00:00Z",
  activatedAt: "2026-06-28T00:01:00Z",
  objectTypes: [
    {
      apiName: "Order",
      displayName: "Order",
      description: "Supply chain order",
      primaryKeyProperty: "orderId",
      backing: {},
      config: {},
      properties: [
        {
          apiName: "orderId",
          displayName: "Order ID",
          dataType: "string",
          nullable: false,
          indexed: true,
          searchable: true,
          editable: false,
          classification: null,
          source: "column",
          columnName: "order_id",
          editPolicy: "read_only",
          derivation: null,
        },
      ],
      actions: [
        {
          apiName: "ApproveOrder",
          displayName: "Approve order",
          target: "Order",
          parameterSchema: {},
          definition: {},
          enabled: true,
        },
      ],
    },
    {
      apiName: "SupplierRisk",
      displayName: "Supplier Risk",
      description: "Dynamic supplier risk object activated after SDK generation",
      primaryKeyProperty: "supplierId",
      backing: {},
      config: {},
      properties: [
        {
          apiName: "supplierId",
          displayName: "Supplier ID",
          dataType: "string",
          nullable: false,
          indexed: true,
          searchable: true,
          editable: false,
          classification: null,
          source: "column",
          columnName: "supplier_id",
          editPolicy: "read_only",
          derivation: null,
        },
        {
          apiName: "riskScore",
          displayName: "Risk Score",
          dataType: "number",
          nullable: true,
          indexed: true,
          searchable: false,
          editable: true,
          classification: "finance",
          source: "column",
          columnName: "risk_score",
          editPolicy: "editable",
          derivation: null,
        },
      ],
      actions: [
        {
          apiName: "EscalateSupplier",
          displayName: "Escalate supplier",
          target: "SupplierRisk",
          parameterSchema: {},
          definition: {},
          enabled: true,
        },
      ],
    },
  ],
  linkTypes: [],
};
const matchingOntologyCatalog = {
  ontologyVersionId: "ontology/1",
  versionNumber: 7,
  status: "active",
  createdAt: "2026-06-28T00:00:00Z",
  activatedAt: "2026-06-28T00:01:00Z",
  ontologyContractFingerprint: sdk.ONTOLOGY_CONTRACT_FINGERPRINT,
  objectTypes: [
    liveOntologyCatalog.objectTypes[0],
    {
      apiName: "Customer",
      displayName: "Customer",
      description: "Supply chain customer",
      primaryKeyProperty: "customerId",
      backing: {},
      config: {},
      properties: [
        {
          apiName: "customerId",
          displayName: "Customer ID",
          dataType: "string",
          nullable: false,
          indexed: true,
          searchable: true,
          editable: false,
          classification: null,
          source: "column",
          columnName: "customer_id",
          editPolicy: "read_only",
          derivation: null,
        },
      ],
      actions: [],
    },
  ],
  linkTypes: [
    {
      apiName: "OrderCustomer",
      displayName: "Order belongs to Customer",
      fromObjectType: "Order",
      toObjectType: "Customer",
      cardinality: "many_to_one",
      backing: {},
    },
  ],
};
const freshSdkReport = sdk.sdkOntologyDriftReport(matchingOntologyCatalog);
assert.equal(freshSdkReport.requiresSdkRegeneration, false);
assert.equal(freshSdkReport.isFingerprintMatched, true);
assert.deepEqual(freshSdkReport.reasonCodes, []);
assert.deepEqual(freshSdkReport.liveObjectApiNames, ["Customer", "Order"]);
assert.equal(sdk.assertFoundryLiteSdkFresh(matchingOntologyCatalog).requiresSdkRegeneration, false);
const liveOntologyIndex = sdk.createFoundryLiteOntologyIndex(liveOntologyCatalog);
assert.equal(liveOntologyIndex.objectCount, 3);
assert.equal(liveOntologyIndex.actionCount, 2);
assert.equal(liveOntologyIndex.hasDynamicOnlyTypes, true);
assert.equal(liveOntologyIndex.hasStaticOnlyTypes, true);
assert.deepEqual(liveOntologyIndex.dynamicOnlyObjectViews.map((view) => view.apiName), ["SupplierRisk"]);
assert.deepEqual(liveOntologyIndex.staticOnlyObjectViews.map((view) => view.apiName), ["Customer"]);
assert.deepEqual(liveOntologyIndex.dynamicOnlyActionViews.map((view) => view.apiName), ["EscalateSupplier"]);
assert.equal(liveOntologyIndex.getObjectView("SupplierRisk").propertyCount, 2);
assert.deepEqual(liveOntologyIndex.getObjectView("SupplierRisk").classifiedPropertyNames, ["riskScore"]);
assert.deepEqual(liveOntologyIndex.actionsForObjectType("SupplierRisk").map((view) => view.apiName), [
  "EscalateSupplier",
]);
assert.deepEqual(liveOntologyIndex.findObjectTypes("supplier risk").map((view) => view.apiName), [
  "SupplierRisk",
]);
assert.deepEqual(liveOntologyIndex.findActionTypes("approve").map((view) => view.apiName), ["ApproveOrder"]);
assert.throws(() => liveOntologyIndex.getActionView("MissingAction"), {
  code: "UNKNOWN_ONTOLOGY_ACTION_VIEW",
});
const staleSdkReport = sdk.sdkOntologyDriftReport(liveOntologyCatalog);
assert.equal(staleSdkReport.requiresSdkRegeneration, true);
assert.equal(staleSdkReport.isFingerprintMatched, null);
assert.deepEqual(staleSdkReport.dynamicOnlyObjectApiNames, ["SupplierRisk"]);
assert.deepEqual(staleSdkReport.staticOnlyObjectApiNames, ["Customer"]);
assert.deepEqual(staleSdkReport.dynamicOnlyActionApiNames, ["EscalateSupplier"]);
assert.deepEqual(staleSdkReport.staticOnlyLinkApiNames, ["OrderCustomer"]);
assert.ok(staleSdkReport.reasonCodes.includes("DYNAMIC_OBJECT_TYPES"));
assert.ok(staleSdkReport.reasonCodes.includes("STATIC_LINK_TYPES"));
assert.throws(() => sdk.assertFoundryLiteSdkFresh(liveOntologyCatalog), {
  code: "OSDK_SDK_REGENERATION_REQUIRED",
});
coveredHelperIds.add("helpers.createFoundryLiteOsdkClient");
coveredHelperIds.add("helpers.createFoundryLiteOntologyIndex");
coveredHelperIds.add("helpers.getObjectType");
coveredHelperIds.add("helpers.getActionType");
coveredHelperIds.add("helpers.sdkPackageManifest");
coveredHelperIds.add("helpers.sdkOntologyDriftReport");
coveredHelperIds.add("helpers.assertFoundryLiteSdkFresh");

let sessionTokenCalls = 0;
const sessionClient = sdk.createFoundryLiteClient({
  baseUrl: BASE_URL,
  tokenProvider: sdk.createSessionTokenProvider(async () => {
    sessionTokenCalls += 1;
    return { accessToken: `session-token-${sessionTokenCalls}` };
  }),
  fetchImpl,
  requestIdFactory: () => REQUEST_ID,
});
responseQueue.push(okResponse({ status: "ok" }));
const beforeSessionCalls = calls.length;
await sessionClient.system.health();
assert.equal(calls.length, beforeSessionCalls + 1, "helpers.createSessionTokenProvider");
assert.equal(calls.at(-1).init.headers.Authorization, "Bearer session-token-1");
assert.equal(sessionTokenCalls, 1);
coveredHelperIds.add("helpers.createSessionTokenProvider");

function assertBaseHeaders(headers, surfaceId) {
  assert.equal(headers["X-Tenant-ID"], "tenant-a", surfaceId);
  assert.equal(headers["X-User-ID"], "user-a", surfaceId);
  assert.equal(headers["X-Roles"], "operator,admin", surfaceId);
  assert.equal(headers["X-User-Attributes"], JSON.stringify({ department: "sales", region: "apac" }), surfaceId);
  assert.equal(headers["X-Foundry-Lite-App-ID"], "osdk-app-orders", surfaceId);
  assert.equal(headers["X-Foundry-Lite-Client-ID"], "client-orders", surfaceId);
  assert.equal(
    headers["X-Foundry-Lite-Scopes"],
    "osdk:object:Order:read osdk:object:Order:subscribe",
    surfaceId,
  );
  assert.equal(headers["X-Request-ID"], REQUEST_ID, surfaceId);
  assert.equal(headers.Authorization, "Bearer token-a", surfaceId);
  assert.equal(headers["X-Static-Header"], "static-a", surfaceId);
}

function assertBody(call, expectedBody, surfaceId) {
  if (expectedBody === undefined) {
    assert.equal(call.init.body, undefined, surfaceId);
    return;
  }
  if (expectedBody.kind === "formData") {
    assertFormData(call.init.body, expectedBody, surfaceId);
    return;
  }
  assert.deepEqual(JSON.parse(call.init.body), expectedBody, surfaceId);
}

function assertFormData(body, expectedBody, surfaceId) {
  assert.ok(body instanceof FormData, surfaceId);
  const entries = Object.fromEntries(body.entries());
  for (const [name, value] of Object.entries(expectedBody.fields ?? {})) {
    assert.equal(entries[name], value, `${surfaceId}:${name}`);
  }
  const uploadedFile = entries.file;
  if (expectedBody.file) {
    assert.ok(uploadedFile, `${surfaceId}:file`);
    assert.equal(uploadedFile.name, expectedBody.file.name, surfaceId);
    assert.equal(uploadedFile.type, expectedBody.file.type, surfaceId);
    assert.equal(uploadedFile.size, expectedBody.file.size, surfaceId);
  }
  if (expectedBody.files) {
    const uploadedFiles = body.getAll("files");
    assert.equal(uploadedFiles.length, expectedBody.files.length, surfaceId);
    expectedBody.files.forEach((expectedFile, index) => {
      assert.equal(uploadedFiles[index].name, expectedFile.name, `${surfaceId}:files:${index}:name`);
      assert.equal(uploadedFiles[index].type, expectedFile.type, `${surfaceId}:files:${index}:type`);
      assert.equal(uploadedFiles[index].size, expectedFile.size, `${surfaceId}:files:${index}:size`);
    });
  }
}

function assertRequest(call, expectation) {
  const requestUrl = new URL(call.url);
  const headers = call.init.headers ?? {};
  assert.equal(requestUrl.origin, BASE_URL, expectation.surfaceId);
  assert.equal(`${requestUrl.pathname}${requestUrl.search}`, expectation.path, expectation.surfaceId);
  assert.equal(call.init.method ?? "GET", expectation.method ?? "GET", expectation.surfaceId);
  assertBaseHeaders(headers, expectation.surfaceId);
  for (const [name, value] of Object.entries(expectation.headers ?? {})) {
    assert.equal(headers[name], value, expectation.surfaceId);
  }
  assertBody(call, expectation.body, expectation.surfaceId);
}

async function expectSdkCall(surfaceId, invoke, expectation) {
  responseQueue.push(okResponse({ surfaceId }));
  const beforeCalls = calls.length;
  const beforeTelemetry = telemetry.length;
  const result = await invoke();
  assert.equal(calls.length, beforeCalls + 1, surfaceId);
  assert.equal(telemetry.length, beforeTelemetry + 1, surfaceId);
  const call = calls.at(-1);
  assertRequest(call, { surfaceId, ...expectation });
  assert.deepEqual(
    telemetry.at(-1),
    {
      path: expectation.path,
      status: 200,
      ok: true,
      requestId: RESPONSE_REQUEST_ID,
    },
    surfaceId,
  );
  coveredSurfaceIds.add(surfaceId);
  return result;
}

function assertMissingIdempotencyFailFast(surfaceId, invoke, operationName) {
  const beforeCalls = calls.length;
  assert.throws(
    invoke,
    (error) => {
      assert.equal(error.name, "FoundryLiteApiError", surfaceId);
      assert.equal(error.code, "MISSING_IDEMPOTENCY_KEY", surfaceId);
      assert.equal(error.retryable, false, surfaceId);
      assert.deepEqual(error.details, { operationName }, surfaceId);
      return true;
    },
    surfaceId,
  );
  assert.equal(calls.length, beforeCalls, surfaceId);
  coveredMissingIdempotencySurfaceIds.add(surfaceId);
}

async function assertOsdkFailFast(surfaceId, invoke, expectedCode) {
  const beforeCalls = calls.length;
  await assert.rejects(
    invoke,
    (error) => {
      assert.equal(error.name, "FoundryLiteApiError", surfaceId);
      assert.equal(error.code, expectedCode, surfaceId);
      assert.equal(error.retryable, false, surfaceId);
      return true;
    },
    surfaceId,
  );
  assert.equal(calls.length, beforeCalls, surfaceId);
}

await expectSdkCall("system.health", () => client.system.health(), {
  path: "/healthz",
});
await expectSdkCall("datasets.list", () => client.datasets.list(), {
  path: "/api/datasets",
});
await expectSdkCall("datasets.preview", () => client.datasets.preview("clean space", "orders/daily", { limit: 25 }), {
  path: "/api/datasets/clean%20space/orders%2Fdaily/preview?limit=25",
});
await expectSdkCall("datasets.preview", () => client.datasets.preview("clean", "orders", { version: "v/1" }), {
  path: "/api/datasets/clean/orders/preview?version=v%2F1",
});
const datasetExploration = {
  version: "v/1",
  filters: [{ column: "amount", operator: "gte", value: 3 }],
  sort: { column: "amount", direction: "desc" },
  profile: "amount",
  limit: 100,
  offset: 2,
};
await expectSdkCall("datasets.explore", () => client.datasets.explore("clean space", "orders/daily", datasetExploration), {
  path: "/api/datasets/clean%20space/orders%2Fdaily/explore",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: datasetExploration,
});
await expectSdkCall("datasets.versions", () => client.datasets.versions("clean", "orders"), {
  path: "/api/datasets/clean/orders/versions",
});
await expectSdkCall(
  "datasets.inspect",
  () => client.datasets.inspect("clean space", "orders/daily", { version: "version/1" }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/inspect?version=version%2F1",
  },
);
await expectSdkCall(
  "datasets.aggregate",
  () =>
    client.datasets.aggregate("clean space", "orders/daily", {
      version: "version/1",
      filter: [{ column: "status", operator: "eq", value: "PENDING" }],
      groupBy: ["region"],
      select: [{ function: "count", name: "value" }],
    }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/aggregate",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      version: "version/1",
      filter: [{ column: "status", operator: "eq", value: "PENDING" }],
      groupBy: ["region"],
      select: [{ function: "count", name: "value" }],
    },
  },
);
await expectSdkCall("datasets.qualityChecks.list", () => client.datasets.qualityChecks.list("clean", "orders"), {
  path: "/api/datasets/clean/orders/quality-contract/checks",
});
await expectSdkCall(
  "datasets.qualityChecks.create",
  () =>
    client.datasets.qualityChecks.create("clean space", "orders/daily", {
      config: { type: "row_count_min", min: 3 },
      severity: "warn",
    }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/checks",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { config: { type: "row_count_min", min: 3 }, severity: "warn" },
  },
);
await expectSdkCall(
  "datasets.qualityChecks.update",
  () =>
    client.datasets.qualityChecks.update("clean space", "orders/daily", "check/1", {
      enabled: false,
    }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/checks/check%2F1",
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: { enabled: false },
  },
);
await expectSdkCall(
  "datasets.qualityResults.list",
  () => client.datasets.qualityResults.list("clean space", "orders/daily", { limit: 5 }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/results?limit=5",
  },
);
await expectSdkCall(
  "datasets.qualityResults.summary",
  () => client.datasets.qualityResults.summary("clean space", "orders/daily", { latestLimit: 3 }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/results/summary?latest_limit=3",
  },
);
await expectSdkCall(
  "datasets.qualityContracts.list",
  () => client.datasets.qualityContracts.list("clean space", "orders/daily", { limit: 5 }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/contracts?limit=5",
  },
);
await expectSdkCall(
  "datasets.qualityContracts.create",
  () =>
    client.datasets.qualityContracts.create("clean space", "orders/daily", {
      ownerUserId: "data-owner",
      description: "orders quality contract",
    }),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/contracts",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { ownerUserId: "data-owner", description: "orders quality contract" },
  },
);
await expectSdkCall(
  "datasets.qualityContracts.get",
  () => client.datasets.qualityContracts.get("clean space", "orders/daily", "dqcv/1"),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/contracts/dqcv%2F1",
  },
);
await expectSdkCall(
  "datasets.qualityContracts.activate",
  () => client.datasets.qualityContracts.activate("clean space", "orders/daily", "dqcv/1"),
  {
    path: "/api/datasets/clean%20space/orders%2Fdaily/quality-contract/contracts/dqcv%2F1/activate",
    method: "POST",
  },
);
await expectSdkCall("ontology.catalog", () => client.ontology.catalog(), {
  path: "/api/ontology/catalog",
});
await expectSdkCall("ontology.discover", () => client.ontology.discover(), {
  path: "/api/ontology/discover",
});
const discoveryChoice = { operation: "favoriteObject", objectType: "Order", isFavorite: true };
const groupCreate = { projectId: "project", displayName: "Orders", expectedVersion: 0, objectTypes: ["Order"] };
const groupUpdate = { ...groupCreate, expectedVersion: 1, objectTypes: ["Order", "Customer"] };
await expectSdkCall("ontology.saveDiscovery", () =>
  client.ontology.saveDiscovery(discoveryChoice, { idempotencyKey: "discover-1" }), {
    path: "/api/ontology/discover", method: "PUT", body: discoveryChoice,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "discover-1" },
  });
assertMissingIdempotencyFailFast("ontology.saveDiscovery", () =>
  client.ontology.saveDiscovery(discoveryChoice), "ontology.saveDiscovery");
await expectSdkCall("ontology.createTypeGroup", () =>
  client.ontology.createTypeGroup(groupCreate, { idempotencyKey: "discover-2" }), {
    path: "/api/ontology/type-groups", method: "POST", body: groupCreate,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "discover-2" },
  });
assertMissingIdempotencyFailFast("ontology.createTypeGroup", () =>
  client.ontology.createTypeGroup(groupCreate), "ontology.createTypeGroup");
await expectSdkCall("ontology.updateTypeGroup", () =>
  client.ontology.updateTypeGroup("group/1", groupUpdate, { idempotencyKey: "discover-3" }), {
    path: "/api/ontology/type-groups/group%2F1", method: "PUT", body: groupUpdate,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "discover-3" },
  });
assertMissingIdempotencyFailFast("ontology.updateTypeGroup", () =>
  client.ontology.updateTypeGroup("group/1", groupUpdate), "ontology.updateTypeGroup");
await expectSdkCall("ontology.validate", () => client.ontology.validate({ yaml: "objectTypes: []" }), {
  path: "/api/ontology/validate",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { yaml: "objectTypes: []" },
});
await expectSdkCall("ontology.apply", () => client.ontology.apply({ yamlText: "objectTypes: []" }), {
  path: "/api/ontology/apply",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { yamlText: "objectTypes: []" },
});
await expectSdkCall("ontology.rollback", () => client.ontology.rollback({ versionNumber: 6 }), {
  path: "/api/ontology/rollback",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { versionNumber: 6 },
});
await expectSdkCall(
  "ontology.resources.usage",
  () => client.ontology.resources.usage("object_type", "Order Item", { windowDays: 14 }),
  {
    path: "/api/ontology/resources/object_type/Order%20Item/usage?windowDays=14",
  },
);
await expectSdkCall(
  "ontology.resources.dependents",
  () => client.ontology.resources.dependents("object_type", "Order Item"),
  {
    path: "/api/ontology/resources/object_type/Order%20Item/dependents",
  },
);
await expectSdkCall(
  "ontology.proposals.submit",
  () =>
    client.ontology.proposals.submit(
      {
        yamlText: "objectTypes: []",
        title: "Add supplier risk object",
        description: "Governance proposal from the ontology workspace",
      },
      { idempotencyKey: "proposal-submit-key" },
    ),
  {
    path: "/api/ontology/proposals",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "proposal-submit-key" },
    body: {
      yamlText: "objectTypes: []",
      title: "Add supplier risk object",
      description: "Governance proposal from the ontology workspace",
    },
  },
);
assertMissingIdempotencyFailFast(
  "ontology.proposals.submit",
  () =>
    client.ontology.proposals.submit({
      yamlText: "objectTypes: []",
      title: "Add supplier risk object",
    }),
  "ontology.proposals.submit",
);
await expectSdkCall(
  "ontology.proposals.list",
  () => client.ontology.proposals.list({ status: "pending", cursor: "cursor/1", limit: 25 }),
  {
    path: "/api/ontology/proposals?status=pending&cursor=cursor%2F1&limit=25",
  },
);
await expectSdkCall("ontology.proposals.get", () => client.ontology.proposals.get("proposal/1"), {
  path: "/api/ontology/proposals/proposal%2F1",
});
await expectSdkCall(
  "ontology.proposals.update",
  () =>
    client.ontology.proposals.update("proposal/1", {
      yamlText: "objectTypes: []",
      expectedFingerprint: "sha256:proposal",
      title: "Revised proposal",
    }),
  {
    path: "/api/ontology/proposals/proposal%2F1/update",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      yamlText: "objectTypes: []",
      expectedFingerprint: "sha256:proposal",
      title: "Revised proposal",
    },
  },
);
await expectSdkCall(
  "ontology.proposals.assign",
  () => client.ontology.proposals.assign("proposal/1", { reviewerUserId: "ontology/reviewer" }),
  {
    path: "/api/ontology/proposals/proposal%2F1/assign",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { reviewerUserId: "ontology/reviewer" },
  },
);
await expectSdkCall(
  "ontology.proposals.decide",
  () =>
    client.ontology.proposals.decide("proposal/1", {
      decision: "approved",
      expectedFingerprint: "sha256:proposal",
      comment: "Migration plan reviewed",
    }),
  {
    path: "/api/ontology/proposals/proposal%2F1/decide",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      decision: "approved",
      expectedFingerprint: "sha256:proposal",
      comment: "Migration plan reviewed",
    },
  },
);
await expectSdkCall(
  "ontology.proposals.execute",
  () => client.ontology.proposals.execute("proposal/1", { expectedFingerprint: "sha256:proposal" }),
  {
    path: "/api/ontology/proposals/proposal%2F1/execute",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { expectedFingerprint: "sha256:proposal" },
  },
);
await expectSdkCall(
  "ontology.proposals.withdraw",
  () => client.ontology.proposals.withdraw("proposal/1", { reason: "superseded by a newer proposal" }),
  {
    path: "/api/ontology/proposals/proposal%2F1/withdraw",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { reason: "superseded by a newer proposal" },
  },
);
await expectSdkCall(
  "ontology.branches.create",
  () =>
    client.ontology.branches.create(
      { name: "supplier-risk-redesign" },
      { idempotencyKey: "branch-create-key" },
    ),
  {
    path: "/api/ontology/branches",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "branch-create-key" },
    body: { name: "supplier-risk-redesign" },
  },
);
assertMissingIdempotencyFailFast(
  "ontology.branches.create",
  () => client.ontology.branches.create({ name: "supplier-risk-redesign" }),
  "ontology.branches.create",
);
await expectSdkCall(
  "ontology.branches.list",
  () => client.ontology.branches.list({ status: "open", cursor: "cursor/1", limit: 25 }),
  {
    path: "/api/ontology/branches?status=open&cursor=cursor%2F1&limit=25",
  },
);
await expectSdkCall("ontology.branches.get", () => client.ontology.branches.get("branch/1"), {
  path: "/api/ontology/branches/branch%2F1",
});
await expectSdkCall(
  "ontology.branches.update",
  () =>
    client.ontology.branches.update("branch/1", {
      yamlText: "objectTypes: []",
      expectedFingerprint: "sha256:branch",
    }),
  {
    path: "/api/ontology/branches/branch%2F1/update",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { yamlText: "objectTypes: []", expectedFingerprint: "sha256:branch" },
  },
);
await expectSdkCall("ontology.branches.actionTypes.list", () => client.ontology.branches.actionTypes.list("branch/1"), {
  path: "/api/ontology/branches/branch%2F1/action-types",
});
await expectSdkCall(
  "ontology.branches.actionTypes.get",
  () => client.ontology.branches.actionTypes.get("branch/1", "Set/Status"),
  { path: "/api/ontology/branches/branch%2F1/action-types/Set%2FStatus" },
);
const branchActionDefinition = {
  contractVersion: 3,
  apiName: "SetOrderStatus",
  target: "Order",
  parameters: [],
  rules: [],
};
await expectSdkCall(
  "ontology.branches.actionTypes.create",
  () =>
    client.ontology.branches.actionTypes.create(
      "branch/1",
      { definition: branchActionDefinition, expectedFingerprint: "sha256:branch" },
      { idempotencyKey: "branch-action-create" },
    ),
  {
    path: "/api/ontology/branches/branch%2F1/action-types",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "branch-action-create" },
    body: { definition: branchActionDefinition, expectedFingerprint: "sha256:branch" },
  },
);
assertMissingIdempotencyFailFast(
  "ontology.branches.actionTypes.create",
  () =>
    client.ontology.branches.actionTypes.create("branch/1", {
      definition: branchActionDefinition,
      expectedFingerprint: "sha256:branch",
    }),
  "ontology.branches.actionTypes.create",
);
await expectSdkCall(
  "ontology.branches.actionTypes.update",
  () =>
    client.ontology.branches.actionTypes.update(
      "branch/1",
      "Set/Status",
      { definition: branchActionDefinition, expectedFingerprint: "sha256:branch-2" },
      { idempotencyKey: "branch-action-update" },
    ),
  {
    path: "/api/ontology/branches/branch%2F1/action-types/Set%2FStatus",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "branch-action-update" },
    body: { definition: branchActionDefinition, expectedFingerprint: "sha256:branch-2" },
  },
);
assertMissingIdempotencyFailFast(
  "ontology.branches.actionTypes.update",
  () =>
    client.ontology.branches.actionTypes.update("branch/1", "SetOrderStatus", {
      definition: branchActionDefinition,
      expectedFingerprint: "sha256:branch-2",
    }),
  "ontology.branches.actionTypes.update",
);
await expectSdkCall(
  "ontology.branches.actionTypes.delete",
  () =>
    client.ontology.branches.actionTypes.delete(
      "branch/1",
      "Set/Status",
      { expectedFingerprint: "sha256:branch-3" },
      { idempotencyKey: "branch-action-delete" },
    ),
  {
    path: "/api/ontology/branches/branch%2F1/action-types/Set%2FStatus",
    method: "DELETE",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "branch-action-delete" },
    body: { expectedFingerprint: "sha256:branch-3" },
  },
);
assertMissingIdempotencyFailFast(
  "ontology.branches.actionTypes.delete",
  () =>
    client.ontology.branches.actionTypes.delete("branch/1", "SetOrderStatus", {
      expectedFingerprint: "sha256:branch-3",
    }),
  "ontology.branches.actionTypes.delete",
);
await expectSdkCall("ontology.branches.diff", () => client.ontology.branches.diff("branch/1"), {
  path: "/api/ontology/branches/branch%2F1/diff",
});
await expectSdkCall(
  "ontology.branches.rebase",
  () =>
    client.ontology.branches.rebase("branch/1", {
      expectedFingerprint: "sha256:branch",
      resolutions: [{ kind: "objectType", apiName: "Order", use: "branch" }],
    }),
  {
    path: "/api/ontology/branches/branch%2F1/rebase",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      expectedFingerprint: "sha256:branch",
      resolutions: [{ kind: "objectType", apiName: "Order", use: "branch" }],
    },
  },
);
await expectSdkCall(
  "ontology.branches.propose",
  () =>
    client.ontology.branches.propose(
      "branch/1",
      { title: "Merge supplier risk redesign", description: "Branch merge request" },
      { idempotencyKey: "branch-propose-key" },
    ),
  {
    path: "/api/ontology/branches/branch%2F1/propose",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "branch-propose-key" },
    body: { title: "Merge supplier risk redesign", description: "Branch merge request" },
  },
);
assertMissingIdempotencyFailFast(
  "ontology.branches.propose",
  () => client.ontology.branches.propose("branch/1", { title: "Merge supplier risk redesign" }),
  "ontology.branches.propose",
);
await expectSdkCall(
  "ontology.branches.abandon",
  () => client.ontology.branches.abandon("branch/1"),
  {
    path: "/api/ontology/branches/branch%2F1/abandon",
    method: "POST",
  },
);
await expectSdkCall("aip.models.list", () => client.aip.models.list(), { path: "/api/aip/models" });
const studioRoot = "/api/aip/studio";
const studioFiles = studioRoot + "/files";
const studioFile = studioFiles + "/file%2F1";
const studioSession = studioRoot + "/sessions/s%2F1";
const studioWrite = { idempotencyKey: "studio-version" };
const studioPost = (path, body) => ({
  path, body, method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": studioWrite.idempotencyKey },
});
const threadDelete = { expectedRevision: 2 };
await expectSdkCall("aip.threads.list", () => client.aip.threads.list(), { path: "/api/aip/threads" });
await expectSdkCall("aip.threads.documents", () => client.aip.threads.documents(), { path: "/api/aip/threads/documents" });
await expectSdkCall("aip.threads.delete", () => client.aip.threads.delete("s/1", threadDelete, studioWrite), studioPost("/api/aip/threads/s%2F1/delete", threadDelete));
assertMissingIdempotencyFailFast("aip.threads.delete", () => client.aip.threads.delete("s/1", threadDelete), "aip.studio");
const studioDraft = {
  name: "Orders", kind: "agent", expectedRevision: 0,
  definition: { modelAlias: "default-completion", systemPrompt: "Check the order" },
};
const studioPublish = { name: "Published", sourceRef: "orders", sourceRevision: 2, expectedVersion: 0 };
const studioStart = { version: 1, origin: "preview", inputs: { id: "O-1001" }, deferInitial: true };
const studioChange = { expectedRevision: 1, operation: "initial" };
const logicPath = "/api/aip/logic/functions/file%2F1/runs";
const logicRun = "/api/aip/logic/runs/run%2F1";
const logicInputs = { version: 3, inputs: { order: "A-1" } };
const logicOperation = { operation: "review", target: 0, expectedRevision: 3 };
await expectSdkCall("aip.logic.runs", () => client.aip.logic.runs("file/1"), { path: logicPath });
await expectSdkCall("aip.logic.execute", () => client.aip.logic.execute("file/1", logicInputs, studioWrite), studioPost(logicPath, logicInputs));
await expectSdkCall("aip.logic.run", () => client.aip.logic.run("run/1"), { path: logicRun });
await expectSdkCall("aip.logic.update", () => client.aip.logic.update("run/1", logicOperation, studioWrite), studioPost(logicRun + "/operations", logicOperation));
assertMissingIdempotencyFailFast("aip.logic.execute", () => client.aip.logic.execute("file/1", logicInputs), "aip.studio");
assertMissingIdempotencyFailFast("aip.logic.update", () => client.aip.logic.update("run/1", logicOperation), "aip.studio");
await expectSdkCall("aip.studio.list", () => client.aip.studio.list(), { path: studioFiles });
await expectSdkCall("aip.studio.get", () => client.aip.studio.get("file/1", { version: 3, before: 4 }), { path: studioFile + "?version=3&before=4" });
await expectSdkCall("aip.studio.save", () => client.aip.studio.save("file/1", studioDraft, studioWrite), studioPost(studioFile + "/versions", studioDraft));
await expectSdkCall("aip.studio.publish", () => client.aip.studio.publish("file/1", studioPublish, studioWrite), studioPost(studioFile + "/publish", studioPublish));
const assistPayload = { expectedVersion: 1, expectedRevision: 0, isEnabled: true };
await expectSdkCall("aip.studio.setAssist", () => client.aip.studio.setAssist("file/1", assistPayload, studioWrite), studioPost(studioFile + "/assist", assistPayload));
await expectSdkCall("aip.studio.monitoring", () => client.aip.studio.monitoring("file/1", 7), { path: studioFile + "/monitoring?days=7" });
await expectSdkCall("aip.studio.sessions", () => client.aip.studio.sessions("file/1"), { path: studioFile + "/sessions" });
await expectSdkCall("aip.studio.start", () => client.aip.studio.start("file/1", studioStart, studioWrite), studioPost(studioFile + "/sessions", studioStart));
const workshopStart = {
  origin: "workshop", version: 2, inputs: { name: "Orders" },
  selections: { current: ["O-1001", "O-1003"] },
  workshop: { sourceRef: "desk", widgetId: "support", version: 1, isPreview: false },
};
await expectSdkCall("aip.studio.sessions", () => client.aip.studio.sessions("file/1", workshopStart.workshop), { path: studioFile + "/sessions?workshopRef=desk&widgetId=support&appVersion=1&isPreview=false" });
await expectSdkCall("aip.studio.start", () => client.aip.studio.start("file/1", workshopStart, studioWrite), studioPost(studioFile + "/sessions", workshopStart));
await expectSdkCall("aip.studio.session", () => client.aip.studio.session("s/1", 2), { path: studioSession + "?through=2" });
await expectSdkCall("aip.studio.update", () => client.aip.studio.update("s/1", studioChange, studioWrite), studioPost(studioSession + "/events", studioChange));
for (const method of ["save", "publish", "setAssist", "start", "update"]) {
  assertMissingIdempotencyFailFast("aip.studio." + method, () => client.aip.studio[method]("file/1", {}), "aip.studio");
}
await expectSdkCall(
  "aip.builder.validate",
  () =>
    client.aip.builder.validate({
      agentVersionId: "agent-demo:v1",
      releaseChannel: "dev",
      modelAliasVersion: "support-assistant@1",
      promptVersionId: "prompt-v1",
      contextSources: [
        {
          sourceId: "ctx-orders",
          kind: "object_set",
          securityPartition: "tenant-a:orders",
          selectedProperties: ["status", "riskScore"],
          tokenBudget: 1200,
        },
      ],
      toolManifest: [
        {
          toolId: "read_order",
          version: "1",
          effect: "READ",
          confirmationPolicy: "NONE",
          status: "published",
          inputSchema: { type: "object" },
          outputSchema: { type: "object" },
        },
      ],
      logicBlocks: [
        { blockId: "load-order", kind: "CallFunction", inputs: { toolId: "read_order" } },
        { blockId: "answer", kind: "Output", inputs: { fromBlock: "load-order" }, dependsOn: ["load-order"] },
      ],
      evalAxes: ["Quality", "Security"],
      agentAllowedActions: ["ApproveOrder"],
      maxLogicBlocks: 8,
    }),
  {
    path: "/api/aip/builder/validate",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      agentVersionId: "agent-demo:v1",
      releaseChannel: "dev",
      modelAliasVersion: "support-assistant@1",
      promptVersionId: "prompt-v1",
      contextSources: [
        {
          sourceId: "ctx-orders",
          kind: "object_set",
          securityPartition: "tenant-a:orders",
          selectedProperties: ["status", "riskScore"],
          tokenBudget: 1200,
        },
      ],
      toolManifest: [
        {
          toolId: "read_order",
          version: "1",
          effect: "READ",
          confirmationPolicy: "NONE",
          status: "published",
          inputSchema: { type: "object" },
          outputSchema: { type: "object" },
        },
      ],
      logicBlocks: [
        { blockId: "load-order", kind: "CallFunction", inputs: { toolId: "read_order" } },
        { blockId: "answer", kind: "Output", inputs: { fromBlock: "load-order" }, dependsOn: ["load-order"] },
      ],
      evalAxes: ["Quality", "Security"],
      agentAllowedActions: ["ApproveOrder"],
      maxLogicBlocks: 8,
    },
  },
);
await expectSdkCall(
  "aip.builder.run",
  () =>
    client.aip.builder.run({
      logicRunId: "logic-web-1",
      agentVersionId: "agent-demo:v1",
      releaseChannel: "dev",
      modelAliasVersion: "support-assistant@1",
      promptVersionId: "prompt-v1",
      contextSources: [
        {
          sourceId: "ctx-orders",
          kind: "object_set",
          securityPartition: "tenant-a:orders",
          selectedProperties: ["status", "riskScore"],
          tokenBudget: 1200,
        },
      ],
      toolManifest: [
        {
          toolId: "read_order",
          version: "1",
          effect: "READ",
          confirmationPolicy: "NONE",
          status: "published",
          inputSchema: { type: "object" },
          outputSchema: { type: "object" },
        },
      ],
      logicBlocks: [
        { blockId: "load-order", kind: "CallFunction", inputs: { toolId: "read_order" } },
        { blockId: "answer", kind: "Output", inputs: { fromBlock: "load-order" }, dependsOn: ["load-order"] },
      ],
      evalAxes: ["Quality", "Security"],
      agentAllowedTools: ["read_order"],
      agentAllowedActions: ["ApproveOrder"],
      modelAllowedClassifications: ["public"],
      inputJson: { objectId: "O-1" },
      userMessage: "Run the draft",
      maxLogicBlocks: 8,
    }),
  {
    path: "/api/aip/builder/run",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      logicRunId: "logic-web-1",
      agentVersionId: "agent-demo:v1",
      releaseChannel: "dev",
      modelAliasVersion: "support-assistant@1",
      promptVersionId: "prompt-v1",
      contextSources: [
        {
          sourceId: "ctx-orders",
          kind: "object_set",
          securityPartition: "tenant-a:orders",
          selectedProperties: ["status", "riskScore"],
          tokenBudget: 1200,
        },
      ],
      toolManifest: [
        {
          toolId: "read_order",
          version: "1",
          effect: "READ",
          confirmationPolicy: "NONE",
          status: "published",
          inputSchema: { type: "object" },
          outputSchema: { type: "object" },
        },
      ],
      logicBlocks: [
        { blockId: "load-order", kind: "CallFunction", inputs: { toolId: "read_order" } },
        { blockId: "answer", kind: "Output", inputs: { fromBlock: "load-order" }, dependsOn: ["load-order"] },
      ],
      evalAxes: ["Quality", "Security"],
      agentAllowedTools: ["read_order"],
      agentAllowedActions: ["ApproveOrder"],
      modelAllowedClassifications: ["public"],
      inputJson: { objectId: "O-1" },
      userMessage: "Run the draft",
      maxLogicBlocks: 8,
    },
  },
);
await expectSdkCall(
  "aip.agent.run",
  () =>
    client.aip.agent.run({
      agentRunId: "agent-web-1",
      agentVersionId: "agent-demo:v1",
      modelAlias: "support-assistant",
      promptVersionId: "prompt-v1",
      userMessage: "Explain O-1",
      agentInstruction: "Answer with authorized context only.",
      securityPartition: "tenant-a:orders",
      allowedSecurityPartitions: ["tenant-a:orders"],
      stateJson: { objectId: "O-1" },
      outputSchema: { type: "object" },
      dataClassification: "internal",
      maxContextItems: 4,
      maxContextTokens: 1200,
      maxModelCalls: 1,
      maxLoopIterations: 1,
    }),
  {
    path: "/api/aip/agent/run",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      agentRunId: "agent-web-1",
      agentVersionId: "agent-demo:v1",
      modelAlias: "support-assistant",
      promptVersionId: "prompt-v1",
      userMessage: "Explain O-1",
      agentInstruction: "Answer with authorized context only.",
      securityPartition: "tenant-a:orders",
      allowedSecurityPartitions: ["tenant-a:orders"],
      stateJson: { objectId: "O-1" },
      outputSchema: { type: "object" },
      dataClassification: "internal",
      maxContextItems: 4,
      maxContextTokens: 1200,
      maxModelCalls: 1,
      maxLoopIterations: 1,
    },
  },
);
await expectSdkCall(
  "aip.fde.catalog",
  () => client.aip.fde.catalog(),
  {
    path: "/api/aip/fde/catalog",
    method: "GET",
    headers: {},
  },
);
await expectSdkCall(
  "aip.fde.run",
  () =>
    client.aip.fde.run({
      userMessage: "Create Restaurant and Booking types on my branch.",
      workspaceRef: "ontology-branch:ontbranch-1",
      mode: "ontology_editing",
      toolDiscovery: "lazy",
      capabilities: ["ontology.inspect", "ontology.validate", "ontology.edit"],
      approvedToolIds: ["ontology.branch.apply_patch"],
      attachedContextRefs: ["dataset:clean.restaurants"],
      agentRunId: "fde-web-1",
      maxToolCalls: 4,
    }),
  {
    path: "/api/aip/fde/run",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      userMessage: "Create Restaurant and Booking types on my branch.",
      workspaceRef: "ontology-branch:ontbranch-1",
      mode: "ontology_editing",
      toolDiscovery: "lazy",
      capabilities: ["ontology.inspect", "ontology.validate", "ontology.edit"],
      approvedToolIds: ["ontology.branch.apply_patch"],
      attachedContextRefs: ["dataset:clean.restaurants"],
      agentRunId: "fde-web-1",
      maxToolCalls: 4,
    },
  },
);
await expectSdkCall(
  "aip.fde.approveMcpConfirmation",
  () => client.aip.fde.approveMcpConfirmation("app/build tools", "challenge/1"),
  {
    path: "/api/aip/fde/mcp/app%2Fbuild%20tools/confirmations/challenge%2F1/approve",
    method: "POST",
    headers: {},
  },
);
const pilotDomainBrief = {
  actors: ["operator"],
  records: [{ name: "Work item", apiName: "WorkItem", fields: [{ name: "Team", apiName: "team" }] }],
  lifecycleStates: ["NEW", "DONE"],
  actions: [{ name: "Complete", apiName: "CompleteWorkItem", fromStates: ["NEW"], toState: "DONE", allowedActors: ["operator"] }],
  policies: [{ name: "Completion evidence", statement: "Keep a completion record." }],
  evidence: ["operator", "before and after status"],
};
await expectSdkCall(
  "aip.pilot.plan",
  () => client.aip.pilot.plan({
    applicationName: "Dining Concierge",
    domainDescription: "Booking operations",
    domainBrief: pilotDomainBrief,
  }),
  {
    path: "/api/aip/pilot/plan",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      applicationName: "Dining Concierge",
      domainDescription: "Booking operations",
      domainBrief: pilotDomainBrief,
    },
  },
);
const pilotPlan = {
  operationType: "pilot_generation_plan",
  applicationName: "Dining Concierge",
  domainDescription: "Booking operations",
  domainBrief: pilotDomainBrief,
  domainOsBlueprint: {},
  businessSystemDefinition: {
    schemaVersion: "foundry-lite-business-system-definition/v3",
    definitionFingerprint: "sha256:pilot-definition",
    identity: { applicationId: "dining_concierge", name: "Dining Concierge", summary: "Booking operations" },
    businessModel: {},
    access: {},
    experience: { componentCatalogVersion: "foundry-lite-workshop-components/v5", workshopApp: {}, surfaces: [] },
    agentWork: {},
    deployment: {},
  },
  slug: "dining-concierge",
  projectDisplayName: "Dining Concierge Pilot",
  seed: {},
  ontologyResources: [],
  applicationResources: [],
  react: {},
  ci: {},
  requiredApprovals: ["pilot.application.generate"],
};
await expectSdkCall(
  "aip.pilot.generate",
  () => client.aip.pilot.generate({ plan: pilotPlan }, { idempotencyKey: "pilot-generate-1" }),
  {
    path: "/api/aip/pilot/applications",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "pilot-generate-1" },
    body: { plan: pilotPlan },
  },
);
await expectSdkCall(
  "aip.pilot.get",
  () => client.aip.pilot.get("ri.foundry-lite.pilot.abc"),
  { path: "/api/aip/pilot/applications/ri.foundry-lite.pilot.abc", method: "GET", headers: {} },
);
await expectSdkCall(
  "aip.pilot.getOperating",
  () => client.aip.pilot.getOperating("osdk app/1"),
  { path: "/api/aip/pilot/operating-applications/osdk%20app%2F1", method: "GET", headers: {} },
);
await expectSdkCall(
  "aip.pilot.queryObjects",
  () => client.aip.pilot.queryObjects("osdk app/1", "Work Item", { limit: 12, search: "긴급" }),
  {
    path: "/api/aip/pilot/operating-applications/osdk%20app%2F1/objects/Work%20Item/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { limit: 12, search: "긴급" },
  },
);
const pilotActionPlan = {
  target: { objectType: "WorkItem", objectId: "work/1" },
  expectedObjectVersion: 2,
  params: { completionEvidence: "photo/1" },
};
await expectSdkCall(
  "aip.pilot.startAction",
  () => client.aip.pilot.startAction("osdk app/1", "Complete Work", pilotActionPlan, {
    idempotencyKey: "pilot-action-1",
    waitSeconds: 10,
  }),
  {
    path: "/api/aip/pilot/operating-applications/osdk%20app%2F1/actions/Complete%20Work/runs?waitSeconds=10",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "pilot-action-1" },
    body: pilotActionPlan,
  },
);
assertMissingIdempotencyFailFast(
  "aip.pilot.startAction",
  () => client.aip.pilot.startAction("osdk app/1", "Complete Work", pilotActionPlan),
  "aip.pilot.startAction",
);
assertMissingIdempotencyFailFast(
  "aip.pilot.generate",
  () => client.aip.pilot.generate({ plan: pilotPlan }),
  "aip.pilot.generate",
);
await expectSdkCall(
  "aip.citations.resolveNavigation",
  () =>
    client.aip.citations.resolveNavigation({
      navigationRef: "flite-citation-nav.v1.signed",
    }),
  {
    path: "/api/aip/citations/navigation/resolve",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { navigationRef: "flite-citation-nav.v1.signed" },
  },
);
await expectSdkCall(
  "aip.evals.run",
  () =>
    client.aip.evals.run({
      evalRunId: "eval-web-1",
      suiteApiName: "release-gate",
      suiteVersion: "v1",
      suiteDescription: "Web release gate",
      agentVersionId: "agent-demo:v1",
      candidateReleaseChannel: "dev",
      cases: [
        {
          caseApiName: "answer-ok",
          axis: "answer",
          inputJson: { question: "What is the status?" },
          expectedJson: { answer: "ok" },
          actualJson: { answer: "ok" },
          rubricJson: { mode: "exact_subset" },
          tags: ["smoke"],
          sampleIndex: 1,
          evaluator: "exact_subset_v1",
          weight: 1,
        },
      ],
      minScore: 1,
      requiredAxes: ["answer"],
    }),
  {
    path: "/api/aip/evals/run",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      evalRunId: "eval-web-1",
      suiteApiName: "release-gate",
      suiteVersion: "v1",
      suiteDescription: "Web release gate",
      agentVersionId: "agent-demo:v1",
      candidateReleaseChannel: "dev",
      cases: [
        {
          caseApiName: "answer-ok",
          axis: "answer",
          inputJson: { question: "What is the status?" },
          expectedJson: { answer: "ok" },
          actualJson: { answer: "ok" },
          rubricJson: { mode: "exact_subset" },
          tags: ["smoke"],
          sampleIndex: 1,
          evaluator: "exact_subset_v1",
          weight: 1,
        },
      ],
      minScore: 1,
      requiredAxes: ["answer"],
    },
  },
);
await expectSdkCall(
  "aip.releases.promote",
  () =>
    client.aip.releases.promote({
      agentVersionId: "agent-demo:v1",
      targetReleaseChannel: "dev",
      evalRunId: "eval-web-1",
      policyVersion: "release-policy-v1",
    }),
  {
    path: "/api/aip/releases/promote",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      agentVersionId: "agent-demo:v1",
      targetReleaseChannel: "dev",
      evalRunId: "eval-web-1",
      policyVersion: "release-policy-v1",
    },
  },
);
await expectSdkCall(
  "media.sets.create",
  () =>
    client.media.sets.create({
      namespace: "raw",
      name: "source-images",
      schemaType: "image",
      primaryFormat: "png",
      allowedInputFormats: ["png", "jpeg"],
      classification: "internal",
      transactionPolicy: "transactional",
      storageProfile: "local",
      processingProfile: "local",
      retentionPolicyId: "retention-30d",
    }),
  {
    path: "/api/media/sets",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      namespace: "raw",
      name: "source-images",
      schemaType: "image",
      primaryFormat: "png",
      allowedInputFormats: ["png", "jpeg"],
      classification: "internal",
      transactionPolicy: "transactional",
      storageProfile: "local",
      processingProfile: "local",
      retentionPolicyId: "retention-30d",
    },
  },
);
await expectSdkCall("media.sets.get", () => client.media.sets.get("media-set/1"), {
  path: "/api/media/sets/media-set%2F1",
});
await expectSdkCall(
  "media.transactions.open",
  () => client.media.transactions.open("media-set/1", { mode: "APPEND" }, { idempotencyKey: "media-open-key" }),
  {
    path: "/api/media/sets/media-set%2F1/transactions",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "media-open-key" },
    body: { mode: "APPEND" },
  },
);
assertMissingIdempotencyFailFast(
  "media.transactions.open",
  () => client.media.transactions.open("media-set/1", { mode: "APPEND" }),
  "media.transactions.open",
);
await expectSdkCall(
  "media.transactions.upload",
  () =>
    client.media.transactions.upload("media-set/1", "media-tx/1", {
      logicalPath: "/invoices/scan.png",
      schemaType: "image",
      format: "png",
      file: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      fileName: "scan.png",
      suppliedMimeType: "image/png",
      securityEnvelope: { tenantId: "tenant-a", classification: "internal" },
      probeMetadata: { width: 1, height: 1 },
    }),
  {
    path: "/api/media/sets/media-set%2F1/transactions/media-tx%2F1/uploads",
    method: "POST",
    body: {
      kind: "formData",
      fields: {
        logicalPath: "/invoices/scan.png",
        schemaType: "image",
        format: "png",
        suppliedMimeType: "image/png",
        securityEnvelope: JSON.stringify({ tenantId: "tenant-a", classification: "internal" }),
        probeMetadata: JSON.stringify({ width: 1, height: 1 }),
      },
      file: { name: "scan.png", type: "image/png", size: 3 },
    },
  },
);
await expectSdkCall("media.transactions.commit", () => client.media.transactions.commit("media-tx/1"), {
  path: "/api/media/transactions/media-tx%2F1/commit",
  method: "POST",
});
responseQueue.push(
  okResponse({ mediaTransactionId: "osdk-media-tx" }),
  okResponse({
    media_item_version_id: "mver_osdk",
    media_item_id: "mitem_osdk",
    version_number: 1,
    blob_key: "blob-osdk",
    is_duplicate: false,
  }),
  okResponse({
    media_transaction_id: "osdk-media-tx",
    committed_version_ids: ["mver_osdk"],
    head_version_id_by_item: {},
  }),
);
const beforeOsdkMediaCalls = calls.length;
const beforeOsdkMediaTelemetry = telemetry.length;
await osdk.media.uploadAndCommit(
  "media-set/1",
  {
    logicalPath: "/invoices/osdk-scan.png",
    schemaType: "image",
    format: "png",
    file: new Blob([new Uint8Array([4, 5, 6])], { type: "image/png" }),
    fileName: "osdk-scan.png",
    suppliedMimeType: "image/png",
    securityEnvelope: { tenantId: "tenant-a", classification: "internal" },
  },
  { idempotencyKey: "osdk-media-key" },
);
assert.equal(calls.length, beforeOsdkMediaCalls + 3, "osdk.media.uploadAndCommit");
assert.equal(telemetry.length, beforeOsdkMediaTelemetry + 3, "osdk.media.uploadAndCommit");
assertRequest(calls.at(-3), {
  surfaceId: "media.transactions.open",
  path: "/api/media/sets/media-set%2F1/transactions",
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-media-key" },
  body: { mode: "APPEND" },
});
assertRequest(calls.at(-2), {
  surfaceId: "media.transactions.upload",
  path: "/api/media/sets/media-set%2F1/transactions/osdk-media-tx/uploads",
  method: "POST",
  body: {
    kind: "formData",
    fields: {
      logicalPath: "/invoices/osdk-scan.png",
      schemaType: "image",
      format: "png",
      suppliedMimeType: "image/png",
      securityEnvelope: JSON.stringify({ tenantId: "tenant-a", classification: "internal" }),
    },
    file: { name: "osdk-scan.png", type: "image/png", size: 3 },
  },
});
assertRequest(calls.at(-1), {
  surfaceId: "media.transactions.commit",
  path: "/api/media/transactions/osdk-media-tx/commit",
  method: "POST",
});
await expectSdkCall(
  "media.versions.process",
  () =>
    client.media.versions.process("media-version/1", {
      processor: "ocr_v1",
      processorVersion: "1.0",
      model: "tesseract",
      modelVersion: "5.5.2",
      parameters: { maxPages: 2 },
    }),
  {
    path: "/api/media/versions/media-version%2F1/process",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      processor: "ocr_v1",
      processorVersion: "1.0",
      model: "tesseract",
      modelVersion: "5.5.2",
      parameters: { maxPages: 2 },
    },
  },
);
const mediaContent = await expectSdkCall(
  "media.versions.readContent",
  () => client.media.versions.readContent("media-version/1"),
  {
    path: "/api/media/versions/media-version%2F1/content",
  },
);
assert.equal(mediaContent.type, "application/json");
await expectSdkCall("media.derivatives.get", () => client.media.derivatives.get("media-derivative/1"), {
  path: "/api/media/derivatives/media-derivative%2F1",
});
await expectSdkCall(
  "media.derivatives.contentUnits",
  () =>
    client.media.derivatives.contentUnits("media-derivative/1", {
      afterOrdinal: 4,
      pageNumber: 2,
      limit: 100,
    }),
  {
    path: "/api/media/derivatives/media-derivative%2F1/content-units?afterOrdinal=4&pageNumber=2&limit=100",
  },
);
await expectSdkCall(
  "media.derivatives.index",
  () => client.media.derivatives.index("media-derivative/1", { generation: "media-g1" }),
  {
    path: "/api/media/derivatives/media-derivative%2F1/index",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { generation: "media-g1" },
  },
);
await expectSdkCall(
  "media.content.search",
  () => client.media.content.search({ text: "invoice", topK: 5, allowedClassifications: ["internal"] }),
  {
    path: "/api/media/content/search",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { text: "invoice", topK: 5, allowedClassifications: ["internal"] },
  },
);
await expectSdkCall(
  "media.visual.indexDerivative",
  () => client.media.visual.indexDerivative("media-derivative/1", { generation: "clip-g1" }),
  {
    path: "/api/media/visual/derivatives/media-derivative%2F1/index",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { generation: "clip-g1" },
  },
);
await expectSdkCall(
  "media.content.promoteGeneration",
  () => client.media.content.promoteGeneration({ expectedActive: "gen-1", generation: "gen-2" }),
  {
    path: "/api/media/content/generations/promote",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { expectedActive: "gen-1", generation: "gen-2" },
  },
);
await expectSdkCall(
  "media.visual.promoteGeneration",
  () => client.media.visual.promoteGeneration({ expectedActive: "", generation: "clip-g1" }),
  {
    path: "/api/media/visual/generations/promote",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { expectedActive: "", generation: "clip-g1" },
  },
);
await expectSdkCall(
  "media.visual.search",
  () => client.media.visual.search({ text: "a photo of a car", topK: 3 }),
  {
    path: "/api/media/visual/search",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { text: "a photo of a car", topK: 3 },
  },
);
await expectSdkCall(
  "media.processing-runs.list",
  () => client.media.processingRuns.list({ sourceMediaItemVersionId: "media-version/1", limit: 5 }),
  {
    path: "/api/media/processing-runs?sourceMediaItemVersionId=media-version%2F1&limit=5",
  },
);
await expectSdkCall("media.processing-runs.get", () => client.media.processingRuns.get("media-run/1"), {
  path: "/api/media/processing-runs/media-run%2F1",
});
await expectSdkCall("media.processors.list", () => client.media.processors.list(), {
  path: "/api/media/processors",
});
await expectSdkCall(
  "media.references.bind",
  () =>
    client.media.references.bind(
      {
        holderType: "Order",
        holderId: "O-1",
        propertyName: "sourceDocument",
        mediaItemVersionId: "media-version/1",
      },
      { idempotencyKey: "media-bind-key" },
    ),
  {
    path: "/api/media/references/bind",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "media-bind-key" },
    body: {
      holderType: "Order",
      holderId: "O-1",
      propertyName: "sourceDocument",
      mediaItemVersionId: "media-version/1",
    },
  },
);
assertMissingIdempotencyFailFast(
  "media.references.bind",
  () =>
    client.media.references.bind({
      holderType: "Order",
      holderId: "O-1",
      propertyName: "sourceDocument",
      mediaItemVersionId: "media-version/1",
    }),
  "media.references.bind",
);
await expectSdkCall(
  "media.references.resolve",
  () =>
    client.media.references.resolve({
      holderType: "Order",
      holderId: "O-1",
      propertyName: "sourceDocument",
      allowedClassifications: ["internal", "confidential"],
    }),
  {
    path:
      "/api/media/references/resolve?holderType=Order&holderId=O-1&propertyName=sourceDocument" +
      "&allowedClassifications=internal&allowedClassifications=confidential",
  },
);
await expectSdkCall(
  "insights.reviews.list",
  () => client.insights.reviews.list({ status: "pending", assigneeUserId: "ops/1", limit: 15 }),
  {
    path: "/api/insights/reviews?status=pending&assigneeUserId=ops%2F1&limit=15",
  },
);
await expectSdkCall(
  "insights.reviews.create",
  () =>
    client.insights.reviews.create(
      {
        claimId: "claim/1",
        claimText: "Supplier risk increased",
        evidenceObjectIds: ["evidence/1"],
        evidenceRefs: [{ evidenceId: "evidence/1", sourceObjectId: "O-1" }],
        priority: "high",
        assigneeUserId: "ops-user",
        actionProposal: {
          actionApiName: "ApproveOrder",
          targetObjectType: "Order",
          targetObjectId: "O-1",
          expectedObjectVersion: 3,
          params: { reason: "reviewed" },
        },
      },
      { idempotencyKey: "insight-create-key" },
    ),
  {
    path: "/api/insights/reviews",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "insight-create-key" },
    body: {
      claimId: "claim/1",
      claimText: "Supplier risk increased",
      evidenceObjectIds: ["evidence/1"],
      evidenceRefs: [{ evidenceId: "evidence/1", sourceObjectId: "O-1" }],
      priority: "high",
      assigneeUserId: "ops-user",
      actionProposal: {
        actionApiName: "ApproveOrder",
        targetObjectType: "Order",
        targetObjectId: "O-1",
        expectedObjectVersion: 3,
        params: { reason: "reviewed" },
      },
    },
  },
);
assertMissingIdempotencyFailFast(
  "insights.reviews.create",
  () =>
    client.insights.reviews.create({
      claimId: "claim/1",
      claimText: "Supplier risk increased",
      evidenceObjectIds: ["evidence/1"],
      evidenceRefs: [{ evidenceId: "evidence/1", sourceObjectId: "O-1" }],
    }),
  "insights.reviews.create",
);
await expectSdkCall("insights.reviews.get", () => client.insights.reviews.get("review/1"), {
  path: "/api/insights/reviews/review%2F1",
});
await expectSdkCall(
  "insights.reviews.assign",
  () =>
    client.insights.reviews.assign(
      "review/1",
      { assigneeUserId: "ops/2" },
      { idempotencyKey: "insight-assign-key" },
    ),
  {
    path: "/api/insights/reviews/review%2F1/assign",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "insight-assign-key" },
    body: { assigneeUserId: "ops/2" },
  },
);
assertMissingIdempotencyFailFast(
  "insights.reviews.assign",
  () => client.insights.reviews.assign("review/1", { assigneeUserId: "ops/2" }),
  "insights.reviews.assign",
);
await expectSdkCall(
  "insights.reviews.decide",
  () =>
    client.insights.reviews.decide(
      "review/1",
      { decision: "approved", comment: "Evidence checked" },
      { idempotencyKey: "insight-decision-key" },
    ),
  {
    path: "/api/insights/reviews/review%2F1/decision",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "insight-decision-key" },
    body: { decision: "approved", comment: "Evidence checked" },
  },
);
assertMissingIdempotencyFailFast(
  "insights.reviews.decide",
  () => client.insights.reviews.decide("review/1", { decision: "approved", comment: "Evidence checked" }),
  "insights.reviews.decide",
);
await expectSdkCall(
  "insights.reviews.executeApprovedAction",
  () =>
    client.insights.reviews.executeApprovedAction(
      "review/1",
      { expectedProposalFingerprint: "sha256:abc" },
      { idempotencyKey: "approval-execute-key" },
    ),
  {
    path: "/api/insights/reviews/review%2F1/execute-approved-action",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "approval-execute-key" },
    body: { expectedProposalFingerprint: "sha256:abc" },
  },
);
assertMissingIdempotencyFailFast(
  "insights.reviews.executeApprovedAction",
  () =>
    client.insights.reviews.executeApprovedAction("review/1", {
      expectedProposalFingerprint: "sha256:abc",
    }),
  "insights.reviews.executeApprovedAction",
);
await expectSdkCall("objects.generic.get", () => client.objects.generic.get("Order Item", "order/1", { explain: true }), {
  path: "/api/objects/Order%20Item/order%2F1?explain=true",
});
await expectSdkCall("objects.generic.links", () => client.objects.generic.links("Order", "order/1", "customer/edge"), {
  path: "/api/objects/Order/order%2F1/links/customer%2Fedge",
});
await expectSdkCall("objects.generic.query", () => client.objects.generic.query("Order Item", { limit: 10, search: "rush" }), {
  path: "/api/objects/Order%20Item/query",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { limit: 10, search: "rush" },
});
await expectSdkCall(
  "objects.generic.aggregate",
  () =>
    client.objects.generic.aggregate("Order Item", {
      select: [{ function: "count", name: "orders" }, { function: "sum", property: "amount" }],
      groupBy: ["status"],
      filter: { property: "status", op: "eq", value: "PENDING" },
    }),
  {
    path: "/api/objects/Order%20Item/aggregate",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      select: [{ function: "count", name: "orders" }, { function: "sum", property: "amount" }],
      groupBy: ["status"],
      filter: { property: "status", op: "eq", value: "PENDING" },
    },
  },
);
await expectSdkCall(
  "objects.Order.aggregate.generated",
  () => client.objects.Order.aggregate({ select: [{ function: "count" }] }),
  {
    path: "/api/objects/Order/aggregate",
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Foundry-Lite-Object": "Order" },
    body: { select: [{ function: "count" }] },
  },
);
coveredSurfaceIds.delete("objects.Order.aggregate.generated");
await expectSdkCall(
  "interfaces.generic.query",
  () =>
    client.interfaces.generic.query("Asset Kind", {
      filter: { property: "riskScore", op: "gte", value: 0.5 },
      orderBy: [{ property: "riskScore", direction: "desc" }],
      limit: 10,
    }),
  {
    path: "/api/interfaces/Asset%20Kind/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      filter: { property: "riskScore", op: "gte", value: 0.5 },
      orderBy: [{ property: "riskScore", direction: "desc" }],
      limit: 10,
    },
  },
);
await expectSdkCall(
  "interfaces.Asset.query.generated",
  () => client.interfaces.Asset.query({ limit: 5 }),
  {
    path: "/api/interfaces/Asset/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { limit: 5 },
  },
);
coveredSurfaceIds.delete("interfaces.Asset.query.generated");
await expectSdkCall(
  "functions.generic.execute",
  () => client.functions.generic.execute("order Risk", { inputs: { objectId: "O-1001" } }),
  {
    path: "/api/functions/order%20Risk/execute",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { inputs: { objectId: "O-1001" } },
  },
);
await expectSdkCall(
  "functions.orderRiskSummary.execute.generated",
  () => client.functions.orderRiskSummary.execute({ inputs: { objectId: "O-1001" } }),
  {
    path: "/api/functions/orderRiskSummary/execute",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { inputs: { objectId: "O-1001" } },
  },
);
coveredSurfaceIds.delete("functions.orderRiskSummary.execute.generated");
responseQueue.push(okResponse({
  functionApiName: "orderRiskSummary",
  logicRunId: "fnrun/osdk",
  aiRunId: null,
  status: "succeeded",
  output: { value: "LOW_RISK" },
  resultHash: "sha256:osdk-function",
}));
{
  const beforeCalls = calls.length;
  const result = await osdk(sdk.orderRiskSummary).executeFunction({ objectId: "O-1001" });
  assert.equal(result.output, "LOW_RISK");
  assertRequest(calls[beforeCalls], {
    surfaceId: "osdk.function.orderRiskSummary.executeFunction",
    path: "/api/functions/orderRiskSummary/execute",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { inputs: { objectId: "O-1001" } },
  });
}
await expectSdkCall("objects.generic.get", () => osdk(sdk.Order).fetchOne("order/osdk", { explain: true }), {
  path: "/api/objects/Order/order%2Fosdk?explain=true",
});
await expectSdkCall(
  "objects.generic.query",
  () => osdk(sdk.Order).where({ property: "status", op: "eq", value: "PENDING" }).fetchPage({ pageSize: 2 }),
  {
    path: "/api/objects/Order/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { filter: { property: "status", op: "eq", value: "PENDING" }, limit: 2 },
  },
);
await expectSdkCall(
  "objects.generic.query",
  () =>
    osdk(sdk.Order)
      .where({ status: { $eq: "PENDING" } })
      .orderBy({ amount: "desc" })
      .fetchPage({ $pageSize: 2, $pageToken: "cursor/next" }),
  {
    path: "/api/objects/Order/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      filter: { property: "status", op: "eq", value: "PENDING" },
      orderBy: [{ property: "amount", direction: "desc" }],
      limit: 2,
      cursor: "cursor/next",
    },
  },
);
responseQueue.push(
  streamResponse([
    'event: snapshot\ndata: {"event":"snapshot","items":[],"watermark":11}\n\n',
    (
      'event: object_changed\ndata: {"event":"object_changed","state":"ADDED_OR_UPDATED",' +
      '"object":{"objectType":"Order","objectId":"O-200","objectVersion":2,' +
      '"properties":{"orderId":"O-200","status":"PENDING"}},"watermark":12}\n\n'
    ),
  ]),
);
{
  const beforeCalls = calls.length;
  const beforeTelemetry = telemetry.length;
  const snapshots = [];
  const changes = [];
  const handle = osdk(sdk.Order)
    .where({ status: { $eq: "PENDING" } })
    .subscribe(
      {
        onSuccessfulSubscription: (event) => snapshots.push(event),
        onChange: (event) => changes.push(event),
      },
      { pageSize: 3, maxEvents: 2, transport: "sse" },
    );
  await handle.closed;
  assert.equal(calls.length, beforeCalls + 1, "objects.generic.subscribe");
  assert.equal(telemetry.length, beforeTelemetry, "objects.generic.subscribe");
  assert.equal(snapshots[0].watermark, 11);
  assert.equal(changes[0].object.objectId, "O-200");
  assertRequest(calls.at(-1), {
    surfaceId: "objects.generic.subscribe",
    path: "/api/objects/Order/subscriptions/stream",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      filter: { property: "status", op: "eq", value: "PENDING" },
      orderBy: null,
      properties: null,
      pageSize: 3,
      lastSeenObjectChangeSequence: null,
      maxEvents: 2,
    },
  });
  coveredSurfaceIds.add("objects.generic.subscribe");
}
{
  class ResumeWebSocket {
    static instances = [];

    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.sentBodies = [];
      ResumeWebSocket.instances.push(this);
      queueMicrotask(() => this.onopen?.());
    }

    send(body) {
      const parsed = JSON.parse(body);
      this.sentBodies.push(parsed);
      if (ResumeWebSocket.instances.length === 1) {
        this.onmessage?.({ data: JSON.stringify({ event: "snapshot", items: [], watermark: 7 }) });
        this.onerror?.(new Error("network drop"));
        return;
      }
      this.onmessage?.({
        data: JSON.stringify({
          event: "object_changed",
          state: "ADDED_OR_UPDATED",
          object: { objectType: "Order", objectId: "O-201", objectVersion: 3, properties: {} },
          watermark: 9,
        }),
      });
      this.onclose?.({ code: 1000 });
    }

    close() {
      this.onclose?.({ code: 1000 });
    }
  }

  const events = [];
  for await (const event of client.objects.generic.subscribe(
    "Order",
    { filter: { property: "status", op: "eq", value: "PENDING" } },
    { transport: "websocket", webSocketImpl: ResumeWebSocket, maxReconnectAttempts: 1 },
  )) {
    events.push(event.payload);
  }

  assert.equal(ResumeWebSocket.instances.length, 2, "subscription websocket reconnect count");
  assert.equal(ResumeWebSocket.instances[0].url, "wss://foundry.example/api/objects/Order/subscriptions/ws");
  assert.deepEqual(ResumeWebSocket.instances[0].protocols, ["foundry-lite", "bearer.token-a"]);
  assert.equal(ResumeWebSocket.instances[0].sentBodies[0].lastSeenObjectChangeSequence, undefined);
  assert.equal(ResumeWebSocket.instances[1].sentBodies[0].lastSeenObjectChangeSequence, 7);
  assert.equal(JSON.stringify(ResumeWebSocket.instances[1].sentBodies).includes("token-a"), false);
  assert.deepEqual(events.map((event) => event.event), ["snapshot", "object_changed"]);
}
{
  class BackpressureWebSocket {
    constructor() {
      queueMicrotask(() => this.onopen?.());
    }

    send() {
      this.onmessage?.({ data: JSON.stringify({ event: "snapshot", items: [], watermark: 1 }) });
      this.onmessage?.({ data: JSON.stringify({ event: "heartbeat", watermark: 1 }) });
    }

    close() {
      this.onclose?.({ code: 1008 });
    }
  }

  await assert.rejects(
    async () => {
      for await (const _event of client.objects.generic.subscribe("Order", {}, {
        transport: "websocket",
        webSocketImpl: BackpressureWebSocket,
        backpressureLimit: 1,
        reconnect: false,
      })) {
        // The first event may be delivered, but the second queued event must trip backpressure.
      }
    },
    (error) => {
      assert.equal(error.name, "FoundryLiteApiError", "subscription backpressure error type");
      assert.equal(error.code, "BACKPRESSURE_LIMIT_EXCEEDED", "subscription backpressure code");
      assert.equal(error.retryable, false, "subscription backpressure retryable");
      return true;
    },
  );
}
{
  class RateLimitedWebSocket {
    constructor() {
      queueMicrotask(() => this.onopen?.());
    }

    send() {
      this.onmessage?.({
        data: JSON.stringify({
          event: "error",
          error: { code: "RATE_LIMITED", message: "slow down", details: { retryAfterSeconds: 5 } },
        }),
      });
      this.onclose?.({ code: 1008 });
    }

    close() {
      this.onclose?.({ code: 1008 });
    }
  }

  const beforeCalls = calls.length;
  await assert.rejects(
    async () => {
      for await (const _event of client.objects.generic.subscribe("Order", {}, {
        transport: "auto",
        webSocketImpl: RateLimitedWebSocket,
      })) {
        // RATE_LIMITED is terminal and must not hide behind SSE fallback.
      }
    },
    (error) => {
      assert.equal(error.name, "FoundryLiteApiError", "subscription rate-limit error type");
      assert.equal(error.code, "RATE_LIMITED", "subscription rate-limit code");
      assert.equal(error.status, 429, "subscription rate-limit status");
      assert.equal(error.retryable, true, "subscription rate-limit retryable");
      return true;
    },
  );
  assert.equal(calls.length, beforeCalls, "subscription rate-limit no SSE fallback");
}
await assertOsdkFailFast(
  "osdk.objectset.invalid-property",
  async () => osdk(sdk.Order).where({ missing: { $eq: "x" } }).fetchPage(),
  "INVALID_OSDK_FILTER_PROPERTY",
);
await assertOsdkFailFast(
  "osdk.objectset.invalid-operator",
  async () => osdk(sdk.Order).where({ status: { $startsWith: "P" } }).fetchPage(),
  "INVALID_OSDK_FILTER_OPERATOR",
);
await assertOsdkFailFast(
  "osdk.objectset.invalid-contains-value",
  async () => osdk(sdk.Order).where({ status: { $contains: 1 } }).fetchPage(),
  "INVALID_OSDK_FILTER_VALUE",
);
await assertOsdkFailFast(
  "osdk.objectset.invalid-order-property",
  async () => osdk(sdk.Order).orderBy({ missing: "asc" }).fetchPage(),
  "INVALID_OSDK_ORDER_PROPERTY",
);
responseQueue.push(
  okResponse({
    items: [
      {
        objectType: "Customer",
        objectId: "C-100",
        objectVersion: 3,
        properties: { customerId: "C-100", region: "NA" },
      },
    ],
    nextCursor: "customers/page/2",
  }),
  okResponse({
    items: [
      {
        objectType: "Customer",
        objectId: "C-101",
        objectVersion: 4,
        properties: { customerId: "C-101", region: "EU" },
      },
    ],
    nextCursor: null,
  }),
);
{
  const beforeCalls = calls.length;
  const aggregateResult = await osdk(sdk.Customer)
    .where({ region: { $in: ["NA", "EU"] } })
    .aggregate({ select: { count: { $count: "unordered" } }, groupBy: { region: "exact" } });
  assert.equal(calls.length, beforeCalls + 2);
  assert.deepEqual(
    Object.fromEntries(
      aggregateResult.data.map((bucket) => [bucket.group.region, bucket.metrics[0].value]),
    ),
    { NA: 1, EU: 1 },
  );
  assertRequest(calls[beforeCalls], {
    surfaceId: "osdk.objectset.aggregate.page1",
    path: "/api/objects/Customer/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      filter: { property: "region", op: "in", value: ["NA", "EU"] },
      orderBy: [{ property: "region", direction: "asc" }],
      limit: 500,
    },
  });
  assertRequest(calls[beforeCalls + 1], {
    surfaceId: "osdk.objectset.aggregate.page2",
    path: "/api/objects/Customer/query",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      filter: { property: "region", op: "in", value: ["NA", "EU"] },
      orderBy: [{ property: "region", direction: "asc" }],
      limit: 500,
      cursor: "customers/page/2",
    },
  });
}
await assertOsdkFailFast(
  "osdk.objectset.aggregate.invalid-groupby-property",
  async () =>
    osdk(sdk.Order).aggregate({ select: { count: { $count: "unordered" } }, groupBy: { region: "exact" } }),
  "INVALID_OSDK_AGGREGATE_GROUPBY_PROPERTY",
);
await assertOsdkFailFast(
  "osdk.objectset.aggregate.unsupported-operator",
  async () => osdk(sdk.Order).aggregate({ select: { sumAmount: { amount: { $sum: "unordered" } } } }),
  "INVALID_OSDK_AGGREGATE_SELECT",
);
responseQueue.push(
  okResponse({
    objectType: "Order",
    objectId: "O-1001",
    objectVersion: 7,
    properties: { orderId: "O-1001", customerId: "C-100", status: "PENDING" },
  }),
  okResponse([
    {
      linkType: "OrderCustomer",
      from: { objectType: "Order", objectId: "O-1001" },
      to: { objectType: "Customer", objectId: "C-100", properties: { customerId: "C-100" } },
    },
  ]),
  okResponse({
    objectType: "Customer",
    objectId: "C-100",
    objectVersion: 3,
    properties: { customerId: "C-100", region: "EMEA" },
  }),
);
{
  const beforeCalls = calls.length;
  const order = await osdk(sdk.Order).fetchOne("O-1001");
  const customers = await order.$link.customer.fetchPage({ $pageSize: 1 });
  assert.equal(customers.data[0].objectId, "C-100");
  assert.equal(customers.data[0].$link.order !== undefined, true);
  assert.equal(calls.length, beforeCalls + 3);
  assertRequest(calls[beforeCalls], {
    surfaceId: "osdk.object-instance.fetchOne",
    path: "/api/objects/Order/O-1001",
  });
  assertRequest(calls[beforeCalls + 1], {
    surfaceId: "osdk.object-instance.link.customer",
    path: "/api/objects/Order/O-1001/links/OrderCustomer",
  });
  assertRequest(calls[beforeCalls + 2], {
    surfaceId: "osdk.object-instance.link.customer.target",
    path: "/api/objects/Customer/C-100",
  });
  responseQueue.push(okResponse({
    actionApiName: "ApproveOrder",
    result: "VALID",
    target: {
      result: "VALID",
      objectType: "Order",
      objectId: "O-1001",
      expectedObjectVersion: 7,
      currentObjectVersion: 7,
      issues: [],
    },
    parameters: { reason: { result: "VALID", required: true, issues: [] } },
    submissionCriteria: [],
    submissionCriteriaEvaluation: null,
  }));
  const actionValidation = await order.$actions.approveOrder.validateAction(
    { reason: "approved through bound action" },
  );
  assert.equal(actionValidation.result, "VALID");
  assertRequest(calls.at(-1), {
    surfaceId: "osdk.object-instance.actions.approveOrder.validate",
    path: "/api/actions/ApproveOrder/validate",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      target: { objectType: "Order", objectId: "O-1001" },
      expectedObjectVersion: 7,
      params: { reason: "approved through bound action" },
    },
  });
  let boundActionCacheRefresh = null;
  responseQueue.push(okResponse({
    actionRunId: "action-run/osdk-bound",
    status: "succeeded",
    target: { objectType: "Order", objectId: "O-1001" },
    cacheRefresh: {
      objectKeys: ["objects:Order:O-1001"],
      objectTypeKeys: ["objects:Order:query"],
      actionRunKeys: ["actions:runs:action-run/osdk-bound"],
    },
  }));
  await order.$actions.approveOrder.applyAction(
    { reason: "approved through bound action" },
    { idempotencyKey: "bound-action-key", onCacheRefresh: (hint) => { boundActionCacheRefresh = hint; } },
  );
  assert.deepEqual(boundActionCacheRefresh.objectKeys, ["objects:Order:O-1001"]);
  assertRequest(calls.at(-1), {
    surfaceId: "osdk.object-instance.actions.approveOrder",
    path: "/api/actions/ApproveOrder/apply",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "bound-action-key" },
    body: {
      target: { objectType: "Order", objectId: "O-1001" },
      expectedObjectVersion: 7,
      params: { reason: "approved through bound action" },
    },
  });
  await assertOsdkFailFast(
    "osdk.object-instance.actions.missing-idempotency",
    async () => order.$actions.approveOrder.applyAction({ reason: "missing key" }),
    "MISSING_IDEMPOTENCY_KEY",
  );
}
await expectSdkCall(
  "virtual-tables.register",
  () =>
    client.virtualTables.register("conn/ongleam", {
      name: "youtube_videos",
      parentRid: "folder-1",
      config: { schema: "public", table: "youtube_videos", databaseUrlSecretRef: "src/ongleam/url" },
      markings: ["pii"],
    }),
  {
    path: "/api/sources/conn%2Fongleam/virtual-tables",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      name: "youtube_videos",
      parentRid: "folder-1",
      config: { schema: "public", table: "youtube_videos", databaseUrlSecretRef: "src/ongleam/url" },
      markings: ["pii"],
    },
  },
);
await expectSdkCall(
  "virtual-tables.discover",
  () =>
    client.virtualTables.discover("conn/ongleam", {
      config: { databaseUrlSecretRef: "src/ongleam/url" },
      schemaNames: ["public"],
    }),
  {
    path: "/api/sources/conn%2Fongleam/virtual-tables/discover",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { config: { databaseUrlSecretRef: "src/ongleam/url" }, schemaNames: ["public"] },
  },
);
await expectSdkCall(
  "virtual-tables.register-many",
  () =>
    client.virtualTables.registerMany("conn/ongleam", {
      parentRid: "folder-1",
      config: { databaseUrlSecretRef: "src/ongleam/url" },
      tables: [{ schema: "public", table: "youtube_videos" }],
    }),
  {
    path: "/api/sources/conn%2Fongleam/virtual-tables/bulk",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      parentRid: "folder-1",
      config: { databaseUrlSecretRef: "src/ongleam/url" },
      tables: [{ schema: "public", table: "youtube_videos" }],
    },
  },
);
const autoRegisterPayload = {
  parentRid: "auto",
  config: { databaseUrlSecretRef: "src/ongleam/url" },
  schemaNames: ["public"],
};
await expectSdkCall(
  "virtual-tables.preview-auto-registration",
  () => client.virtualTables.previewAutoRegistration("conn/ongleam", autoRegisterPayload),
  {
    path: "/api/sources/conn%2Fongleam/virtual-tables/auto-registration/preview",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: autoRegisterPayload,
  },
);
await expectSdkCall(
  "virtual-tables.run-auto-registration",
  () => client.virtualTables.runAutoRegistration("conn/ongleam", autoRegisterPayload),
  {
    path: "/api/sources/conn%2Fongleam/virtual-tables/auto-registration/run",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: autoRegisterPayload,
  },
);
await expectSdkCall("virtual-tables.list", () => client.virtualTables.list("conn/ongleam"), {
  path: "/api/sources/conn%2Fongleam/virtual-tables",
});
await expectSdkCall("virtual-tables.get", () => client.virtualTables.get("vt/1"), {
  path: "/api/virtual-tables/vt%2F1",
});
await expectSdkCall("virtual-tables.schema-drift", () => client.virtualTables.schemaDrift("vt/1"), {
  path: "/api/virtual-tables/vt%2F1/schema-drift",
});
await expectSdkCall("virtual-tables.delete", () => client.virtualTables.delete("vt/1"), {
  path: "/api/virtual-tables/vt%2F1",
  method: "DELETE",
});
const traversal = {fromObjectType:"Customer",linkTypes:["OrderCustomer"],filter:{property:"region",op:"eq",value:"EU"}};
await expectSdkCall("object-sets.search-around", () => client.objectSets.searchAround(traversal), {
  path: "/api/object-sets/search-around",
  method:"POST",
  headers: {"Content-Type":"application/json"},
  body:traversal,
});
await expectSdkCall("object-sets.list", () => client.objectSets.list({ objectType: "Order Item" }), {
  path: "/api/object-sets?objectType=Order%20Item",
});
await expectSdkCall("object-sets.list", () => client.objectSets.summaries({ objectType: "Order Item" }), {
  path: "/api/object-sets?view=summary&objectType=Order%20Item",
});
await expectSdkCall("object-sets.list", () => client.objectSets.summaries(), {
  path: "/api/object-sets?view=summary",
});
assertMissingIdempotencyFailFast(
  "object-sets.create",
  () => client.objectSets.create({ name: "Urgent orders", objectType: "Order", setType: "static", ids: ["order-1"] }),
  "objectSets.create",
);
await expectSdkCall(
  "object-sets.create",
  () =>
    client.objectSets.create({
      name: "Urgent orders",
      objectType: "Order",
      setType: "static",
      ids: ["order-1"],
      visibility: "private",
      ttlSeconds: 3600,
      filter: { eq: ["status", "OPEN"] },
    }, { idempotencyKey: "list-create-1" }),
  {
    path: "/api/object-sets",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "list-create-1" },
    body: {
      name: "Urgent orders",
      objectType: "Order",
      setType: "static",
      ids: ["order-1"],
      visibility: "private",
      ttlSeconds: 3600,
      filter: { eq: ["status", "OPEN"] },
    },
  },
);
await expectSdkCall("object-sets.get", () => client.objectSets.get("set/1"), {
  path: "/api/object-sets/set%2F1",
});
await expectSdkCall("code.impact",()=>client.code.impact("b/1","v 1"),{
  path:"/api/code/branches/b%2F1/impact?commitId=v%201",
});
const buildChoice={expectedCommit:"c1",targets:["rollup"]};
await expectSdkCall("code.build",()=>client.code.build("b/1",buildChoice,{idempotencyKey:"k1"}),{
  path:"/api/code/branches/b%2F1/builds", method:"POST",body:buildChoice,
  headers:{"Content-Type":"application/json","Idempotency-Key":"k1"},
});
assertMissingIdempotencyFailFast("code.build",()=>client.code.build("b/1",buildChoice),"code.build");
await expectSdkCall("code.getBuild",()=>client.code.getBuild("b/1","i/2"),{
  path:"/api/code/branches/b%2F1/builds/i%2F2",
});
await expectSdkCall("code.compareRows",()=>client.code.compareRows("b/1","i/2",{source:"input",name:"raw.orders",key:"order id"}),{
  path:"/api/code/branches/b%2F1/builds/i%2F2/compare?source=input&name=raw.orders&key=order+id",
});
await expectSdkCall("code.compareRows",()=>client.code.compareRows("b/1","i/2",{
  source:"input",name:"raw.orders",key:"customer",additionalKeys:["order,id","a&b"],inputVersion:"v+1",
}),{
  path:"/api/code/branches/b%2F1/builds/i%2F2/compare?source=input&name=raw.orders&key=customer&additionalKey=order%2Cid&additionalKey=a%26b&inputVersion=v%2B1",
});
await expectSdkCall("code.exploreOutput",()=>client.code.exploreOutput("b/1","i/2",{version:"v1",offset:50}),{
  path:"/api/code/branches/b%2F1/builds/i%2F2/explore",method:"POST",body:{version:"v1",offset:50},
  headers:{"Content-Type":"application/json"},
});
await expectSdkCall("code.workspace", () =>
  client.code.workspace(), {
  path: "/api/code/branches",
});
await expectSdkCall("code.getBranch", () =>
  client.code.getBranch("branchId 1", "commit/1"), {
  path: "/api/code/branches/branchId%201?commitId=commit%2F1",
});
await expectSdkCall("code.getBranch", () =>
  client.code.getBranch("branchId 1", "commit/1", true), {
  path: "/api/code/branches/branchId%201?commitId=commit%2F1&includeSync=true",
});
await expectSdkCall("code.getFile", () =>
  client.code.getFile("branchId 1", "apiName 1", "commit/1"), {
  path: "/api/code/branches/branchId%201/files/apiName%201?commitId=commit%2F1",
});
await expectSdkCall("code.getPullRequest", () =>
  client.code.getPullRequest("pullId 1"), {
  path: "/api/code/pull-requests/pullId%201",
});
await expectSdkCall("code.createBranch", () =>
  client.code.createBranch({"name":"pricing"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/branches",
  method: "POST", body: {"name":"pricing"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.createBranch", () =>
  client.code.createBranch({"name":"pricing"}), "code.createBranch");
await expectSdkCall("code.commit", () =>
  client.code.commit("branchId 1", {"expectedCommit":"c1","apiName":"price","sql":"SELECT 1","inputs":{},"outputDatasetRef":"sales.output","message":"price changes"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/branches/branchId%201/commits",
  method: "POST", body: {"expectedCommit":"c1","apiName":"price","sql":"SELECT 1","inputs":{},"outputDatasetRef":"sales.output","message":"price changes"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.commit", () =>
  client.code.commit("branchId 1", {"expectedCommit":"c1","apiName":"price","sql":"SELECT 1","inputs":{},"outputDatasetRef":"sales.output","message":"price changes"}), "code.commit");
await expectSdkCall("code.check", () =>
  client.code.check("branchId 1", {"expectedCommit":"c1"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/branches/branchId%201/checks",
  method: "POST", body: {"expectedCommit":"c1"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.check", () =>
  client.code.check("branchId 1", {"expectedCommit":"c1"}), "code.check");
await expectSdkCall("code.tag", () =>
  client.code.tag("branchId 1", {"expectedCommit":"c1","name":"v2"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/branches/branchId%201/tags",
  method: "POST", body: {"expectedCommit":"c1","name":"v2"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.tag", () =>
  client.code.tag("branchId 1", {"expectedCommit":"c1","name":"v2"}), "code.tag");
await expectSdkCall("code.archive", () =>
  client.code.archive("branchId 1", {"expectedCommit":"c1"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/branches/branchId%201/archive",
  method: "POST", body: {"expectedCommit":"c1"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.archive", () =>
  client.code.archive("branchId 1", {"expectedCommit":"c1"}), "code.archive");
await expectSdkCall("code.propose", () =>
  client.code.propose("branchId 1", {"expectedCommit":"c1","title":"Review pricing"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/branches/branchId%201/pull-requests",
  method: "POST", body: {"expectedCommit":"c1","title":"Review pricing"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.propose", () =>
  client.code.propose("branchId 1", {"expectedCommit":"c1","title":"Review pricing"}), "code.propose");
await expectSdkCall("code.review", () =>
  client.code.review("pullId 1", {"expectedCommit":"c1","kind":"comment","message":"Question","apiName":"price","lineNumber":1}, {idempotencyKey:"code-key"}), {
  path: "/api/code/pull-requests/pullId%201/reviews",
  method: "POST", body: {"expectedCommit":"c1","kind":"comment","message":"Question","apiName":"price","lineNumber":1},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.review", () =>
  client.code.review("pullId 1", {"expectedCommit":"c1","kind":"comment","message":"Question","apiName":"price","lineNumber":1}), "code.review");
await expectSdkCall("code.merge", () =>
  client.code.merge("pullId 1", {"expectedCommit":"c1"}, {idempotencyKey:"code-key"}), {
  path: "/api/code/pull-requests/pullId%201/merge",
  method: "POST", body: {"expectedCommit":"c1"},
  headers: {"Content-Type":"application/json", "Idempotency-Key":"code-key"},
});
assertMissingIdempotencyFailFast("code.merge", () =>
  client.code.merge("pullId 1", {"expectedCommit":"c1"}), "code.merge");
await expectSdkCall("transforms.getSqlFile", () => client.transforms.getSqlFile("clean orders","run/1"), {
  path: "/api/transforms/clean%20orders/source?runId=run%2F1"
});
const datasetQuery = {
  sql: "select order_id from clean.orders", versions: {"clean.orders": "v3"}, sampleRows: 8, limit: 4,
};
const worksheetDoc = { sql: "SELECT 1", sampleRows: 50, limit: 25, versions: {} };
const worksheetCreate = { name: "Orders", document: worksheetDoc };
const worksheetRestore = { expectedVersion: 3, expectedDraftRevision: "mine", document: null, restoreVersion: 1 };
const worksheetDraft = { expectedVersion: 4, expectedDraftRevision: null, document: worksheetDoc };
const viewCreate = {
  kind: "list", name: "Selected customers", objectType: "Customer",
  document: { mode: "selected", objectIds: ["C-100"] },
};
const viewRestore = { expectedVersion: 3, restoreVersion: 1 };
const viewFavorite = { active: true };
await expectSdkCall("explorations.list", () => client.explorations.list(), { path: "/api/explorations" });
await expectSdkCall("explorations.get", () =>
  client.explorations.get("my/view", { version: 1, before: 3 }), {
    path: "/api/explorations/my%2Fview?version=1&before=3",
  });
await expectSdkCall("explorations.create", () =>
  client.explorations.create(viewCreate, { idempotencyKey: "view-create" }), {
    path: "/api/explorations", method: "POST", body: viewCreate,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "view-create" },
  });
assertMissingIdempotencyFailFast("explorations.create", () =>
  client.explorations.create(viewCreate), "explorations.create");
await expectSdkCall("explorations.save", () =>
  client.explorations.save("my/view", viewRestore, { idempotencyKey: "view-save" }), {
    path: "/api/explorations/my%2Fview/versions", method: "POST", body: viewRestore,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "view-save" },
  });
assertMissingIdempotencyFailFast("explorations.save", () =>
  client.explorations.save("my/view", viewRestore), "explorations.save");
await expectSdkCall("explorations.favorite", () =>
  client.explorations.favorite("my/view", viewFavorite, { idempotencyKey: "view-favorite" }), {
    path: "/api/explorations/my%2Fview/favorite", method: "PUT", body: viewFavorite,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "view-favorite" },
  });
assertMissingIdempotencyFailFast("explorations.favorite", () =>
  client.explorations.favorite("my/view", viewFavorite), "explorations.favorite");
const shortcut = { operation: "favorite", expectedVersion: 3, objectType: "Order", objectId: "O-7" };
await expectSdkCall("shortcuts.get", () => client.shortcuts.get(), {
  path: "/api/workspace/shortcuts",
});
await expectSdkCall("shortcuts.save", () =>
  client.shortcuts.save(shortcut, { idempotencyKey: "shortcut-1" }), {
    path: "/api/workspace/shortcuts", method: "PUT", body: shortcut,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "shortcut-1" },
  });
assertMissingIdempotencyFailFast("shortcuts.save", () =>
  client.shortcuts.save(shortcut), "shortcuts.save");

const workshopEdit = { expectedRevision: 4 };
const workshopSave = { ...workshopEdit, definition: { name: "Team", pages: [] }, description: "Review" };
const workshopNote = { ...workshopEdit, description: "Ready" };
const workshopPreferences = { ...workshopEdit, autoPublish: false, promptDescription: true };
await expectSdkCall("workshop.get", () =>
  client.workshop.get("my/view", { version: 2, before: 3, published: false }), {
    path: "/api/workshop/modules/my%2Fview?version=2&before=3&published=false",
  });
await expectSdkCall("workshop.save", () =>
  client.workshop.save("my/view", workshopSave, { idempotencyKey: "workshop-save" }), {
    path: "/api/workshop/modules/my%2Fview/versions", method: "POST", body: workshopSave,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "workshop-save" },
  });
assertMissingIdempotencyFailFast("workshop.save", () =>
  client.workshop.save("my/view", workshopSave), "workshop.save");
await expectSdkCall("workshop.publish", () =>
  client.workshop.publish("my/view", 2, workshopEdit, { idempotencyKey: "workshop-publish" }), {
    path: "/api/workshop/modules/my%2Fview/versions/2/publish", method: "POST", body: workshopEdit,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "workshop-publish" },
  });
assertMissingIdempotencyFailFast("workshop.publish", () =>
  client.workshop.publish("my/view", 2, workshopEdit), "workshop.publish");
await expectSdkCall("workshop.restore", () =>
  client.workshop.restore("my/view", 2, workshopEdit, { idempotencyKey: "workshop-restore" }), {
    path: "/api/workshop/modules/my%2Fview/versions/2/restore", method: "POST", body: workshopEdit,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "workshop-restore" },
  });
assertMissingIdempotencyFailFast("workshop.restore", () =>
  client.workshop.restore("my/view", 2, workshopEdit), "workshop.restore");
await expectSdkCall("workshop.describe", () =>
  client.workshop.describe("my/view", 2, workshopNote, { idempotencyKey: "workshop-describe" }), {
    path: "/api/workshop/modules/my%2Fview/versions/2/description", method: "POST", body: workshopNote,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "workshop-describe" },
  });
assertMissingIdempotencyFailFast("workshop.describe", () =>
  client.workshop.describe("my/view", 2, workshopNote), "workshop.describe");
await expectSdkCall("workshop.configure", () =>
  client.workshop.configure("my/view", workshopPreferences, { idempotencyKey: "workshop-configure" }), {
    path: "/api/workshop/modules/my%2Fview/settings", method: "POST", body: workshopPreferences,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "workshop-configure" },
  });
assertMissingIdempotencyFailFast("workshop.configure", () =>
  client.workshop.configure("my/view", workshopPreferences), "workshop.configure");

await expectSdkCall("worksheets.list", () => client.worksheets.list(), { path: "/api/sql/worksheets" });
await expectSdkCall("worksheets.get", () =>
  client.worksheets.get("my/sheet", { version: 1, before: 3 }), {
    path: "/api/sql/worksheets/my%2Fsheet?version=1&before=3",
  });
await expectSdkCall("worksheets.create", () =>
  client.worksheets.create(worksheetCreate, { idempotencyKey: "sheet-create" }), {
    path: "/api/sql/worksheets", method: "POST", body: worksheetCreate,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "sheet-create" },
  });
assertMissingIdempotencyFailFast("worksheets.create", () =>
  client.worksheets.create(worksheetCreate), "worksheets.create");
await expectSdkCall("worksheets.save", () =>
  client.worksheets.save("my/sheet", worksheetRestore, { idempotencyKey: "sheet-save" }), {
    path: "/api/sql/worksheets/my%2Fsheet", method: "PUT", body: worksheetRestore,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "sheet-save" },
  });
assertMissingIdempotencyFailFast("worksheets.save", () =>
  client.worksheets.save("my/sheet", worksheetRestore), "worksheets.save");
await expectSdkCall("worksheets.updateDraft", () =>
  client.worksheets.updateDraft("my/sheet", worksheetDraft, { idempotencyKey: "sheet-updateDraft" }), {
    path: "/api/sql/worksheets/my%2Fsheet/draft", method: "PUT", body: worksheetDraft,
    headers: { "Content-Type": "application/json", "Idempotency-Key": "sheet-updateDraft" },
  });
assertMissingIdempotencyFailFast("worksheets.updateDraft", () =>
  client.worksheets.updateDraft("my/sheet", worksheetDraft), "worksheets.updateDraft");
await expectSdkCall("transforms.objectSqlCatalog", () => client.transforms.objectSqlCatalog(), {
  path: "/api/sql/objects",
});
const objectSqlRequest = {
  sql: "SELECT orderId FROM `ri.ontology.main.object-type.otyp_test`",
  ontologyVersionId: "ov_active",
  limit: 250,
};
await expectSdkCall("transforms.queryObjectsSql", () => client.transforms.queryObjectsSql(objectSqlRequest), {
  path: "/api/sql/objects/query", method: "POST", headers: { "Content-Type": "application/json" },
  body: objectSqlRequest,
});
await expectSdkCall("transforms.sqlPermissions", () => client.transforms.sqlPermissions(), {
  path: "/api/sql/permissions",
});
const sqlDownload = { ...datasetQuery, expectedChecksum: "7".repeat(64) };
await expectSdkCall("transforms.downloadSqlPreview", () =>
  client.transforms.downloadSqlPreview(sqlDownload, {idempotencyKey: "download-preview"}), {
    path: "/api/sql/download", method: "POST", body: sqlDownload,
    headers: {"Content-Type": "application/json", "Idempotency-Key": "download-preview"},
  });
assertMissingIdempotencyFailFast("transforms.downloadSqlPreview", () =>
  client.transforms.downloadSqlPreview(sqlDownload), "transforms.downloadSqlPreview");
await expectSdkCall("transforms.queryDatasets", () => client.transforms.queryDatasets(datasetQuery), {
  path: "/api/sql/query", method: "POST", headers: { "Content-Type": "application/json" },
  body: datasetQuery,
});
const previewSqlPayload = {
  sql: "select * from {{ input('clean.orders') }}", inputs: { orders: "clean.orders" },
  versions: {"clean.orders":"v3"}, sampleRows: 20, limit: 10
};
await expectSdkCall("transforms.previewSql", () => client.transforms.previewSql(previewSqlPayload), {
  path: "/api/transforms/sql/preview", method: "POST", headers: { "Content-Type": "application/json" },
  body: previewSqlPayload,
});
await expectSdkCall(
  "transforms.register-sql",
  () =>
    client.transforms.registerSql({
      apiName: "clean_orders_from_web",
      sql: "select * from {{ input('raw.orders') }}",
      inputs: { "raw.orders": "raw.orders" },
      outputDatasetRef: "clean.orders_web",
      checks: [{ type: "row_count_min", min: 1 }],
      mode: "snapshot",
    }),
  {
    path: "/api/transforms/sql",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      apiName: "clean_orders_from_web",
      sql: "select * from {{ input('raw.orders') }}",
      inputs: { "raw.orders": "raw.orders" },
      outputDatasetRef: "clean.orders_web",
      checks: [{ type: "row_count_min", min: 1 }],
      mode: "snapshot",
    },
  },
);
await expectSdkCall("transforms.run", () => client.transforms.run("clean_orders_from_web"), {
  path: "/api/transforms/clean_orders_from_web/run",
  method: "POST",
});
await expectSdkCall("transforms.scheduler.previewDue", () => client.transforms.previewDue({ maxRuns: 10 }), {
  path: "/api/transforms/scheduler/due?maxRuns=10",
});
await expectSdkCall("transforms.scheduler.tick", () => client.transforms.tick({ maxRuns: 10 }), {
  path: "/api/transforms/scheduler/tick",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { maxRuns: 10 },
});
const pipelineGraph = {
  nodes: [
    { id: "raw", type: "dataset", data: { datasetRef: "raw.orders" } },
    {
      id: "sql",
      type: "sql",
      data: {
        sql: "select * from {{ input('raw.orders') }}",
        outputDatasetRef: "clean.orders",
      },
    },
    { id: "out", type: "output_dataset", data: { outputDatasetRef: "clean.orders_final" } },
  ],
  edges: [
    { source: "raw", target: "sql" },
    { source: "sql", target: "out" },
  ],
  layout: {},
  outputContract: { columns: [{ name: "order_id", type: "string", nullable: false }] },
  tests: [],
  schedule: null,
};
const pipelineGraphV2 = {
  schemaVersion: 2,
  nodes: [
    {
      id: "raw",
      kind: "source",
      descriptorId: "source.dataset",
      specVersion: 1,
      config: { datasetRef: "raw.orders" },
    },
    {
      id: "out",
      kind: "output",
      descriptorId: "output.dataset",
      specVersion: 1,
      config: { outputDatasetRef: "preview.orders" },
    },
  ],
  edges: [
    {
      id: "raw-to-out",
      sourceNodeId: "raw",
      sourcePortId: "dataset",
      targetNodeId: "out",
      targetPortId: "input",
    },
  ],
  layout: {},
  outputContract: {},
  tests: [],
  schedule: null,
};
await expectSdkCall("pipelines.nodeTypes", () => client.pipelines.nodeTypes(), {
  path: "/api/pipelines/node-types",
});
await expectSdkCall(
  "pipelines.trainedModels",
  () => client.pipelines.trainedModels(),
  { path: "/api/pipelines/trained-models" },
);
await expectSdkCall(
  "pipelines.branches.create",
  () => client.pipelines.branches.create({ pipelineId: "supply-chain", name: "join-orders" }, { idempotencyKey: "idem-pb" }),
  {
    path: "/api/pipelines/branches",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-pb" },
    body: { pipelineId: "supply-chain", name: "join-orders" },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.branches.create",
  () => client.pipelines.branches.create({ pipelineId: "supply-chain", name: "join-orders" }),
  "pipelines.branches.create",
);
await expectSdkCall("pipelines.branches.list", () => client.pipelines.branches.list({ status: "open", limit: 10 }), {
  path: "/api/pipelines/branches?status=open&limit=10",
});
await expectSdkCall("pipelines.branches.get", () => client.pipelines.branches.get("branch/1"), {
  path: "/api/pipelines/branches/branch%2F1",
});
assertMissingIdempotencyFailFast(
  "pipelines.branches.updateGraph",
  () => client.pipelines.branches.updateGraph("branch/1", { graph: pipelineGraph, expectedFingerprint: "fp-a" }),
  "pipelines.branches.updateGraph",
);
await expectSdkCall(
  "pipelines.branches.updateGraph",
  () => client.pipelines.branches.updateGraph("branch/1", { graph: pipelineGraph, expectedFingerprint: "fp-a" }, { idempotencyKey: "save-graph" }),
  {
    path: "/api/pipelines/branches/branch%2F1/graph",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "save-graph" },
    body: { graph: pipelineGraph, expectedFingerprint: "fp-a" },
  },
);
await expectSdkCall("pipelines.branches.diff", () => client.pipelines.branches.diff("branch/1"), {
  path: "/api/pipelines/branches/branch%2F1/diff",
});
await expectSdkCall(
  "pipelines.branches.rebase",
  () => client.pipelines.branches.rebase("branch/1", { expectedFingerprint: "fp-a" }),
  {
    path: "/api/pipelines/branches/branch%2F1/rebase",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { expectedFingerprint: "fp-a" },
  },
);
await expectSdkCall(
  "pipelines.branches.propose",
  () =>
    client.pipelines.branches.propose(
      "branch/1",
      { title: "Review graph", description: "Dataset output v1" },
      { idempotencyKey: "idem-propose" },
    ),
  {
    path: "/api/pipelines/branches/branch%2F1/propose",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-propose" },
    body: { title: "Review graph", description: "Dataset output v1" },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.branches.propose",
  () => client.pipelines.branches.propose("branch/1", { title: "Review graph" }),
  "pipelines.branches.propose",
);
await expectSdkCall("pipelines.branches.abandon", () => client.pipelines.branches.abandon("branch/1"), {
  path: "/api/pipelines/branches/branch%2F1/abandon",
  method: "POST",
});
await expectSdkCall("pipelines.graph.validate", () => client.pipelines.graph.validate("branch/1"), {
  path: "/api/pipelines/branches/branch%2F1/validate",
});
await expectSdkCall("pipelines.graph.suggestCasts", () => client.pipelines.graph.suggestCasts("branch/1", "sql"), {
  path: "/api/pipelines/branches/branch%2F1/nodes/sql/casts",
});
await expectSdkCall(
  "pipelines.graph.previewNode",
  () => client.pipelines.graph.previewNode("branch/1", "sql", { limit: 25 }),
  {
    path: "/api/pipelines/branches/branch%2F1/nodes/sql/preview",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { limit: 25 },
  },
);
await expectSdkCall("pipelines.graph.stats", () => client.pipelines.graph.stats("branch/1", "sql", { limit: 25 }), {
  path: "/api/pipelines/branches/branch%2F1/nodes/sql/stats",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { limit: 25 },
});
await expectSdkCall("pipelines.graph.runTests", () => client.pipelines.graph.runTests("branch/1"), {
  path: "/api/pipelines/branches/branch%2F1/tests/run",
  method: "POST",
});
await expectSdkCall(
  "pipelines.previewRuns.create",
  () =>
    client.pipelines.previewRuns.create(
      "branch/1",
      { graph: pipelineGraphV2, targetNodeId: "out", limits: { tableRows: 50 } },
      { idempotencyKey: "idem-preview" },
    ),
  {
    path: "/api/pipelines/branches/branch%2F1/preview-runs",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-preview" },
    body: { graph: pipelineGraphV2, targetNodeId: "out", limits: { tableRows: 50 } },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.previewRuns.create",
  () => client.pipelines.previewRuns.create("branch/1", { graph: pipelineGraphV2 }),
  "pipelines.previewRuns.create",
);
await expectSdkCall("pipelines.previewRuns.get", () => client.pipelines.previewRuns.get("preview/1"), {
  path: "/api/pipelines/preview-runs/preview%2F1",
});
await expectSdkCall("pipelines.previewRuns.cancel", () => client.pipelines.previewRuns.cancel("preview/1"), {
  path: "/api/pipelines/preview-runs/preview%2F1/cancel",
  method: "POST",
});
await expectSdkCall("pipelines.proposals.list", () => client.pipelines.proposals.list({ status: "approved", limit: 5 }), {
  path: "/api/pipelines/proposals?status=approved&limit=5",
});
await expectSdkCall("pipelines.proposals.get", () => client.pipelines.proposals.get("proposal/1"), {
  path: "/api/pipelines/proposals/proposal%2F1",
});
await expectSdkCall(
  "pipelines.proposals.assign",
  () => client.pipelines.proposals.assign("proposal/1", { assigneeUserId: "ops-1" }),
  {
    path: "/api/pipelines/proposals/proposal%2F1/assign",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { assigneeUserId: "ops-1" },
  },
);
await expectSdkCall(
  "pipelines.proposals.decide",
  () => client.pipelines.proposals.decide("proposal/1", { decision: "approve", comment: "ship it" }),
  {
    path: "/api/pipelines/proposals/proposal%2F1/decision",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { decision: "approve", comment: "ship it" },
  },
);
await expectSdkCall("pipelines.proposals.execute", () => client.pipelines.proposals.execute("proposal/1"), {
  path: "/api/pipelines/proposals/proposal%2F1/execute",
  method: "POST",
});
await expectSdkCall("pipelines.proposals.withdraw", () => client.pipelines.proposals.withdraw("proposal/1"), {
  path: "/api/pipelines/proposals/proposal%2F1/withdraw",
  method: "POST",
});
await expectSdkCall("pipelines.versions.list", () => client.pipelines.versions.list("supply-chain", { limit: 7 }), {
  path: "/api/pipelines/supply-chain/versions?limit=7",
});
await expectSdkCall("pipelines.versions.get", () => client.pipelines.versions.get("version/1"), {
  path: "/api/pipelines/versions/version%2F1",
});
await expectSdkCall(
  "pipelines.deployments.list",
  () => client.pipelines.deployments.list("supply-chain", { limit: 7 }),
  {
    path: "/api/pipelines/supply-chain/deployments?limit=7",
  },
);
await expectSdkCall(
  "pipelines.deploy",
  () =>
    client.pipelines.deploy(
      "supply-chain",
      "version/1",
      { options: { mode: "manual" } },
      { idempotencyKey: "idem-deploy" },
    ),
  {
    path: "/api/pipelines/supply-chain/deploy/version%2F1",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-deploy" },
    body: { options: { mode: "manual" } },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.deploy",
  () => client.pipelines.deploy("supply-chain", "version/1", { options: { mode: "manual" } }),
  "pipelines.deploy",
);
await expectSdkCall(
  "pipelines.runs.start",
  () =>
    client.pipelines.runs.start(
      "supply-chain",
      { versionId: "version/1", parameters: { mode: "full" }, targetNodeIds: ["out"] },
      { idempotencyKey: "idem-pipeline-run", waitSeconds: 12 },
    ),
  {
    path: "/api/pipelines/supply-chain/runs?waitSeconds=12",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-pipeline-run" },
    body: { versionId: "version/1", parameters: { mode: "full" }, targetNodeIds: ["out"] },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.runs.start",
  () => client.pipelines.runs.start("supply-chain", { versionId: "version/1" }),
  "pipelines.runs.start",
);
await expectSdkCall(
  "pipelines.runs.list",
  () => client.pipelines.runs.list("supply-chain", { cursor: "cursor/1", limit: 25 }),
  {
    path: "/api/pipelines/supply-chain/runs?cursor=cursor%2F1&limit=25",
  },
);
await expectSdkCall("pipelines.runs.get", () => client.pipelines.runs.get("run/1"), {
  path: "/api/pipelines/runs/run%2F1",
});
responseQueue.push(
  streamResponse([
    'id: 8\nevent: pipeline.run.running\ndata: {"runId":"run/1"}\n\n',
  ]),
);
const pipelineRunEvents = [];
for await (const event of client.pipelines.runs.events("run/1", { lastEventId: 7 })) {
  pipelineRunEvents.push(event);
}
assert.equal(pipelineRunEvents[0].id, "8");
assert.equal(pipelineRunEvents[0].eventType, "pipeline.run.running");
const pipelineEventCall = calls.at(-1);
assert.equal(
  pipelineEventCall.url,
  `${BASE_URL}/api/pipelines/runs/run%2F1/events`,
  "pipelines.runs.events",
);
assertBaseHeaders(pipelineEventCall.init.headers, "pipelines.runs.events");
assert.equal(pipelineEventCall.init.headers["Last-Event-ID"], "7", "pipelines.runs.events");
coveredSurfaceIds.add("pipelines.runs.events");
await expectSdkCall("pipelines.runs.timeline", () => client.pipelines.runs.timeline("run/1"), {
  path: "/api/pipelines/runs/run%2F1/timeline",
});
await expectSdkCall(
  "pipelines.runs.cancel",
  () =>
    client.pipelines.runs.cancel(
      "run/1",
      { reason: "operator stop" },
      { idempotencyKey: "idem-pipeline-cancel" },
    ),
  {
    path: "/api/pipelines/runs/run%2F1/cancel",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-pipeline-cancel" },
    body: { reason: "operator stop" },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.runs.cancel",
  () => client.pipelines.runs.cancel("run/1", {}),
  "pipelines.runs.cancel",
);
await expectSdkCall(
  "pipelines.schedules.upsert",
  () =>
    client.pipelines.schedules.upsert(
      "supply-chain",
      {
        versionId: "version/1",
        schedule: {
          triggerType: "cron",
          timezone: "Asia/Seoul",
          cronExpression: "*/5 * * * *",
          autoPauseAfterFailures: 3,
        },
        enabled: true,
      },
      { idempotencyKey: "idem-pipeline-schedule" },
    ),
  {
    path: "/api/pipelines/supply-chain/schedule",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-pipeline-schedule" },
    body: {
      versionId: "version/1",
      schedule: {
        triggerType: "cron",
        timezone: "Asia/Seoul",
        cronExpression: "*/5 * * * *",
        autoPauseAfterFailures: 3,
      },
      enabled: true,
    },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.schedules.upsert",
  () =>
    client.pipelines.schedules.upsert("supply-chain", {
      versionId: "version/1",
      schedule: { triggerType: "interval", timezone: "UTC", intervalSeconds: 60 },
    }),
  "pipelines.schedules.upsert",
);
await expectSdkCall("pipelines.schedules.get", () => client.pipelines.schedules.get("supply-chain"), {
  path: "/api/pipelines/supply-chain/schedule",
});
await expectSdkCall(
  "pipelines.schedules.pause",
  () => client.pipelines.schedules.pause("supply-chain", { idempotencyKey: "idem-pipeline-schedule-pause" }),
  {
    path: "/api/pipelines/supply-chain/schedule/pause",
    method: "POST",
    headers: { "Idempotency-Key": "idem-pipeline-schedule-pause" },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.schedules.pause",
  () => client.pipelines.schedules.pause("supply-chain"),
  "pipelines.schedules.pause",
);
await expectSdkCall(
  "pipelines.schedules.resume",
  () => client.pipelines.schedules.resume("supply-chain", { idempotencyKey: "idem-pipeline-schedule-resume" }),
  {
    path: "/api/pipelines/supply-chain/schedule/resume",
    method: "POST",
    headers: { "Idempotency-Key": "idem-pipeline-schedule-resume" },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.schedules.resume",
  () => client.pipelines.schedules.resume("supply-chain"),
  "pipelines.schedules.resume",
);
await expectSdkCall(
  "pipelines.schedules.delete",
  () => client.pipelines.schedules.delete("supply-chain", { idempotencyKey: "idem-pipeline-schedule-delete" }),
  {
    path: "/api/pipelines/supply-chain/schedule",
    method: "DELETE",
    headers: { "Idempotency-Key": "idem-pipeline-schedule-delete" },
  },
);
assertMissingIdempotencyFailFast(
  "pipelines.schedules.delete",
  () => client.pipelines.schedules.delete("supply-chain"),
  "pipelines.schedules.delete",
);
await expectSdkCall("pipelines.schedules.previewDue", () => client.pipelines.schedules.previewDue({ maxRuns: 3 }), {
  path: "/api/pipelines/scheduler/due?maxRuns=3",
});
await expectSdkCall("pipelines.schedules.tick", () => client.pipelines.schedules.tick({ maxRuns: 3 }), {
  path: "/api/pipelines/scheduler/tick?maxRuns=3",
  method: "POST",
});
await expectSdkCall(
  "operations.runs.list",
  () =>
    client.operations.runs.list({
      runType: "transform",
      status: "failed",
      since: "2026-06-18T00:00:00Z",
      until: "2026-06-19T00:00:00Z",
      limit: 20,
      cursor: "cursor/1",
    }),
  {
    path:
      "/api/operations/runs?runType=transform&status=failed&since=2026-06-18T00%3A00%3A00Z" +
      "&until=2026-06-19T00%3A00%3A00Z&limit=20&cursor=cursor%2F1",
  },
);
await expectSdkCall("operations.observability.detect", () => client.operations.observability.detect({ configs: [] }), {
  path: "/api/operations/observability/detect",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { configs: [] },
});
await expectSdkCall(
  "operations.observability.detect-and-record",
  () => client.operations.observability.detectAndRecord({ configs: [] }),
  {
    path: "/api/operations/observability/detect-and-record",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { configs: [] },
  },
);
await expectSdkCall(
  "operations.observability.list-incidents",
  () => client.operations.observability.listIncidents({ status: "open", limit: 25 }),
  {
    path: "/api/operations/observability/incidents?status=open&limit=25",
  },
);
await expectSdkCall(
  "operations.observability.acknowledge-incident",
  () => client.operations.observability.acknowledgeIncident("incident/raw orders"),
  {
    path: "/api/operations/observability/incidents/incident%2Fraw%20orders/acknowledge",
    method: "POST",
  },
);
await expectSdkCall(
  "operations.observability.resolve-incident",
  () => client.operations.observability.resolveIncident("incident/raw orders", { reason: "source recovered" }),
  {
    path: "/api/operations/observability/incidents/incident%2Fraw%20orders/resolve",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { reason: "source recovered" },
  },
);
await expectSdkCall("operations.backup-restore.preflight", () => client.operations.backupRestore.preflight({ backupId: "b1" }), {
  path: "/api/operations/backup-restore/preflight",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { backupId: "b1" },
});
await expectSdkCall(
  "operations.backup-restore.create-artifact",
  () => client.operations.backupRestore.createArtifact({ backupId: "b1" }),
  {
    path: "/api/operations/backup-restore/artifacts",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { backupId: "b1" },
  },
);
await expectSdkCall(
  "operations.backup-restore.restore-artifact",
  () =>
    client.operations.backupRestore.restoreArtifact({
      artifactRef: "/tmp/foundry-lite/backup.json",
      artifactHash: "sha256:backup-json",
      restoreId: "restore/1",
      validationId: "validation-1",
    }),
  {
    path: "/api/operations/backup-restore/artifacts/restore",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      artifactRef: "/tmp/foundry-lite/backup.json",
      artifactHash: "sha256:backup-json",
      restoreId: "restore/1",
      validationId: "validation-1",
    },
  },
);
await expectSdkCall(
  "operations.backup-restore.execute-artifact-restore",
  () =>
    client.operations.backupRestore.executeArtifactRestore({
      artifactRef: "/tmp/foundry-lite/backup.json",
      artifactHash: "sha256:backup-json",
      restoreId: "restore/1",
      validationId: "validation-1",
      runPostRestoreValidation: false,
    }),
  {
    path: "/api/operations/backup-restore/artifacts/restore/execute",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      artifactRef: "/tmp/foundry-lite/backup.json",
      artifactHash: "sha256:backup-json",
      restoreId: "restore/1",
      validationId: "validation-1",
      runPostRestoreValidation: false,
    },
  },
);
await expectSdkCall(
  "operations.backup-restore.start",
  () => client.operations.backupRestore.startRestoreMode({ backupId: "b1", restoreId: "r1" }),
  {
    path: "/api/operations/backup-restore/restore-mode/start",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { backupId: "b1", restoreId: "r1" },
  },
);
await expectSdkCall("operations.backup-restore.status", () => client.operations.backupRestore.restoreModeStatus("restore/1"), {
  path: "/api/operations/backup-restore/restore-mode/restore%2F1",
});
await expectSdkCall(
  "operations.backup-restore.post-restore-validation",
  () => client.operations.backupRestore.postRestoreValidation("restore/1", { validationId: "validation-1" }),
  {
    path: "/api/operations/backup-restore/restore-mode/restore%2F1/post-restore-validation",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { validationId: "validation-1" },
  },
);
await expectSdkCall(
  "operations.backup-restore.approve-resume",
  () => client.operations.backupRestore.approveResume("restore/1", { validationId: "validation-1" }),
  {
    path: "/api/operations/backup-restore/restore-mode/restore%2F1/approve-resume",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { validationId: "validation-1" },
  },
);
await expectSdkCall("operations.recovery.overview", () => client.operations.backupRestore.recoveryOverview(), {
  path: "/api/operations/recovery/overview",
});
await expectSdkCall("operations.admin.overview", () => client.operations.admin.overview(), {
  path: "/api/operations/admin/overview",
});
await expectSdkCall("operations.admin.task-plan", () => client.operations.admin.taskPlan(), {
  path: "/api/operations/admin/task-plan",
});
await expectSdkCall(
  "operations.outbox.publish-pending",
  () => client.operations.outbox.publishPending({ streamName: "ops-outbox", limit: 2 }),
  {
    path: "/api/operations/outbox/publish",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { streamName: "ops-outbox", limit: 2 },
  },
);
await expectSdkCall("operations.runs.detail", () => client.operations.runs.detail("index", "run/1"), {
  path: "/api/operations/runs/index/run%2F1",
});
await expectSdkCall(
  "operations.runs.promptArtifact",
  () => client.operations.runs.promptArtifact("ai/run-1", "ai/run-1-compiled-prompt"),
  {
    path: "/api/operations/runs/ai/ai%2Frun-1/prompt-artifacts/ai%2Frun-1-compiled-prompt",
  },
);
const graphDoc = {schemaVersion:1,branch:"main",pinnedVersionId:null,tab:"logic",state:{
  ids:["dataset:clean.orders"],selected:[],layout:"flow",mode:"build",colors:{},positions:{},
}};
const graphCreate = {projectId:"project_1",displayName:"Orders",document:graphDoc};
const graphUpdate = {expectedUpdatedAt:"2026-12-01",document:graphDoc};
await expectSdkCall("operations.lineage.createFile", () =>
  client.operations.lineage.createFile(graphCreate,{idempotencyKey:"new-graph"}), {
    path:"/api/operations/lineage/files",method:"POST",body:graphCreate,
    headers:{"Content-Type":"application/json","Idempotency-Key":"new-graph"},
  });
await expectSdkCall("operations.lineage.getFile", () =>
  client.operations.lineage.getFile("graph 1"),{path:"/api/operations/lineage/files/graph%201"});
await expectSdkCall("operations.lineage.updateFile", () =>
  client.operations.lineage.updateFile("graph 1",graphUpdate,{idempotencyKey:"edit-graph"}),{
    path:"/api/operations/lineage/files/graph%201",method:"PUT",body:graphUpdate,
    headers:{"Content-Type":"application/json","Idempotency-Key":"edit-graph"},
  });
assertMissingIdempotencyFailFast("operations.lineage.createFile", () =>
  client.operations.lineage.createFile(graphCreate),"operations.lineage.createFile");
assertMissingIdempotencyFailFast("operations.lineage.updateFile", () =>
  client.operations.lineage.updateFile("graph 1",graphUpdate),"operations.lineage.updateFile");
await expectSdkCall("operations.lineage.graph", () => client.operations.lineage.graph({
  branch: "review/b", versionId: "test version",
}), { path: "/api/operations/lineage/graph?branch=review%2Fb&versionId=test+version" });
await expectSdkCall("operations.lineage.logic", () => client.operations.lineage.logic("v/1"), {
  path: "/api/operations/lineage/logic?versionId=v%2F1",
});
await expectSdkCall("operations.lineage.get", () => client.operations.lineage.get("dataset-version/1"), {
  path: "/api/operations/lineage?resourceId=dataset-version%2F1",
});
await expectSdkCall("sources.list", () => client.sources.list(), {
  path: "/api/sources",
});
await expectSdkCall("sources.get", () => client.sources.get("erp/source"), {
  path: "/api/sources/erp%2Fsource",
});
await expectSdkCall(
  "sources.updateStatus",
  () =>
    client.sources.updateStatus(
      "erp/source",
      { status: "disabled", expectedConfigFingerprint: "sha256:source-active" },
      { idempotencyKey: "source-disable-key" },
    ),
  {
    path: "/api/sources/erp%2Fsource/status",
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-disable-key" },
    body: { status: "disabled", expectedConfigFingerprint: "sha256:source-active" },
  },
);
await expectSdkCall(
  "sources.testConnection",
  () =>
    client.sources.testConnection(
      "erp/source",
      { expectedConfigFingerprint: "sha256:source-active" },
      { idempotencyKey: "source-connection-test-key" },
    ),
  {
    path: "/api/sources/erp%2Fsource/connection-tests",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-connection-test-key" },
    body: { expectedConfigFingerprint: "sha256:source-active" },
  },
);
await expectSdkCall(
  "sources.listConnectionTests",
  () => client.sources.listConnectionTests("erp/source", { limit: 5 }),
  { path: "/api/sources/erp%2Fsource/connection-tests?limit=5" },
);
await expectSdkCall(
  "sources.listEgressAttempts",
  () => client.sources.listEgressAttempts("erp/source", { limit: 5 }),
  { path: "/api/sources/erp%2Fsource/egress-attempts?limit=5" },
);
await expectSdkCall("sources.templates.list", () => client.sources.templates.list(), {
  path: "/api/sources/templates",
});
await expectSdkCall(
  "sources.credentials.create",
  () =>
    client.sources.credentials.create(
      {
        credentialName: "erp_db",
        displayName: "ERP DB",
        kind: "postgres_jdbc",
        authScheme: "database_url",
        secretValue: "sqlite:///customer-erp.db",
      },
      { idempotencyKey: "source-credential-key" },
    ),
  {
    path: "/api/sources/credentials",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-credential-key" },
    body: {
      credentialName: "erp_db",
      displayName: "ERP DB",
      kind: "postgres_jdbc",
      authScheme: "database_url",
      secretValue: "sqlite:///customer-erp.db",
    },
  },
);
await expectSdkCall("sources.credentials.list", () => client.sources.credentials.list(), {
  path: "/api/sources/credentials",
});
await expectSdkCall("sources.credentials.get", () => client.sources.credentials.get("erp/db"), {
  path: "/api/sources/credentials/erp%2Fdb",
});
await expectSdkCall(
  "sources.agents.register",
  () =>
    client.sources.agents.register(
      {
        agentId: "customer_vpn_agent",
        displayName: "Customer VPN Agent",
        mode: "agent_proxy",
        capabilities: { jdbc: true, rest: true },
        networkSummary: { region: "customer-dmz" },
      },
      { idempotencyKey: "source-agent-key" },
    ),
  {
    path: "/api/sources/agents",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-agent-key" },
    body: {
      agentId: "customer_vpn_agent",
      displayName: "Customer VPN Agent",
      mode: "agent_proxy",
      capabilities: { jdbc: true, rest: true },
      networkSummary: { region: "customer-dmz" },
    },
  },
);
await expectSdkCall("sources.agents.list", () => client.sources.agents.list(), {
  path: "/api/sources/agents",
});
await expectSdkCall("sources.agents.heartbeat", () => client.sources.agents.heartbeat("customer_vpn_agent"), {
  path: "/api/sources/agents/customer_vpn_agent/heartbeat",
  method: "POST",
});
await expectSdkCall(
  "sources.networkPolicies.create",
  () =>
    client.sources.networkPolicies.create(
      {
        policyName: "customer_erp_vpn",
        displayName: "Customer ERP VPN",
        mode: "agent_proxy",
        agentId: "customer_vpn_agent",
        allowedHosts: ["erp.customer.local"],
      },
      { idempotencyKey: "source-network-key" },
    ),
  {
    path: "/api/sources/network-policies",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-network-key" },
    body: {
      policyName: "customer_erp_vpn",
      displayName: "Customer ERP VPN",
      mode: "agent_proxy",
      agentId: "customer_vpn_agent",
      allowedHosts: ["erp.customer.local"],
    },
  },
);
await expectSdkCall("sources.networkPolicies.list", () => client.sources.networkPolicies.list(), {
  path: "/api/sources/network-policies",
});
await expectSdkCall(
  "sources.exploration.run",
  () =>
    client.sources.exploration.run({
      sourceName: "customer_erp",
      sourceType: "postgres_jdbc",
      request: {
        databaseUrlSecretRef: "erp_db",
        tableName: "orders",
        checkpointColumn: "id",
        sampleLimit: 25,
      },
    }),
  {
    path: "/api/sources/explore",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      sourceName: "customer_erp",
      sourceType: "postgres_jdbc",
      request: {
        databaseUrlSecretRef: "erp_db",
        tableName: "orders",
        checkpointColumn: "id",
        sampleLimit: 25,
      },
    },
  },
);
await expectSdkCall(
  "sources.managedSyncs.create",
  () =>
    client.sources.managedSyncs.create(
      {
        syncName: "orders_incremental",
        sourceName: "customer_erp",
        displayName: "Orders incremental",
        sourceType: "postgres_jdbc",
        capability: "batch",
        targetDatasetRef: "raw.orders",
        mode: "APPEND",
        schedule: { mode: "manual" },
        configSummary: {
          databaseUrlSecretRef: "erp_db",
          tableName: "orders",
          checkpointColumn: "id",
          batchLimit: 5000,
        },
      },
      { idempotencyKey: "source-sync-create-key" },
    ),
  {
    path: "/api/sources/managed-syncs",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-sync-create-key" },
    body: {
      syncName: "orders_incremental",
      sourceName: "customer_erp",
      displayName: "Orders incremental",
      sourceType: "postgres_jdbc",
      capability: "batch",
      targetDatasetRef: "raw.orders",
      mode: "APPEND",
      schedule: { mode: "manual" },
      configSummary: {
        databaseUrlSecretRef: "erp_db",
        tableName: "orders",
        checkpointColumn: "id",
        batchLimit: 5000,
      },
    },
  },
);
await expectSdkCall("sources.managedSyncs.list", () => client.sources.managedSyncs.list(), {
  path: "/api/sources/managed-syncs",
});
await expectSdkCall("sources.managedSyncs.get", () => client.sources.managedSyncs.get("orders/incremental"), {
  path: "/api/sources/managed-syncs/orders%2Fincremental",
});
await expectSdkCall(
  "sources.managedSyncs.updateSchedule",
  () =>
    client.sources.managedSyncs.updateSchedule(
      "orders/incremental",
      {
        schedule: { mode: "interval", everySeconds: 3600, batchLimit: 100 },
        expectedConfigFingerprint: "sha256:sync-before",
      },
      { idempotencyKey: "sync-schedule-update-1" },
    ),
  {
    path: "/api/sources/managed-syncs/orders%2Fincremental/schedule",
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "sync-schedule-update-1" },
    body: {
      schedule: { mode: "interval", everySeconds: 3600, batchLimit: 100 },
      expectedConfigFingerprint: "sha256:sync-before",
    },
  },
);
await expectSdkCall(
  "sources.managedSyncs.pauseSchedule",
  () =>
    client.sources.managedSyncs.pauseSchedule(
      "orders/incremental",
      { expectedConfigFingerprint: "sha256:sync-active" },
      { idempotencyKey: "sync-schedule-pause-1" },
    ),
  {
    path: "/api/sources/managed-syncs/orders%2Fincremental/schedule/pause",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "sync-schedule-pause-1" },
    body: { expectedConfigFingerprint: "sha256:sync-active" },
  },
);
await expectSdkCall(
  "sources.managedSyncs.resumeSchedule",
  () =>
    client.sources.managedSyncs.resumeSchedule(
      "orders/incremental",
      { expectedConfigFingerprint: "sha256:sync-paused" },
      { idempotencyKey: "sync-schedule-resume-1" },
    ),
  {
    path: "/api/sources/managed-syncs/orders%2Fincremental/schedule/resume",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "sync-schedule-resume-1" },
    body: { expectedConfigFingerprint: "sha256:sync-paused" },
  },
);
await expectSdkCall(
  "sources.managedSyncs.startRun",
  () =>
    client.sources.managedSyncs.startRun(
      "orders_incremental",
      { triggerType: "manual", batchLimit: 5000 },
      { idempotencyKey: "source-sync-run-key" },
    ),
  {
    path: "/api/sources/managed-syncs/orders_incremental/runs/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-sync-run-key" },
    body: { triggerType: "manual", batchLimit: 5000 },
  },
);
await expectSdkCall("sources.managedSyncs.listRuns", () => client.sources.managedSyncs.listRuns("orders_incremental"), {
  path: "/api/sources/managed-syncs/orders_incremental/runs",
});
await expectSdkCall("sources.managedSyncs.getRun", () => client.sources.managedSyncs.getRun("run/source/1"), {
  path: "/api/sources/managed-sync-runs/run%2Fsource%2F1",
});
await expectSdkCall(
  "sources.managedSyncs.startStream",
  () =>
    client.sources.managedSyncs.startStream(
      "kraken/live",
      { expectedConfigFingerprint: "sha256:kraken-stream" },
      { idempotencyKey: "source-stream-start-key" },
    ),
  {
    path: "/api/sources/managed-syncs/kraken%2Flive/stream/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-stream-start-key" },
    body: { expectedConfigFingerprint: "sha256:kraken-stream" },
  },
);
await expectSdkCall(
  "sources.managedSyncs.stopStream",
  () =>
    client.sources.managedSyncs.stopStream(
      "kraken/live",
      { expectedConfigFingerprint: "sha256:kraken-stream" },
      { idempotencyKey: "source-stream-stop-key" },
    ),
  {
    path: "/api/sources/managed-syncs/kraken%2Flive/stream/stop",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-stream-stop-key" },
    body: { expectedConfigFingerprint: "sha256:kraken-stream" },
  },
);
await expectSdkCall(
  "sources.managedSyncs.streamStatus",
  () => client.sources.managedSyncs.streamStatus("kraken/live"),
  { path: "/api/sources/managed-syncs/kraken%2Flive/stream/status" },
);
await expectSdkCall("sources.scheduler.previewDue", () => client.sources.scheduler.previewDue({ maxRuns: 25 }), {
  path: "/api/sources/scheduler/due?maxRuns=25",
});
await expectSdkCall("sources.scheduler.tick", () => client.sources.scheduler.tick({ maxRuns: 25 }), {
  path: "/api/sources/scheduler/tick",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: { maxRuns: 25 },
});
await expectSdkCall(
  "sources.csv.upload",
  () =>
    client.sources.csv.upload(
      {
        sourceName: "orders_csv",
        displayName: "Orders CSV",
        datasetRef: "raw.orders",
        file: new Blob(["order_id,amount\n1,10\n"], { type: "text/csv" }),
        fileName: "orders.csv",
        syncName: "first-orders-csv",
        primaryKey: ["order_id"],
      },
      { idempotencyKey: "source-csv-key" },
    ),
  {
    path: "/api/sources/csv/uploads",
    method: "POST",
    headers: { "Idempotency-Key": "source-csv-key" },
    body: {
      kind: "formData",
      fields: {
        sourceName: "orders_csv",
        displayName: "Orders CSV",
        datasetRef: "raw.orders",
        syncName: "first-orders-csv",
        primaryKey: JSON.stringify(["order_id"]),
      },
      file: { name: "orders.csv", type: "text/csv", size: 21 },
    },
  },
);
await expectSdkCall(
  "sources.batchFiles.upload",
  () =>
    client.sources.batchFiles.upload(
      {
        sourceName: "erp_batch",
        displayName: "ERP Batch",
        syncName: "erp-batch-1",
        files: [
          {
            fileName: "orders.csv",
            datasetRef: "raw.orders",
            file: new Blob(["order_id\n1\n"], { type: "text/csv" }),
          },
          {
            fileName: "customers.csv",
            datasetRef: "raw.customers",
            file: new Blob(["customer_id\nc1\n"], { type: "text/csv" }),
          },
        ],
      },
      { idempotencyKey: "source-batch-key" },
    ),
  {
    path: "/api/sources/batch-files/uploads",
    method: "POST",
    headers: { "Idempotency-Key": "source-batch-key" },
    body: {
      kind: "formData",
      fields: {
        manifest: JSON.stringify({
          sourceName: "erp_batch",
          displayName: "ERP Batch",
          syncName: "erp-batch-1",
          files: [
            { fileName: "orders.csv", datasetRef: "raw.orders" },
            { fileName: "customers.csv", datasetRef: "raw.customers" },
          ],
        }),
      },
      files: [
        { name: "orders.csv", type: "text/csv", size: 11 },
        { name: "customers.csv", type: "text/csv", size: 15 },
      ],
    },
  },
);
await expectSdkCall(
  "sources.webhookListeners.create",
  () =>
    client.sources.webhookListeners.create(
      {
        sourceName: "orders_webhook",
        displayName: "Orders Listener",
        datasetRef: "raw.webhook_orders",
        connectorName: "erp",
        resourceName: "orders",
        signingSecretRef: "erp-webhook-secret",
      },
      { idempotencyKey: "source-webhook-key" },
    ),
  {
    path: "/api/sources/webhook-listeners",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-webhook-key" },
    body: {
      sourceName: "orders_webhook",
      displayName: "Orders Listener",
      datasetRef: "raw.webhook_orders",
      connectorName: "erp",
      resourceName: "orders",
      signingSecretRef: "erp-webhook-secret",
    },
  },
);
await expectSdkCall("sources.webhookListeners.get", () => client.sources.webhookListeners.get("orders_webhook"), {
  path: "/api/sources/webhook-listeners/orders_webhook",
});
await expectSdkCall(
  "sources.cdc.debezium.create",
  () =>
    client.sources.cdc.debezium.create(
      {
        sourceName: "orders_cdc",
        displayName: "Orders CDC",
        datasetRef: "raw.orders_cdc",
        streamName: "debezium.orders",
        topic: "db.public.orders",
        consumerGroup: "foundry-orders",
        secretRefs: { databasePasswordSecretRef: "orders-db-password" },
        primaryKey: ["order_id"],
      },
      { idempotencyKey: "source-cdc-create-key" },
    ),
  {
    path: "/api/sources/cdc/debezium",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-cdc-create-key" },
    body: {
      sourceName: "orders_cdc",
      displayName: "Orders CDC",
      datasetRef: "raw.orders_cdc",
      streamName: "debezium.orders",
      topic: "db.public.orders",
      consumerGroup: "foundry-orders",
      secretRefs: { databasePasswordSecretRef: "orders-db-password" },
      primaryKey: ["order_id"],
    },
  },
);
await expectSdkCall(
  "sources.cdc.debezium.operationPlan",
  () => client.sources.cdc.debezium.operationPlan("orders_cdc", { objectTypeApiName: "Order" }),
  {
    path: "/api/sources/cdc/debezium/orders_cdc/operation-plan?objectTypeApiName=Order",
  },
);
await expectSdkCall(
  "sources.cdc.debezium.startSync",
  () =>
    client.sources.cdc.debezium.startSync(
      "orders_cdc",
      { expectedConfigFingerprint: "sha256:abc", afterOffset: 4, limit: 10 },
      { idempotencyKey: "source-cdc-start-key" },
    ),
  {
    path: "/api/sources/cdc/debezium/orders_cdc/sync/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-cdc-start-key" },
    body: { expectedConfigFingerprint: "sha256:abc", afterOffset: 4, limit: 10 },
  },
);
await expectSdkCall(
  "sources.cdc.debezium.startObjectIndex",
  () =>
    client.sources.cdc.debezium.startObjectIndex(
      "orders_cdc",
      { objectTypeApiName: "Order", expectedConfigFingerprint: "sha256:abc", maxRowsPerVersion: 25 },
      { idempotencyKey: "source-cdc-index-key" },
    ),
  {
    path: "/api/sources/cdc/debezium/orders_cdc/object-index/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-cdc-index-key" },
    body: { objectTypeApiName: "Order", expectedConfigFingerprint: "sha256:abc", maxRowsPerVersion: 25 },
  },
);
await expectSdkCall(
  "sources.media.uploadAndCommit",
  () =>
    client.sources.media.uploadAndCommit(
      {
        sourceName: "invoice_media",
        displayName: "Invoice Media",
        mediaSetId: "media-set-1",
        logicalPath: "invoices/1.pdf",
        schemaType: "document",
        format: "pdf",
        file: new Blob(["PDF"], { type: "application/pdf" }),
        fileName: "invoice.pdf",
        securityEnvelope: { classification: "internal" },
      },
      { idempotencyKey: "source-media-key" },
    ),
  {
    path: "/api/sources/media/uploads",
    method: "POST",
    headers: { "Idempotency-Key": "source-media-key" },
    body: {
      kind: "formData",
      fields: {
        logicalPath: "invoices/1.pdf",
        schemaType: "document",
        format: "pdf",
        suppliedMimeType: "application/pdf",
        securityEnvelope: JSON.stringify({ classification: "internal" }),
        sourceName: "invoice_media",
        displayName: "Invoice Media",
        mediaSetId: "media-set-1",
      },
      file: { name: "invoice.pdf", type: "application/pdf", size: 3 },
    },
  },
);
await expectSdkCall(
  "sources.rest.createConnection",
  () =>
    client.sources.rest.createConnection(
      {
        connectorName: "erp_source",
        displayName: "ERP Source",
        baseUrl: "https://erp.example/api",
        auth: { mode: "none" },
      },
      { idempotencyKey: "source-rest-create-key" },
    ),
  {
    path: "/api/connectors/connections",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-rest-create-key" },
    body: {
      connectorName: "erp_source",
      displayName: "ERP Source",
      baseUrl: "https://erp.example/api",
      auth: { mode: "none" },
    },
  },
);
await expectSdkCall(
  "sources.rest.upsertResource",
  () =>
    client.sources.rest.upsertResource(
      "erp_source",
      "orders",
      { datasetRef: "raw.source_orders", resourcePath: "/orders", primaryKey: ["order_id"] },
      { idempotencyKey: "source-rest-upsert-key" },
    ),
  {
    path: "/api/connectors/connections/erp_source/resources/orders",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-rest-upsert-key" },
    body: { datasetRef: "raw.source_orders", resourcePath: "/orders", primaryKey: ["order_id"] },
  },
);
await expectSdkCall("sources.rest.test", () => client.sources.rest.test("erp_source", "orders"), {
  path: "/api/connectors/connections/erp_source/resources/orders/test",
  method: "POST",
});
await expectSdkCall(
  "sources.rest.startSync",
  () =>
    client.sources.rest.startSync(
      "erp_source",
      "orders",
      { syncName: "source-rest-orders" },
      { idempotencyKey: "source-rest-start-key" },
    ),
  {
    path: "/api/connectors/connections/erp_source/resources/orders/sync/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "source-rest-start-key" },
    body: { syncName: "source-rest-orders" },
  },
);
assertMissingIdempotencyFailFast(
  "sources.credentials.create",
  () =>
    client.sources.credentials.create({
      credentialName: "erp_db",
      displayName: "ERP DB",
      kind: "postgres_jdbc",
      authScheme: "database_url",
      secretValue: "sqlite:///customer-erp.db",
    }),
  "sources.credentials.create",
);
assertMissingIdempotencyFailFast(
  "sources.agents.register",
  () =>
    client.sources.agents.register({
      agentId: "customer_vpn_agent",
      displayName: "Customer VPN Agent",
      mode: "agent_proxy",
    }),
  "sources.agents.register",
);
assertMissingIdempotencyFailFast(
  "sources.networkPolicies.create",
  () =>
    client.sources.networkPolicies.create({
      policyName: "customer_erp_vpn",
      displayName: "Customer ERP VPN",
      mode: "agent_proxy",
      agentId: "customer_vpn_agent",
    }),
  "sources.networkPolicies.create",
);
assertMissingIdempotencyFailFast(
  "sources.updateStatus",
  () =>
    client.sources.updateStatus("erp/source", {
      status: "disabled",
      expectedConfigFingerprint: "sha256:source-active",
    }),
  "sources.updateStatus",
);
assertMissingIdempotencyFailFast(
  "sources.testConnection",
  () =>
    client.sources.testConnection("erp/source", {
      expectedConfigFingerprint: "sha256:source-active",
    }),
  "sources.testConnection",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.create",
  () =>
    client.sources.managedSyncs.create({
      syncName: "orders_incremental",
      sourceName: "customer_erp",
      displayName: "Orders incremental",
      sourceType: "postgres_jdbc",
      capability: "batch",
      targetDatasetRef: "raw.orders",
      configSummary: { databaseUrlSecretRef: "erp_db", tableName: "orders" },
    }),
  "sources.managedSyncs.create",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.startRun",
  () => client.sources.managedSyncs.startRun("orders_incremental"),
  "sources.managedSyncs.startRun",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.startStream",
  () =>
    client.sources.managedSyncs.startStream("kraken_live", {
      expectedConfigFingerprint: "sha256:kraken-stream",
    }),
  "sources.managedSyncs.startStream",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.stopStream",
  () =>
    client.sources.managedSyncs.stopStream("kraken_live", {
      expectedConfigFingerprint: "sha256:kraken-stream",
    }),
  "sources.managedSyncs.stopStream",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.updateSchedule",
  () =>
    client.sources.managedSyncs.updateSchedule("orders_incremental", {
      schedule: { mode: "manual" },
      expectedConfigFingerprint: "sha256:sync-before",
    }),
  "sources.managedSyncs.updateSchedule",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.pauseSchedule",
  () =>
    client.sources.managedSyncs.pauseSchedule("orders_incremental", {
      expectedConfigFingerprint: "sha256:sync-active",
    }),
  "sources.managedSyncs.pauseSchedule",
);
assertMissingIdempotencyFailFast(
  "sources.managedSyncs.resumeSchedule",
  () =>
    client.sources.managedSyncs.resumeSchedule("orders_incremental", {
      expectedConfigFingerprint: "sha256:sync-paused",
    }),
  "sources.managedSyncs.resumeSchedule",
);
assertMissingIdempotencyFailFast(
  "sources.csv.upload",
  () =>
    client.sources.csv.upload({
      sourceName: "orders_csv",
      displayName: "Orders CSV",
      datasetRef: "raw.orders",
      file: new Blob(["a"], { type: "text/csv" }),
    }),
  "sources.csv.upload",
);
assertMissingIdempotencyFailFast(
  "sources.batchFiles.upload",
  () =>
    client.sources.batchFiles.upload({
      sourceName: "erp_batch",
      displayName: "ERP Batch",
      files: [{ fileName: "orders.csv", datasetRef: "raw.orders", file: new Blob(["a"], { type: "text/csv" }) }],
    }),
  "sources.batchFiles.upload",
);
assertMissingIdempotencyFailFast(
  "sources.webhookListeners.create",
  () =>
    client.sources.webhookListeners.create({
      sourceName: "orders_webhook",
      displayName: "Orders Listener",
      datasetRef: "raw.webhook_orders",
      connectorName: "erp",
      resourceName: "orders",
      signingSecretRef: "erp-webhook-secret",
    }),
  "sources.webhookListeners.create",
);
assertMissingIdempotencyFailFast(
  "sources.cdc.debezium.create",
  () =>
    client.sources.cdc.debezium.create({
      sourceName: "orders_cdc",
      displayName: "Orders CDC",
      datasetRef: "raw.orders_cdc",
      streamName: "debezium.orders",
      topic: "db.public.orders",
    }),
  "sources.cdc.debezium.create",
);
assertMissingIdempotencyFailFast(
  "sources.cdc.debezium.startSync",
  () => client.sources.cdc.debezium.startSync("orders_cdc"),
  "sources.cdc.debezium.startSync",
);
assertMissingIdempotencyFailFast(
  "sources.cdc.debezium.startObjectIndex",
  () => client.sources.cdc.debezium.startObjectIndex("orders_cdc"),
  "sources.cdc.debezium.startObjectIndex",
);
assertMissingIdempotencyFailFast(
  "sources.media.uploadAndCommit",
  () =>
    client.sources.media.uploadAndCommit({
      sourceName: "invoice_media",
      displayName: "Invoice Media",
      mediaSetId: "media-set-1",
      logicalPath: "invoices/1.pdf",
      schemaType: "document",
      format: "pdf",
      file: new Blob(["PDF"], { type: "application/pdf" }),
    }),
  "sources.media.uploadAndCommit",
);
assertMissingIdempotencyFailFast(
  "sources.rest.createConnection",
  () =>
    client.sources.rest.createConnection({
      connectorName: "erp_source",
      displayName: "ERP Source",
      baseUrl: "https://erp.example/api",
      auth: { mode: "none" },
    }),
  "sources.rest.createConnection",
);
assertMissingIdempotencyFailFast(
  "sources.rest.upsertResource",
  () => client.sources.rest.upsertResource("erp_source", "orders", {
    datasetRef: "raw.source_orders",
    resourcePath: "/orders",
  }),
  "sources.rest.upsertResource",
);
assertMissingIdempotencyFailFast(
  "sources.rest.startSync",
  () => client.sources.rest.startSync("erp_source", "orders"),
  "sources.rest.startSync",
);
await expectSdkCall(
  "connectors.connections.create",
  () =>
    client.connectors.connections.create(
      {
        connectorName: "erp",
        displayName: "ERP",
        baseUrl: "https://erp.example/api",
        auth: { mode: "bearer", tokenSecretRef: "erp-token" },
        rateLimitPerMinute: 60,
        allowPrivateNetwork: false,
      },
      { idempotencyKey: "connector-create-key" },
    ),
  {
    path: "/api/connectors/connections",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "connector-create-key" },
    body: {
      connectorName: "erp",
      displayName: "ERP",
      baseUrl: "https://erp.example/api",
      auth: { mode: "bearer", tokenSecretRef: "erp-token" },
      rateLimitPerMinute: 60,
      allowPrivateNetwork: false,
    },
  },
);
await expectSdkCall("connectors.connections.list", () => client.connectors.connections.list(), {
  path: "/api/connectors/connections",
});
await expectSdkCall("connectors.connections.get", () => client.connectors.connections.get("erp/main"), {
  path: "/api/connectors/connections/erp%2Fmain",
});
await expectSdkCall(
  "connectors.connections.update",
  () =>
    client.connectors.connections.update(
      "erp/main",
      { status: "disabled" },
      { idempotencyKey: "connector-update-key" },
    ),
  {
    path: "/api/connectors/connections/erp%2Fmain",
    method: "PATCH",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "connector-update-key" },
    body: { status: "disabled" },
  },
);
await expectSdkCall(
  "connectors.resources.upsert",
  () =>
    client.connectors.resources.upsert(
      "erp",
      "orders",
      {
        datasetRef: "raw.erp_orders",
        resourcePath: "/orders",
        pagination: { strategy: "cursor", itemsPath: "items" },
        schemaColumns: ["order_id", "amount"],
        primaryKey: ["order_id"],
      },
      { idempotencyKey: "connector-resource-upsert-key" },
    ),
  {
    path: "/api/connectors/connections/erp/resources/orders",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "connector-resource-upsert-key" },
    body: {
      datasetRef: "raw.erp_orders",
      resourcePath: "/orders",
      pagination: { strategy: "cursor", itemsPath: "items" },
      schemaColumns: ["order_id", "amount"],
      primaryKey: ["order_id"],
    },
  },
);
await expectSdkCall("connectors.resources.test", () => client.connectors.resources.test("erp", "orders"), {
  path: "/api/connectors/connections/erp/resources/orders/test",
  method: "POST",
});
await expectSdkCall(
  "connectors.resources.start-sync",
  () =>
    client.connectors.resources.startSync(
      "erp",
      "orders",
      { syncName: "erp-orders-first-sync" },
      { idempotencyKey: "connector-start-sync-key" },
    ),
  {
    path: "/api/connectors/connections/erp/resources/orders/sync/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "connector-start-sync-key" },
    body: { syncName: "erp-orders-first-sync" },
  },
);
assertMissingIdempotencyFailFast(
  "connectors.connections.create",
  () =>
    client.connectors.connections.create({
      connectorName: "erp",
      displayName: "ERP",
      baseUrl: "https://erp.example/api",
      auth: { mode: "bearer", tokenSecretRef: "erp-token" },
    }),
  "connectors.connections.create",
);
assertMissingIdempotencyFailFast(
  "connectors.connections.update",
  () => client.connectors.connections.update("erp", { status: "disabled" }),
  "connectors.connections.update",
);
assertMissingIdempotencyFailFast(
  "connectors.resources.upsert",
  () =>
    client.connectors.resources.upsert("erp", "orders", {
      datasetRef: "raw.erp_orders",
      resourcePath: "/orders",
    }),
  "connectors.resources.upsert",
);
assertMissingIdempotencyFailFast(
  "connectors.resources.start-sync",
  () => client.connectors.resources.startSync("erp", "orders"),
  "connectors.resources.startSync",
);
await expectSdkCall("resources.projects.list", () => client.resources.projects.list(), {
  path: "/api/projects",
});
await expectSdkCall(
  "resources.projects.create",
  () =>
    client.resources.projects.create(
      {
        displayName: "Operations",
        description: "Operator-owned project",
        metadata: { costCenter: "ops" },
      },
      { idempotencyKey: "project-create-key" },
    ),
  {
    path: "/api/projects",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "project-create-key" },
    body: {
      displayName: "Operations",
      description: "Operator-owned project",
      metadata: { costCenter: "ops" },
    },
  },
);
await expectSdkCall("resources.projects.get", () => client.resources.projects.get("project_1"), {
  path: "/api/projects/project_1",
});
await expectSdkCall(
  "resources.projects.listGrants",
  () => client.resources.projects.listGrants("project_1"),
  {
    path: "/api/projects/project_1/grants",
  },
);
await expectSdkCall(
  "resources.projects.upsertGrant",
  () =>
    client.resources.projects.upsertGrant(
      "project_1",
      "role",
      "viewer",
      { role: "viewer" },
      { idempotencyKey: "grant-upsert-key" },
    ),
  {
    path: "/api/projects/project_1/grants/role/viewer",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "grant-upsert-key" },
    body: { role: "viewer" },
  },
);
await expectSdkCall("resources.projects.revokeGrant", () =>
  client.resources.projects.revokeGrant("project_1", "user", "a test", {idempotencyKey:"revoke-member"}), {
  path: "/api/projects/project_1/grants/user/a%20test",
  method: "DELETE",
  headers: { "Idempotency-Key": "revoke-member" },
});
const catalogEdit = {entryType:"resource", expectedUpdatedAt:"initial", displayName:"Reports",isPinned:true};
await expectSdkCall("resources.projects.editEntry", () =>
  client.resources.projects.editEntry("project_1", "item 1", catalogEdit, {idempotencyKey:"edit-entry"}), {
  path: "/api/projects/project_1/entries/item%201",
  method: "PATCH",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "edit-entry" },
  body: catalogEdit,
});
await expectSdkCall("resources.items.browse", () =>
  client.resources.items.browse({includeTrashed:true}), {path:"/api/resources/browser?includeTrashed=true"});
const projectRef = {kind: "file", target:"ri.file.1", displayName:"Source"};
await expectSdkCall("resources.projects.addReference", () =>
  client.resources.projects.addReference("project 1", projectRef, {idempotencyKey:"add-reference"}), {
  path: "/api/projects/project%201/references",
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "add-reference" },
  body: projectRef,
});
await expectSdkCall("resources.items.getReference", () =>
  client.resources.items.getReference("ref 1"), {path:"/api/resources/ref%201/reference"});
await expectSdkCall(
  "resources.folders.list",
  () => client.resources.folders.list("project_1", { includeTrashed: true }),
  {
    path: "/api/projects/project_1/folders?includeTrashed=true",
  },
);
await expectSdkCall(
  "resources.folders.create",
  () =>
    client.resources.folders.create(
      "project_1",
      { displayName: "Raw", parentFolderId: null, metadata: { zone: "landing" } },
      { idempotencyKey: "folder-create-key" },
    ),
  {
    path: "/api/projects/project_1/folders",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "folder-create-key" },
    body: { displayName: "Raw", parentFolderId: null, metadata: { zone: "landing" } },
  },
);
await expectSdkCall(
  "resources.folders.move",
  () =>
    client.resources.folders.move(
      "project_1",
      "folder_1",
      { parentFolderId: "folder_parent" },
      { idempotencyKey: "folder-move-key" },
    ),
  {
    path: "/api/projects/project_1/folders/folder_1/move",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "folder-move-key" },
    body: { parentFolderId: "folder_parent" },
  },
);
await expectSdkCall(
  "resources.folders.trash",
  () => client.resources.folders.trash("project_1", "folder_1", { idempotencyKey: "folder-trash-key" }),
  {
    path: "/api/projects/project_1/folders/folder_1/trash",
    method: "POST",
    headers: { "Idempotency-Key": "folder-trash-key" },
  },
);
await expectSdkCall(
  "resources.folders.restore",
  () => client.resources.folders.restore("project_1", "folder_1", { idempotencyKey: "folder-restore-key" }),
  {
    path: "/api/projects/project_1/folders/folder_1/restore",
    method: "POST",
    headers: { "Idempotency-Key": "folder-restore-key" },
  },
);
const quicksearchPayload = { query: "order", mode: "full", onlyFavorites: true, projectId: "p1", limit: 50 };
await expectSdkCall("resources.items.quicksearch", () => client.resources.items.quicksearch(quicksearchPayload), {
  path: "/api/resources/quicksearch",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: quicksearchPayload,
});
const objectQuery = {query: "C-101", mode: "full", objectTypes: ["Customer"], limit: 120};
await expectSdkCall("resources.items.quicksearch", () => client.resources.items.quicksearch(objectQuery), {
  path: "/api/resources/quicksearch",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: objectQuery,
});
await expectSdkCall(
  "resources.items.search",
  () => client.resources.items.search({ projectId: "project_1", folderId: "folder_1", includeTrashed: true }),
  {
    path: "/api/resources?projectId=project_1&folderId=folder_1&includeTrashed=true",
  },
);
await expectSdkCall(
  "resources.items.get",
  () => client.resources.items.get("ri.foundry-lite.dataset.abc"),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc",
  },
);
await expectSdkCall(
  "resources.items.register",
  () =>
    client.resources.items.register(
      {
        resourceType: "dataset",
        displayName: "orders",
        projectId: "project_1",
        folderId: "folder_1",
        sourceSurface: "dataset",
        sourceRef: "raw.orders",
        operationsPath: "/operations/datasets/raw.orders",
        metadata: { owner: "data" },
      },
      { idempotencyKey: "resource-register-key" },
    ),
  {
    path: "/api/resources/register",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "resource-register-key" },
    body: {
      resourceType: "dataset",
      displayName: "orders",
      projectId: "project_1",
      folderId: "folder_1",
      sourceSurface: "dataset",
      sourceRef: "raw.orders",
      operationsPath: "/operations/datasets/raw.orders",
      metadata: { owner: "data" },
    },
  },
);
await expectSdkCall(
  "resources.items.move",
  () =>
    client.resources.items.move(
      "ri.foundry-lite.dataset.abc",
      { projectId: "project_2", folderId: null },
      { idempotencyKey: "resource-move-key" },
    ),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc/move",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "resource-move-key" },
    body: { projectId: "project_2", folderId: null },
  },
);
await expectSdkCall(
  "resources.items.trash",
  () => client.resources.items.trash("ri.foundry-lite.dataset.abc", { idempotencyKey: "resource-trash-key" }),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc/trash",
    method: "POST",
    headers: { "Idempotency-Key": "resource-trash-key" },
  },
);
await expectSdkCall(
  "resources.items.restore",
  () => client.resources.items.restore("ri.foundry-lite.dataset.abc", { idempotencyKey: "resource-restore-key" }),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc/restore",
    method: "POST",
    headers: { "Idempotency-Key": "resource-restore-key" },
  },
);
await expectSdkCall(
  "resources.favorites.set",
  () => client.resources.favorites.set("ri.foundry-lite.dataset.abc", { idempotencyKey: "favorite-set-key" }),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc/favorite",
    method: "PUT",
    headers: { "Idempotency-Key": "favorite-set-key" },
  },
);
await expectSdkCall(
  "resources.favorites.delete",
  () => client.resources.favorites.delete("ri.foundry-lite.dataset.abc", { idempotencyKey: "favorite-delete-key" }),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc/favorite",
    method: "DELETE",
    headers: { "Idempotency-Key": "favorite-delete-key" },
  },
);
await expectSdkCall(
  "resources.trash.list",
  () => client.resources.trash.list({ projectId: "project_1" }),
  {
    path: "/api/resources?projectId=project_1&includeTrashed=true",
  },
);
await expectSdkCall(
  "resources.trash.restore",
  () => client.resources.trash.restore("ri.foundry-lite.dataset.abc", { idempotencyKey: "trash-restore-key" }),
  {
    path: "/api/resources/ri.foundry-lite.dataset.abc/restore",
    method: "POST",
    headers: { "Idempotency-Key": "trash-restore-key" },
  },
);
await expectSdkCall(
  "resources.admin.reconcile",
  () =>
    client.resources.admin.reconcile(
      { projectId: "project_1" },
      { idempotencyKey: "resources-reconcile-key" },
    ),
  {
    path: "/api/resources/reconcile",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "resources-reconcile-key" },
    body: { projectId: "project_1" },
  },
);
assertMissingIdempotencyFailFast(
  "resources.projects.create",
  () => client.resources.projects.create({ displayName: "Operations" }),
  "resources.projects.create",
);
assertMissingIdempotencyFailFast(
  "resources.projects.upsertGrant",
  () => client.resources.projects.upsertGrant("project_1", "role", "viewer", { role: "viewer" }),
  "resources.projects.upsertGrant",
);
assertMissingIdempotencyFailFast(
  "resources.projects.revokeGrant",
  () => client.resources.projects.revokeGrant("project_1","user","reader"),
  "resources.projects.revokeGrant",
);
assertMissingIdempotencyFailFast(
  "resources.projects.addReference",
  () => client.resources.projects.addReference("project_1",projectRef),
  "resources.projects.addReference",
);
assertMissingIdempotencyFailFast(
  "resources.projects.editEntry",
  () => client.resources.projects.editEntry("project_1","ri.1",catalogEdit),
  "resources.projects.editEntry",
);
assertMissingIdempotencyFailFast(
  "resources.folders.create",
  () => client.resources.folders.create("project_1", { displayName: "Raw" }),
  "resources.folders.create",
);
assertMissingIdempotencyFailFast(
  "resources.folders.move",
  () => client.resources.folders.move("project_1", "folder_1", { parentFolderId: null }),
  "resources.folders.move",
);
assertMissingIdempotencyFailFast(
  "resources.folders.trash",
  () => client.resources.folders.trash("project_1", "folder_1"),
  "resources.folders.trash",
);
assertMissingIdempotencyFailFast(
  "resources.folders.restore",
  () => client.resources.folders.restore("project_1", "folder_1"),
  "resources.folders.restore",
);
assertMissingIdempotencyFailFast(
  "resources.items.register",
  () =>
    client.resources.items.register({
      resourceType: "dataset",
      displayName: "orders",
      sourceSurface: "dataset",
      sourceRef: "raw.orders",
    }),
  "resources.items.register",
);
assertMissingIdempotencyFailFast(
  "resources.items.move",
  () => client.resources.items.move("ri.foundry-lite.dataset.abc", { projectId: "project_2" }),
  "resources.items.move",
);
assertMissingIdempotencyFailFast(
  "resources.items.trash",
  () => client.resources.items.trash("ri.foundry-lite.dataset.abc"),
  "resources.items.trash",
);
assertMissingIdempotencyFailFast(
  "resources.items.restore",
  () => client.resources.items.restore("ri.foundry-lite.dataset.abc"),
  "resources.items.restore",
);
assertMissingIdempotencyFailFast(
  "resources.favorites.set",
  () => client.resources.favorites.set("ri.foundry-lite.dataset.abc"),
  "resources.favorites.set",
);
assertMissingIdempotencyFailFast(
  "resources.favorites.delete",
  () => client.resources.favorites.delete("ri.foundry-lite.dataset.abc"),
  "resources.favorites.delete",
);
assertMissingIdempotencyFailFast(
  "resources.trash.restore",
  () => client.resources.trash.restore("ri.foundry-lite.dataset.abc"),
  "resources.trash.restore",
);
assertMissingIdempotencyFailFast(
  "resources.admin.reconcile",
  () => client.resources.admin.reconcile({ projectId: "project_1" }),
  "resources.admin.reconcile",
);
await expectSdkCall(
  "auth.browser.configuration",
  () => client.auth.browser.configuration(),
  { path: "/api/auth/browser/config", method: "GET" },
);

await expectSdkCall(
  "auth.browser.session",
  () => client.auth.browser.session(),
  { path: "/api/auth/browser/session", method: "GET" },
);

await expectSdkCall(
  "auth.osdkOAuth.authorize",
  () =>
    client.auth.osdkOAuth.authorize({
      clientId: "orders-web",
      redirectUri: "https://orders.example.test/callback",
      codeChallenge: "challenge",
      scopes: ["osdk:object:Order:read", "osdk:object:Order:subscribe"],
      state: "abc",
      resource: "https://foundry.example/mcp/ontology/orders-app",
    }),
  {
    path:
      "/api/auth/osdk/oauth/authorize?clientId=orders-web&redirectUri=https%3A%2F%2Forders.example.test%2Fcallback" +
      "&codeChallenge=challenge&codeChallengeMethod=S256" +
      "&scope=osdk%3Aobject%3AOrder%3Aread+osdk%3Aobject%3AOrder%3Asubscribe&state=abc" +
      "&resource=https%3A%2F%2Ffoundry.example%2Fmcp%2Fontology%2Forders-app",
  },
);
await expectSdkCall(
  "auth.osdkOAuth.token",
  () =>
    client.auth.osdkOAuth.token({
      clientId: "orders-web",
      code: "code-1",
      redirectUri: "https://orders.example.test/callback",
      codeVerifier: "verifier",
    }),
  {
    path: "/api/auth/osdk/oauth/token",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      clientId: "orders-web",
      code: "code-1",
      redirectUri: "https://orders.example.test/callback",
      codeVerifier: "verifier",
    },
  },
);
await expectSdkCall(
  "auth.osdkOAuth.token",
  () =>
    client.auth.osdkOAuth.token({
      grantType: "client_credentials",
      clientId: "orders-service",
      clientSecret: "service-secret",
      tenantId: "tenant-service",
      resource: "https://foundry.example/mcp/ontology/orders-app",
      scope: "osdk:object:Order:read",
    }),
  {
    path: "/api/auth/osdk/oauth/token",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      grantType: "client_credentials",
      clientId: "orders-service",
      clientSecret: "service-secret",
      tenantId: "tenant-service",
      resource: "https://foundry.example/mcp/ontology/orders-app",
      scope: "osdk:object:Order:read",
    },
  },
);
await expectSdkCall(
  "auth.osdkOAuth.token",
  () =>
    client.auth.osdkOAuth.token({
      grantType: "refresh_token",
      clientId: "orders-web",
      refreshToken: "refresh-standard-1",
      resource: "https://foundry.example/mcp/ontology/orders-app",
    }),
  {
    path: "/api/auth/osdk/oauth/token",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      grantType: "refresh_token",
      clientId: "orders-web",
      refreshToken: "refresh-standard-1",
      resource: "https://foundry.example/mcp/ontology/orders-app",
    },
  },
);
await expectSdkCall(
  "auth.osdkOAuth.refresh",
  () => client.auth.osdkOAuth.refresh({ refreshToken: "refresh-1" }),
  {
    path: "/api/auth/osdk/oauth/refresh",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { refreshToken: "refresh-1" },
  },
);
await expectSdkCall(
  "auth.osdkOAuth.revoke",
  () => client.auth.osdkOAuth.revoke({ refreshToken: "refresh-2" }),
  {
    path: "/api/auth/osdk/oauth/revoke",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { refreshToken: "refresh-2" },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.create",
  () =>
    client.developerConsole.osdkApplications.create(
      {
        appId: "app/orders",
        displayName: "Orders App",
        description: "Order workflow OSDK app",
        clientId: "orders-web-client",
        resources: [
          {
            resourceType: "object",
            resourceApiName: "Order",
            scopes: ["osdk:object:Order:read", "osdk:object:Order:subscribe"],
          },
        ],
      },
      { idempotencyKey: "osdk-app-create-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-app-create-key" },
    body: {
      appId: "app/orders",
      displayName: "Orders App",
      description: "Order workflow OSDK app",
      clientId: "orders-web-client",
      resources: [
        {
          resourceType: "object",
          resourceApiName: "Order",
          scopes: ["osdk:object:Order:read", "osdk:object:Order:subscribe"],
        },
      ],
    },
  },
);
await expectSdkCall("developerConsole.osdkApplications.list", () => client.developerConsole.osdkApplications.list(), {
  path: "/api/developer-console/osdk-applications",
});
await expectSdkCall(
  "developerConsole.osdkApplications.get",
  () => client.developerConsole.osdkApplications.get("app/orders"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders",
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.updateResources",
  () =>
    client.developerConsole.osdkApplications.updateResources(
      "app/orders",
      {
        resources: [
          { resourceType: "object", resourceApiName: "Order", scopes: ["osdk:object:Order:read"] },
          { resourceType: "action", resourceApiName: "ApproveOrder", scopes: ["osdk:action:ApproveOrder:execute"] },
        ],
      },
      { idempotencyKey: "osdk-app-resources-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/resources",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-app-resources-key" },
    body: {
      resources: [
        { resourceType: "object", resourceApiName: "Order", scopes: ["osdk:object:Order:read"] },
        { resourceType: "action", resourceApiName: "ApproveOrder", scopes: ["osdk:action:ApproveOrder:execute"] },
      ],
    },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.createClient",
  () =>
    client.developerConsole.osdkApplications.createClient(
      "app/orders",
      {
        clientId: "orders-web",
        redirectUris: ["https://orders.example.test/callback"],
        allowedScopes: ["osdk:object:Order:read"],
        accessTokenTtlSeconds: 600,
        refreshTokenTtlSeconds: 3600,
      },
      { idempotencyKey: "osdk-client-create-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-client-create-key" },
    body: {
      clientId: "orders-web",
      redirectUris: ["https://orders.example.test/callback"],
      allowedScopes: ["osdk:object:Order:read"],
      accessTokenTtlSeconds: 600,
      refreshTokenTtlSeconds: 3600,
    },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.listClients",
  () => client.developerConsole.osdkApplications.listClients("app/orders"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients",
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.updateClient",
  () =>
    client.developerConsole.osdkApplications.updateClient(
      "app/orders",
      "client-row/1",
      {
        clientId: "orders-web",
        redirectUris: ["https://orders.example.test/new-callback"],
        allowedScopes: ["osdk:object:Order:read"],
        status: "active",
      },
      { idempotencyKey: "osdk-client-update-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients/client-row%2F1",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-client-update-key" },
    body: {
      clientId: "orders-web",
      redirectUris: ["https://orders.example.test/new-callback"],
      allowedScopes: ["osdk:object:Order:read"],
      status: "active",
    },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.deactivateClient",
  () =>
    client.developerConsole.osdkApplications.deactivateClient("app/orders", "client-row/1", {
      idempotencyKey: "osdk-client-deactivate-key",
    }),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients/client-row%2F1/deactivate",
    method: "POST",
    headers: { "Idempotency-Key": "osdk-client-deactivate-key" },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.rotateClientSecret",
  () =>
    client.developerConsole.osdkApplications.rotateClientSecret(
      "app/orders",
      "client-row/1",
      { reason: "scheduled rotation" },
      { idempotencyKey: "osdk-client-secret-rotate-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients/client-row%2F1/secrets/rotate",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-client-secret-rotate-key" },
    body: { reason: "scheduled rotation" },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.revokeClientSecret",
  () =>
    client.developerConsole.osdkApplications.revokeClientSecret("app/orders", "client-row/1", {
      idempotencyKey: "osdk-client-secret-revoke-key",
    }),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients/client-row%2F1/secrets/revoke",
    method: "POST",
    headers: { "Idempotency-Key": "osdk-client-secret-revoke-key" },
  },
);
await expectSdkCall(
  "developerConsole.osdkApplications.listClientSecretVersions",
  () => client.developerConsole.osdkApplications.listClientSecretVersions("app/orders", "client-row/1"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/clients/client-row%2F1/secrets",
  },
);
await expectSdkCall(
  "developerConsole.mcpServers.configure",
  () =>
    client.developerConsole.mcpServers.configure(
      "app/orders",
      {
        status: "enabled",
        descriptionMarkdown: "Order operations for external agents.",
        allowedOrigins: ["https://chat.example.test"],
      },
      { idempotencyKey: "mcp-server-configure-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/mcp-server",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "mcp-server-configure-key" },
    body: {
      status: "enabled",
      descriptionMarkdown: "Order operations for external agents.",
      allowedOrigins: ["https://chat.example.test"],
    },
  },
);
await expectSdkCall(
  "developerConsole.mcpServers.get",
  () => client.developerConsole.mcpServers.get("app/orders"),
  { path: "/api/developer-console/osdk-applications/app%2Forders/mcp-server" },
);
await expectSdkCall(
  "developerConsole.mcpServers.list",
  () => client.developerConsole.mcpServers.list(),
  { path: "/api/developer-console/mcp-servers" },
);
await expectSdkCall(
  "developerConsole.sdkVersions.create",
  () =>
    client.developerConsole.sdkVersions.create(
      "app/orders",
      {
        language: "typescript",
        packageName: "@acme/orders-osdk",
        semver: "0.2.0",
        requestedBump: "minor",
      },
      { idempotencyKey: "osdk-sdk-version-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-versions",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-sdk-version-key" },
    body: {
      language: "typescript",
      packageName: "@acme/orders-osdk",
      semver: "0.2.0",
      requestedBump: "minor",
    },
  },
);
await expectSdkCall("developerConsole.sdkVersions.list", () => client.developerConsole.sdkVersions.list("app/orders"), {
  path: "/api/developer-console/osdk-applications/app%2Forders/sdk-versions",
});
await expectSdkCall(
  "developerConsole.sdkVersions.get",
  () => client.developerConsole.sdkVersions.get("app/orders", "sdk-version/1"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-versions/sdk-version%2F1",
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.artifact",
  () => client.developerConsole.sdkVersions.artifact("app/orders", "sdk-version/1", "typescript"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-versions/sdk-version%2F1/artifacts/typescript",
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.promote",
  () =>
    client.developerConsole.sdkVersions.promote("app/orders", "sdk-version/1", "stable", {
      idempotencyKey: "osdk-sdk-promote-key",
    }),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-versions/sdk-version%2F1/channels/stable",
    method: "POST",
    headers: { "Idempotency-Key": "osdk-sdk-promote-key" },
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.channels",
  () => client.developerConsole.sdkVersions.channels("app/orders", { language: "typescript" }),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-release-channels?language=typescript",
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.createCompatibilityWindow",
  () =>
    client.developerConsole.sdkVersions.createCompatibilityWindow(
      "app/orders",
      {
        fromVersionId: "sdk-version/1",
        toVersionId: "sdk-version/2",
        supportedUntil: "2099-01-01T00:00:00+00:00",
      },
      { idempotencyKey: "osdk-sdk-window-key" },
    ),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-compatibility-windows",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-sdk-window-key" },
    body: {
      fromVersionId: "sdk-version/1",
      toVersionId: "sdk-version/2",
      supportedUntil: "2099-01-01T00:00:00+00:00",
    },
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.compatibilityWindows",
  () => client.developerConsole.sdkVersions.compatibilityWindows("app/orders"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-compatibility-windows",
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.installMetadata",
  () => client.developerConsole.sdkVersions.installMetadata("app/orders"),
  {
    path: "/api/developer-console/osdk-applications/app%2Forders/sdk-install-metadata",
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.downloadToken",
  () =>
    client.developerConsole.sdkVersions.downloadToken(
      "app/orders",
      "sdk-version/1",
      "typescript",
      { ttlSeconds: 60 },
      { idempotencyKey: "osdk-sdk-download-key" },
    ),
  {
    path:
      "/api/developer-console/osdk-applications/app%2Forders/sdk-versions/" +
      "sdk-version%2F1/artifacts/typescript/download-token",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-sdk-download-key" },
    body: { ttlSeconds: 60 },
  },
);
await expectSdkCall(
  "developerConsole.sdkVersions.artifactByDownloadToken",
  () => client.developerConsole.sdkVersions.artifactByDownloadToken("download/token"),
  {
    path: "/api/developer-console/osdk-release-artifacts/download/download%2Ftoken",
  },
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.create",
  () =>
    client.developerConsole.osdkApplications.create({
      appId: "app/orders",
      displayName: "Orders App",
      resources: [],
    }),
  "developerConsole.osdkApplications.create",
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.updateResources",
  () =>
    client.developerConsole.osdkApplications.updateResources("app/orders", {
      resources: [{ resourceType: "object", resourceApiName: "Order", scopes: ["osdk:object:Order:read"] }],
    }),
  "developerConsole.osdkApplications.updateResources",
);
assertMissingIdempotencyFailFast(
  "developerConsole.sdkVersions.create",
  () => client.developerConsole.sdkVersions.create("app/orders", { language: "python", requestedBump: "minor" }),
  "developerConsole.sdkVersions.create",
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.createClient",
  () =>
    client.developerConsole.osdkApplications.createClient("app/orders", {
      clientId: "orders-web",
      redirectUris: ["https://orders.example.test/callback"],
      allowedScopes: ["osdk:object:Order:read"],
    }),
  "developerConsole.osdkApplications.createClient",
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.updateClient",
  () =>
    client.developerConsole.osdkApplications.updateClient("app/orders", "client-row/1", {
      clientId: "orders-web",
      redirectUris: ["https://orders.example.test/callback"],
      allowedScopes: ["osdk:object:Order:read"],
    }),
  "developerConsole.osdkApplications.updateClient",
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.deactivateClient",
  () => client.developerConsole.osdkApplications.deactivateClient("app/orders", "client-row/1"),
  "developerConsole.osdkApplications.deactivateClient",
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.rotateClientSecret",
  () =>
    client.developerConsole.osdkApplications.rotateClientSecret(
      "app/orders",
      "client-row/1",
      { reason: "scheduled rotation" },
    ),
  "developerConsole.osdkApplications.rotateClientSecret",
);
assertMissingIdempotencyFailFast(
  "developerConsole.osdkApplications.revokeClientSecret",
  () => client.developerConsole.osdkApplications.revokeClientSecret("app/orders", "client-row/1"),
  "developerConsole.osdkApplications.revokeClientSecret",
);
assertMissingIdempotencyFailFast(
  "developerConsole.mcpServers.configure",
  () =>
    client.developerConsole.mcpServers.configure("app/orders", {
      status: "enabled",
      descriptionMarkdown: "Order operations for external agents.",
    }),
  "developerConsole.mcpServers.configure",
);
assertMissingIdempotencyFailFast(
  "developerConsole.sdkVersions.promote",
  () => client.developerConsole.sdkVersions.promote("app/orders", "sdk-version/1", "stable"),
  "developerConsole.sdkVersions.promote",
);
assertMissingIdempotencyFailFast(
  "developerConsole.sdkVersions.createCompatibilityWindow",
  () =>
    client.developerConsole.sdkVersions.createCompatibilityWindow("app/orders", {
      fromVersionId: "sdk-version/1",
      toVersionId: "sdk-version/2",
    }),
  "developerConsole.sdkVersions.createCompatibilityWindow",
);
assertMissingIdempotencyFailFast(
  "developerConsole.sdkVersions.downloadToken",
  () => client.developerConsole.sdkVersions.downloadToken("app/orders", "sdk-version/1", "typescript"),
  "developerConsole.sdkVersions.downloadToken",
);
await expectSdkCall(
  "operations.workflows.start-connector-sync",
  () =>
    client.operations.workflows.startConnectorSync(
      {
        datasetRef: "raw.orders",
        connectorName: "postgres",
        resourceName: "orders",
        syncName: "daily",
      },
      { idempotencyKey: "workflow-key" },
    ),
  {
    path: "/api/operations/workflows/connector-sync/start",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "workflow-key" },
    body: {
      datasetRef: "raw.orders",
      connectorName: "postgres",
      resourceName: "orders",
      syncName: "daily",
    },
  },
);
assertMissingIdempotencyFailFast(
  "operations.workflows.start-connector-sync",
  () =>
    client.operations.workflows.startConnectorSync({
      datasetRef: "raw.orders",
      connectorName: "postgres",
      resourceName: "orders",
    }),
  "operations.workflows.startConnectorSync",
);
await expectSdkCall("operations.workflows.get", () => client.operations.workflows.get("workflow/1"), {
  path: "/api/operations/workflows/workflow%2F1",
});
await expectSdkCall(
  "operations.workflows.cancel",
  () => client.operations.workflows.cancel("workflow/1", { reason: "operator requested stop" }),
  {
    path: "/api/operations/workflows/workflow%2F1/cancel",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { reason: "operator requested stop" },
  },
);
await expectSdkCall(
  "operations.reconciliation.list",
  () => client.operations.reconciliation.list({ status: "outcome_unknown", limit: 25 }),
  {
    path: "/api/operations/reconciliation/writebacks?status=outcome_unknown&limit=25",
  },
);
await expectSdkCall(
  "operations.reconciliation.list",
  () => client.operations.reconciliation.list({ status: "retryable", limit: 10 }),
  {
    path: "/api/operations/reconciliation/writebacks?status=retryable&limit=10",
  },
);
await expectSdkCall(
  "operations.reconciliation.resolve",
  () =>
    client.operations.reconciliation.resolve("writeback/1", {
      remoteStatus: "succeeded",
      remoteResourceId: "remote-1",
    }),
  {
    path: "/api/operations/reconciliation/writeback%2F1/resolve",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { remoteStatus: "succeeded", remoteResourceId: "remote-1" },
  },
);
await expectSdkCall(
  "operations.reconciliation.resolve-external-uri",
  () =>
    client.operations.reconciliation.resolve("writeback/2", {
      externalWritebackUri: "s3://erp-writebacks/order/O-1001",
    }),
  {
    path: "/api/operations/reconciliation/writeback%2F2/resolve",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: { externalWritebackUri: "s3://erp-writebacks/order/O-1001" },
  },
);
await expectSdkCall(
  "operations.reconciliation.approveRecovery",
  () =>
    client.operations.reconciliation.approveRecovery("writeback/3", {
      approvalId: "approval-1",
      reason: "operator reviewed sensitive writeback",
      externalWritebackUri: "s3://erp-writebacks/order/O-1001",
    }),
  {
    path: "/api/operations/reconciliation/writeback%2F3/approve-recovery",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      approvalId: "approval-1",
      reason: "operator reviewed sensitive writeback",
      externalWritebackUri: "s3://erp-writebacks/order/O-1001",
    },
  },
);
await expectSdkCall(
  "operations.iceberg-maintenance.plan-get",
  () =>
    client.operations.icebergMaintenance.planReadOnly("raw.orders", {
      branch: "main",
      smallFileThresholdBytes: 128,
      fileCountThreshold: 5,
      readAmplificationThreshold: 2.5,
      retentionMinSnapshots: 3,
    }),
  {
    path:
      "/api/operations/maintenance/iceberg?datasetRef=raw.orders&branch=main&smallFileThresholdBytes=128" +
      "&fileCountThreshold=5&readAmplificationThreshold=2.5&retentionMinSnapshots=3",
  },
);
await expectSdkCall(
  "operations.iceberg-maintenance.plan-post",
  () =>
    client.operations.icebergMaintenance.plan("raw/orders", {
      branch: "dev",
      smallFileThresholdBytes: 256,
      fileCountThreshold: 6,
      readAmplificationThreshold: 3.5,
      retentionMinSnapshots: 4,
    }),
  {
    path:
      "/api/operations/maintenance/iceberg/raw%2Forders/plan?branch=dev&smallFileThresholdBytes=256" +
      "&fileCountThreshold=6&readAmplificationThreshold=3.5&retentionMinSnapshots=4",
    method: "POST",
  },
);
await expectSdkCall(
  "operations.iceberg-maintenance.run",
  () =>
    client.operations.icebergMaintenance.run("raw/orders", {
      branch: "dev",
      smallFileThresholdBytes: 512,
      fileCountThreshold: 7,
      readAmplificationThreshold: 4.5,
      retentionMinSnapshots: 5,
    }),
  {
    path:
      "/api/operations/maintenance/iceberg/raw%2Forders/run?branch=dev&smallFileThresholdBytes=512" +
      "&fileCountThreshold=7&readAmplificationThreshold=4.5&retentionMinSnapshots=5",
    method: "POST",
  },
);
await expectSdkCall("operations.dead-letter-records.list", () => client.operations.deadLetterRecords.list({ status: "QUARANTINED" }), {
  path: "/api/operations/dead-letter-records?status=QUARANTINED",
});
await expectSdkCall("operations.dead-letter-records.bulk-retry", () => client.operations.deadLetterRecords.bulkRetry(["dlq/1"], { idempotencyKey: "bulk-key" }), {
  path: "/api/operations/dead-letter-records/bulk-retry",
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "bulk-key" },
  body: { ids: ["dlq/1"] },
});
assertMissingIdempotencyFailFast(
  "operations.dead-letter-records.bulk-retry",
  () => client.operations.deadLetterRecords.bulkRetry(["dlq/1"]),
  "operations.deadLetterRecords.bulkRetry",
);
await expectSdkCall("operations.dead-letter-records.get", () => client.operations.deadLetterRecords.get("dlq/1"), {
  path: "/api/operations/dead-letter-records/dlq%2F1",
});
await expectSdkCall("operations.dead-letter-records.retry", () => client.operations.deadLetterRecords.retry("dlq/1", { idempotencyKey: "retry-key" }), {
  path: "/api/operations/dead-letter-records/dlq%2F1/retry",
  method: "POST",
  headers: { "Idempotency-Key": "retry-key" },
});
assertMissingIdempotencyFailFast(
  "operations.dead-letter-records.retry",
  () => client.operations.deadLetterRecords.retry("dlq/1"),
  "operations.deadLetterRecords.retry",
);
await expectSdkCall(
  "operations.dead-letter-records.retry-transform",
  () => client.operations.deadLetterRecords.retryTransform("dlq/1", { idempotencyKey: "retry-transform-key" }),
  {
    path: "/api/operations/dead-letter-records/dlq%2F1/retry-transform",
    method: "POST",
    headers: { "Idempotency-Key": "retry-transform-key" },
  },
);
assertMissingIdempotencyFailFast(
  "operations.dead-letter-records.retry-transform",
  () => client.operations.deadLetterRecords.retryTransform("dlq/1"),
  "operations.deadLetterRecords.retryTransform",
);
await expectSdkCall("operations.dead-letter-records.discard", () => client.operations.deadLetterRecords.discard("dlq/1"), {
  path: "/api/operations/dead-letter-records/dlq%2F1/discard",
  method: "POST",
});
await expectSdkCall("operations.dead-letter-events.retry", () => client.operations.deadLetterEvents.retry("event/1"), {
  path: "/api/operations/dead-letter-events/event%2F1/retry",
  method: "POST",
});
await expectSdkCall("operations.index.replay-object-type", () => client.operations.index.replayObjectType("Order Item"), {
  path: "/api/operations/index/Order%20Item/replay",
  method: "POST",
});
await expectSdkCall("operations.index.replay-failed-run", () => client.operations.index.replayFailedRun("run/1"), {
  path: "/api/operations/runs/index/run%2F1/replay",
  method: "POST",
});
await expectSdkCall(
  "operations.index.replay-ontology-reindex",
  () => client.operations.index.replayOntologyReindex("Order Item", { reindexKey: "object_reindex:Order:abc123" }),
  {
    path: "/api/operations/index/Order%20Item/ontology-reindex",
    method: "POST",
    body: { reindexKey: "object_reindex:Order:abc123" },
  },
);
await expectSdkCall("operations.transforms.retry", () => client.operations.transforms.retry("transform/1"), {
  path: "/api/operations/runs/transform/transform%2F1/retry",
  method: "POST",
});
await expectSdkCall("materializations.run", () => client.materializations.run("Daily Orders"), {
  path: "/api/materializations/Daily%20Orders/run",
  method: "POST",
});
await expectSdkCall("materializations.list", () => client.materializations.list(), {
  path: "/api/materializations",
});
await expectSdkCall("actions.list", () => client.actions.list({ cursor: "next/action", limit: 25 }), {
  path: "/api/actions?cursor=next%2Faction&limit=25",
});
await expectSdkCall("actions.get", () => client.actions.get("Expedite Order"), {
  path: "/api/actions/Expedite%20Order",
});
await expectSdkCall("actions.schema", () => client.actions.schema("Expedite Order"), {
  path: "/api/actions/Expedite%20Order/schema",
});
const genericActionPlan = {
  target: { objectType: "Order", objectId: "order/1" },
  expectedObjectVersion: 7,
  params: { reason: "approved" },
};
await expectSdkCall("actions.plan", () => client.actions.plan("Expedite Order", genericActionPlan), {
  path: "/api/actions/Expedite%20Order/plan",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: genericActionPlan,
});
await expectSdkCall("actions.dryRun", () => client.actions.dryRun("Expedite Order", genericActionPlan), {
  path: "/api/actions/Expedite%20Order/dry-run",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: genericActionPlan,
});
const batchSelection = {
  objectType: "Order",
  targets: [{ objectId: "order/1", expectedObjectVersion: 7 }, { objectId: "order/2", expectedObjectVersion: 4 }],
  params: { note: "checked" },
};
const reviewedBatch = { ...batchSelection, expectedPlanHash: "a".repeat(64) };
await expectSdkCall("actions.previewBatch", () => client.actions.previewBatch("Flag Orders", batchSelection), {
  path: "/api/actions/Flag%20Orders/preview-batch",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: batchSelection,
});
await expectSdkCall("actions.generated.applyBatch", () => client.actions.applyBatch("Flag Orders", reviewedBatch, { idempotencyKey: "reviewed-batch" }), {
  path: "/api/actions/Flag%20Orders/apply-batch",
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "reviewed-batch" },
  body: reviewedBatch,
});
const tableInputs = {
  objectType: batchSelection.objectType,
  targets: batchSelection.targets.map((target, i) => ({ ...target, params: { note: "row " + i, score: i, enabled: Boolean(i) } })),
  params: {},
};
const reviewedInputs = { ...tableInputs, expectedPlanHash: "b".repeat(64) };
await expectSdkCall("actions.previewBatch", () => client.actions.previewBatch("Flag Orders", tableInputs), {
  path: "/api/actions/Flag%20Orders/preview-batch",
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: tableInputs,
});
await expectSdkCall("actions.generated.applyBatch", () => client.actions.applyBatch("Flag Orders", reviewedInputs, { idempotencyKey: "by-row" }), {
  path: "/api/actions/Flag%20Orders/apply-batch",
  method: "POST",
  headers: { "Content-Type": "application/json", "Idempotency-Key": "by-row" },
  body: reviewedInputs,
});
assertMissingIdempotencyFailFast("actions.generated.applyBatch", () => client.actions.applyBatch("Flag Orders", reviewedBatch), "actions.applyBatch");
assert.throws(() => client.actions.applyBatch("Flag Orders", batchSelection, { idempotencyKey: "missing-plan" }), /expectedPlanHash/);
await expectSdkCall("actions.logs", () => client.actions.logs({ cursor: "cursor/log", limit: 10 }), {
  path: "/api/actions/logs?cursor=cursor%2Flog&limit=10",
});
await expectSdkCall(
  "actions.notificationPolicies.list",
  () => client.actions.notificationPolicies.list({ cursor: "cursor/policy", limit: 20 }),
  { path: "/api/actions/notification-policies?cursor=cursor%2Fpolicy&limit=20" },
);
await expectSdkCall(
  "actions.notificationPolicies.get",
  () => client.actions.notificationPolicies.get("travel/ops"),
  { path: "/api/actions/notification-policies/travel%2Fops" },
);
const notificationPolicy = {
  policyName: "travelOps",
  displayName: "Travel operations",
  deliveryMode: "strict",
  recipients: [{ userId: "operator-1", roles: ["ops_manager"] }],
};
await expectSdkCall(
  "actions.notificationPolicies.create",
  () => client.actions.notificationPolicies.create(notificationPolicy, { idempotencyKey: "policy-create" }),
  {
    path: "/api/actions/notification-policies",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "policy-create" },
    body: notificationPolicy,
  },
);
assertMissingIdempotencyFailFast(
  "actions.notificationPolicies.create",
  () => client.actions.notificationPolicies.create(notificationPolicy),
  "actions.notificationPolicies.create",
);
const notificationPolicyUpdate = {
  displayName: "Travel operations",
  deliveryMode: "best_effort",
  recipients: [{ userId: "operator-1", roles: ["ops_manager"] }],
  status: "active",
  expectedFingerprint: "sha256:policy-v1",
};
await expectSdkCall(
  "actions.notificationPolicies.update",
  () => client.actions.notificationPolicies.update("travelOps", notificationPolicyUpdate, { idempotencyKey: "policy-update" }),
  {
    path: "/api/actions/notification-policies/travelOps",
    method: "PUT",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "policy-update" },
    body: notificationPolicyUpdate,
  },
);
assertMissingIdempotencyFailFast(
  "actions.notificationPolicies.update",
  () => client.actions.notificationPolicies.update("travelOps", notificationPolicyUpdate),
  "actions.notificationPolicies.update",
);
await expectSdkCall(
  "actions.notificationPolicies.disable",
  () => client.actions.notificationPolicies.disable(
    "travelOps",
    { expectedFingerprint: "sha256:policy-v2" },
    { idempotencyKey: "policy-disable" },
  ),
  {
    path: "/api/actions/notification-policies/travelOps",
    method: "DELETE",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "policy-disable" },
    body: { expectedFingerprint: "sha256:policy-v2" },
  },
);
assertMissingIdempotencyFailFast(
  "actions.notificationPolicies.disable",
  () => client.actions.notificationPolicies.disable("travelOps", { expectedFingerprint: "sha256:policy-v2" }),
  "actions.notificationPolicies.disable",
);
await expectSdkCall(
  "actions.effects.list",
  () => client.actions.effects.list({ status: "outcome_unknown", cursor: "cursor/effect", limit: 15 }),
  { path: "/api/actions/effects?status=outcome_unknown&cursor=cursor%2Feffect&limit=15" },
);
await expectSdkCall("actions.effects.get", () => client.actions.effects.get("receipt/1"), {
  path: "/api/actions/effects/receipt%2F1",
});
await expectSdkCall(
  "actions.effects.cancel",
  () => client.actions.effects.cancel("receipt/1", { reason: "obsolete" }, { idempotencyKey: "effect-cancel" }),
  {
    path: "/api/actions/effects/receipt%2F1/cancel",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "effect-cancel" },
    body: { reason: "obsolete" },
  },
);
assertMissingIdempotencyFailFast(
  "actions.effects.cancel",
  () => client.actions.effects.cancel("receipt/1", {}),
  "actions.effects.cancel",
);
await expectSdkCall(
  "actions.effects.retry",
  () => client.actions.effects.retry("receipt/1", { idempotencyKey: "effect-retry" }),
  {
    path: "/api/actions/effects/receipt%2F1/retry",
    method: "POST",
    headers: { "Idempotency-Key": "effect-retry" },
  },
);
assertMissingIdempotencyFailFast(
  "actions.effects.retry",
  () => client.actions.effects.retry("receipt/1"),
  "actions.effects.retry",
);
const effectReconciliation = {
  resolution: "confirmed_delivered",
  evidence: {
    verificationMethod: "provider_query",
    providerReference: "case-1",
    verifiedAt: "2026-08-05T12:00:00Z",
    externalExecutionId: "provider-1",
  },
};
await expectSdkCall(
  "actions.effects.reconcile",
  () => client.actions.effects.reconcile("receipt/1", effectReconciliation, { idempotencyKey: "effect-reconcile" }),
  {
    path: "/api/actions/effects/receipt%2F1/reconcile",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "effect-reconcile" },
    body: effectReconciliation,
  },
);
assertMissingIdempotencyFailFast(
  "actions.effects.reconcile",
  () => client.actions.effects.reconcile("receipt/1", effectReconciliation),
  "actions.effects.reconcile",
);
await expectSdkCall("actions.branches.diff", () => client.actions.branches.diff("branch/action-1"), {
  path: "/api/actions/branches/branch%2Faction-1/diff",
});
await expectSdkCall(
  "actions.branches.object",
  () => client.actions.branches.object("branch/action-1", "Purchase Order", "order/1"),
  { path: "/api/actions/branches/branch%2Faction-1/objects/Purchase%20Order/order%2F1" },
);
await expectSdkCall(
  "actions.branches.link",
  () => client.actions.branches.link("branch/action-1", "Order Customer", "order/1", "customer/1"),
  {
    path: "/api/actions/branches/branch%2Faction-1/links/Order%20Customer/order%2F1/customer%2F1",
  },
);
await expectSdkCall(
  "actions.runs.start",
  () =>
    client.actions.runs.start("Expedite Order", genericActionPlan, {
      idempotencyKey: "idem-action-run",
      waitSeconds: 12,
    }),
  {
    path: "/api/actions/Expedite%20Order/runs?waitSeconds=12",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-action-run" },
    body: genericActionPlan,
  },
);
assertMissingIdempotencyFailFast(
  "actions.runs.start",
  () => client.actions.runs.start("Expedite Order", genericActionPlan),
  "actions.runs.start",
);
const functionBatchRun = {
  objectType: "Order",
  items: [
    {
      objectId: "order/1",
      expectedObjectVersion: 7,
      params: { objectId: "order/1", status: "APPROVED" },
    },
  ],
};
await expectSdkCall(
  "actions.runs.startBatch",
  () =>
    client.actions.runs.startBatch("Approve Orders", functionBatchRun, {
      idempotencyKey: "idem-action-batch-run",
      waitSeconds: 8,
    }),
  {
    path: "/api/actions/Approve%20Orders/batch-runs?waitSeconds=8",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-action-batch-run" },
    body: functionBatchRun,
  },
);
assertMissingIdempotencyFailFast(
  "actions.runs.startBatch",
  () => client.actions.runs.startBatch("Approve Orders", functionBatchRun),
  "actions.runs.startBatch",
);
await expectSdkCall("actions.runs.list", () => client.actions.runs.list({ cursor: "cursor/action", limit: 25 }), {
  path: "/api/actions/runs?cursor=cursor%2Faction&limit=25",
});
await expectSdkCall("actions.runs.get", () => client.actions.runs.get("run/action-1"), {
  path: "/api/actions/runs/run%2Faction-1",
});
responseQueue.push(
  streamResponse([
    'id: 8\nevent: action.run.running\ndata: {"runId":"run/action-1"}\n\n',
  ]),
);
const actionRunEvents = [];
for await (const event of client.actions.runs.events("run/action-1", { lastEventId: 7 })) {
  actionRunEvents.push(event);
}
assert.equal(actionRunEvents[0].id, "8");
assert.equal(actionRunEvents[0].eventType, "action.run.running");
const actionEventCall = calls.at(-1);
assert.equal(
  actionEventCall.url,
  `${BASE_URL}/api/actions/runs/run%2Faction-1/events`,
  "actions.runs.events",
);
assertBaseHeaders(actionEventCall.init.headers, "actions.runs.events");
assert.equal(actionEventCall.init.headers["Last-Event-ID"], "7", "actions.runs.events");
coveredSurfaceIds.add("actions.runs.events");
await expectSdkCall(
  "actions.runs.cancel",
  () =>
    client.actions.runs.cancel(
      "run/action-1",
      { reason: "operator stop" },
      { idempotencyKey: "idem-action-cancel" },
    ),
  {
    path: "/api/actions/runs/run%2Faction-1/cancel",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "idem-action-cancel" },
    body: { reason: "operator stop" },
  },
);
assertMissingIdempotencyFailFast(
  "actions.runs.cancel",
  () => client.actions.runs.cancel("run/action-1", {}),
  "actions.runs.cancel",
);
await expectSdkCall(
  "actions.runs.revertEligibility",
  () => client.actions.runs.revertEligibility("run/action-1"),
  { path: "/api/actions/runs/run%2Faction-1/revert-eligibility" },
);
await expectSdkCall(
  "actions.runs.revert",
  () => client.actions.runs.revert("run/action-1", { idempotencyKey: "idem-action-revert" }),
  {
    path: "/api/actions/runs/run%2Faction-1/revert",
    method: "POST",
    headers: { "Idempotency-Key": "idem-action-revert" },
  },
);
assertMissingIdempotencyFailFast(
  "actions.runs.revert",
  () => client.actions.runs.revert("run/action-1"),
  "actions.runs.revert",
);
await expectSdkCall(
  "actions.generated.validate",
  () =>
    client.actions.ApproveOrder.validate({
      objectId: "order/1",
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    }),
  {
    path: "/api/actions/ApproveOrder/validate",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      target: { objectType: "Order", objectId: "order/1" },
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    },
  },
);
await expectSdkCall(
  "actions.uploadParameter",
  () =>
    client.actions.uploadParameter("ApproveOrder", "attachment", {
      objectType: "Order",
      objectId: "order/1",
      file: new File(["invoice"], "invoice.txt", { type: "text/plain" }),
      fileName: "invoice.txt",
      suppliedMimeType: "text/plain",
      format: "txt",
      idempotencyKey: "action-upload-key",
    }),
  {
    path: "/api/actions/ApproveOrder/parameters/attachment/uploads",
    method: "POST",
    headers: { "Idempotency-Key": "action-upload-key" },
    body: {
      kind: "formData",
      fields: {
        objectType: "Order",
        objectId: "order/1",
        suppliedMimeType: "text/plain",
        format: "txt",
      },
      file: { name: "invoice.txt", type: "text/plain", size: 7 },
    },
  },
);
assertMissingIdempotencyFailFast(
  "actions.uploadParameter",
  () =>
    client.actions.uploadParameter("ApproveOrder", "attachment", {
      objectType: "Order",
      objectId: "order/1",
      file: new File(["invoice"], "invoice.txt", { type: "text/plain" }),
      idempotencyKey: "",
    }),
  "actions.uploadParameter",
);
await expectSdkCall(
  "actions.generated.plan",
  () =>
    client.actions.ApproveOrder.plan({
      objectId: "order/1",
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    }),
  {
    path: "/api/actions/ApproveOrder/plan",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      target: { objectType: "Order", objectId: "order/1" },
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    },
  },
);
await expectSdkCall(
  "actions.generated.dryRun",
  () =>
    client.actions.ApproveOrder.dryRun({
      objectId: "order/1",
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    }),
  {
    path: "/api/actions/ApproveOrder/dry-run",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      target: { objectType: "Order", objectId: "order/1" },
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    },
  },
);
coveredSurfaceIds.delete("actions.generated.plan");
coveredSurfaceIds.delete("actions.generated.dryRun");
await expectSdkCall(
  "actions.generated.apply",
  () =>
    client.actions.ApproveOrder.apply({
      objectId: "order/1",
      expectedObjectVersion: 7,
      params: { reason: "approved" },
      idempotencyKey: "approve-key",
    }),
  {
    path: "/api/actions/ApproveOrder/apply",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "approve-key" },
    body: {
      target: { objectType: "Order", objectId: "order/1" },
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    },
  },
);
await expectSdkCall(
  "actions.runs.start",
  () =>
    osdk(sdk.ApproveOrder).startAction(
      {
        objectId: "order/osdk-async",
        expectedObjectVersion: 9,
        params: { reason: "osdk-async-approved" },
      },
      { idempotencyKey: "osdk-async-key", waitSeconds: 30 },
    ),
  {
    path: "/api/actions/ApproveOrder/runs?waitSeconds=30",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-async-key" },
    body: {
      target: { objectType: "Order", objectId: "order/osdk-async" },
      expectedObjectVersion: 9,
      params: { reason: "osdk-async-approved" },
    },
  },
);
await expectSdkCall(
  "actions.generated.apply",
  () =>
    osdk(sdk.ApproveOrder).applyAction({
      objectId: "order/osdk",
      expectedObjectVersion: 8,
      params: { reason: "osdk-approved" },
      idempotencyKey: "osdk-approve-key",
    }),
  {
    path: "/api/actions/ApproveOrder/apply",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "osdk-approve-key" },
    body: {
      target: { objectType: "Order", objectId: "order/osdk" },
      expectedObjectVersion: 8,
      params: { reason: "osdk-approved" },
    },
  },
);

await expectSdkCall(
  "actions.generated.validate",
  () =>
    client.actions.validate("EscalateSupplier", {
      target: { objectType: "SupplierRisk", objectId: "supplier/1" },
      expectedObjectVersion: 2,
      params: { riskScore: 91 },
    }),
  {
    path: "/api/actions/EscalateSupplier/validate",
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: {
      target: { objectType: "SupplierRisk", objectId: "supplier/1" },
      expectedObjectVersion: 2,
      params: { riskScore: 91 },
    },
  },
);
await expectSdkCall(
  "actions.generated.apply",
  () =>
    client.actions.apply(
      "EscalateSupplier",
      {
        target: { objectType: "SupplierRisk", objectId: "supplier/1" },
        expectedObjectVersion: 2,
        params: { riskScore: 91 },
      },
      { idempotencyKey: "dynamic-action-key" },
    ),
  {
    path: "/api/actions/EscalateSupplier/apply",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "dynamic-action-key" },
    body: {
      target: { objectType: "SupplierRisk", objectId: "supplier/1" },
      expectedObjectVersion: 2,
      params: { riskScore: 91 },
    },
  },
);
const dynamicActionType = {
  kind: "action",
  apiName: "EscalateSupplier",
  targetObjectType: "SupplierRisk",
  targetKind: "object",
};
await expectSdkCall(
  "actions.generated.apply",
  () =>
    osdk(dynamicActionType).applyAction({
      objectId: "supplier/2",
      expectedObjectVersion: 3,
      params: { riskScore: 95 },
      idempotencyKey: "dynamic-osdk-key",
    }),
  {
    path: "/api/actions/EscalateSupplier/apply",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "dynamic-osdk-key" },
    body: {
      target: { objectType: "SupplierRisk", objectId: "supplier/2" },
      expectedObjectVersion: 3,
      params: { riskScore: 95 },
    },
  },
);

assertMissingIdempotencyFailFast(
  "actions.generated.apply",
  () =>
    client.actions.apply("EscalateSupplier", {
      target: { objectType: "SupplierRisk", objectId: "supplier/1" },
      expectedObjectVersion: 2,
      params: { riskScore: 91 },
    }),
  "actions.apply",
);

assertMissingIdempotencyFailFast(
  "actions.generated.apply",
  () =>
    client.actions.ApproveOrder.apply({
      objectId: "order/1",
      expectedObjectVersion: 7,
      params: { reason: "approved" },
    }),
  "ApproveOrder",
);

await expectSdkCall(
  "actions.generated.applyBatch",
  () =>
    client.actions.ApproveOrder.applyBatch(
      {
        targets: [
          { objectId: "order/1", expectedObjectVersion: 7 },
          { objectId: "order/2", expectedObjectVersion: 3 },
        ],
        params: { reason: "batch approved" },
      },
      { idempotencyKey: "approve-batch-key" },
    ),
  {
    path: "/api/actions/ApproveOrder/apply-batch",
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": "approve-batch-key" },
    body: {
      objectType: "Order",
      targets: [
        { objectId: "order/1", expectedObjectVersion: 7 },
        { objectId: "order/2", expectedObjectVersion: 3 },
      ],
      params: { reason: "batch approved" },
    },
  },
);

assertMissingIdempotencyFailFast(
  "actions.generated.applyBatch",
  () =>
    client.actions.ApproveOrder.applyBatch({
      targets: [{ objectId: "order/1", expectedObjectVersion: 7 }],
      params: { reason: "batch approved" },
    }),
  "ApproveOrder.applyBatch",
);

await expectSdkCall("objects.Order.query.generated", () => client.objects.Order.query({ limit: 3 }), {
  path: "/api/objects/Order/query",
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Foundry-Lite-Object": "Order" },
  body: { limit: 3 },
});
coveredSurfaceIds.delete("objects.Order.query.generated");

responseQueue.push(
  errorResponse(
    503,
    {
      detail: {
        code: "TEMPORAL_UNAVAILABLE",
        message: "Temporal service unavailable",
        details: { workflowRunId: "workflow/err" },
        request_id: "durable-error-id",
      },
    },
    { "X-Request-ID": "transport-error-id" },
  ),
);
await assert.rejects(
  () => client.operations.workflows.get("workflow/err"),
  (error) => {
    assert.equal(error.name, "FoundryLiteApiError");
    assert.equal(error.status, 503);
    assert.equal(error.code, "TEMPORAL_UNAVAILABLE");
    assert.equal(error.requestId, "durable-error-id");
    assert.equal(error.retryable, true);
    assert.deepEqual(error.details, { workflowRunId: "workflow/err" });
    return true;
  },
);
assert.deepEqual(telemetry.at(-1), {
  path: "/api/operations/workflows/workflow%2Ferr",
  status: 503,
  ok: false,
  requestId: "durable-error-id",
  errorCode: "TEMPORAL_UNAVAILABLE",
  retryable: true,
});
responseQueue.push(
  errorResponse(
    429,
    {
      detail: {
        code: "RATE_LIMITED",
        message: "Too many OAuth refresh requests",
        details: { retryAfterSeconds: 7 },
        request_id: "rate-limit-error-id",
      },
    },
    { "X-Request-ID": "transport-rate-id" },
  ),
);
await assert.rejects(
  () => client.auth.osdkOAuth.refresh({ refreshToken: "refresh-rate-limited" }),
  (error) => {
    assert.equal(error.name, "FoundryLiteApiError");
    assert.equal(error.status, 429);
    assert.equal(error.code, "RATE_LIMITED");
    assert.equal(error.requestId, "rate-limit-error-id");
    assert.equal(error.retryable, true);
    assert.deepEqual(error.details, { retryAfterSeconds: 7 });
    return true;
  },
);

assert.match(sdk.idempotencyKey("ApproveOrder", "order/1"), /^ApproveOrder-order\/1-\d+-[0-9a-f]+$/);
coveredHelperIds.add("helpers.idempotencyKey");

assert.ok(sdk.createRequestId("screen").startsWith("screen-"));
coveredHelperIds.add("helpers.createRequestId");

assert.deepEqual(sdk.requestContextHeaders({
  tenantId: "tenant-b",
  userId: "user-b",
  roles: ["operator"],
  userAttributes: { department: "finance" },
}), {
  "X-Tenant-ID": "tenant-b",
  "X-User-ID": "user-b",
  "X-Roles": "operator",
  "X-User-Attributes": JSON.stringify({ department: "finance" }),
});
coveredHelperIds.add("helpers.requestContextHeaders");

const normalizedNetworkError = sdk.normalizeFoundryLiteError(new Error("offline"));
assert.equal(normalizedNetworkError.code, "NETWORK_ERROR");
assert.equal(normalizedNetworkError.retryable, true);
coveredHelperIds.add("helpers.normalizeFoundryLiteError");
assert.equal(sdk.isRetryableFoundryLiteError(normalizedNetworkError), true);
coveredHelperIds.add("helpers.isRetryableFoundryLiteError");

assert.equal(sdk.expectedObjectVersion({ objectVersion: 9 }), 9);
coveredHelperIds.add("helpers.expectedObjectVersion");

assert.deepEqual(
  sdk.classifyFoundryLiteError(
    new sdk.FoundryLiteApiError(403, "PERMISSION_DENIED", "not allowed", {}, "permission-id", false),
  ),
  {
    kind: "permission_denied",
    status: 403,
    code: "PERMISSION_DENIED",
    message: "not allowed",
    details: {},
    requestId: "permission-id",
    retryable: false,
  },
);
coveredHelperIds.add("helpers.classifyFoundryLiteError");
assert.equal(
  sdk.classifyFoundryLiteError(
    new sdk.FoundryLiteApiError(
      409,
      "CONFLICT",
      "object version conflict",
      { expectedObjectVersion: 7, actualObjectVersion: 8 },
      "stale-id",
      false,
    ),
  ).kind,
  "stale_object_version",
);
assert.equal(
  sdk.classifyFoundryLiteError(new sdk.FoundryLiteApiError(409, "CONFLICT", "already exists", {}, "conflict-id", false))
    .kind,
  "conflict",
);
const adminCapability = (fields) => ({
  executionSurface: "future",
  canStartFromBrowser: false,
  requiresApproval: true,
  operatorChecklist: ["Show operator evidence before marking the task complete."],
  blockingReason: null,
  ...fields,
});
const adminOverview = {
  generatedAt: "2026-06-28T00:00:00Z",
  summary: { apiAvailable: 1, workerEntrypoints: 1, cliOnly: 1, runbookOnly: 1, future: 1 },
  capabilities: [
    adminCapability({
      id: "bounded-outbox-publish",
      title: "Bounded outbox publish batch",
      status: "api_available",
      summary: "Publish one bounded batch.",
      sdkSurface: "operations.outbox.publishPending",
      apiRoute: "POST /api/operations/outbox/publish",
      command: "pnpm worker:outbox-publisher",
      evidencePath: "artifacts/operations/outbox_publisher_summary.json",
      safetyBoundary: "Bounded batch only.",
      nextSurface: null,
      executionSurface: "browser_sdk",
      canStartFromBrowser: true,
      requiresApproval: false,
      blockingReason: null,
    }),
    adminCapability({
      id: "outbox-publisher-worker",
      title: "Outbox publisher worker",
      status: "worker_entrypoint",
      summary: "Drain pending rows.",
      sdkSurface: null,
      apiRoute: null,
      command: "pnpm worker:outbox-publisher",
      evidencePath: "artifacts/operations/outbox_publisher_summary.json",
      safetyBoundary: "Daemon lifecycle is future.",
      nextSurface: "operations.admin.workers",
      executionSurface: "worker_entrypoint",
      blockingReason: "This worker entrypoint has no browser-safe daemon control yet.",
    }),
    adminCapability({
      id: "schema-migration-runner",
      title: "Schema migration runner",
      status: "cli_only",
      summary: "Run singleton-lock migrations.",
      sdkSurface: null,
      apiRoute: null,
      command: "pnpm db:migrate",
      evidencePath: "artifacts/operations/migration_run.json",
      safetyBoundary: "Privileged CLI-only operation.",
      nextSurface: "operations.admin.migrations",
      executionSurface: "cli",
      blockingReason: "Migration execution is CLI-only.",
    }),
    adminCapability({
      id: "infra-bootstrap",
      title: "Infrastructure bootstrap",
      status: "runbook_only",
      summary: "Bootstrap is runbook-driven.",
      sdkSurface: null,
      apiRoute: null,
      command: "pnpm dev",
      evidencePath: null,
      safetyBoundary: "Creates or connects infrastructure.",
      nextSurface: "operations.admin.bootstrap",
      executionSurface: "runbook",
      blockingReason: "Bootstrap is a runbook step.",
    }),
    adminCapability({
      id: "full-visual-operations-workspace",
      title: "Full visual operations workspace",
      status: "future",
      summary: "Full control room is future.",
      sdkSurface: null,
      apiRoute: null,
      command: null,
      evidencePath: null,
      safetyBoundary: "Needs screen-level authorization.",
      nextSurface: "operations.workspace",
      executionSurface: "future",
      blockingReason: "The full visual workspace is future work.",
    }),
  ],
};
const adminGroups = sdk.groupAdminCapabilities(adminOverview);
assert.equal(adminGroups.apiAvailable.length, 1);
assert.equal(adminGroups.workerEntrypoints.length, 1);
assert.equal(adminGroups.cliOnly[0].id, "schema-migration-runner");
coveredHelperIds.add("helpers.groupAdminCapabilities");
const outboxCapability = sdk.adminCapabilityView(adminOverview.capabilities[0]);
assert.equal(outboxCapability.actionKind, "browser_action");
assert.equal(outboxCapability.canRenderActionButton, true);
assert.equal(outboxCapability.primarySurface, "operations.outbox.publishPending");
assert.equal(outboxCapability.executionSurface, "browser_sdk");
assert.equal(outboxCapability.requiresApproval, false);
assert.equal(outboxCapability.operatorChecklist.length, 1);
assert.equal(outboxCapability.disabledReason, null);
const workerCapability = sdk.adminCapabilityView(adminOverview.capabilities[1]);
assert.equal(workerCapability.actionKind, "worker_entrypoint");
assert.equal(workerCapability.canRenderActionButton, false);
assert.match(workerCapability.disabledReason, /worker entrypoint/);
assert.equal(workerCapability.blockingReason, "This worker entrypoint has no browser-safe daemon control yet.");
assert.equal(
  sdk.adminCapabilityView({
    ...adminOverview.capabilities[0],
    id: "api-without-sdk",
    sdkSurface: null,
  }).actionKind,
  "api_without_sdk",
);
coveredHelperIds.add("helpers.adminCapabilityView");
const adminScreen = sdk.adminReadinessScreen(adminOverview);
assert.equal(adminScreen.canPublishOutbox, true);
assert.equal(adminScreen.browserRunnableCapabilityViews.length, 1);
assert.equal(adminScreen.workerEntrypointCapabilityViews[0].capability.id, "outbox-publisher-worker");
assert.equal(adminScreen.workerEntrypointCapabilityViews[0].actionKind, "worker_entrypoint");
assert.equal(adminScreen.cliOnlyCapabilityViews[0].capability.command, "pnpm db:migrate");
assert.equal(adminScreen.runbookOnlyCapabilityViews[0].capability.id, "infra-bootstrap");
assert.equal(adminScreen.futureCapabilityViews[0].capability.nextSurface, "operations.workspace");
coveredHelperIds.add("helpers.adminReadinessScreen");
const adminTaskPlan = {
  generatedAt: "2026-06-28T00:00:00Z",
  summary: { browserRunnable: 1, operatorRequired: 4, futureBackendSurfaces: 4 },
  tasks: [
    {
      id: "bounded-outbox-publish-task",
      capabilityId: "bounded-outbox-publish",
      title: "Bounded outbox publish batch",
      area: "event_plane",
      status: "api_available",
      executionSurface: "browser_sdk",
      canStartFromBrowser: true,
      requiresApproval: false,
      primarySurface: "operations.outbox.publishPending",
      sdkSurface: "operations.outbox.publishPending",
      apiRoute: "POST /api/operations/outbox/publish",
      command: "pnpm worker:outbox-publisher",
      evidencePath: "artifacts/operations/outbox_publisher_summary.json",
      operatorChecklist: ["Display DLQ evidence after the call."],
      requiredBackendSurface: null,
      blockingReason: null,
    },
    {
      id: "schema-migration-runner-task",
      capabilityId: "schema-migration-runner",
      title: "Schema migration runner",
      area: "migration",
      status: "cli_only",
      executionSurface: "cli",
      canStartFromBrowser: false,
      requiresApproval: true,
      primarySurface: "pnpm db:migrate",
      sdkSurface: null,
      apiRoute: null,
      command: "pnpm db:migrate",
      evidencePath: "artifacts/operations/migration_run.json",
      operatorChecklist: ["Show singleton-lock evidence."],
      requiredBackendSurface: "operations.admin.migrations",
      blockingReason: "Migration execution is CLI-only.",
    },
    {
      id: "infra-bootstrap-task",
      capabilityId: "infra-bootstrap",
      title: "Infrastructure bootstrap",
      area: "bootstrap",
      status: "runbook_only",
      executionSurface: "runbook",
      canStartFromBrowser: false,
      requiresApproval: true,
      primarySurface: "pnpm dev",
      sdkSurface: null,
      apiRoute: null,
      command: "pnpm dev",
      evidencePath: null,
      operatorChecklist: ["Keep credentials outside frontend code."],
      requiredBackendSurface: "operations.admin.bootstrap",
      blockingReason: "Bootstrap is a runbook step.",
    },
  ],
};
const outboxTaskView = sdk.adminTaskView(adminTaskPlan.tasks[0]);
assert.equal(outboxTaskView.badge, "Browser SDK");
assert.equal(outboxTaskView.canRenderActionButton, true);
assert.equal(outboxTaskView.disabledReason, null);
const migrationTaskView = sdk.adminTaskView(adminTaskPlan.tasks[1]);
assert.equal(migrationTaskView.badge, "CLI command");
assert.equal(migrationTaskView.canShowCommand, true);
assert.equal(migrationTaskView.requiresBackendSurface, true);
assert.match(migrationTaskView.disabledReason, /CLI-only/);
coveredHelperIds.add("helpers.adminTaskView");
const taskPlanScreen = sdk.adminTaskPlanScreen(adminTaskPlan);
assert.equal(taskPlanScreen.browserRunnableTaskViews.length, 1);
assert.equal(taskPlanScreen.operatorRequiredTaskViews.length, 2);
assert.equal(taskPlanScreen.futureBackendSurfaceTaskViews.length, 2);
assert.equal(taskPlanScreen.migrationTaskViews[0].task.command, "pnpm db:migrate");
assert.equal(taskPlanScreen.bootstrapTaskViews[0].task.command, "pnpm dev");
coveredHelperIds.add("helpers.adminTaskPlanScreen");
const adminBoard = sdk.adminOperationsBoard(adminOverview, adminTaskPlan);
assert.equal(adminBoard.readiness.canPublishOutbox, true);
assert.equal(adminBoard.browserRunnableTaskViews[0].task.id, "bounded-outbox-publish-task");
assert.deepEqual(adminBoard.commandRows.map((row) => row.command), ["pnpm db:migrate", "pnpm dev"]);
assert.deepEqual(adminBoard.requiredBackendSurfaces.map((item) => item.surface), [
  "operations.admin.migrations",
  "operations.admin.bootstrap",
]);
assert.equal(adminBoard.evidenceTaskViews.length, 2);
assert.equal(adminBoard.hasOperatorCommands, true);
assert.equal(adminBoard.hasRequiredBackendSurfaces, true);
coveredHelperIds.add("helpers.adminOperationsBoard");
assert.equal(sdk.actionLockKey("ApproveOrder", "order/1"), "ApproveOrder:order/1");
coveredHelperIds.add("helpers.actionLockKey");

const lock = sdk.createInFlightActionLock();
let lockExecutions = 0;
const [firstLockResult, secondLockResult] = await Promise.all([
  lock.run("ApproveOrder:order/1", async () => {
    lockExecutions += 1;
    await Promise.resolve();
    return "approved";
  }),
  lock.run("ApproveOrder:order/1", async () => {
    lockExecutions += 1;
    return "duplicate";
  }),
]);
assert.equal(lockExecutions, 1);
assert.equal(firstLockResult, "approved");
assert.equal(secondLockResult, "approved");
assert.equal(lock.isLocked("ApproveOrder:order/1"), false);
coveredHelperIds.add("helpers.createInFlightActionLock");

let retryAttempts = 0;
const retryDelays = [];
const retryResult = await sdk.retryWithBackoff(
  async () => {
    retryAttempts += 1;
    if (retryAttempts < 3) {
      throw new sdk.FoundryLiteApiError(503, "TEMPORAL_UNAVAILABLE", "retry later", {}, "retry-id", true);
    }
    return "recovered";
  },
  {
    baseDelayMs: 0,
    jitterRatio: 0,
    sleep: async (delayMs) => retryDelays.push(delayMs),
  },
);
assert.equal(retryResult, "recovered");
assert.equal(retryAttempts, 3);
assert.deepEqual(retryDelays, [0, 0]);
coveredHelperIds.add("helpers.retryWithBackoff");

let deniedAttempts = 0;
await assert.rejects(
  () =>
    sdk.retryWithBackoff(async () => {
      deniedAttempts += 1;
      throw new sdk.FoundryLiteApiError(403, "PERMISSION_DENIED", "no", {}, "denied-id", false);
    }),
  (error) => {
    assert.equal(error.code, "PERMISSION_DENIED");
    return true;
  },
);
assert.equal(deniedAttempts, 1);

const seenCursors = [];
const collectedItems = await sdk.collectCursorPages(async (cursor) => {
  seenCursors.push(cursor);
  return cursor === null ? { items: ["first"], nextCursor: "cursor-2" } : { items: ["second"], nextCursor: null };
});
assert.deepEqual(seenCursors, [null, "cursor-2"]);
assert.deepEqual(collectedItems, ["first", "second"]);
coveredHelperIds.add("helpers.collectCursorPages");

const pollSnapshots = [];
const pollDelays = [];
const finalPollSnapshot = await sdk.pollFoundryLiteOperation(
  async ({ attempt }) => {
    const snapshot = attempt < 3 ? { status: "running", attempt } : { status: "succeeded", attempt };
    pollSnapshots.push(snapshot);
    return snapshot;
  },
  {
    intervalMs: 25,
    sleep: async (delayMs) => pollDelays.push(delayMs),
  },
);
assert.deepEqual(finalPollSnapshot, { status: "succeeded", attempt: 3 });
assert.deepEqual(pollDelays, [25, 25]);
assert.deepEqual(
  pollSnapshots.map((snapshot) => snapshot.status),
  ["running", "running", "succeeded"],
);
await assert.rejects(
  () =>
    sdk.pollFoundryLiteOperation(async () => ({ status: "running" }), {
      maxAttempts: 1,
      sleep: async () => undefined,
    }),
  (error) => {
    assert.equal(error.code, "POLLING_LIMIT_EXCEEDED");
    return true;
  },
);
coveredHelperIds.add("helpers.pollFoundryLiteOperation");

const streamOpenEvents = [];
const streamObservedEvents = [];
responseQueue.push(
  streamResponse([
    'id: evt-1\nevent: progress\nretry: 1500\ndata: {"status":"running","percent":50}\n\n',
    ': keepalive\n\n',
    'id: evt-2\nevent: done\ndata: {"status":"succeeded"}\n\n',
  ]),
);
const streamedEvents = [];
for await (const event of sdk.streamFoundryLiteOperationEvents("/api/operations/workflows/workflow%2F1/events", {
  baseUrl: BASE_URL,
  token: "stream-token",
  headers: { "X-Stream-Header": "stream-a" },
  context: { tenantId: "tenant-stream", userId: "user-stream", roles: ["viewer"] },
  requestIdFactory: () => "stream-request-id",
  fetchImpl,
  onOpen: (metadata) => streamOpenEvents.push(metadata),
  onEvent: (metadata) => streamObservedEvents.push(metadata),
})) {
  streamedEvents.push(event);
}
assert.equal(calls.at(-1).url, `${BASE_URL}/api/operations/workflows/workflow%2F1/events`);
assert.equal(calls.at(-1).init.method, "GET");
assert.equal(calls.at(-1).init.headers.Accept, "text/event-stream");
assert.equal(calls.at(-1).init.headers.Authorization, "Bearer stream-token");
assert.equal(calls.at(-1).init.headers["X-Tenant-ID"], "tenant-stream");
assert.equal(calls.at(-1).init.headers["X-User-ID"], "user-stream");
assert.equal(calls.at(-1).init.headers["X-Roles"], "viewer");
assert.equal(calls.at(-1).init.headers["X-Request-ID"], "stream-request-id");
assert.equal(calls.at(-1).init.headers["X-Stream-Header"], "stream-a");
assert.deepEqual(streamOpenEvents, [
  {
    path: "/api/operations/workflows/workflow%2F1/events",
    status: 200,
    ok: true,
    requestId: "stream-response-id",
  },
]);
assert.deepEqual(
  streamedEvents.map((event) => [event.id, event.eventType, event.retryMs, event.payload.status]),
  [
    ["evt-1", "progress", 1500, "running"],
    ["evt-2", "done", null, "succeeded"],
  ],
);
assert.deepEqual(
  streamObservedEvents.map((event) => event.event.eventType),
  ["progress", "done"],
);
responseQueue.push(streamResponse(["event: custom\ndata: raw-payload\n\n"]));
const parsedStreamEvents = [];
for await (const event of sdk.streamFoundryLiteOperationEvents("/events/custom", {
  baseUrl: BASE_URL,
  fetchImpl,
  parseEvent: (raw, metadata) => ({
    ...metadata,
    raw,
    payload: { upper: raw.toUpperCase() },
  }),
})) {
  parsedStreamEvents.push(event);
}
assert.deepEqual(parsedStreamEvents[0].payload, { upper: "RAW-PAYLOAD" });
coveredHelperIds.add("helpers.streamFoundryLiteOperationEvents");

const requestContractRows = matrix.surfaces.filter((row) => row.proofClass === "sdk-request-contract");
for (const row of requestContractRows) {
  assert.ok(row.proofTests.includes(REQUIRED_TEST_NAME), row.id);
  assert.ok(coveredSurfaceIds.has(row.id), row.id);
}
assert.equal(coveredSurfaceIds.size, requestContractRows.length);

const idempotencyRows = matrix.surfaces.filter((row) => row.requiresIdempotencyKey === true);
for (const row of idempotencyRows) {
  assert.ok(coveredMissingIdempotencySurfaceIds.has(row.id), row.id);
}
assert.equal(coveredMissingIdempotencySurfaceIds.size, idempotencyRows.length);

const helperContractRows = matrix.sdkHelpers.filter((row) => row.proofClass === "sdk-helper-contract");
for (const row of helperContractRows) {
  assert.ok(row.proofTests.includes(REQUIRED_HELPER_TEST_NAME), row.id);
  assert.ok(coveredHelperIds.has(row.id), row.id);
}
assert.equal(coveredHelperIds.size, helperContractRows.length);

console.log(
  `SDK request contract covered ${coveredSurfaceIds.size} frontend surfaces and ${coveredHelperIds.size} SDK helpers.`,
);
