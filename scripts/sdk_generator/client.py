"""Generated client type declarations and runtime class template lines."""

from __future__ import annotations

import json
from collections.abc import Sequence

from scripts.sdk_generator import aip_logic, aip_studio
from scripts.sdk_generator.surface import ActionClientSurface, ObjectClientSurface, SdkClientSurface
from scripts.sdk_generator.typescript_osdk import _ts_osdk_runtime_lines


def _client_type_lines(surface: SdkClientSurface) -> list[str]:
    lines = [
        "export type FoundryLiteGeneratedClient = {",
        "  request<T = unknown>(path: string, init?: FoundryLiteRequestInit): Promise<T>;",
        "  readonly requestContext: Readonly<FoundryLiteRequestContext>;",
        "  system: {",
        "    health(): Promise<SystemHealth>;",
        "  };",
        "  datasets: {",
        "    list(): Promise<Dataset[]>;",
        "    versions(namespace: string, name: string): Promise<DatasetVersion[]>;",
        "    preview(namespace: string, name: string, options?: DatasetPreviewOptions): Promise<TabularRow[]>;",
        (
            "    inspect(namespace: string, name: string, options?: DatasetInspectOptions): "
            "Promise<DatasetInspectionPayload>;"
        ),
        (
            "    aggregate(namespace: string, name: string, payload: DatasetAggregateRequest): "
            "Promise<DatasetAggregationResult>;"
        ),
        (
            "    explore(namespace: string, name: string, payload: DatasetExplorationQuery): "
            "Promise<DatasetExplorationResult>;"
        ),
        "    qualityChecks: {",
        ("      list(namespace: string, name: string): Promise<DatasetQualityContractCheckList>;"),
        (
            "      create(namespace: string, name: string, payload: DatasetQualityContractCheckCreateRequest): "
            "Promise<DatasetQualityContractCheckCreateResult>;"
        ),
        (
            "      update(namespace: string, name: string, checkId: string, "
            "payload: DatasetQualityContractCheckUpdateRequest): Promise<DatasetQualityContractCheck>;"
        ),
        "    };",
        "    qualityContracts: {",
        (
            "      list(namespace: string, name: string, options?: DatasetQualityContractVersionListOptions): "
            "Promise<DatasetQualityContractVersionList>;"
        ),
        (
            "      create(namespace: string, name: string, payload?: DatasetQualityContractVersionCreateRequest): "
            "Promise<DatasetQualityContractVersionCreateResult>;"
        ),
        (
            "      get(namespace: string, name: string, contractVersionId: string): "
            "Promise<DatasetQualityContractVersion>;"
        ),
        (
            "      activate(namespace: string, name: string, contractVersionId: string): "
            "Promise<DatasetQualityContractVersion>;"
        ),
        "    };",
        "    qualityResults: {",
        (
            "      list(namespace: string, name: string, options?: DatasetQualityResultHistoryOptions): "
            "Promise<DatasetQualityResultHistory>;"
        ),
        (
            "      summary(namespace: string, name: string, options?: DatasetQualityResultSummaryOptions): "
            "Promise<DatasetQualityResultSummary>;"
        ),
        "    };",
        "  };",
        "  sources: {",
        "    list(): Promise<SourceConnection[]>;",
        "    get(sourceName: string): Promise<SourceConnection>;",
        (
            "    updateStatus(sourceName: string, payload: SourceStatusUpdateRequest, "
            "options: { idempotencyKey: string }): Promise<SourceConnection>;"
        ),
        (
            "    testConnection(sourceName: string, payload: SourceConnectionTestRequest, "
            "options: { idempotencyKey: string }): Promise<SourceConnectionTestResult>;"
        ),
        (
            "    listConnectionTests(sourceName: string, options?: { limit?: number }): "
            "Promise<SourceConnectionTestResult[]>;"
        ),
        ("    listEgressAttempts(sourceName: string, options?: { limit?: number }): Promise<SourceEgressAttempt[]>;"),
        "    templates: {",
        "      list(): Promise<SourceTemplate[]>;",
        "    };",
        "    credentials: {",
        (
            "      create(payload: SourceCredentialCreateRequest, options: { idempotencyKey: string }): "
            "Promise<SourceCredential>;"
        ),
        "      list(): Promise<SourceCredential[]>;",
        "      get(credentialName: string): Promise<SourceCredential>;",
        "    };",
        "    agents: {",
        (
            "      register(payload: SourceAgentRegisterRequest, options: { idempotencyKey: string }): "
            "Promise<SourceAgent>;"
        ),
        "      list(): Promise<SourceAgent[]>;",
        "      heartbeat(agentId: string): Promise<SourceAgent>;",
        "    };",
        "    networkPolicies: {",
        (
            "      create(payload: SourceNetworkPolicyCreateRequest, options: { idempotencyKey: string }): "
            "Promise<SourceNetworkPolicy>;"
        ),
        "      list(): Promise<SourceNetworkPolicy[]>;",
        "    };",
        "    exploration: {",
        "      run(payload: SourceExploreRequest): Promise<SourceExploreResult>;",
        "    };",
        "    managedSyncs: {",
        (
            "      create(payload: SourceManagedSyncCreateRequest, options: { idempotencyKey: string }): "
            "Promise<SourceManagedSync>;"
        ),
        "      list(): Promise<SourceManagedSync[]>;",
        "      get(syncName: string): Promise<SourceManagedSync>;",
        (
            "      updateSchedule(syncName: string, payload: SourceManagedSyncScheduleUpdateRequest, "
            "options: { idempotencyKey: string }): Promise<SourceManagedSync>;"
        ),
        (
            "      pauseSchedule(syncName: string, payload: SourceManagedSyncScheduleStateRequest, "
            "options: { idempotencyKey: string }): Promise<SourceManagedSync>;"
        ),
        (
            "      resumeSchedule(syncName: string, payload: SourceManagedSyncScheduleStateRequest, "
            "options: { idempotencyKey: string }): Promise<SourceManagedSync>;"
        ),
        (
            "      startRun(syncName: string, payload: SourceManagedSyncRunStartRequest | undefined, "
            "options: { idempotencyKey: string }): Promise<SourceManagedSyncRun>;"
        ),
        "      listRuns(syncName: string): Promise<SourceManagedSyncRun[]>;",
        "      getRun(runId: string): Promise<SourceManagedSyncRun>;",
        (
            "      startStream(syncName: string, payload: SourceManagedStreamingSyncStateRequest, "
            "options: { idempotencyKey: string }): Promise<SourceManagedStreamingSyncStatus>;"
        ),
        (
            "      stopStream(syncName: string, payload: SourceManagedStreamingSyncStateRequest, "
            "options: { idempotencyKey: string }): Promise<SourceManagedStreamingSyncStatus>;"
        ),
        "      streamStatus(syncName: string): Promise<SourceManagedStreamingSyncStatus>;",
        "    };",
        "    scheduler: {",
        "      previewDue(options?: SourceSchedulerTickRequest): Promise<SourceSchedulerTickResult>;",
        "      tick(payload?: SourceSchedulerTickRequest): Promise<SourceSchedulerTickResult>;",
        "    };",
        "    csv: {",
        (
            "      upload(payload: SourceCsvUploadRequest, options: { idempotencyKey: string }): "
            "Promise<SourceOperationResult>;"
        ),
        "    };",
        "    batchFiles: {",
        (
            "      upload(payload: SourceBatchFileUploadRequest, options: { idempotencyKey: string }): "
            "Promise<SourceOperationResult>;"
        ),
        "    };",
        "    webhookListeners: {",
        (
            "      create(payload: SourceWebhookListenerCreateRequest, options: { idempotencyKey: string }): "
            "Promise<SourceOperationResult>;"
        ),
        "      get(sourceName: string): Promise<SourceConnection>;",
        "    };",
        "    cdc: {",
        "      debezium: {",
        (
            "        create(payload: SourceDebeziumCreateRequest, options: { idempotencyKey: string }): "
            "Promise<SourceOperationResult>;"
        ),
        (
            "        operationPlan(sourceName: string, options?: { objectTypeApiName?: string }): "
            "Promise<SourceDebeziumOperationPlan>;"
        ),
        (
            "        startSync(sourceName: string, payload: SourceDebeziumSyncStartRequest | undefined, "
            "options: { idempotencyKey: string }): Promise<SourceOperationResult>;"
        ),
        (
            "        startObjectIndex(sourceName: string, payload: SourceDebeziumObjectIndexStartRequest | undefined, "
            "options: { idempotencyKey: string }): Promise<SourceDebeziumObjectIndexResult>;"
        ),
        "      };",
        "    };",
        "    media: {",
        (
            "      uploadAndCommit(payload: SourceMediaUploadRequest, options: { idempotencyKey: string }): "
            "Promise<SourceOperationResult>;"
        ),
        "    };",
        "    rest: {",
        (
            "      createConnection(payload: RestConnectorConnectionCreateRequest, "
            "options: { idempotencyKey: string }): Promise<ConnectorConnection>;"
        ),
        (
            "      upsertResource(connectorName: string, resourceName: string, payload: "
            "RestConnectorResourceUpsertRequest, options: { idempotencyKey: string }): Promise<ConnectorResource>;"
        ),
        "      test(connectorName: string, resourceName: string): Promise<ConnectorResourceTestResult>;",
        (
            "      startSync(connectorName: string, resourceName: string, "
            "payload: ConnectorResourceSyncStartRequest | undefined, "
            "options: { idempotencyKey: string }): Promise<ProductWorkflowRun>;"
        ),
        "    };",
        "  };",
        "  connectors: {",
        "    connections: {",
        (
            "      create(payload: RestConnectorConnectionCreateRequest, options: { idempotencyKey: string }): "
            "Promise<ConnectorConnection>;"
        ),
        "      list(): Promise<ConnectorConnection[]>;",
        "      get(connectorName: string): Promise<ConnectorConnection>;",
        (
            "      update(connectorName: string, payload: RestConnectorConnectionUpdateRequest, "
            "options: { idempotencyKey: string }): Promise<ConnectorConnection>;"
        ),
        "    };",
        "    resources: {",
        (
            "      upsert(connectorName: string, resourceName: string, payload: "
            "RestConnectorResourceUpsertRequest, options: { idempotencyKey: string }): Promise<ConnectorResource>;"
        ),
        ("      test(connectorName: string, resourceName: string): Promise<ConnectorResourceTestResult>;"),
        (
            "      startSync(connectorName: string, resourceName: string, "
            "payload: ConnectorResourceSyncStartRequest | undefined, "
            "options: { idempotencyKey: string }): Promise<ProductWorkflowRun>;"
        ),
        "    };",
        "  };",
        "  resources: {",
        "    projects: {",
        "      list(): Promise<ResourceProject[]>;",
        "      create(payload: ProjectCreateRequest, options: { idempotencyKey: string }): Promise<ResourceProject>;",
        "      get(projectId: string): Promise<ResourceProject>;",
        "      listGrants(projectId: string): Promise<ProjectGrant[]>;",
        (
            "      upsertGrant(projectId: string, principalType: ProjectPrincipalType, principalId: string, "
            "payload: ProjectGrantUpsertRequest, options: { idempotencyKey: string }): Promise<ProjectGrant>;"
        ),
        "      revokeGrant(projectId: string, principalType: ProjectPrincipalType, principalId: string,",
        "        options: { idempotencyKey: string }): Promise<ProjectGrant>;",
        "      editEntry(projectId: string, rid: string, payload: CatalogEditRequest,",
        "        options: { idempotencyKey: string }): Promise<CatalogEditReceipt>;",
        "      addReference(projectId: string, payload: ProjectReferenceRequest,",
        "        options: { idempotencyKey: string }): Promise<ResourceItem>;",
        "    };",
        "    folders: {",
        "      list(projectId: string, options?: { includeTrashed?: boolean }): Promise<ProjectFolder[]>;",
        (
            "      create(projectId: string, payload: ProjectFolderCreateRequest, "
            "options: { idempotencyKey: string }): Promise<ProjectFolder>;"
        ),
        (
            "      move(projectId: string, folderId: string, payload: ProjectFolderMoveRequest, "
            "options: { idempotencyKey: string }): Promise<ProjectFolder>;"
        ),
        (
            "      trash(projectId: string, folderId: string, "
            "options: { idempotencyKey: string }): Promise<ProjectFolder>;"
        ),
        (
            "      restore(projectId: string, folderId: string, "
            "options: { idempotencyKey: string }): Promise<ProjectFolder>;"
        ),
        "    };",
        "    items: {",
        "      search(options?: ResourceListOptions): Promise<ResourceListResult>;",
        "      browse(options?: { includeTrashed?: boolean }): Promise<ResourceBrowserSnapshot>;",
        "      getReference(rid: string): Promise<ResolvedProjectReference>;",
        "      quicksearch(payload: QuicksearchRequest): Promise<QuicksearchResult>;",
        "      get(rid: string): Promise<ResourceItem>;",
        (
            "      register(payload: ResourceRegisterRequest, options: { idempotencyKey: string }): "
            "Promise<ResourceItem>;"
        ),
        (
            "      move(rid: string, payload: ResourceMoveRequest, options: { idempotencyKey: string }): "
            "Promise<ResourceItem>;"
        ),
        "      trash(rid: string, options: { idempotencyKey: string }): Promise<ResourceItem>;",
        "      restore(rid: string, options: { idempotencyKey: string }): Promise<ResourceItem>;",
        "    };",
        "    favorites: {",
        "      set(rid: string, options: { idempotencyKey: string }): Promise<ResourceItem>;",
        "      delete(rid: string, options: { idempotencyKey: string }): Promise<ResourceItem>;",
        "    };",
        "    trash: {",
        "      list(options?: ResourceListOptions): Promise<ResourceListResult>;",
        "      restore(rid: string, options: { idempotencyKey: string }): Promise<ResourceItem>;",
        "    };",
        "    admin: {",
        (
            "      reconcile(payload: ResourceReconcileRequest | undefined, "
            "options: { idempotencyKey: string }): Promise<ResourceReconcileResult>;"
        ),
        "    };",
        "  };",
        "  auth: {",
        "    browser: {",
        "      configuration(): Promise<BrowserAuthConfiguration>;",
        "      session(): Promise<FoundryLiteRequestContext>;",
        "    };",
        "    osdkOAuth: {",
        "      authorize(payload: OsdkOAuthAuthorizeRequest): Promise<Record<string, unknown>>;",
        "      token(payload: OsdkOAuthTokenRequest): Promise<Record<string, unknown>>;",
        "      refresh(payload: OsdkOAuthRefreshRequest): Promise<Record<string, unknown>>;",
        "      revoke(payload: OsdkOAuthRefreshRequest): Promise<Record<string, unknown>>;",
        "    };",
        "  };",
        "  developerConsole: {",
        "    osdkApplications: {",
        (
            "      create(payload: OsdkApplicationCreateRequest, options: { idempotencyKey: string }): "
            "Promise<OsdkApplication>;"
        ),
        "      list(): Promise<OsdkApplication[]>;",
        "      get(appId: string): Promise<OsdkApplication>;",
        (
            "      updateResources(appId: string, payload: OsdkApplicationResourcesUpdateRequest, "
            "options: { idempotencyKey: string }): Promise<OsdkApplication>;"
        ),
        (
            "      createClient(appId: string, payload: OsdkApplicationClientRequest, "
            "options: { idempotencyKey: string }): Promise<Record<string, unknown>>;"
        ),
        "      listClients(appId: string): Promise<Array<Record<string, unknown>>>;",
        (
            "      updateClient(appId: string, clientRowId: string, payload: OsdkApplicationClientRequest, "
            "options: { idempotencyKey: string }): Promise<Record<string, unknown>>;"
        ),
        (
            "      deactivateClient(appId: string, clientRowId: string, options: { idempotencyKey: string }): "
            "Promise<Record<string, unknown>>;"
        ),
        (
            "      rotateClientSecret(appId: string, clientRowId: string, payload: OsdkClientSecretRotateRequest, "
            "options: { idempotencyKey: string }): Promise<Record<string, unknown>>;"
        ),
        (
            "      revokeClientSecret(appId: string, clientRowId: string, options: { idempotencyKey: string }): "
            "Promise<Record<string, unknown>>;"
        ),
        "      listClientSecretVersions(appId: string, clientRowId: string): Promise<Array<Record<string, unknown>>>;",
        "    };",
        "    mcpServers: {",
        (
            "      configure(appId: string, payload: OsdkMcpServerConfigureRequest, "
            "options: { idempotencyKey: string }): Promise<Record<string, unknown>>;"
        ),
        "      get(appId: string): Promise<Record<string, unknown>>;",
        "      list(): Promise<Array<Record<string, unknown>>>;",
        "    };",
        "    sdkVersions: {",
        (
            "      create(appId: string, payload: OsdkSdkVersionCreateRequest, options: { idempotencyKey: string }): "
            "Promise<OsdkSdkVersion>;"
        ),
        "      list(appId: string): Promise<Array<Record<string, unknown>>>;",
        "      get(appId: string, versionId: string): Promise<OsdkSdkVersion>;",
        "      artifact(appId: string, versionId: string, artifactKind: string): Promise<OsdkReleaseArtifact>;",
        (
            "      promote(appId: string, versionId: string, channel: string, options: { idempotencyKey: string }): "
            "Promise<Record<string, unknown>>;"
        ),
        ("      channels(appId: string, filters?: { language?: string }): Promise<Array<Record<string, unknown>>>;"),
        (
            "      createCompatibilityWindow(appId: string, payload: OsdkSdkCompatibilityWindowCreateRequest, "
            "options: { idempotencyKey: string }): Promise<Record<string, unknown>>;"
        ),
        "      compatibilityWindows(appId: string): Promise<Array<Record<string, unknown>>>;",
        "      installMetadata(appId: string): Promise<Record<string, unknown>>;",
        (
            "      downloadToken(appId: string, versionId: string, artifactKind: string, "
            "payload: OsdkArtifactDownloadTokenRequest | undefined, options: { idempotencyKey: string }): "
            "Promise<Record<string, unknown>>;"
        ),
        "      artifactByDownloadToken(downloadToken: string): Promise<OsdkReleaseArtifact>;",
        "    };",
        "  };",
        "  ontology: {",
        "    catalog(): Promise<OntologyCatalog>;",
        "    discover(): Promise<OntologyDiscovery>;",
        "    saveDiscovery(payload: OntologyDiscoveryRequest, "
        "options: { idempotencyKey: string }): Promise<OntologyDiscoveryReceipt>;",
        "    createTypeGroup(payload: OntologyGroupRequest, "
        "options: { idempotencyKey: string }): Promise<OntologyDiscoveryReceipt>;",
        "    updateTypeGroup(id: string, payload: OntologyGroupRequest, "
        "options: { idempotencyKey: string }): Promise<OntologyDiscoveryReceipt>;",
        "    validate(payload: OntologyValidateRequest): Promise<OntologyValidationResult>;",
        "    apply(payload: OntologyApplyRequest): Promise<OntologyApplyResult>;",
        "    rollback(payload: OntologyRollbackRequest): Promise<OntologyRollbackResult>;",
        "    resources: {",
        (
            "      usage(resourceType: string, apiName: string, options?: OntologyResourceUsageOptions): "
            "Promise<OntologyResourceUsageResult>;"
        ),
        "      dependents(resourceType: string, apiName: string): Promise<OntologyResourceDependentsResult>;",
        "    };",
        "    proposals: {",
        (
            "      submit(payload: OntologyProposalSubmitRequest, options: { idempotencyKey: string }): "
            "Promise<OntologyProposalPayload>;"
        ),
        "      list(filters?: OntologyProposalListFilters): Promise<OntologyProposalListResult>;",
        "      get(proposalId: string): Promise<OntologyProposalPayload>;",
        ("      update(proposalId: string, payload: OntologyProposalUpdateRequest): Promise<OntologyProposalPayload>;"),
        ("      assign(proposalId: string, payload: OntologyProposalAssignRequest): Promise<OntologyProposalPayload>;"),
        (
            "      decide(proposalId: string, payload: OntologyProposalDecisionRequest): "
            "Promise<OntologyProposalPayload>;"
        ),
        (
            "      execute(proposalId: string, payload: OntologyProposalExecuteRequest): "
            "Promise<OntologyProposalPayload>;"
        ),
        (
            "      withdraw(proposalId: string, payload?: OntologyProposalWithdrawRequest): "
            "Promise<OntologyProposalPayload>;"
        ),
        "    };",
        "    branches: {",
        (
            "      create(payload: OntologyBranchCreateRequest, options: { idempotencyKey: string }): "
            "Promise<OntologyBranchPayload>;"
        ),
        "      list(filters?: OntologyBranchListFilters): Promise<OntologyBranchListResult>;",
        "      get(branchId: string): Promise<OntologyBranchDetailPayload>;",
        ("      update(branchId: string, payload: OntologyBranchUpdateRequest): Promise<OntologyBranchPayload>;"),
        "      diff(branchId: string): Promise<OntologyBranchDiffResult>;",
        ("      rebase(branchId: string, payload: OntologyBranchRebaseRequest): Promise<OntologyBranchPayload>;"),
        (
            "      propose(branchId: string, payload: OntologyBranchProposeRequest, "
            "options: { idempotencyKey: string }): Promise<OntologyBranchPayload>;"
        ),
        "      abandon(branchId: string): Promise<OntologyBranchPayload>;",
        "      actionTypes: {",
        "        list(branchId: string): Promise<OntologyBranchActionTypeListResult>;",
        "        get(branchId: string, actionApiName: string): Promise<OntologyBranchActionType>;",
        (
            "        create(branchId: string, payload: OntologyBranchActionTypeRequest, "
            "options: { idempotencyKey: string }): Promise<OntologyBranchActionTypeMutationResult>;"
        ),
        (
            "        update(branchId: string, actionApiName: string, payload: OntologyBranchActionTypeRequest, "
            "options: { idempotencyKey: string }): Promise<OntologyBranchActionTypeMutationResult>;"
        ),
        (
            "        delete(branchId: string, actionApiName: string, "
            "payload: OntologyBranchActionTypeDeleteRequest, options: { idempotencyKey: string }): "
            "Promise<OntologyBranchActionTypeMutationResult>;"
        ),
        "      };",
        "    };",
        "  };",
        "  insights: {",
        "    reviews: {",
        "      list(filters?: InsightReviewListFilters): Promise<InsightReviewQueryResult>;",
        (
            "      create(payload: InsightReviewCreateRequest, options: { idempotencyKey: string }): "
            "Promise<InsightReviewPayload>;"
        ),
        "      get(reviewId: string): Promise<InsightReviewPayload>;",
        (
            "      assign(reviewId: string, payload: InsightReviewAssignRequest, "
            "options: { idempotencyKey: string }): Promise<InsightReviewPayload>;"
        ),
        (
            "      decide(reviewId: string, payload: InsightReviewDecisionRequest, "
            "options: { idempotencyKey: string }): Promise<InsightReviewPayload>;"
        ),
        (
            "      executeApprovedAction(reviewId: string, payload: ApprovalExecutionRequest, "
            "options: { idempotencyKey: string }): Promise<ApprovalExecutionResult>;"
        ),
        "    };",
        "  };",
        "  objects: {",
        "    generic: {",
        "      get(objectType: string, id: string, options?: { explain?: boolean }): Promise<GenericObject>;",
        "      query(objectType: string, payload?: ObjectQueryRequest): Promise<ObjectQueryResult<GenericObject>>;",
        "      links(objectType: string, id: string, linkType: string): Promise<ObjectLinkPayload[]>;",
        "      aggregate(objectType: string, payload: ObjectAggregateRequest): Promise<ObjectAggregationResult>;",
        (
            "      subscribe(objectType: string, payload?: ObjectSubscriptionRequest, "
            "options?: ObjectSubscriptionOptions): "
            "AsyncGenerator<ObjectSubscriptionStreamEvent<GenericObject>, void, unknown>;"
        ),
        "    };",
    ]
    for object_def in surface.objects:
        lines.extend(
            [
                f"    {object_def.api_name}: {{",
                f"      get(id: string, options?: {{ explain?: boolean }}): Promise<{object_def.response_type}>;",
                f"      query(payload?: ObjectQueryRequest): Promise<ObjectQueryResult<{object_def.response_type}>>;",
                "      aggregate(payload: ObjectAggregateRequest): Promise<ObjectAggregationResult>;",
                "    };",
            ]
        )
    lines.extend(
        [
            "  };",
            "  actions: {",
            "    list(options?: { cursor?: string; limit?: number }): Promise<ActionCatalogPage>;",
            "    get(actionApiName: string): Promise<ActionCatalogItem>;",
            "    schema(actionApiName: string): Promise<Record<string, unknown>>;",
            ("    validate(actionApiName: string, payload: ActionPlanRequest): Promise<ActionValidationResponse>;"),
            (
                "    apply(actionApiName: string, payload: ActionPlanRequest, "
                "options: { idempotencyKey: string }): Promise<ActionApplyResponse>;"
            ),
            (
                "    uploadParameter(actionApiName: string, parameterName: string, "
                "payload: ActionMediaUploadRequest): Promise<ActionMediaUploadResult>;"
            ),
            "    plan(actionApiName: string, payload: ActionPlanRequest): Promise<ActionExecutionPlanResponse>;",
            "    dryRun(actionApiName: string, payload: ActionPlanRequest): Promise<ActionExecutionPlanResponse>;",
            "    previewBatch(actionApiName: string, payload: ActionBatchSelection): Promise<ActionBatchPreview>;",
            (
                "    applyBatch(actionApiName: string, payload: ReviewedBatchRequest,"
                " options: { idempotencyKey: string }): Promise<ActionBatchApplyResponse>;"
            ),
            "    logs(options?: { cursor?: string; limit?: number }): Promise<ActionLogListResult>;",
            "    notificationPolicies: {",
            ("      list(options?: { cursor?: string; limit?: number }): Promise<ActionNotificationPolicyPage>;"),
            "      get(policyName: string): Promise<ActionNotificationPolicy>;",
            (
                "      create(payload: ActionNotificationPolicyCreateRequest, "
                "options: { idempotencyKey: string }): Promise<ActionNotificationPolicy>;"
            ),
            (
                "      update(policyName: string, payload: ActionNotificationPolicyUpdateRequest, "
                "options: { idempotencyKey: string }): Promise<ActionNotificationPolicy>;"
            ),
            (
                "      disable(policyName: string, payload: ActionNotificationPolicyDisableRequest, "
                "options: { idempotencyKey: string }): Promise<ActionNotificationPolicy>;"
            ),
            "    };",
            "    effects: {",
            (
                "      list(options?: { status?: ActionEffectReceipt['status']; cursor?: string; limit?: number }): "
                "Promise<ActionEffectReceiptPage>;"
            ),
            "      get(receiptId: string): Promise<ActionEffectReceipt>;",
            (
                "      cancel(receiptId: string, payload: ActionEffectCancelRequest | undefined, "
                "options: { idempotencyKey: string }): Promise<ActionEffectReceipt>;"
            ),
            ("      retry(receiptId: string, options: { idempotencyKey: string }): Promise<ActionEffectReceipt>;"),
            (
                "      reconcile(receiptId: string, payload: ActionEffectReconcileRequest, "
                "options: { idempotencyKey: string }): Promise<ActionEffectReceipt>;"
            ),
            "    };",
            "    branches: {",
            "      diff(branchId: string): Promise<Record<string, unknown>>;",
            ("      object(branchId: string, objectType: string, objectId: string): Promise<Record<string, unknown>>;"),
            (
                "      link(branchId: string, linkType: string, fromObjectId: string, toObjectId: string): "
                "Promise<Record<string, unknown>>;"
            ),
            "    };",
            "    runs: {",
            (
                "      start(actionApiName: string, payload: ActionPlanRequest, "
                "options: { idempotencyKey: string; waitSeconds?: number }): Promise<ActionRun>;"
            ),
            (
                "      startBatch(actionApiName: string, payload: ActionFunctionBatchRunRequest, "
                "options: { idempotencyKey: string; waitSeconds?: number }): Promise<ActionRun>;"
            ),
            "      list(filters?: { cursor?: string; limit?: number }): Promise<ActionRunListResult>;",
            "      get(runId: string): Promise<ActionRun>;",
            (
                "      events(runId: string, options?: StreamFoundryLiteOperationEventsOptions<ActionRunEvent> & "
                "{ lastEventId?: string | number }): AsyncGenerator<ActionRunEvent, void, unknown>;"
            ),
            (
                "      cancel(runId: string, payload: ActionRunCancelRequest | undefined, "
                "options: { idempotencyKey: string }): Promise<ActionRun>;"
            ),
            "      revertEligibility(runId: string): Promise<ActionRevertEligibility>;",
            ("      revert(runId: string, options: { idempotencyKey: string }): Promise<ActionRevertResult>;"),
            "    };",
        ]
    )
    for action_def in surface.actions:
        validate_payload_type = action_def.payload_type.replace("ApplyRequest", "ValidateRequest")
        batch_payload_type = action_def.payload_type.replace("ApplyRequest", "ApplyBatchRequest")
        lines.extend(
            [
                f"    {action_def.api_name}: {{",
                f"      validate(payload: {validate_payload_type}): Promise<ActionValidationResponse>;",
                f"      plan(payload: {validate_payload_type}): Promise<ActionExecutionPlanResponse>;",
                f"      dryRun(payload: {validate_payload_type}): Promise<ActionExecutionPlanResponse>;",
                f"      apply(payload: {action_def.payload_type}): Promise<ActionApplyResponse>;",
                (
                    "      uploadParameter(parameterName: string, payload: ActionMediaUploadRequest): "
                    "Promise<ActionMediaUploadResult>;"
                ),
                (
                    f"      applyBatch(payload: {batch_payload_type}, options: {{ idempotencyKey: string }}): "
                    "Promise<ActionBatchApplyResponse>;"
                ),
                "    };",
            ]
        )
    lines.extend(["  };", "  interfaces: {"])
    lines.extend(_interface_client_type_lines(surface))
    lines.extend(["  };", "  functions: {"])
    lines.extend(_function_client_type_lines(surface))
    lines.extend(
        [
            "  };",
            "  virtualTables: {",
            (
                "    register(connectionRid: string, payload: VirtualTableRegisterRequest): "
                "Promise<VirtualTablePayload>;"
            ),
            (
                "    discover(connectionRid: string, payload: VirtualTableDiscoverRequest): "
                "Promise<VirtualTableDiscoverResult>;"
            ),
            (
                "    registerMany(connectionRid: string, payload: VirtualTableBulkRegisterRequest): "
                "Promise<VirtualTableBulkRegisterResult>;"
            ),
            (
                "    previewAutoRegistration(connectionRid: string, payload: VirtualTableAutoRegisterRequest): "
                "Promise<VirtualTableAutoRegistrationPlan>;"
            ),
            (
                "    runAutoRegistration(connectionRid: string, payload: VirtualTableAutoRegisterRequest): "
                "Promise<VirtualTableBulkRegisterResult>;"
            ),
            "    list(connectionRid: string): Promise<VirtualTableList>;",
            "    get(rid: string): Promise<VirtualTablePayload>;",
            "    schemaDrift(rid: string): Promise<VirtualTableSchemaDrift>;",
            "    delete(rid: string): Promise<VirtualTableDeleteResult>;",
            "  };",
            "  objectSets: {",
            "    list(filters?: { objectType?: string }): Promise<ObjectSetQueryResult>;",
            "    summaries(filters?: { objectType?: string }): Promise<ObjectSetSummaries>;",
            "    create(payload: ObjectSetCreateRequest, options: { idempotencyKey: string }): "
            "Promise<ObjectSetPayload>;",
            "    get(id: string): Promise<ObjectSetPayload>;",
            "    searchAround(payload: SearchAroundRequest): Promise<LinkedObjectSet>;",
            "  };",
            "  materializations: {",
            "    run(apiName: string): Promise<MaterializationRunResult>;",
            "    list(): Promise<MaterializationSpecList>;",
            "  };",
            "  aip: {",
            *aip_studio.DECLARATIONS,
            *aip_logic.DECLARATIONS,
            "    models: { list(): Promise<{ models: AipModelChoice[] }> };",
            "    builder: {",
            "      validate(payload: AipBuilderValidateRequest): Promise<AipBuilderValidationResult>;",
            "      run(payload: AipBuilderRunRequest): Promise<AipBuilderRunResult>;",
            "    };",
            "    agent: {",
            "      run(payload: AipAgentRunRequest): Promise<AipAgentRunResult>;",
            "    };",
            "    fde: {",
            "      catalog(): Promise<AipFdeCatalog>;",
            "      run(payload: AipFdeRunRequest): Promise<AipFdeRunResult>;",
            (
                "      approveMcpConfirmation(applicationId: string, challengeId: string): "
                "Promise<AipFdeMcpConfirmationApproval>;"
            ),
            "    };",
            "    pilot: {",
            "      plan(payload: AipPilotPlanRequest): Promise<AipPilotPlan>;",
            (
                "      generate(payload: { plan: AipPilotPlan }, options: { idempotencyKey: string }): "
                "Promise<AipPilotApplicationBundle>;"
            ),
            "      get(rid: string): Promise<AipPilotApplicationBundle>;",
            "      getOperating(applicationId: string): Promise<AipPilotOperatingApplicationBundle>;",
            (
                "      queryObjects(applicationId: string, objectType: string, payload?: ObjectQueryRequest): "
                "Promise<ObjectQueryResult<GenericObject>>;"
            ),
            (
                "      startAction(applicationId: string, actionType: string, payload: ActionPlanRequest, "
                "options: { idempotencyKey: string; waitSeconds?: number }): Promise<ActionRun>;"
            ),
            "    };",
            "    citations: {",
            (
                "      resolveNavigation(payload: AipCitationNavigationResolveRequest): "
                "Promise<CitationNavigationResolution>;"
            ),
            "    };",
            "    evals: {",
            "      run(payload: AipEvalRunRequest): Promise<AipEvalRunResult>;",
            "    };",
            "    releases: {",
            "      promote(payload: AipReleasePromotionRequest): Promise<AipReleasePromotionResult>;",
            "    };",
            "  };",
            "  media: {",
            "    sets: {",
            "      create(payload: MediaSetCreateRequest): Promise<MediaSet>;",
            "      get(mediaSetId: string): Promise<MediaSet>;",
            "    };",
            "    transactions: {",
            (
                "      open(mediaSetId: string, payload: MediaOpenTransactionRequest, "
                "options: { idempotencyKey: string }): Promise<MediaOpenTransactionResult>;"
            ),
            (
                "      upload(mediaSetId: string, mediaTransactionId: string, payload: MediaUploadRequest): "
                "Promise<MediaStagedUpload>;"
            ),
            "      commit(mediaTransactionId: string): Promise<MediaCommitResult>;",
            "    };",
            "    versions: {",
            "      process(mediaItemVersionId: string, payload: MediaProcessRequest): Promise<MediaProcessingOutcome>;",
            ("      readContent(mediaItemVersionId: string, options?: { signal?: AbortSignal }): Promise<Blob>;"),
            "    };",
            "    derivatives: {",
            "      get(mediaDerivativeId: string): Promise<MediaDerivative>;",
            (
                "      contentUnits(mediaDerivativeId: string, filters?: MediaContentUnitFilters): "
                "Promise<MediaContentUnitList>;"
            ),
            (
                "      index(mediaDerivativeId: string, payload: MediaIndexDerivativeRequest): "
                "Promise<MediaIndexingOutcome>;"
            ),
            "    };",
            "    content: {",
            ("      promoteGeneration(payload: MediaContentPromoteRequest): Promise<Record<string, unknown>>;"),
            "      search(payload: MediaSearchRequest): Promise<MediaContentSearchHit[]>;",
            "    };",
            "    visual: {",
            (
                "      indexDerivative(mediaDerivativeId: string, payload: MediaIndexDerivativeRequest): "
                "Promise<MediaIndexingOutcome>;"
            ),
            "      promoteGeneration(payload: MediaVisualPromoteRequest): Promise<Record<string, unknown>>;",
            "      search(payload: MediaVisualSearchRequest): Promise<MediaContentSearchHit[]>;",
            "    };",
            "    processingRuns: {",
            "      list(filters?: MediaProcessingRunFilters): Promise<MediaProcessingRun[]>;",
            "      get(mediaProcessingRunId: string): Promise<MediaProcessingRun>;",
            "    };",
            "    processors: {",
            "      list(): Promise<{ available: boolean; items: MediaProcessorDescriptor[] }>;",
            "    };",
            "    references: {",
            (
                "      bind(payload: MediaBindReferenceRequest, options: { idempotencyKey: string }): "
                "Promise<MediaReferenceBinding>;"
            ),
            "      resolve(payload: MediaReferenceResolveRequest): Promise<MediaReference>;",
            "    };",
            "  };",
            "  code: {",
            "    impact(branchId:string, commitId?:string): Promise<CodeImpact>;",
            "    build(branchId:string,payload:CodeBuildRequest,",
            "      options:{idempotencyKey:string}):Promise<CodeReceipt>;",
            "    getBuild(branchId:string,buildId:string):Promise<CodeBuild>;",
            "    compareRows(branchId:string,buildId:string,query:CodeComparison):Promise<CodeRowComparison>;",
            "    exploreOutput(branchId:string,buildId:string,",
            "      payload:DatasetExplorationQuery & {version:string}):Promise<DatasetExplorationResult>;",
            "    workspace(): Promise<CodeWorkspace>;",
            "    getBranch(branchId: string, commitId?: string, includeSync?: boolean): Promise<CodeBranchDetails>;",
            "    getFile(branchId: string, apiName: string, commitId?: string): Promise<TransformSqlFile>;",
            "    getPullRequest(pullId: string): Promise<CodePullDetails>;",
            "    createBranch(",
            "      payload: CodeBranchCreate,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    commit(",
            "      branchId: string,",
            "      payload: CodeFileCommit,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    check(",
            "      branchId: string,",
            "      payload: CodeHead,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    tag(",
            "      branchId: string,",
            "      payload: CodeTagCreate,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    archive(",
            "      branchId: string,",
            "      payload: CodeHead,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    propose(",
            "      branchId: string,",
            "      payload: CodePullCreate,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    review(",
            "      pullId: string,",
            "      payload: CodeReviewRequest,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "    merge(",
            "      pullId: string,",
            "      payload: CodeHead,",
            "      options: { idempotencyKey: string },",
            "    ): Promise<CodeReceipt>;",
            "  };",
            "  explorations: {",
            "    list(): Promise<SavedExplorationList>;",
            "    get(id: string, options?: { version?: number; before?: number }): Promise<SavedExploration>;",
            "    create(payload: SavedExplorationCreate, "
            "options: { idempotencyKey: string }): Promise<SavedExplorationReceipt>;",
            "    save(id: string, payload: SavedExplorationSave, "
            "options: { idempotencyKey: string }): Promise<SavedExplorationReceipt>;",
            "    favorite(id: string, payload: { active: boolean }, "
            "options: { idempotencyKey: string }): Promise<SavedExplorationReceipt>;",
            "  };",
            "  shortcuts: {",
            "    get(): Promise<WorkspaceShortcuts>;",
            "    save(payload: ShortcutChange, options: { idempotencyKey: string }): Promise<ShortcutReceipt>;",
            "  };",
            "  workshop: {",
            "    get(ref: string, options?: WorkshopViewOptions): Promise<WorkshopModule>;",
            "    save(ref: string, payload: WorkshopSave, options: { idempotencyKey: string }): "
            "Promise<WorkshopReceipt>;",
            "    publish(ref: string, version: number, payload: WorkshopRevision, options: { idempotencyKey: "
            "string }): Promise<WorkshopReceipt>;",
            "    restore(ref: string, version: number, payload: WorkshopRevision, options: { idempotencyKey: "
            "string }): Promise<WorkshopReceipt>;",
            "    describe(ref: string, version: number, payload: WorkshopRevision & { description: string }, "
            "options: { idempotencyKey: string }): Promise<WorkshopReceipt>;",
            "    configure(ref: string, payload: WorkshopRevision & WorkshopPreferences, options: { "
            "idempotencyKey: string }): Promise<WorkshopReceipt>;",
            "  };",
            "  worksheets: {",
            "    list(): Promise<SqlWorksheetList>;",
            "    get(id: string, options?: { version?: number; before?: number }): Promise<SqlWorksheet>;",
            "    create(payload: SqlWorksheetCreate, "
            "options: { idempotencyKey: string }): Promise<SqlWorksheetReceipt>;",
            "    save(id: string, payload: SqlWorksheetSave, "
            "options: { idempotencyKey: string }): Promise<SqlWorksheetReceipt>;",
            "    updateDraft(id: string, payload: SqlWorksheetChange, "
            "options: { idempotencyKey: string }): Promise<SqlWorksheetReceipt>;",
            "  };",
            "  transforms: {",
            "    getSqlFile(apiName: string, runId?: string): Promise<TransformSqlFile>;",
            "    queryDatasets(payload: DatasetSqlQueryRequest): Promise<DatasetSqlResult>;",
            "    objectSqlCatalog(): Promise<SqlObjectCatalog>;",
            "    queryObjectsSql(payload: ObjectSqlQueryRequest): Promise<DatasetSqlResult>;",
            "    sqlPermissions(): Promise<SqlPermissions>;",
            "    downloadSqlPreview(payload: SqlDownloadRequest, "
            "options: { idempotencyKey: string }): Promise<SqlCsvDownload>;",
            "    previewSql(payload: TransformSqlPreviewRequest): Promise<TransformSqlPreview>;",
            "    registerSql(payload: TransformSqlRegisterRequest): Promise<TransformRow & {revision: string}>;",
            "    run(apiName: string, expectedRevision?: string): Promise<TransformRunResult>;",
            "    previewDue(options?: TransformSchedulerTickRequest): Promise<TransformSchedulerTickResult>;",
            "    tick(payload?: TransformSchedulerTickRequest): Promise<TransformSchedulerTickResult>;",
            "  };",
            "  pipelines: {",
            "    nodeTypes(): Promise<{ schemaVersion: 2; items: PipelineNodeDescriptorPayload[] }>;",
            "    trainedModels(): Promise<{ available: boolean; items: TrainedModelDescriptor[]; count: number }>;",
            "    branches: {",
            (
                "      create(payload: PipelineBranchCreateRequest, options: { idempotencyKey: string }): "
                "Promise<PipelineBranch>;"
            ),
            "      list(filters?: { status?: string; limit?: number }): Promise<PipelineListResult<PipelineBranch>>;",
            "      get(branchId: string): Promise<PipelineBranch>;",
            (
                "      updateGraph(branchId: string, payload: PipelineGraphUpdateRequest, "
                "options: { idempotencyKey: string }): Promise<PipelineBranch>;"
            ),
            "      diff(branchId: string): Promise<Record<string, unknown>>;",
            "      rebase(branchId: string, payload: PipelineBranchRebaseRequest): Promise<PipelineBranch>;",
            (
                "      propose(branchId: string, payload: PipelineBranchProposeRequest, "
                "options: { idempotencyKey: string }): Promise<PipelineProposal>;"
            ),
            "      abandon(branchId: string): Promise<PipelineBranch>;",
            "    };",
            "    graph: {",
            "      validate(branchId: string): Promise<Record<string, unknown>>;",
            "      suggestCasts(branchId: string, nodeId: string): Promise<Record<string, unknown>>;",
            (
                "      previewNode(branchId: string, nodeId: string, options?: PipelinePreviewNodeRequest): "
                "Promise<Record<string, unknown>>;"
            ),
            (
                "      stats(branchId: string, nodeId: string, options?: PipelinePreviewNodeRequest): "
                "Promise<Record<string, unknown>>;"
            ),
            "      runTests(branchId: string): Promise<Record<string, unknown>>;",
            "    };",
            "    proposals: {",
            "      list(filters?: { status?: string; limit?: number }): Promise<PipelineListResult<PipelineProposal>>;",
            "      get(proposalId: string): Promise<PipelineProposal>;",
            "      assign(proposalId: string, payload: PipelineProposalAssignRequest): Promise<PipelineProposal>;",
            "      decide(proposalId: string, payload: PipelineProposalDecisionRequest): Promise<PipelineProposal>;",
            "      execute(proposalId: string): Promise<PipelineVersion>;",
            "      withdraw(proposalId: string): Promise<PipelineProposal>;",
            "    };",
            "    versions: {",
            (
                "      list(pipelineId: string, filters?: { limit?: number }): "
                "Promise<PipelineListResult<PipelineVersion>>;"
            ),
            "      get(versionId: string): Promise<PipelineVersion>;",
            "    };",
            "    deployments: {",
            (
                "      list(pipelineId: string, filters?: { limit?: number }): "
                "Promise<PipelineListResult<PipelineDeployment>>;"
            ),
            "    };",
            "    previewRuns: {",
            (
                "      create(branchId: string, payload: PipelinePreviewRunCreateRequest, "
                "options: { idempotencyKey: string }): Promise<PipelinePreviewRun>;"
            ),
            "      get(previewRunId: string): Promise<PipelinePreviewRun>;",
            "      cancel(previewRunId: string): Promise<PipelinePreviewRun>;",
            "    };",
            (
                "    deploy(pipelineId: string, versionId: string, payload: PipelineDeployRequest | undefined, "
                "options: { idempotencyKey: string }): Promise<PipelineDeploymentResult>;"
            ),
            "    runs: {",
            (
                "      start(pipelineId: string, payload: PipelineRunStartRequest | undefined, "
                "options: { idempotencyKey: string; waitSeconds?: number }): Promise<PipelineRun>;"
            ),
            (
                "      list(pipelineId: string, filters?: { cursor?: string; limit?: number }): "
                "Promise<PipelineListResult<PipelineRun>>;"
            ),
            "      get(runId: string): Promise<PipelineRun>;",
            (
                "      events(runId: string, options?: "
                "StreamFoundryLiteOperationEventsOptions<PipelineRunEvent> & "
                "{ lastEventId?: string | number }): AsyncGenerator<PipelineRunEvent, void, unknown>;"
            ),
            "      timeline(runId: string): Promise<Record<string, unknown>>;",
            (
                "      cancel(runId: string, payload: PipelineRunCancelRequest | undefined, "
                "options: { idempotencyKey: string }): Promise<PipelineRun>;"
            ),
            "    };",
            "    schedules: {",
            (
                "      upsert(pipelineId: string, payload: PipelineScheduleUpsertRequest, "
                "options: { idempotencyKey: string }): Promise<PipelineSchedule>;"
            ),
            "      get(pipelineId: string): Promise<PipelineSchedule | null>;",
            ("      pause(pipelineId: string, options: { idempotencyKey: string }): Promise<PipelineSchedule>;"),
            ("      resume(pipelineId: string, options: { idempotencyKey: string }): Promise<PipelineSchedule>;"),
            (
                "      delete(pipelineId: string, options: { idempotencyKey: string }): "
                "Promise<Record<string, unknown>>;"
            ),
            "      previewDue(options?: { maxRuns?: number }): Promise<PipelineListResult<PipelineSchedule>>;",
            "      tick(options?: { maxRuns?: number }): Promise<Record<string, unknown>>;",
            "    };",
            "  };",
            "  operations: {",
            "    admin: {",
            "      overview(): Promise<AdminReadinessOverview>;",
            "      taskPlan(): Promise<AdminTaskPlan>;",
            "    };",
            "    runs: {",
            "      list(filters?: RuntimeRunQueryFilters): Promise<RuntimeRunQueryResult>;",
            "      detail(runType: string, runId: string): Promise<RuntimeRunDetail>;",
            "      promptArtifact(runId: string, artifactId: string): Promise<PromptArtifactReadResult>;",
            "    };",
            "    backupRestore: {",
            "      preflight(payload?: BackupRestorePreflightRequest): Promise<BackupRestorePreflightReport>;",
            (
                "      createArtifact(payload?: BackupRestoreArtifactCreateRequest): "
                "Promise<BackupRestoreArtifactReceipt>;"
            ),
            (
                "      restoreArtifact(payload: BackupRestoreArtifactRestoreRequest): "
                "Promise<BackupRestoreArtifactRestoreReport>;"
            ),
            (
                "      executeArtifactRestore(payload: BackupRestoreArtifactRestoreRequest): "
                "Promise<BackupRestoreArtifactRestoreReport>;"
            ),
            "      startRestoreMode(payload?: BackupRestoreModeStartRequest): Promise<BackupRestoreModeReport>;",
            "      restoreModeStatus(restoreId: string): Promise<BackupRestoreModeReport>;",
            (
                "      postRestoreValidation(restoreId: string, payload?: "
                "BackupRestorePostRestoreValidationRequest): Promise<BackupRestorePostRestoreValidationReport>;"
            ),
            (
                "      approveResume(restoreId: string, payload?: BackupRestoreResumeApprovalRequest): "
                "Promise<BackupRestoreModeReport>;"
            ),
            "      recoveryOverview(): Promise<BackupRestoreRecoveryOverview>;",
            "    };",
            "    outbox: {",
            "      publishPending(payload?: OutboxPublishRequest): Promise<OutboxPublishBatchResult>;",
            "    };",
            "    deadLetterRecords: {",
            "      list(filters?: { status?: DeadLetterRecordStatus }): Promise<DeadLetterRecord[]>;",
            "      get(id: string): Promise<DeadLetterRecord>;",
            ("      retry(id: string, options: { idempotencyKey: string }): Promise<DeadLetterRecordRetryResult>;"),
            (
                "      retryTransform(id: string, options: { idempotencyKey: string }): "
                "Promise<TransformRecordDlqRetryResult>;"
            ),
            (
                "      bulkRetry(ids: string[], options: { idempotencyKey: string }): "
                "Promise<DeadLetterRecordBulkRetryResult>;"
            ),
            "      discard(id: string): Promise<DeadLetterRecordDiscardResult>;",
            "    };",
            "    deadLetterEvents: {",
            "      retry(id: string): Promise<RuntimeRetryResult>;",
            "    };",
            "    icebergMaintenance: {",
            (
                "      planReadOnly(datasetRef: string, options?: IcebergMaintenancePlanOptions): "
                "Promise<IcebergMaintenancePlan>;"
            ),
            "      plan(datasetRef: string, options?: IcebergMaintenancePlanOptions): Promise<IcebergMaintenancePlan>;",
            "      run(datasetRef: string, options?: IcebergMaintenancePlanOptions): Promise<IcebergMaintenanceRun>;",
            "    };",
            "    index: {",
            "      replayObjectType(objectType: string): Promise<ObjectIndexRebuildResult>;",
            "      replayFailedRun(runId: string): Promise<ObjectIndexRebuildResult>;",
            (
                "      replayOntologyReindex(objectType: string, payload: OntologyObjectReindexRequest): "
                "Promise<OntologyObjectReindexResult>;"
            ),
            "    };",
            "    lineage: {",
            "      get(resourceId: string): Promise<LineageEdge[]>;",
            "      graph(options?: { branch?: string; versionId?: string }): Promise<DatasetLineageGraph>;",
            "      createFile(payload: CreateLineageFileRequest,",
            "        options: { idempotencyKey: string }): Promise<ResourceItem>;",
            "      getFile(rid: string): Promise<LineageGraphFile>;",
            "      updateFile(rid: string, payload: UpdateLineageFileRequest,",
            "        options: { idempotencyKey: string }): Promise<ResourceItem>;",
            "      logic(versionId: string): Promise<LineageLogic>;",
            "    };",
            "    observability: {",
            "      detect(payload: ObservabilityDetectRequest): Promise<ObservabilityReport>;",
            "      detectAndRecord(payload: ObservabilityDetectRequest): Promise<ObservabilityStoredReport>;",
            "      listIncidents(filters?: ObservabilityIncidentListFilters): Promise<StoredObservabilityIncident[]>;",
            "      acknowledgeIncident(incidentId: string): Promise<StoredObservabilityIncident>;",
            (
                "      resolveIncident(incidentId: string, payload?: ObservabilityIncidentResolveRequest): "
                "Promise<StoredObservabilityIncident>;"
            ),
            "    };",
            "    reconciliation: {",
            "      list(filters?: ActionWritebackQueueFilters): Promise<ActionWritebackQueueResult>;",
            (
                "      resolve(writebackId: string, payload: ActionWritebackReconciliationRequest): "
                "Promise<ActionWritebackReconciliationResult>;"
            ),
            (
                "      approveRecovery(writebackId: string, payload: ActionWritebackRecoveryApprovalRequest): "
                "Promise<ActionWritebackRecoveryItem>;"
            ),
            "    };",
            "    transforms: {",
            "      retry(runId: string): Promise<TransformRetryResult>;",
            "    };",
            "    workflows: {",
            (
                "      startConnectorSync(payload: ConnectorSyncWorkflowStartRequest, "
                "options: { idempotencyKey: string }): Promise<ProductWorkflowRun>;"
            ),
            "      get(workflowRunId: string): Promise<ProductWorkflowRun>;",
            (
                "      cancel(workflowRunId: string, payload?: ProductWorkflowCancelRequest): "
                "Promise<ProductWorkflowRun>;"
            ),
            "    };",
            "  };",
            "};",
            "",
            "export type IcebergMaintenancePlanOptions = {",
            "  branch?: string;",
            "  smallFileThresholdBytes?: number;",
            "  fileCountThreshold?: number;",
            "  readAmplificationThreshold?: number;",
            "  retentionMinSnapshots?: number;",
            "};",
            "",
        ]
    )
    return lines


def _interface_client_type_lines(surface: SdkClientSurface) -> list[str]:
    lines: list[str] = []
    for interface_def in surface.interfaces:
        if interface_def.api_name == "generic":
            lines.extend(
                [
                    "    generic: {",
                    (
                        "      query(interfaceType: string, payload?: InterfaceQueryRequest): "
                        "Promise<ObjectQueryResult<GenericObject>>;"
                    ),
                    "    };",
                ]
            )
            continue
        lines.extend(
            [
                f"    {interface_def.api_name}: {{",
                "      query(payload?: InterfaceQueryRequest): Promise<ObjectQueryResult<GenericObject>>;",
                "    };",
            ]
        )
    return lines


def _function_client_type_lines(surface: SdkClientSurface) -> list[str]:
    lines: list[str] = []
    for function_def in surface.functions:
        if function_def.api_name == "generic":
            lines.extend(
                [
                    "    generic: {",
                    (
                        "      execute(functionType: string, payload?: FunctionExecuteRequest): "
                        "Promise<FunctionExecutionResult>;"
                    ),
                    "    };",
                ]
            )
            continue
        lines.extend(
            [
                f"    {function_def.api_name}: {{",
                "      execute(payload?: FunctionExecuteRequest): Promise<FunctionExecutionResult>;",
                "    };",
            ]
        )
    return lines


def _client_runtime_lines(surface: SdkClientSurface) -> list[str]:
    lines = [
        "export function idempotencyKey(actionName: string, objectId: string): string {",
        "  return `${actionName}-${objectId}-${Date.now()}-${Math.random().toString(16).slice(2)}`;",
        "}",
        "",
        'export function createRequestId(scope: string = "sdk"): string {',
        "  return `${scope}-${Date.now()}-${Math.random().toString(16).slice(2)}`;",
        "}",
        "",
        "export function requestContextHeaders(",
        "  context: FoundryLiteRequestContext = {},",
        "): Record<string, string> {",
        "  const headers: Record<string, string> = {};",
        '  if (context.tenantId) headers["X-Tenant-ID"] = context.tenantId;',
        '  if (context.userId) headers["X-User-ID"] = context.userId;',
        '  if (context.roles?.length) headers["X-Roles"] = context.roles.join(",");',
        '  if (context.userAttributes) headers["X-User-Attributes"] = JSON.stringify(context.userAttributes);',
        '  if (context.applicationId) headers["X-Foundry-Lite-App-ID"] = context.applicationId;',
        '  if (context.clientId) headers["X-Foundry-Lite-Client-ID"] = context.clientId;',
        '  if (context.scopes?.length) headers["X-Foundry-Lite-Scopes"] = context.scopes.join(" ");',
        "  return headers;",
        "}",
        "",
        "function snapshotRequestContext(",
        "  context: FoundryLiteRequestContext = {},",
        "): Readonly<FoundryLiteRequestContext> {",
        "  return Object.freeze({",
        "    ...context,",
        "    ...(context.roles ? { roles: Object.freeze([...context.roles]) } : {}),",
        "    ...(context.scopes ? { scopes: Object.freeze([...context.scopes]) } : {}),",
        "    ...(context.userAttributes",
        "      ? { userAttributes: Object.freeze({ ...context.userAttributes }) }",
        "      : {}),",
        "  });",
        "}",
        "",
        "export function createSessionTokenProvider(",
        "  sessionProvider: FoundryLiteSessionProvider,",
        "): FoundryLiteTokenProvider {",
        "  return async () => {",
        "    const session = await sessionProvider();",
        "    if (typeof session === 'string') return session;",
        "    return session?.accessToken ?? session?.token ?? null;",
        "  };",
        "}",
        "",
        "async function authorizationHeader(",
        "  clientOptions: FoundryLiteClientOptions,",
        "): Promise<Record<string, string>> {",
        "  const token = clientOptions.tokenProvider ? await clientOptions.tokenProvider() : clientOptions.token;",
        "  return token ? { Authorization: `Bearer ${token}` } : {};",
        "}",
        "",
        "function requireIdempotencyKey(value: string | undefined, operationName: string): string {",
        "  if (value) return value;",
        "  throw new FoundryLiteApiError(",
        "    0,",
        '    "MISSING_IDEMPOTENCY_KEY",',
        "    `${operationName} requires a caller-supplied idempotency key`,",
        "    { operationName },",
        "    null,",
        "    false,",
        "  );",
        "}",
        "",
        "function retryableFor(status: number, code: string): boolean {",
        '  return status === 408 || status === 429 || status >= 500 || code === "EXTERNAL_SYSTEM_ERROR";',
        "}",
        "",
        "function errorPayload(body: unknown): Record<string, unknown> {",
        '  if (typeof body !== "object" || body === null) return {};',
        "  const detail = (body as { detail?: unknown }).detail;",
        '  const source = typeof detail === "object" && detail !== null ? detail : body;',
        "  return source as Record<string, unknown>;",
        "}",
        "",
        "function apiErrorFromResponse(",
        "  body: unknown,",
        "  status: number,",
        "  requestId: string | null,",
        "): FoundryLiteApiError {",
        "  const payload = errorPayload(body);",
        '  const code = typeof payload.code === "string" ? payload.code : "HTTP_ERROR";',
        '  const message = typeof payload.message === "string" ? payload.message : "Request failed";',
        '  const details = typeof payload.details === "object" && payload.details !== null ? payload.details : {};',
        '  const errorRequestId = typeof payload.request_id === "string" ? payload.request_id : requestId;',
        "  return new FoundryLiteApiError(",
        "    status,",
        "    code,",
        "    message,",
        "    details as Record<string, unknown>,",
        "    errorRequestId,",
        "    retryableFor(status, code),",
        "  );",
        "}",
        "",
        "export function normalizeFoundryLiteError(error: unknown): FoundryLiteApiError {",
        "  if (error instanceof FoundryLiteApiError) return error;",
        '  const message = error instanceof Error ? error.message : "Network request failed";',
        '  return new FoundryLiteApiError(0, "NETWORK_ERROR", message, {}, null, true);',
        "}",
        "",
        "export function isRetryableFoundryLiteError(error: unknown): boolean {",
        "  return normalizeFoundryLiteError(error).retryable;",
        "}",
        "",
        "export function expectedObjectVersion(object: { objectVersion: number }): number {",
        "  return object.objectVersion;",
        "}",
        "",
        "export function classifyFoundryLiteError(error: unknown): FoundryLiteErrorClassification {",
        "  const normalized = normalizeFoundryLiteError(error);",
        '  let kind: FoundryLiteErrorKind = "unknown";',
        '  if (normalized.code === "PERMISSION_DENIED") kind = "permission_denied";',
        '  else if (normalized.code === "NOT_FOUND") kind = "not_found";',
        '  else if (normalized.code === "VALIDATION_FAILED") kind = "validation";',
        '  else if (normalized.code === "CONFLICT" && looksLikeStaleObjectVersion(normalized)) {',
        '    kind = "stale_object_version";',
        '  } else if (normalized.code === "CONFLICT") kind = "conflict";',
        '  else if (normalized.retryable) kind = "retryable";',
        "  return {",
        "    kind,",
        "    status: normalized.status,",
        "    code: normalized.code,",
        "    message: normalized.message,",
        "    details: normalized.details,",
        "    requestId: normalized.requestId,",
        "    retryable: normalized.retryable,",
        "  };",
        "}",
        "",
        "function looksLikeStaleObjectVersion(error: FoundryLiteApiError): boolean {",
        "  return Boolean(",
        "    error.details.expectedObjectVersion !== undefined ||",
        "      error.details.actualObjectVersion !== undefined ||",
        "      error.details.objectVersion !== undefined ||",
        '      error.message.toLowerCase().includes("object version")',
        "  );",
        "}",
        "",
        "export function actionLockKey(actionName: string, objectId: string): string {",
        "  return `${actionName}:${objectId}`;",
        "}",
        "",
        "export function createInFlightActionLock(): InFlightActionLock {",
        "  const inFlight = new Map<string, Promise<unknown>>();",
        "  return {",
        "    run<T>(key: string, task: () => Promise<T>): Promise<T> {",
        "      if (inFlight.has(key)) return inFlight.get(key) as Promise<T>;",
        "      const promise = Promise.resolve().then(task).finally(() => {",
        "        if (inFlight.get(key) === promise) inFlight.delete(key);",
        "      });",
        "      inFlight.set(key, promise);",
        "      return promise;",
        "    },",
        "    isLocked(key: string): boolean {",
        "      return inFlight.has(key);",
        "    },",
        "    clear(key?: string): void {",
        "      if (key === undefined) inFlight.clear();",
        "      else inFlight.delete(key);",
        "    },",
        "  };",
        "}",
        "",
        "function defaultSleep(delayMs: number): Promise<void> {",
        "  return new Promise((resolve) => setTimeout(resolve, delayMs));",
        "}",
        "",
        "function retryDelayMs(attempt: number, options: RetryWithBackoffOptions): number {",
        "  const base = options.baseDelayMs ?? 250;",
        "  const max = options.maxDelayMs ?? 4000;",
        "  const jitterRatio = options.jitterRatio ?? 0.2;",
        "  const exponential = Math.min(max, base * 2 ** Math.max(0, attempt - 1));",
        "  const jitter = exponential * jitterRatio * Math.random();",
        "  return Math.round(exponential + jitter);",
        "}",
        "",
        "export async function retryWithBackoff<T>(",
        "  operation: () => Promise<T>,",
        "  options: RetryWithBackoffOptions = {},",
        "): Promise<T> {",
        "  const maxAttempts = options.maxAttempts ?? 3;",
        "  let attempt = 0;",
        "  while (true) {",
        "    try {",
        "      return await operation();",
        "    } catch (error) {",
        "      attempt += 1;",
        "      const normalized = normalizeFoundryLiteError(error);",
        "      const shouldRetry = options.shouldRetry?.(normalized, attempt) ?? normalized.retryable;",
        "      if (!shouldRetry || attempt >= maxAttempts) throw error;",
        "      const delayMs = retryDelayMs(attempt, options);",
        "      options.onRetry?.({ attempt, delayMs, error: normalized });",
        "      await (options.sleep ?? defaultSleep)(delayMs);",
        "    }",
        "  }",
        "}",
        "",
        "export async function collectCursorPages<TPage, TItem = unknown>(",
        "  fetchPage: (cursor: string | null) => Promise<TPage>,",
        "  options: CursorCollectOptions<TPage, TItem> = {},",
        "): Promise<TItem[]> {",
        "  const getItems = options.getItems ?? ((page) => (page as { items?: TItem[] }).items ?? []);",
        "  const getNextCursor = options.getNextCursor ?? (",
        "    (page) => (page as { nextCursor?: string | null }).nextCursor ?? null",
        "  );",
        "  const maxPages = options.maxPages ?? 100;",
        "  const items: TItem[] = [];",
        "  let cursor = options.initialCursor ?? null;",
        "  for (let pageNumber = 0; pageNumber < maxPages; pageNumber += 1) {",
        "    const page = await fetchPage(cursor);",
        "    items.push(...getItems(page));",
        "    cursor = getNextCursor(page) ?? null;",
        "    if (!cursor) return items;",
        "  }",
        "  throw new FoundryLiteApiError(",
        "    0,",
        '    "CURSOR_LIMIT_EXCEEDED",',
        '    "Cursor pagination exceeded maxPages",',
        "    { maxPages },",
        "    null,",
        "    false,",
        "  );",
        "}",
        "",
        "function operationStatus(snapshot: unknown): string | null {",
        "  if (typeof snapshot !== 'object' || snapshot === null) return null;",
        "  const source = snapshot as { status?: unknown; state?: unknown; phase?: unknown };",
        "  const value = source.status ?? source.state ?? source.phase;",
        "  return typeof value === 'string' ? value.toLowerCase() : null;",
        "}",
        "",
        "function isDefaultTerminalOperation(snapshot: unknown): boolean {",
        "  const status = operationStatus(snapshot);",
        "  return [",
        "    'succeeded',",
        "    'success',",
        "    'completed',",
        "    'complete',",
        "    'failed',",
        "    'failure',",
        "    'cancelled',",
        "    'canceled',",
        "    'aborted',",
        "  ].includes(status ?? '');",
        "}",
        "",
        "export async function pollFoundryLiteOperation<TSnapshot>(",
        "  fetchSnapshot: (metadata: { attempt: number }) => Promise<TSnapshot>,",
        "  options: PollFoundryLiteOperationOptions<TSnapshot> = {},",
        "): Promise<TSnapshot> {",
        "  const maxAttempts = options.maxAttempts ?? 120;",
        "  const intervalMs = options.intervalMs ?? 1000;",
        "  const isTerminal = options.isTerminal ?? isDefaultTerminalOperation;",
        "  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {",
        "    const snapshot = await fetchSnapshot({ attempt });",
        "    const terminal = isTerminal(snapshot);",
        "    options.onSnapshot?.({ attempt, snapshot, isTerminal: terminal });",
        "    if (terminal) return snapshot;",
        "    if (attempt < maxAttempts) await (options.sleep ?? defaultSleep)(intervalMs);",
        "  }",
        "  throw new FoundryLiteApiError(",
        "    0,",
        '    "POLLING_LIMIT_EXCEEDED",',
        '    "Operation polling exceeded maxAttempts",',
        "    { maxAttempts },",
        "    null,",
        "    false,",
        "  );",
        "}",
        "",
        "export async function* streamFoundryLiteOperationEvents<",
        "  TEvent extends FoundryLiteOperationStreamEvent = FoundryLiteOperationStreamEvent,",
        ">(",
        "  path: string,",
        "  options: StreamFoundryLiteOperationEventsOptions<TEvent> = {},",
        "): AsyncGenerator<TEvent, void, unknown> {",
        "  const fetcher = options.fetchImpl ?? fetch;",
        "  const requestId = options.requestIdFactory?.() ?? createRequestId('stream');",
        "  const response = await fetcher(foundryLiteStreamUrl(path, options.baseUrl), {",
        "    method: options.method ?? 'GET',",
        "    signal: options.signal,",
        "    body: options.body ?? null,",
        "    headers: {",
        "      Accept: 'text/event-stream',",
        "      ...options.headers,",
        "      ...requestContextHeaders(options.context ?? {}),",
        "      'X-Request-ID': requestId,",
        "      ...(await authorizationHeader({ ...options, baseUrl: options.baseUrl ?? '' })),",
        "    },",
        "  });",
        "  const responseRequestId = response.headers?.get?.('X-Request-ID') ?? requestId;",
        "  if (!response.ok) {",
        "    let body: unknown = {};",
        "    try {",
        "      body = await response.json();",
        "    } catch {",
        "      body = {};",
        "    }",
        "    throw apiErrorFromResponse(body, response.status, responseRequestId);",
        "  }",
        "  options.onOpen?.({ path, status: response.status, ok: true, requestId: responseRequestId });",
        "  if (!response.body?.getReader) {",
        "    throw new FoundryLiteApiError(",
        "      0,",
        "      'STREAM_BODY_UNAVAILABLE',",
        "      'Operation event stream response body is unavailable',",
        "      { path },",
        "      responseRequestId,",
        "      true,",
        "    );",
        "  }",
        "  const reader = response.body.getReader();",
        "  const decoder = new TextDecoder();",
        "  let buffer = '';",
        "  try {",
        "    while (true) {",
        "      const { value, done } = await reader.read();",
        "      if (done) break;",
        "      buffer += decoder.decode(value, { stream: true });",
        "      const parsed = parseFoundryLiteEventFrames(buffer, options.parseEvent);",
        "      buffer = parsed.remainder;",
        "      for (const event of parsed.events) {",
        "        options.onEvent?.({",
        "          event,",
        "          id: event.id ?? null,",
        "          eventType: event.eventType ?? null,",
        "          retryMs: event.retryMs ?? null,",
        "        });",
        "        yield event;",
        "      }",
        "    }",
        "    buffer += decoder.decode();",
        "    const parsed = parseFoundryLiteEventFrames(`${buffer}\\n\\n`, options.parseEvent);",
        "    for (const event of parsed.events) {",
        "      options.onEvent?.({",
        "        event,",
        "        id: event.id ?? null,",
        "        eventType: event.eventType ?? null,",
        "        retryMs: event.retryMs ?? null,",
        "      });",
        "      yield event;",
        "    }",
        "  } finally {",
        "    reader.releaseLock?.();",
        "  }",
        "}",
        "",
        "function foundryLiteStreamUrl(path: string, baseUrl: string = ''): string {",
        "  if (path.startsWith('http://') || path.startsWith('https://')) return path;",
        "  return `${baseUrl}${path}`;",
        "}",
        "",
        "function parseFoundryLiteEventFrames<",
        "  TEvent extends FoundryLiteOperationStreamEvent,",
        ">(",
        "  buffer: string,",
        "  parseEvent: StreamFoundryLiteOperationEventsOptions<TEvent>['parseEvent'],",
        "): { events: TEvent[]; remainder: string } {",
        "  const normalized = buffer.replace(/\\r\\n/g, '\\n');",
        "  const frames = normalized.split('\\n\\n');",
        "  const remainder = frames.pop() ?? '';",
        "  const events: TEvent[] = [];",
        "  for (const frame of frames) {",
        "    const event = parseFoundryLiteEventFrame(frame, parseEvent);",
        "    if (event) events.push(event);",
        "  }",
        "  return { events, remainder };",
        "}",
        "",
        "function parseFoundryLiteEventFrame<",
        "  TEvent extends FoundryLiteOperationStreamEvent,",
        ">(",
        "  frame: string,",
        "  parseEvent: StreamFoundryLiteOperationEventsOptions<TEvent>['parseEvent'],",
        "): TEvent | null {",
        "  let id: string | null = null;",
        "  let eventType: string | null = null;",
        "  let retryMs: number | null = null;",
        "  const dataLines: string[] = [];",
        "  for (const line of frame.split('\\n')) {",
        "    if (!line || line.startsWith(':')) continue;",
        "    const separator = line.indexOf(':');",
        "    const field = separator === -1 ? line : line.slice(0, separator);",
        "    let value = separator === -1 ? '' : line.slice(separator + 1);",
        "    if (value.startsWith(' ')) value = value.slice(1);",
        "    if (field === 'id') id = value;",
        "    else if (field === 'event') eventType = value;",
        "    else if (field === 'retry') retryMs = Number.isFinite(Number(value)) ? Number(value) : null;",
        "    else if (field === 'data') dataLines.push(value);",
        "  }",
        "  const raw = dataLines.join('\\n');",
        "  if (!raw && id === null && eventType === null) return null;",
        "  const metadata = { id, eventType, retryMs };",
        "  if (parseEvent) return parseEvent(raw, metadata);",
        "  return defaultFoundryLiteStreamEvent(raw, metadata) as TEvent;",
        "}",
        "",
        "function defaultFoundryLiteStreamEvent(",
        "  raw: string,",
        "  metadata: { id: string | null; eventType: string | null; retryMs: number | null },",
        "): FoundryLiteOperationStreamEvent {",
        "  let payload: unknown = raw;",
        "  if (raw) {",
        "    try {",
        "      payload = JSON.parse(raw);",
        "    } catch {",
        "      payload = raw;",
        "    }",
        "  }",
        "  return { ...metadata, payload, raw };",
        "}",
        "",
        "export function groupAdminCapabilities(",
        "  overview: AdminReadinessOverview | null | undefined,",
        "): AdminCapabilityGroups {",
        "  const groups = emptyAdminCapabilityGroups();",
        "  for (const capability of overview?.capabilities ?? []) {",
        "    groups[groupKeyForAdminStatus(capability.status)].push(capability);",
        "  }",
        "  return groups;",
        "}",
        "",
        "export function adminCapabilityView(capability: AdminOperationCapability): AdminCapabilityView {",
        "  const actionKind = adminCapabilityActionKind(capability);",
        "  const isBrowserRunnable = actionKind === 'browser_action' && capability.canStartFromBrowser !== false;",
        "  const isWorkerEntrypoint = actionKind === 'worker_entrypoint';",
        "  const isCliOnly = actionKind === 'cli_command';",
        "  const isRunbookOnly = actionKind === 'runbook_step';",
        "  const isFuture = actionKind === 'future';",
        "  return {",
        "    capability,",
        "    status: capability.status,",
        "    badge: adminCapabilityBadge(capability.status),",
        "    primarySurface: capability.sdkSurface ?? capability.command ?? capability.apiRoute,",
        "    actionKind,",
        "    canRenderActionButton: isBrowserRunnable,",
        "    isBrowserRunnable,",
        "    isWorkerEntrypoint,",
        "    isCliOnly,",
        "    isRunbookOnly,",
        "    isFuture,",
        "    executionSurface: capability.executionSurface,",
        "    requiresApproval: capability.requiresApproval,",
        "    operatorChecklist: capability.operatorChecklist ?? [],",
        "    blockingReason: capability.blockingReason ?? null,",
        "    disabledReason: isBrowserRunnable",
        "      ? null",
        "      : (capability.blockingReason ?? adminCapabilityDisabledReason(capability)),",
        "  };",
        "}",
        "",
        "export function adminReadinessScreen(",
        "  overview: AdminReadinessOverview | null | undefined,",
        "): AdminReadinessScreen {",
        "  const capabilityGroups = groupAdminCapabilities(overview);",
        "  const capabilityViews = (overview?.capabilities ?? []).map(adminCapabilityView);",
        "  const browserRunnableCapabilityViews = capabilityViews.filter(",
        "    (capability) => capability.isBrowserRunnable,",
        "  );",
        "  return {",
        "    overview: overview ?? null,",
        "    capabilityGroups,",
        "    capabilityViews,",
        "    browserRunnableCapabilityViews,",
        "    blockedCapabilityViews: capabilityViews.filter((capability) => !capability.isBrowserRunnable),",
        "    workerEntrypointCapabilityViews: capabilityViews.filter((capability) => capability.isWorkerEntrypoint),",
        "    cliOnlyCapabilityViews: capabilityViews.filter((capability) => capability.isCliOnly),",
        "    runbookOnlyCapabilityViews: capabilityViews.filter((capability) => capability.isRunbookOnly),",
        "    futureCapabilityViews: capabilityViews.filter((capability) => capability.isFuture),",
        "    canPublishOutbox: capabilityGroups.apiAvailable.some(",
        "      (capability) => capability.id === 'bounded-outbox-publish',",
        "    ),",
        "    hasCliOnlyWork: capabilityGroups.cliOnly.length > 0,",
        "    hasWorkerEntrypoints: capabilityGroups.workerEntrypoints.length > 0,",
        "    hasRunbookOnlyWork: capabilityGroups.runbookOnly.length > 0,",
        "    hasFutureWork: capabilityGroups.future.length > 0,",
        "  };",
        "}",
        "",
        "export function adminTaskView(task: AdminOperationTask): AdminTaskView {",
        "  const canRenderActionButton = task.canStartFromBrowser === true;",
        "  const canShowCommand = task.executionSurface === 'worker_entrypoint' ||",
        "    task.executionSurface === 'cli' ||",
        "    task.executionSurface === 'runbook';",
        "  const requiresBackendSurface = Boolean(task.requiredBackendSurface);",
        "  return {",
        "    task,",
        "    area: task.area,",
        "    badge: adminTaskBadge(task),",
        "    primarySurface: task.primarySurface,",
        "    canRenderActionButton,",
        "    canShowCommand,",
        "    requiresOperatorApproval: task.requiresApproval,",
        "    requiresBackendSurface,",
        "    disabledReason: canRenderActionButton ? null : adminTaskDisabledReason(task),",
        "    checklist: task.operatorChecklist ?? [],",
        "  };",
        "}",
        "",
        "export function adminTaskPlanScreen(",
        "  plan: AdminTaskPlan | null | undefined,",
        "): AdminTaskPlanScreen {",
        "  const taskViews = (plan?.tasks ?? []).map(adminTaskView);",
        "  const browserRunnableTaskViews = taskViews.filter((view) => view.canRenderActionButton);",
        "  const operatorRequiredTaskViews = taskViews.filter((view) => view.requiresOperatorApproval);",
        "  const futureBackendSurfaceTaskViews = taskViews.filter((view) => view.requiresBackendSurface);",
        "  return {",
        "    plan: plan ?? null,",
        "    taskViews,",
        "    browserRunnableTaskViews,",
        "    operatorRequiredTaskViews,",
        "    futureBackendSurfaceTaskViews,",
        "    workerTaskViews: taskViews.filter((view) => view.area === 'worker'),",
        "    migrationTaskViews: taskViews.filter((view) => view.area === 'migration'),",
        "    bootstrapTaskViews: taskViews.filter((view) => view.area === 'bootstrap'),",
        "    hasBrowserRunnableTasks: browserRunnableTaskViews.length > 0,",
        "    hasOperatorRequiredTasks: operatorRequiredTaskViews.length > 0,",
        "    hasFutureBackendSurfaces: futureBackendSurfaceTaskViews.length > 0,",
        "  };",
        "}",
        "",
        "export function adminOperationsBoard(",
        "  overview: AdminReadinessOverview | null | undefined,",
        "  plan: AdminTaskPlan | null | undefined,",
        "): AdminOperationsBoard {",
        "  const readiness = adminReadinessScreen(overview);",
        "  const taskPlan = adminTaskPlanScreen(plan);",
        "  const operatorCommandTaskViews = taskPlan.taskViews.filter((view) => view.canShowCommand);",
        "  const futureTaskViews = taskPlan.taskViews.filter(",
        "    (view) => view.task.status === 'future' || view.area === 'workspace',",
        "  );",
        "  return {",
        "    overview: overview ?? null,",
        "    plan: plan ?? null,",
        "    readiness,",
        "    taskPlan,",
        "    browserRunnableTaskViews: taskPlan.browserRunnableTaskViews,",
        "    operatorCommandTaskViews,",
        "    migrationTaskViews: taskPlan.migrationTaskViews,",
        "    workerTaskViews: taskPlan.workerTaskViews,",
        "    bootstrapTaskViews: taskPlan.bootstrapTaskViews,",
        "    futureTaskViews,",
        "    commandRows: adminTaskCommandRows(operatorCommandTaskViews),",
        "    evidenceTaskViews: taskPlan.taskViews.filter((view) => Boolean(view.task.evidencePath)),",
        "    requiredBackendSurfaces: groupAdminRequiredBackendSurfaces(",
        "      taskPlan.futureBackendSurfaceTaskViews,",
        "    ),",
        "    hasBrowserRunnableTasks: taskPlan.hasBrowserRunnableTasks,",
        "    hasOperatorCommands: operatorCommandTaskViews.length > 0,",
        "    hasRequiredBackendSurfaces: taskPlan.hasFutureBackendSurfaces,",
        "  };",
        "}",
        "",
        "function adminTaskCommandRows(taskViews: AdminTaskView[]): AdminTaskCommandRow[] {",
        "  const rows: AdminTaskCommandRow[] = [];",
        "  for (const view of taskViews) {",
        "    const command = view.task.command;",
        "    if (!command) continue;",
        "    rows.push({",
        "      task: view.task,",
        "      view,",
        "      command,",
        "      evidencePath: view.task.evidencePath ?? null,",
        "      disabledReason: view.disabledReason,",
        "    });",
        "  }",
        "  return rows;",
        "}",
        "",
        "function groupAdminRequiredBackendSurfaces(",
        "  taskViews: AdminTaskView[],",
        "): AdminRequiredBackendSurface[] {",
        "  const grouped = new Map<string, AdminTaskView[]>();",
        "  for (const view of taskViews) {",
        "    const surface = view.task.requiredBackendSurface;",
        "    if (!surface) continue;",
        "    const views = grouped.get(surface) ?? [];",
        "    views.push(view);",
        "    grouped.set(surface, views);",
        "  }",
        "  return Array.from(grouped.entries()).map(([surface, taskViews]) => ({",
        "    surface,",
        "    taskViews,",
        "    taskCount: taskViews.length,",
        "  }));",
        "}",
        "",
        "function adminTaskBadge(task: AdminOperationTask): string {",
        "  switch (task.executionSurface) {",
        "    case 'browser_sdk':",
        "      return 'Browser SDK';",
        "    case 'worker_entrypoint':",
        "      return 'Worker command';",
        "    case 'cli':",
        "      return 'CLI command';",
        "    case 'runbook':",
        "      return 'Runbook';",
        "    case 'future':",
        "      return 'Future surface';",
        "  }",
        "}",
        "",
        "function adminTaskDisabledReason(task: AdminOperationTask): string {",
        "  if (task.blockingReason) return task.blockingReason;",
        "  if (task.requiredBackendSurface) return `Requires ${task.requiredBackendSurface}.`;",
        "  return 'This admin task cannot be started from the browser.';",
        "}",
        "",
        "function adminCapabilityActionKind(capability: AdminOperationCapability): AdminCapabilityActionKind {",
        "  switch (capability.status) {",
        "    case 'api_available':",
        "      return capability.sdkSurface ? 'browser_action' : 'api_without_sdk';",
        "    case 'worker_entrypoint':",
        "      return 'worker_entrypoint';",
        "    case 'cli_only':",
        "      return 'cli_command';",
        "    case 'runbook_only':",
        "      return 'runbook_step';",
        "    case 'future':",
        "      return 'future';",
        "  }",
        "}",
        "",
        "function adminCapabilityBadge(status: AdminCapabilityStatus): string {",
        "  switch (status) {",
        "    case 'api_available':",
        "      return 'API available';",
        "    case 'worker_entrypoint':",
        "      return 'Worker entrypoint';",
        "    case 'cli_only':",
        "      return 'CLI only';",
        "    case 'runbook_only':",
        "      return 'Runbook only';",
        "    case 'future':",
        "      return 'Future';",
        "  }",
        "}",
        "",
        "function adminCapabilityDisabledReason(capability: AdminOperationCapability): string {",
        "  switch (capability.status) {",
        "    case 'worker_entrypoint':",
        "      return 'This capability has a worker entrypoint but no browser-safe control surface yet.';",
        "    case 'cli_only':",
        "      return 'This capability is CLI-only and should not be rendered as a browser action button.';",
        "    case 'runbook_only':",
        "      return 'This capability is documented as a runbook step, not a browser action.';",
        "    case 'future':",
        "      return capability.nextSurface ?? 'This capability is future work and is not currently executable.';",
        "    case 'api_available':",
        "      return capability.sdkSurface ? '' : 'This API-backed capability has no generated SDK surface yet.';",
        "  }",
        "}",
        "",
        "function emptyAdminCapabilityGroups(): AdminCapabilityGroups {",
        "  return {",
        "    apiAvailable: [],",
        "    workerEntrypoints: [],",
        "    cliOnly: [],",
        "    runbookOnly: [],",
        "    future: [],",
        "  };",
        "}",
        "",
        "function groupKeyForAdminStatus(status: AdminCapabilityStatus): keyof AdminCapabilityGroups {",
        "  switch (status) {",
        "    case 'api_available':",
        "      return 'apiAvailable';",
        "    case 'worker_entrypoint':",
        "      return 'workerEntrypoints';",
        "    case 'cli_only':",
        "      return 'cliOnly';",
        "    case 'runbook_only':",
        "      return 'runbookOnly';",
        "    case 'future':",
        "      return 'future';",
        "  }",
        "}",
        "",
        "function mediaBlobPart(file: ArrayBuffer | Uint8Array): BlobPart {",
        "  if (file instanceof ArrayBuffer) return file;",
        "  const copy = new Uint8Array(file.byteLength);",
        "  copy.set(file);",
        "  return copy.buffer as ArrayBuffer;",
        "}",
        "",
        "function mediaUploadFormData(payload: MediaUploadRequest): FormData {",
        "  const form = new FormData();",
        "  const suppliedMimeType =",
        "    payload.suppliedMimeType ??",
        "    (payload.file instanceof Blob ? payload.file.type : 'application/octet-stream');",
        "  const filePart = payload.file instanceof Blob ? payload.file : new Blob([mediaBlobPart(payload.file)], {",
        "    type: suppliedMimeType,",
        "  });",
        "  form.append('logicalPath', payload.logicalPath);",
        "  form.append('schemaType', payload.schemaType);",
        "  form.append('format', payload.format);",
        "  form.append('suppliedMimeType', suppliedMimeType);",
        "  form.append('securityEnvelope', JSON.stringify(payload.securityEnvelope ?? {}));",
        "  if (payload.probeMetadata !== undefined && payload.probeMetadata !== null) {",
        "    form.append('probeMetadata', JSON.stringify(payload.probeMetadata));",
        "  }",
        "  const filename = payload.fileName ?? payload.logicalPath.split('/').pop() ?? 'upload.bin';",
        "  form.append('file', filePart, filename);",
        "  return form;",
        "}",
        "",
        "function sourceFilePart(file: Blob | ArrayBuffer | Uint8Array, suppliedMimeType: string): Blob {",
        "  return file instanceof Blob ? file : new Blob([mediaBlobPart(file)], { type: suppliedMimeType });",
        "}",
        "",
        "function sourceCsvUploadFormData(payload: SourceCsvUploadRequest): FormData {",
        "  const form = new FormData();",
        "  const suppliedMimeType = payload.file instanceof Blob ? payload.file.type || 'text/csv' : 'text/csv';",
        "  form.append('sourceName', payload.sourceName);",
        "  form.append('displayName', payload.displayName);",
        "  form.append('datasetRef', payload.datasetRef);",
        "  if (payload.syncName !== undefined && payload.syncName !== null) form.append('syncName', payload.syncName);",
        "  form.append('primaryKey', JSON.stringify(payload.primaryKey ?? []));",
        "  form.append('file', sourceFilePart(payload.file, suppliedMimeType), payload.fileName ?? 'upload.csv');",
        "  return form;",
        "}",
        "",
        "function sourceBatchFileUploadFormData(payload: SourceBatchFileUploadRequest): FormData {",
        "  const form = new FormData();",
        "  const manifest = {",
        "    sourceName: payload.sourceName,",
        "    displayName: payload.displayName,",
        "    syncName: payload.syncName ?? null,",
        "    files: payload.files.map((item) => ({ fileName: item.fileName, datasetRef: item.datasetRef })),",
        "  };",
        "  form.append('manifest', JSON.stringify(manifest));",
        "  for (const item of payload.files) {",
        "    const suppliedMimeType = item.file instanceof Blob ? item.file.type || 'text/csv' : 'text/csv';",
        "    form.append('files', sourceFilePart(item.file, suppliedMimeType), item.fileName);",
        "  }",
        "  return form;",
        "}",
        "",
        "function sourceMediaUploadFormData(payload: SourceMediaUploadRequest): FormData {",
        "  const form = mediaUploadFormData(payload);",
        "  form.append('sourceName', payload.sourceName);",
        "  form.append('displayName', payload.displayName);",
        "  form.append('mediaSetId', payload.mediaSetId);",
        "  return form;",
        "}",
        "",
        "function parseObjectSubscriptionPayload<TItem>(raw: string): ObjectSubscriptionEvent<TItem> {",
        "  if (!raw) {",
        "    return { event: 'error', error: { message: 'empty subscription event' } };",
        "  }",
        "  try {",
        "    return JSON.parse(raw) as ObjectSubscriptionEvent<TItem>;",
        "  } catch (error) {",
        "    return {",
        "      event: 'error',",
        "      error: {",
        "        message: 'invalid subscription event',",
        "        raw,",
        "        parseError: error instanceof Error ? error.message : String(error),",
        "      },",
        "    };",
        "  }",
        "}",
        "",
        "function objectSubscriptionBody(",
        "  payload: ObjectSubscriptionRequest,",
        "  options: ObjectSubscriptionOptions,",
        "): ObjectSubscriptionRequest {",
        "  const body: ObjectSubscriptionRequest = { ...payload };",
        "  if (options.properties !== undefined) body.properties = [...options.properties];",
        "  if (options.pageSize !== undefined) body.pageSize = options.pageSize;",
        "  if (options.lastSeenObjectChangeSequence !== undefined) {",
        "    body.lastSeenObjectChangeSequence = options.lastSeenObjectChangeSequence;",
        "  }",
        "  if (options.maxEvents !== undefined) body.maxEvents = options.maxEvents;",
        "  if (options.pollIntervalSeconds !== undefined) body.pollIntervalSeconds = options.pollIntervalSeconds;",
        "  return body;",
        "}",
        "",
        "function objectSubscriptionStreamOptions<TItem = GenericObject>(",
        "  clientOptions: FoundryLiteClientOptions,",
        "  payload: ObjectSubscriptionRequest,",
        "  options: ObjectSubscriptionOptions,",
        "): StreamFoundryLiteOperationEventsOptions<ObjectSubscriptionStreamEvent<TItem>> {",
        "  return {",
        "    baseUrl: clientOptions.baseUrl,",
        "    token: clientOptions.token,",
        "    tokenProvider: clientOptions.tokenProvider,",
        "    fetchImpl: clientOptions.fetchImpl,",
        "    context: clientOptions.context,",
        "    requestIdFactory: clientOptions.requestIdFactory,",
        "    signal: options.signal,",
        "    method: 'POST',",
        "    headers: { ...(clientOptions.headers ?? {}), 'Content-Type': 'application/json' },",
        "    body: JSON.stringify(objectSubscriptionBody(payload, options)),",
        "    parseEvent: (raw, metadata) => ({",
        "      ...metadata,",
        "      payload: parseObjectSubscriptionPayload<TItem>(raw),",
        "      raw,",
        "    }),",
        "  };",
        "}",
        "",
        "async function* streamObjectSubscription<TItem = GenericObject>(",
        "  clientOptions: FoundryLiteClientOptions,",
        "  objectType: string,",
        "  payload: ObjectSubscriptionRequest = {},",
        "  options: ObjectSubscriptionOptions = {},",
        "): AsyncGenerator<ObjectSubscriptionStreamEvent<TItem>, void, unknown> {",
        "  const transport = options.transport ?? 'auto';",
        "  const path = `/api/objects/${encodeURIComponent(objectType)}/subscriptions/stream`;",
        "  let resumeCursor = options.lastSeenObjectChangeSequence;",
        "  const maxAttempts = options.reconnect === false ? 1 : Math.max(1, (options.maxReconnectAttempts ?? 1) + 1);",
        "  if (transport !== 'sse') {",
        "    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {",
        "      try {",
        "        const attemptOptions = objectSubscriptionOptionsWithCursor(options, resumeCursor);",
        "        for await (const event of streamObjectSubscriptionWebSocket<TItem>(",
        "          clientOptions,",
        "          objectType,",
        "          payload,",
        "          attemptOptions,",
        "        )) {",
        "          resumeCursor = subscriptionWatermark(event.payload, resumeCursor);",
        "          yield event;",
        "        }",
        "        return;",
        "      } catch (error) {",
        "        if (!isWebSocketSubscriptionFallbackAllowed(error)) throw error;",
        "        if (attempt + 1 < maxAttempts) continue;",
        "        if (transport === 'websocket') throw error;",
        "      }",
        "    }",
        "  }",
        "  const sseOptions = objectSubscriptionOptionsWithCursor(options, resumeCursor);",
        "  yield* streamFoundryLiteOperationEvents<ObjectSubscriptionStreamEvent<TItem>>(",
        "    path,",
        "    objectSubscriptionStreamOptions<TItem>(clientOptions, payload, sseOptions),",
        "  );",
        "}",
        "",
        "async function* streamObjectSubscriptionWebSocket<TItem = GenericObject>(",
        "  clientOptions: FoundryLiteClientOptions,",
        "  objectType: string,",
        "  payload: ObjectSubscriptionRequest,",
        "  options: ObjectSubscriptionOptions,",
        "): AsyncGenerator<ObjectSubscriptionStreamEvent<TItem>, void, unknown> {",
        "  const WebSocketCtor = options.webSocketImpl ?? globalThis.WebSocket;",
        "  if (!WebSocketCtor) {",
        "    throw new FoundryLiteApiError(0, 'WEBSOCKET_UNAVAILABLE', 'WebSocket is unavailable', {}, null, true);",
        "  }",
        "  const token = clientOptions.tokenProvider ? await clientOptions.tokenProvider() : clientOptions.token;",
        "  const protocols = token ? ['foundry-lite', `bearer.${token}`] : ['foundry-lite'];",
        (
            "  const socket = new WebSocketCtor("
            "objectSubscriptionWebSocketUrl(objectType, clientOptions.baseUrl), protocols);"
        ),
        "  const body = JSON.stringify(objectSubscriptionBody(payload, options));",
        "  const queueLimit = options.backpressureLimit ?? 1000;",
        "  const queue: string[] = [];",
        "  let notify: (() => void) | null = null;",
        "  let closed = false;",
        "  let failure: FoundryLiteApiError | null = null;",
        "  const wake = () => { const current = notify; notify = null; current?.(); };",
        "  socket.onopen = () => socket.send(body);",
        "  socket.onmessage = (event) => {",
        "    if (queue.length >= queueLimit) {",
        "      failure = new FoundryLiteApiError(",
        "        0,",
        "        'BACKPRESSURE_LIMIT_EXCEEDED',",
        "        'Object subscription backpressure limit exceeded',",
        "        { limit: queueLimit },",
        "        null,",
        "        false,",
        "      );",
        "      socket.close();",
        "      wake();",
        "      return;",
        "    }",
        "    queue.push(String(event.data));",
        "    wake();",
        "  };",
        (
            "  socket.onerror = () => { failure = new FoundryLiteApiError("
            "0, 'WEBSOCKET_ERROR', 'WebSocket subscription failed', {}, null, true); wake(); };"
        ),
        "  socket.onclose = () => { closed = true; wake(); };",
        "  options.signal?.addEventListener('abort', () => socket.close(), { once: true });",
        "  // Close the socket on any generator finalization, including an early",
        "  // consumer `break`/`return`, so the subscription never leaks a socket.",
        "  try {",
        "    while (!closed || queue.length > 0) {",
        "      if (queue.length === 0) {",
        "        if (failure) throw failure;",
        "        await new Promise<void>((resolve) => { notify = resolve; });",
        "        continue;",
        "      }",
        "      const raw = String(queue.shift());",
        "      const payloadEvent = parseObjectSubscriptionPayload<TItem>(raw);",
        "      if (payloadEvent.event === 'error' && isTerminalSubscriptionError(payloadEvent.error)) {",
        "        const code = String(payloadEvent.error.code);",
        "        const status = code === 'RATE_LIMITED' ? 429 : 403;",
        "        throw new FoundryLiteApiError(",
        "          status,",
        "          code,",
        "          String(payloadEvent.error.message ?? code),",
        "          payloadEvent.error,",
        "          null,",
        "          code === 'RATE_LIMITED',",
        "        );",
        "      }",
        "      yield { id: null, eventType: payloadEvent.event, retryMs: null, payload: payloadEvent, raw };",
        "    }",
        "    if (failure) throw failure;",
        "  } finally {",
        "    socket.close();",
        "  }",
        "}",
        "",
        "function objectSubscriptionOptionsWithCursor(",
        "  options: ObjectSubscriptionOptions,",
        "  cursor: number | undefined,",
        "): ObjectSubscriptionOptions {",
        "  if (cursor === undefined || cursor === null) return options;",
        "  return { ...options, lastSeenObjectChangeSequence: cursor };",
        "}",
        "",
        "function subscriptionWatermark<TItem>(",
        "  payload: ObjectSubscriptionEvent<TItem>,",
        "  current: number | undefined,",
        "): number | undefined {",
        (
            "  const watermark = 'watermark' in payload && typeof payload.watermark === 'number' "
            "? payload.watermark : undefined;"
        ),
        "  if (watermark === undefined) return current;",
        "  if (current === undefined || watermark > current) return watermark;",
        "  return current;",
        "}",
        "",
        "function objectSubscriptionWebSocketUrl(objectType: string, baseUrl = ''): string {",
        "  const httpUrl = `${baseUrl}/api/objects/${encodeURIComponent(objectType)}/subscriptions/ws`;",
        "  if (httpUrl.startsWith('https://')) return `wss://${httpUrl.slice('https://'.length)}`;",
        "  if (httpUrl.startsWith('http://')) return `ws://${httpUrl.slice('http://'.length)}`;",
        "  const protocol = globalThis.location?.protocol === 'https:' ? 'wss:' : 'ws:';",
        "  const host = globalThis.location?.host ?? '';",
        "  return `${protocol}//${host}${httpUrl}`;",
        "}",
        "",
        "function isWebSocketSubscriptionFallbackAllowed(error: unknown): boolean {",
        "  const normalized = normalizeFoundryLiteError(error);",
        "  return !isTerminalSubscriptionError(normalized) && ![401, 403, 429].includes(normalized.status ?? 0);",
        "}",
        "",
        "function isTerminalSubscriptionError(error: { code?: string } | null | undefined): boolean {",
        "  return error?.code === 'PERMISSION_DENIED' || error?.code === 'RATE_LIMITED';",
        "}",
        "",
        "function osdkOAuthAuthorizeQuery(payload: OsdkOAuthAuthorizeRequest): string {",
        "  const params = new URLSearchParams();",
        "  params.set('clientId', payload.clientId);",
        "  params.set('redirectUri', payload.redirectUri);",
        "  params.set('codeChallenge', payload.codeChallenge);",
        "  params.set('codeChallengeMethod', payload.codeChallengeMethod ?? 'S256');",
        "  if (payload.scopes?.length) params.set('scope', payload.scopes.join(' '));",
        "  if (payload.state !== undefined && payload.state !== null) params.set('state', payload.state);",
        "  if (payload.resource) params.set('resource', payload.resource);",
        "  return params.toString();",
        "}",
        "",
        "function resourceListSuffix(options: ResourceListOptions = {}): string {",
        "  const params = new URLSearchParams();",
        "  if (options.projectId) params.set('projectId', options.projectId);",
        "  if (options.folderId) params.set('folderId', options.folderId);",
        "  if (options.includeTrashed !== undefined) params.set('includeTrashed', String(options.includeTrashed));",
        "  const query = params.toString();",
        "  return query ? `?${query}` : '';",
        "}",
        "",
    ]
    lines.extend(_ts_osdk_runtime_lines())
    lines += [
        "",
        (
            "export function createFoundryLiteClient"
            "(clientOptions: FoundryLiteClientOptions): FoundryLiteGeneratedClient {"
        ),
        "  const requestContext = snapshotRequestContext(clientOptions.context);",
        (
            "  async function fetchWithContext(path: string, init?: FoundryLiteRequestInit): "
            "Promise<{ response: Response; requestId: string }> {"
        ),
        "    const fetcher = clientOptions.fetchImpl ?? fetch;",
        "    const { requestId: explicitRequestId, ...requestInit } = init ?? {};",
        '    const requestId = explicitRequestId ?? clientOptions.requestIdFactory?.() ?? createRequestId("sdk");',
        "    const response = await fetcher(`${clientOptions.baseUrl}${path}`, {",
        "      ...requestInit,",
        "      headers: {",
        "        ...requestContextHeaders(requestContext),",
        '        "X-Request-ID": requestId,',
        "        ...(await authorizationHeader(clientOptions)),",
        "        ...(clientOptions.headers ?? {}),",
        "        ...(requestInit.headers ?? {}),",
        "      },",
        "    });",
        "    return { response, requestId };",
        "  }",
        "",
        "  async function requireSuccessfulResponse(path: string, response: Response, requestId: string) {",
        '    const responseRequestId = response.headers.get("X-Request-ID") ?? requestId;',
        "    if (!response.ok) {",
        "      const body = await response.json().catch(() => ({}));",
        "      const error = apiErrorFromResponse(body, response.status, responseRequestId);",
        "      clientOptions.onResponse?.({",
        "        path,",
        "        status: response.status,",
        "        ok: false,",
        "        requestId: error.requestId,",
        "        errorCode: error.code,",
        "        retryable: error.retryable,",
        "      });",
        "      throw error;",
        "    }",
        "    clientOptions.onResponse?.({ path, status: response.status, ok: true, requestId: responseRequestId });",
        "  }",
        "",
        "  async function request<T>(path: string, init?: FoundryLiteRequestInit): Promise<T> {",
        "    const { response, requestId } = await fetchWithContext(path, init);",
        "    await requireSuccessfulResponse(path, response, requestId);",
        "    const body = await response.json().catch(() => ({}));",
        "    return body as T;",
        "  }",
        "",
        "  async function requestBlob(path: string, init?: FoundryLiteRequestInit): Promise<Blob> {",
        "    const { response, requestId } = await fetchWithContext(path, init);",
        "    await requireSuccessfulResponse(path, response, requestId);",
        "    return response.blob();",
        "  }",
        "",
        "  return {",
        "    request,",
        "    requestContext,",
        "    system: {",
        "      health: () => request<SystemHealth>(`/healthz`),",
        "    },",
        "    datasets: {",
        "      list: () => request<Dataset[]>(`/api/datasets`),",
        "      versions: (namespace: string, name: string) =>",
        "        request<DatasetVersion[]>(",
        "          `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/versions`,",
        "        ),",
        "      preview: (namespace: string, name: string, options: DatasetPreviewOptions = {}) => {",
        "        const params = new URLSearchParams();",
        "        if (options.version !== undefined) params.set('version', options.version);",
        "        if (options.limit !== undefined) params.set('limit', String(options.limit));",
        "        const suffix = params.toString() ? `?${params.toString()}` : '';",
        "        return request<TabularRow[]>(",
        "          `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/preview${suffix}`,",
        "        );",
        "      },",
        "      inspect: (namespace: string, name: string, options: DatasetInspectOptions = {}) => {",
        "        const params = new URLSearchParams();",
        "        if (options.version !== undefined) params.set('version', String(options.version));",
        "        const suffix = params.toString() ? `?${params.toString()}` : '';",
        "        return request<DatasetInspectionPayload>(",
        "          `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/inspect${suffix}`,",
        "        );",
        "      },",
        "      aggregate: (namespace: string, name: string, payload: DatasetAggregateRequest) =>",
        "        request<DatasetAggregationResult>(",
        "          `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/aggregate`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      explore: (namespace: string, name: string, payload: DatasetExplorationQuery) =>",
        "        request<DatasetExplorationResult>(",
        "          `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}/explore`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      qualityChecks: {",
        "        list: (namespace: string, name: string) =>",
        "          request<DatasetQualityContractCheckList>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/checks`,"
        ),
        "          ),",
        ("        create: (namespace: string, name: string, payload: DatasetQualityContractCheckCreateRequest) =>"),
        "          request<DatasetQualityContractCheckCreateResult>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/checks`,"
        ),
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        (
            "        update: (namespace: string, name: string, checkId: string, "
            "payload: DatasetQualityContractCheckUpdateRequest) =>"
        ),
        "          request<DatasetQualityContractCheck>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/checks/${encodeURIComponent(checkId)}`,"
        ),
        "            {",
        '              method: "PATCH",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
        "      qualityContracts: {",
        (
            "        list: (namespace: string, name: string, "
            "options: DatasetQualityContractVersionListOptions = {}) => {"
        ),
        "          const params = new URLSearchParams();",
        "          if (options.limit !== undefined) params.set('limit', String(options.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<DatasetQualityContractVersionList>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/contracts${suffix}`,"
        ),
        "          );",
        "        },",
        (
            "        create: (namespace: string, name: string, "
            "payload: DatasetQualityContractVersionCreateRequest = {}) =>"
        ),
        "          request<DatasetQualityContractVersionCreateResult>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/contracts`,"
        ),
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        get: (namespace: string, name: string, contractVersionId: string) =>",
        "          request<DatasetQualityContractVersion>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/contracts/${encodeURIComponent(contractVersionId)}`,"
        ),
        "          ),",
        "        activate: (namespace: string, name: string, contractVersionId: string) =>",
        "          request<DatasetQualityContractVersion>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/contracts/${encodeURIComponent(contractVersionId)}/activate`,"
        ),
        '            { method: "POST" },',
        "          ),",
        "      },",
        "      qualityResults: {",
        "        list: (namespace: string, name: string, options: DatasetQualityResultHistoryOptions = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.limit !== undefined) params.set('limit', String(options.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<DatasetQualityResultHistory>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/results${suffix}`,"
        ),
        "          );",
        "        },",
        "        summary: (namespace: string, name: string, options: DatasetQualityResultSummaryOptions = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.latestLimit !== undefined) params.set('latest_limit', String(options.latestLimit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<DatasetQualityResultSummary>(",
        (
            "            `/api/datasets/${encodeURIComponent(namespace)}/${encodeURIComponent(name)}"
            "/quality-contract/results/summary${suffix}`,"
        ),
        "          );",
        "        },",
        "      },",
        "    },",
        "    sources: {",
        "      list: () => request<SourceConnection[]>(`/api/sources`),",
        "      get: (sourceName: string) => "
        "request<SourceConnection>(`/api/sources/${encodeURIComponent(sourceName)}`),",
        "      updateStatus: (",
        "        sourceName: string,",
        "        payload: SourceStatusUpdateRequest,",
        "        options: { idempotencyKey: string },",
        "      ) =>",
        "        request<SourceConnection>(`/api/sources/${encodeURIComponent(sourceName)}/status`, {",
        '          method: "PATCH",',
        "          headers: {",
        '            "Content-Type": "application/json",',
        ('            "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "sources.updateStatus"),'),
        "          },",
        "          body: JSON.stringify(payload),",
        "        }),",
        "      testConnection: (",
        "        sourceName: string,",
        "        payload: SourceConnectionTestRequest,",
        "        options: { idempotencyKey: string },",
        "      ) =>",
        "        request<SourceConnectionTestResult>(",
        "          `/api/sources/${encodeURIComponent(sourceName)}/connection-tests`,",
        "          {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "sources.testConnection"),'),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      listConnectionTests: (sourceName: string, options: { limit?: number } = {}) => {",
        "        const params = new URLSearchParams();",
        "        if (options.limit !== undefined) params.set('limit', String(options.limit));",
        "        const suffix = params.toString() ? `?${params.toString()}` : '';",
        "        return request<SourceConnectionTestResult[]>(",
        "          `/api/sources/${encodeURIComponent(sourceName)}/connection-tests${suffix}`",
        "        );",
        "      },",
        "      listEgressAttempts: (sourceName: string, options: { limit?: number } = {}) => {",
        "        const params = new URLSearchParams();",
        "        if (options.limit !== undefined) params.set('limit', String(options.limit));",
        "        const suffix = params.toString() ? `?${params.toString()}` : '';",
        "        return request<SourceEgressAttempt[]>(",
        "          `/api/sources/${encodeURIComponent(sourceName)}/egress-attempts${suffix}`",
        "        );",
        "      },",
        "      templates: {",
        "        list: () => request<SourceTemplate[]>(`/api/sources/templates`),",
        "      },",
        "      credentials: {",
        "        create: (payload: SourceCredentialCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceCredential>(`/api/sources/credentials`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.credentials.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: () => request<SourceCredential[]>(`/api/sources/credentials`),",
        "        get: (credentialName: string) =>",
        "          request<SourceCredential>(`/api/sources/credentials/${encodeURIComponent(credentialName)}`),",
        "      },",
        "      agents: {",
        "        register: (payload: SourceAgentRegisterRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceAgent>(`/api/sources/agents`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "sources.agents.register"),'),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: () => request<SourceAgent[]>(`/api/sources/agents`),",
        "        heartbeat: (agentId: string) =>",
        "          request<SourceAgent>(`/api/sources/agents/${encodeURIComponent(agentId)}/heartbeat`, {",
        '            method: "POST",',
        "          }),",
        "      },",
        "      networkPolicies: {",
        "        create: (payload: SourceNetworkPolicyCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceNetworkPolicy>(`/api/sources/network-policies`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.networkPolicies.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: () => request<SourceNetworkPolicy[]>(`/api/sources/network-policies`),",
        "      },",
        "      exploration: {",
        "        run: (payload: SourceExploreRequest) =>",
        "          request<SourceExploreResult>(`/api/sources/explore`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      managedSyncs: {",
        "        create: (payload: SourceManagedSyncCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceManagedSync>(`/api/sources/managed-syncs`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: () => request<SourceManagedSync[]>(`/api/sources/managed-syncs`),",
        "        get: (syncName: string) =>",
        "          request<SourceManagedSync>(`/api/sources/managed-syncs/${encodeURIComponent(syncName)}`),",
        "        updateSchedule: (",
        "          syncName: string,",
        "          payload: SourceManagedSyncScheduleUpdateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<SourceManagedSync>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/schedule`,",
        "            {",
        '              method: "PATCH",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.updateSchedule"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        pauseSchedule: (",
        "          syncName: string,",
        "          payload: SourceManagedSyncScheduleStateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<SourceManagedSync>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/schedule/pause`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.pauseSchedule"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        resumeSchedule: (",
        "          syncName: string,",
        "          payload: SourceManagedSyncScheduleStateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<SourceManagedSync>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/schedule/resume`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.resumeSchedule"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        startRun: (",
        "          syncName: string,",
        "          payload: SourceManagedSyncRunStartRequest = {},",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<SourceManagedSyncRun>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/runs/start`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.startRun"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        listRuns: (syncName: string) =>",
        "          request<SourceManagedSyncRun[]>(`/api/sources/managed-syncs/${encodeURIComponent(syncName)}/runs`),",
        "        getRun: (runId: string) =>",
        "          request<SourceManagedSyncRun>(`/api/sources/managed-sync-runs/${encodeURIComponent(runId)}`),",
        "        startStream: (",
        "          syncName: string,",
        "          payload: SourceManagedStreamingSyncStateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<SourceManagedStreamingSyncStatus>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/stream/start`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.startStream"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        stopStream: (",
        "          syncName: string,",
        "          payload: SourceManagedStreamingSyncStateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<SourceManagedStreamingSyncStatus>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/stream/stop`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.managedSyncs.stopStream"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        streamStatus: (syncName: string) =>",
        "          request<SourceManagedStreamingSyncStatus>(",
        "            `/api/sources/managed-syncs/${encodeURIComponent(syncName)}/stream/status`,",
        "          ),",
        "      },",
        "      scheduler: {",
        "        previewDue: (options: SourceSchedulerTickRequest = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.maxRuns !== undefined) params.set('maxRuns', String(options.maxRuns));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<SourceSchedulerTickResult>(`/api/sources/scheduler/due${suffix}`);",
        "        },",
        "        tick: (payload: SourceSchedulerTickRequest = {}) =>",
        "          request<SourceSchedulerTickResult>(`/api/sources/scheduler/tick`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      csv: {",
        "        upload: (payload: SourceCsvUploadRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceOperationResult>(`/api/sources/csv/uploads`, {",
        '            method: "POST",',
        "            headers: {",
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "sources.csv.upload"),'),
        "            },",
        "            body: sourceCsvUploadFormData(payload),",
        "          }),",
        "      },",
        "      batchFiles: {",
        "        upload: (payload: SourceBatchFileUploadRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceOperationResult>(`/api/sources/batch-files/uploads`, {",
        '            method: "POST",',
        "            headers: {",
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.batchFiles.upload"),'
        ),
        "            },",
        "            body: sourceBatchFileUploadFormData(payload),",
        "          }),",
        "      },",
        "      webhookListeners: {",
        "        create: (payload: SourceWebhookListenerCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceOperationResult>(`/api/sources/webhook-listeners`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.webhookListeners.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        get: (sourceName: string) =>",
        "          request<SourceConnection>(`/api/sources/webhook-listeners/${encodeURIComponent(sourceName)}`),",
        "      },",
        "      cdc: {",
        "        debezium: {",
        "          create: (payload: SourceDebeziumCreateRequest, options: { idempotencyKey: string }) =>",
        "            request<SourceOperationResult>(`/api/sources/cdc/debezium`, {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.cdc.debezium.create"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            }),",
        "          operationPlan: (sourceName: string, options: { objectTypeApiName?: string } = {}) => {",
        "            const query = new URLSearchParams();",
        '            if (options.objectTypeApiName) query.set("objectTypeApiName", options.objectTypeApiName);',
        '            const suffix = query.toString() ? `?${query.toString()}` : "";',
        "            return request<SourceDebeziumOperationPlan>(",
        "              `/api/sources/cdc/debezium/${encodeURIComponent(sourceName)}/operation-plan${suffix}`,",
        "            );",
        "          },",
        "          startSync: (",
        "            sourceName: string,",
        "            payload: SourceDebeziumSyncStartRequest = {},",
        "            options: { idempotencyKey: string },",
        "          ) =>",
        "            request<SourceOperationResult>(",
        "              `/api/sources/cdc/debezium/${encodeURIComponent(sourceName)}/sync/start`,",
        "              {",
        '                method: "POST",',
        "                headers: {",
        '                  "Content-Type": "application/json",',
        (
            '                  "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.cdc.debezium.startSync"),'
        ),
        "                },",
        "                body: JSON.stringify(payload),",
        "              },",
        "            ),",
        "          startObjectIndex: (",
        "            sourceName: string,",
        "            payload: SourceDebeziumObjectIndexStartRequest = {},",
        "            options: { idempotencyKey: string },",
        "          ) =>",
        "            request<SourceDebeziumObjectIndexResult>(",
        "              `/api/sources/cdc/debezium/${encodeURIComponent(sourceName)}/object-index/start`,",
        "              {",
        '                method: "POST",',
        "                headers: {",
        '                  "Content-Type": "application/json",',
        (
            '                  "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.cdc.debezium.startObjectIndex"),'
        ),
        "                },",
        "                body: JSON.stringify(payload),",
        "              },",
        "            ),",
        "        },",
        "      },",
        "      media: {",
        "        uploadAndCommit: (payload: SourceMediaUploadRequest, options: { idempotencyKey: string }) =>",
        "          request<SourceOperationResult>(`/api/sources/media/uploads`, {",
        '            method: "POST",',
        "            headers: {",
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.media.uploadAndCommit"),'
        ),
        "            },",
        "            body: sourceMediaUploadFormData(payload),",
        "          }),",
        "      },",
        "      rest: {",
        "        createConnection: (",
        "          payload: RestConnectorConnectionCreateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ConnectorConnection>(`/api/connectors/connections`, {",
        '            method: "POST",',
        (
            '            headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.rest.createConnection") },'
        ),
        "            body: JSON.stringify(payload),",
        "          }),",
        "        upsertResource: (",
        "          connectorName: string, resourceName: string, payload: RestConnectorResourceUpsertRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ConnectorResource>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}` +",
        "              `/resources/${encodeURIComponent(resourceName)}`,",
        "            {",
        '              method: "PUT",',
        (
            '              headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.rest.upsertResource") },'
        ),
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        test: (connectorName: string, resourceName: string) =>",
        "          request<ConnectorResourceTestResult>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}` +",
        "              `/resources/${encodeURIComponent(resourceName)}/test`,",
        '            { method: "POST" },',
        "          ),",
        "        startSync: (",
        "          connectorName: string, resourceName: string, payload: ConnectorResourceSyncStartRequest = {},",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ProductWorkflowRun>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}` +",
        "              `/resources/${encodeURIComponent(resourceName)}/sync/start`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "sources.rest.startSync") },'
        ),
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
        "    },",
        "    connectors: {",
        "      connections: {",
        "        create: (payload: RestConnectorConnectionCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<ConnectorConnection>(`/api/connectors/connections`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "connectors.connections.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: () => request<ConnectorConnection[]>(`/api/connectors/connections`),",
        "        get: (connectorName: string) =>",
        "          request<ConnectorConnection>(`/api/connectors/connections/${encodeURIComponent(connectorName)}`),",
        "        update: (",
        "          connectorName: string,",
        "          payload: RestConnectorConnectionUpdateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ConnectorConnection>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}`,",
        "            {",
        '              method: "PATCH",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "connectors.connections.update"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
        "      resources: {",
        "        upsert: (",
        "          connectorName: string,",
        "          resourceName: string,",
        "          payload: RestConnectorResourceUpsertRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ConnectorResource>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}` +",
        "              `/resources/${encodeURIComponent(resourceName)}`,",
        "            {",
        '              method: "PUT",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "connectors.resources.upsert"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        test: (connectorName: string, resourceName: string) =>",
        "          request<ConnectorResourceTestResult>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}` +",
        "              `/resources/${encodeURIComponent(resourceName)}/test`,",
        '            { method: "POST" },',
        "          ),",
        "        startSync: (",
        "          connectorName: string,",
        "          resourceName: string,",
        "          payload: ConnectorResourceSyncStartRequest | undefined,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ProductWorkflowRun>(",
        "            `/api/connectors/connections/${encodeURIComponent(connectorName)}` +",
        "              `/resources/${encodeURIComponent(resourceName)}/sync/start`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "connectors.resources.startSync"),'
        ),
        "              },",
        "              body: JSON.stringify(payload ?? {}),",
        "            },",
        "          ),",
        "      },",
        "    },",
        "    resources: {",
        "      projects: {",
        "        list: () => request<{ projects: ResourceProject[] }>(`/api/projects`).then((body) => body.projects),",
        "        create: (payload: ProjectCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<{ project: ResourceProject }>(`/api/projects`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.projects.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.project),",
        "        get: (projectId: string) =>",
        "          request<{ project: ResourceProject }>(`/api/projects/${encodeURIComponent(projectId)}`)",
        "            .then((body) => body.project),",
        "        listGrants: (projectId: string) =>",
        "          request<{ grants: ProjectGrant[] }>(`/api/projects/${encodeURIComponent(projectId)}/grants`)",
        "            .then((body) => body.grants),",
        (
            "        upsertGrant: (projectId: string, principalType: ProjectPrincipalType, "
            "principalId: string, payload: ProjectGrantUpsertRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<{ grant: ProjectGrant }>(",
        (
            "            `/api/projects/${encodeURIComponent(projectId)}/grants/"
            "${encodeURIComponent(principalType)}/${encodeURIComponent(principalId)}`,"
        ),
        "            {",
        '              method: "PUT",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.projects.upsertGrant"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ).then((body) => body.grant),",
        "        revokeGrant: (projectId, principalType, principalId, options) =>",
        "          request<{ grant: ProjectGrant }>(",
        "            `/api/projects/${encodeURIComponent(projectId)}/grants/${encodeURIComponent(principalType)}/` +",
        "              encodeURIComponent(principalId), {",
        '              method: "DELETE",',
        '              headers: { "Idempotency-Key": requireIdempotencyKey(',
        '                options?.idempotencyKey, "resources.projects.revokeGrant") },',
        "            }).then((body) => body.grant),",
        "        editEntry: (projectId, rid, payload, options) =>",
        "          request<CatalogEditReceipt>(",
        "            `/api/projects/${encodeURIComponent(projectId)}/entries/${encodeURIComponent(rid)}`, {",
        '              method: "PATCH",',
        '              headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '                options?.idempotencyKey, "resources.projects.editEntry") },',
        "              body: JSON.stringify(payload),",
        "            }),",
        "        addReference: (projectId, payload, options) =>",
        "          request<{ resource: ResourceItem }>(`/api/projects/${encodeURIComponent(projectId)}/references`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '              options?.idempotencyKey, "resources.projects.addReference") },',
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.resource),",
        "      },",
        "      folders: {",
        "        list: (projectId: string, options: { includeTrashed?: boolean } = {}) => {",
        (
            "          const suffix = options.includeTrashed !== undefined ? "
            "`?includeTrashed=${String(options.includeTrashed)}` : '';"
        ),
        (
            "          return request<{ folders: ProjectFolder[] }>"
            "(`/api/projects/${encodeURIComponent(projectId)}/folders${suffix}`)"
        ),
        "            .then((body) => body.folders);",
        "        },",
        (
            "        create: (projectId: string, payload: ProjectFolderCreateRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<{ folder: ProjectFolder }>(`/api/projects/${encodeURIComponent(projectId)}/folders`, {",
        '            method: "POST",',
        (
            '            headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.folders.create") },'
        ),
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.folder),",
        (
            "        move: (projectId: string, folderId: string, payload: ProjectFolderMoveRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<{ folder: ProjectFolder }>(",
        "            `/api/projects/${encodeURIComponent(projectId)}/folders/${encodeURIComponent(folderId)}/move`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.folders.move") },'
        ),
        "              body: JSON.stringify(payload),",
        "            },",
        "          ).then((body) => body.folder),",
        "        trash: (projectId: string, folderId: string, options: { idempotencyKey: string }) =>",
        "          request<{ folder: ProjectFolder }>(",
        "            `/api/projects/${encodeURIComponent(projectId)}/folders/${encodeURIComponent(folderId)}/trash`,",
        (
            '            { method: "POST", headers: { "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.folders.trash") } },'
        ),
        "          ).then((body) => body.folder),",
        "        restore: (projectId: string, folderId: string, options: { idempotencyKey: string }) =>",
        "          request<{ folder: ProjectFolder }>(",
        "            `/api/projects/${encodeURIComponent(projectId)}/folders/${encodeURIComponent(folderId)}/restore`,",
        (
            '            { method: "POST", headers: { "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.folders.restore") } },'
        ),
        "          ).then((body) => body.folder),",
        "      },",
        "      items: {",
        "        browse: (options: { includeTrashed?: boolean } = {}) => {",
        '          const suffix = options.includeTrashed === undefined ? "" :',
        "            `?includeTrashed=${String(options.includeTrashed)}`;",
        "          return request<ResourceBrowserSnapshot>(`/api/resources/browser${suffix}`);",
        "        },",
        "        getReference: (rid) =>",
        "          request<ResolvedProjectReference>(`/api/resources/${encodeURIComponent(rid)}/reference`),",
        "        quicksearch: (payload: QuicksearchRequest) =>",
        "          request<QuicksearchResult>(`/api/resources/quicksearch`, {",
        '            method: "POST", headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        (
            "        search: (options: ResourceListOptions = {}) => "
            "request<ResourceListResult>(`/api/resources${resourceListSuffix(options)}`),"
        ),
        (
            "        get: (rid: string) => request<{ resource: ResourceItem }>"
            "(`/api/resources/${encodeURIComponent(rid)}`)"
        ),
        "          .then((body) => body.resource),",
        "        register: (payload: ResourceRegisterRequest, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/register`, {",
        '            method: "POST",',
        (
            '            headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.items.register") },'
        ),
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.resource),",
        "        move: (rid: string, payload: ResourceMoveRequest, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/${encodeURIComponent(rid)}/move`, {",
        '            method: "POST",',
        (
            '            headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.items.move") },'
        ),
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.resource),",
        "        trash: (rid: string, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/${encodeURIComponent(rid)}/trash`, {",
        '            method: "POST",',
        (
            '            headers: { "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "resources.items.trash") },'
        ),
        "          }).then((body) => body.resource),",
        "        restore: (rid: string, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/${encodeURIComponent(rid)}/restore`, {",
        '            method: "POST",',
        (
            '            headers: { "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "resources.items.restore") },'
        ),
        "          }).then((body) => body.resource),",
        "      },",
        "      favorites: {",
        "        set: (rid: string, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/${encodeURIComponent(rid)}/favorite`, {",
        '            method: "PUT",',
        (
            '            headers: { "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "resources.favorites.set") },'
        ),
        "          }).then((body) => body.resource),",
        "        delete: (rid: string, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/${encodeURIComponent(rid)}/favorite`, {",
        '            method: "DELETE",',
        (
            '            headers: { "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "resources.favorites.delete") },'
        ),
        "          }).then((body) => body.resource),",
        "      },",
        "      trash: {",
        "        list: (options: ResourceListOptions = {}) =>",
        (
            "          request<ResourceListResult>"
            "(`/api/resources${resourceListSuffix({ ...options, includeTrashed: true })}`),"
        ),
        "        restore: (rid: string, options: { idempotencyKey: string }) =>",
        "          request<{ resource: ResourceItem }>(`/api/resources/${encodeURIComponent(rid)}/restore`, {",
        '            method: "POST",',
        (
            '            headers: { "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "resources.trash.restore") },'
        ),
        "          }).then((body) => body.resource),",
        "      },",
        "      admin: {",
        "        reconcile: (payload: ResourceReconcileRequest = {}, options: { idempotencyKey: string }) =>",
        "          request<ResourceReconcileResult>(`/api/resources/reconcile`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "resources.admin.reconcile"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "    },",
        "    auth: {",
        "      browser: {",
        "        configuration: () => request<BrowserAuthConfiguration>(`/api/auth/browser/config`),",
        "        session: () => request<FoundryLiteRequestContext>(`/api/auth/browser/session`),",
        "      },",
        "      osdkOAuth: {",
        "        authorize: (payload: OsdkOAuthAuthorizeRequest) =>",
        (
            "          request<Record<string, unknown>>("
            "`/api/auth/osdk/oauth/authorize?${osdkOAuthAuthorizeQuery(payload)}`),"
        ),
        "        token: (payload: OsdkOAuthTokenRequest) =>",
        "          request<Record<string, unknown>>(`/api/auth/osdk/oauth/token`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        refresh: (payload: OsdkOAuthRefreshRequest) =>",
        "          request<Record<string, unknown>>(`/api/auth/osdk/oauth/refresh`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        revoke: (payload: OsdkOAuthRefreshRequest) =>",
        "          request<Record<string, unknown>>(`/api/auth/osdk/oauth/revoke`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "    },",
        "    developerConsole: {",
        "      osdkApplications: {",
        "        create: (payload: OsdkApplicationCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<OsdkApplication>(`/api/developer-console/osdk-applications`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "developerConsole.osdkApplications.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: () => request<OsdkApplication[]>(`/api/developer-console/osdk-applications`),",
        "        get: (appId: string) =>",
        "          request<OsdkApplication>(`/api/developer-console/osdk-applications/${encodeURIComponent(appId)}`),",
        "        updateResources: (",
        "          appId: string,",
        "          payload: OsdkApplicationResourcesUpdateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) => request<OsdkApplication>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/resources`,",
        "          {",
        '            method: "PUT",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "developerConsole.osdkApplications.updateResources"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        createClient: (",
        "          appId: string,",
        "          payload: OsdkApplicationClientRequest,",
        "          clientRequestOptions: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients`,",
        "          {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'clientRequestOptions?.idempotencyKey, "developerConsole.osdkApplications.createClient"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        listClients: (appId: string) => request<Array<Record<string, unknown>>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients`,",
        "        ),",
        "        updateClient: (",
        "          appId: string,",
        "          clientRowId: string,",
        "          payload: OsdkApplicationClientRequest,",
        "          clientRequestOptions: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients/` +",
        "            `${encodeURIComponent(clientRowId)}`,",
        "          {",
        '            method: "PUT",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'clientRequestOptions?.idempotencyKey, "developerConsole.osdkApplications.updateClient"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        (
            "        deactivateClient: ("
            "appId: string, clientRowId: string, clientRequestOptions: { idempotencyKey: string }) =>"
        ),
        "          request<Record<string, unknown>>(",
        "            `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients/` +",
        "              `${encodeURIComponent(clientRowId)}/deactivate`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        (
            '                "Idempotency-Key": requireIdempotencyKey('
            'clientRequestOptions?.idempotencyKey, "developerConsole.osdkApplications.deactivateClient"),'
        ),
        "              },",
        "            },",
        "          ),",
        "        rotateClientSecret: (",
        "          appId: string,",
        "          clientRowId: string,",
        "          payload: OsdkClientSecretRotateRequest,",
        "          clientRequestOptions: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients/` +",
        "            `${encodeURIComponent(clientRowId)}/secrets/rotate`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        (
            "              clientRequestOptions?.idempotencyKey, "
            '"developerConsole.osdkApplications.rotateClientSecret") },'
        ),
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        revokeClientSecret: (",
        "          appId: string,",
        "          clientRowId: string,",
        "          clientRequestOptions: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients/` +",
        "            `${encodeURIComponent(clientRowId)}/secrets/revoke`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Idempotency-Key": requireIdempotencyKey(',
        (
            "              clientRequestOptions?.idempotencyKey, "
            '"developerConsole.osdkApplications.revokeClientSecret") },'
        ),
        "          },",
        "        ),",
        "        listClientSecretVersions: (appId: string, clientRowId: string) =>",
        "          request<Array<Record<string, unknown>>>(",
        "            `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/clients/` +",
        "              `${encodeURIComponent(clientRowId)}/secrets`,",
        "          ),",
        "      },",
        "      mcpServers: {",
        "        configure: (",
        "          appId: string,",
        "          payload: OsdkMcpServerConfigureRequest,",
        "          options: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/mcp-server`,",
        "          {",
        '            method: "PUT",',
        '            headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '              options?.idempotencyKey, "developerConsole.mcpServers.configure") },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        get: (appId: string) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/mcp-server`,",
        "        ),",
        "        list: () => request<Array<Record<string, unknown>>>(`/api/developer-console/mcp-servers`),",
        "      },",
        "      sdkVersions: {",
        "        create: (",
        "          appId: string,",
        "          payload: OsdkSdkVersionCreateRequest,",
        "          options: { idempotencyKey: string },",
        "        ) => request<OsdkSdkVersion>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/sdk-versions`,",
        "          {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "developerConsole.sdkVersions.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        list: (appId: string) => request<Array<Record<string, unknown>>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/sdk-versions`,",
        "        ),",
        "        get: (appId: string, versionId: string) => request<OsdkSdkVersion>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}` +",
        "            `/sdk-versions/${encodeURIComponent(versionId)}`,",
        "        ),",
        "        artifact: (appId: string, versionId: string, artifactKind: string) =>",
        "          request<OsdkReleaseArtifact>(",
        "            `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}` +",
        "              `/sdk-versions/${encodeURIComponent(versionId)}/artifacts/${encodeURIComponent(artifactKind)}`,",
        "          ),",
        (
            "        promote: ("
            "appId: string, versionId: string, channel: string, "
            "clientRequestOptions: { idempotencyKey: string }) =>"
        ),
        "          request<Record<string, unknown>>(",
        "            `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}` +",
        "              `/sdk-versions/${encodeURIComponent(versionId)}/channels/${encodeURIComponent(channel)}`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        (
            '                "Idempotency-Key": requireIdempotencyKey('
            'clientRequestOptions?.idempotencyKey, "developerConsole.sdkVersions.promote"),'
        ),
        "              },",
        "            },",
        "          ),",
        "        channels: (appId: string, filters: { language?: string } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.language) params.set('language', filters.language);",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<Array<Record<string, unknown>>>(",
        (
            "            `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/"
            "sdk-release-channels${suffix}`,"
        ),
        "          );",
        "        },",
        "        createCompatibilityWindow: (",
        "          appId: string,",
        "          payload: OsdkSdkCompatibilityWindowCreateRequest,",
        "          clientRequestOptions: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/sdk-compatibility-windows`,",
        "          {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'clientRequestOptions?.idempotencyKey, "developerConsole.sdkVersions.createCompatibilityWindow"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        compatibilityWindows: (appId: string) => request<Array<Record<string, unknown>>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/sdk-compatibility-windows`,",
        "        ),",
        "        installMetadata: (appId: string) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}/sdk-install-metadata`,",
        "        ),",
        "        downloadToken: (",
        "          appId: string,",
        "          versionId: string,",
        "          artifactKind: string,",
        "          payload: OsdkArtifactDownloadTokenRequest = {},",
        "          clientRequestOptions: { idempotencyKey: string },",
        "        ) => request<Record<string, unknown>>(",
        "          `/api/developer-console/osdk-applications/${encodeURIComponent(appId)}` +",
        (
            "            `/sdk-versions/${encodeURIComponent(versionId)}/artifacts/` +"
            "`${encodeURIComponent(artifactKind)}/download-token`,"
        ),
        "          {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'clientRequestOptions?.idempotencyKey, "developerConsole.sdkVersions.downloadToken"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "        artifactByDownloadToken: (downloadToken: string) => request<OsdkReleaseArtifact>(",
        "          `/api/developer-console/osdk-release-artifacts/download/${encodeURIComponent(downloadToken)}`,",
        "        ),",
        "      },",
        "    },",
        "    ontology: {",
        "      catalog: () => request<OntologyCatalog>(`/api/ontology/catalog`),",
        "      discover: () => request<OntologyDiscovery>(`/api/ontology/discover`),",
        "      saveDiscovery: (payload, options) =>",
        "        request<OntologyDiscoveryReceipt>(`/api/ontology/discover`, {",
        '          method: "PUT",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "ontology.saveDiscovery") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      createTypeGroup: (payload, options) =>",
        "        request<OntologyDiscoveryReceipt>(`/api/ontology/type-groups`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "ontology.createTypeGroup") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      updateTypeGroup: (id, payload, options) =>",
        "        request<OntologyDiscoveryReceipt>(`/api/ontology/type-groups/${encodeURIComponent(id)}`, {",
        '          method: "PUT",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "ontology.updateTypeGroup") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      validate: (payload: OntologyValidateRequest) => request<OntologyValidationResult>(",
        "        `/api/ontology/validate`,",
        "        {",
        '        method: "POST",',
        '        headers: { "Content-Type": "application/json" },',
        "        body: JSON.stringify(payload),",
        "        },",
        "      ),",
        "      apply: (payload: OntologyApplyRequest) => request<OntologyApplyResult>(`/api/ontology/apply`, {",
        '        method: "POST",',
        '        headers: { "Content-Type": "application/json" },',
        "        body: JSON.stringify(payload),",
        "      }),",
        "      rollback: (payload: OntologyRollbackRequest) =>",
        "        request<OntologyRollbackResult>(`/api/ontology/rollback`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json" },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      resources: {",
        "        usage: (resourceType: string, apiName: string, options: OntologyResourceUsageOptions = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.windowDays !== undefined) params.set('windowDays', String(options.windowDays));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<OntologyResourceUsageResult>(",
        (
            "            `/api/ontology/resources/${encodeURIComponent(resourceType)}/"
            "${encodeURIComponent(apiName)}/usage${suffix}`,"
        ),
        "          );",
        "        },",
        "        dependents: (resourceType: string, apiName: string) =>",
        "          request<OntologyResourceDependentsResult>(",
        (
            "            `/api/ontology/resources/${encodeURIComponent(resourceType)}/"
            "${encodeURIComponent(apiName)}/dependents`,"
        ),
        "          ),",
        "      },",
        "      proposals: {",
        "        submit: (payload: OntologyProposalSubmitRequest, options: { idempotencyKey: string }) =>",
        "          request<OntologyProposalPayload>(`/api/ontology/proposals`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "ontology.proposals.submit"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: (filters: OntologyProposalListFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.cursor) params.set('cursor', filters.cursor);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<OntologyProposalListResult>(`/api/ontology/proposals${suffix}`);",
        "        },",
        "        get: (proposalId: string) =>",
        "          request<OntologyProposalPayload>(`/api/ontology/proposals/${encodeURIComponent(proposalId)}`),",
        "        update: (proposalId: string, payload: OntologyProposalUpdateRequest) =>",
        "          request<OntologyProposalPayload>(",
        "            `/api/ontology/proposals/${encodeURIComponent(proposalId)}/update`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        assign: (proposalId: string, payload: OntologyProposalAssignRequest) =>",
        "          request<OntologyProposalPayload>(",
        "            `/api/ontology/proposals/${encodeURIComponent(proposalId)}/assign`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        decide: (proposalId: string, payload: OntologyProposalDecisionRequest) =>",
        "          request<OntologyProposalPayload>(",
        "            `/api/ontology/proposals/${encodeURIComponent(proposalId)}/decide`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        execute: (proposalId: string, payload: OntologyProposalExecuteRequest) =>",
        "          request<OntologyProposalPayload>(",
        "            `/api/ontology/proposals/${encodeURIComponent(proposalId)}/execute`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        withdraw: (proposalId: string, payload: OntologyProposalWithdrawRequest = {}) =>",
        "          request<OntologyProposalPayload>(",
        "            `/api/ontology/proposals/${encodeURIComponent(proposalId)}/withdraw`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "      },",
        "      branches: {",
        "        create: (payload: OntologyBranchCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<OntologyBranchPayload>(`/api/ontology/branches`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "ontology.branches.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: (filters: OntologyBranchListFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.cursor) params.set('cursor', filters.cursor);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<OntologyBranchListResult>(`/api/ontology/branches${suffix}`);",
        "        },",
        "        get: (branchId: string) =>",
        "          request<OntologyBranchDetailPayload>(`/api/ontology/branches/${encodeURIComponent(branchId)}`),",
        "        update: (branchId: string, payload: OntologyBranchUpdateRequest) =>",
        "          request<OntologyBranchPayload>(",
        "            `/api/ontology/branches/${encodeURIComponent(branchId)}/update`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        diff: (branchId: string) =>",
        "          request<OntologyBranchDiffResult>(`/api/ontology/branches/${encodeURIComponent(branchId)}/diff`),",
        "        rebase: (branchId: string, payload: OntologyBranchRebaseRequest) =>",
        "          request<OntologyBranchPayload>(",
        "            `/api/ontology/branches/${encodeURIComponent(branchId)}/rebase`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        propose: (branchId: string, payload: OntologyBranchProposeRequest, "
        "options: { idempotencyKey: string }) =>",
        "          request<OntologyBranchPayload>(",
        "            `/api/ontology/branches/${encodeURIComponent(branchId)}/propose`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "ontology.branches.propose"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        abandon: (branchId: string) =>",
        "          request<OntologyBranchPayload>(",
        "            `/api/ontology/branches/${encodeURIComponent(branchId)}/abandon`,",
        '            { method: "POST" },',
        "          ),",
        "        actionTypes: {",
        "          list: (branchId: string) =>",
        (
            "            request<OntologyBranchActionTypeListResult>(`/api/ontology/branches/"
            "${encodeURIComponent(branchId)}/action-types`),"
        ),
        "          get: (branchId: string, actionApiName: string) =>",
        (
            "            request<OntologyBranchActionType>(`/api/ontology/branches/"
            "${encodeURIComponent(branchId)}/action-types/${encodeURIComponent(actionApiName)}`),"
        ),
        (
            "          create: (branchId: string, payload: OntologyBranchActionTypeRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "            request<OntologyBranchActionTypeMutationResult>(",
        "              `/api/ontology/branches/${encodeURIComponent(branchId)}/action-types`,",
        "              {",
        '                method: "POST",',
        (
            '                headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "ontology.branches.actionTypes.create") },'
        ),
        "                body: JSON.stringify(payload),",
        "              },",
        "            ),",
        (
            "          update: (branchId: string, actionApiName: string, payload: OntologyBranchActionTypeRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "            request<OntologyBranchActionTypeMutationResult>(",
        (
            "              `/api/ontology/branches/${encodeURIComponent(branchId)}/action-types/"
            "${encodeURIComponent(actionApiName)}`,"
        ),
        "              {",
        '                method: "PUT",',
        (
            '                headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "ontology.branches.actionTypes.update") },'
        ),
        "                body: JSON.stringify(payload),",
        "              },",
        "            ),",
        (
            "          delete: (branchId: string, actionApiName: string, "
            "payload: OntologyBranchActionTypeDeleteRequest, options: { idempotencyKey: string }) =>"
        ),
        "            request<OntologyBranchActionTypeMutationResult>(",
        (
            "              `/api/ontology/branches/${encodeURIComponent(branchId)}/action-types/"
            "${encodeURIComponent(actionApiName)}`,"
        ),
        "              {",
        '                method: "DELETE",',
        (
            '                headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "ontology.branches.actionTypes.delete") },'
        ),
        "                body: JSON.stringify(payload),",
        "              },",
        "            ),",
        "        },",
        "      },",
        "    },",
        "    insights: {",
        "      reviews: {",
        "        list: (filters: InsightReviewListFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.assigneeUserId) params.set('assigneeUserId', filters.assigneeUserId);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<InsightReviewQueryResult>(`/api/insights/reviews${suffix}`);",
        "        },",
        "        create: (payload: InsightReviewCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<InsightReviewPayload>(`/api/insights/reviews`, {",
        '            method: "POST",',
        (
            '            headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "insights.reviews.create") },'
        ),
        "            body: JSON.stringify(payload),",
        "          }),",
        "        get: (reviewId: string) =>",
        "          request<InsightReviewPayload>(`/api/insights/reviews/${encodeURIComponent(reviewId)}`),",
        "        assign: (",
        "          reviewId: string,",
        "          payload: InsightReviewAssignRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<InsightReviewPayload>(",
        "            `/api/insights/reviews/${encodeURIComponent(reviewId)}/assign`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "insights.reviews.assign") },'
        ),
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        decide: (",
        "          reviewId: string,",
        "          payload: InsightReviewDecisionRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<InsightReviewPayload>(",
        "            `/api/insights/reviews/${encodeURIComponent(reviewId)}/decision`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "insights.reviews.decide") },'
        ),
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        executeApprovedAction: (",
        "          reviewId: string,",
        "          payload: ApprovalExecutionRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<ApprovalExecutionResult>(",
        "            `/api/insights/reviews/${encodeURIComponent(reviewId)}/execute-approved-action`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "insights.reviews.executeApprovedAction") },'
        ),
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
        "    },",
        "    objects: {",
        "      generic: {",
        "        get: (objectType: string, id: string, options?: { explain?: boolean }) => {",
        "          const suffix = options?.explain ? '?explain=true' : '';",
        "          return request<GenericObject>(",
        "            `/api/objects/${encodeURIComponent(objectType)}/${encodeURIComponent(id)}${suffix}`,",
        "          );",
        "        },",
        "        query: (objectType: string, payload: ObjectQueryRequest = {}) =>",
        "          request<ObjectQueryResult<GenericObject>>(`/api/objects/${encodeURIComponent(objectType)}/query`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        links: (objectType: string, id: string, linkType: string) =>",
        "          request<ObjectLinkPayload[]>(",
        "            `/api/objects/${encodeURIComponent(objectType)}/${encodeURIComponent(id)}` +",
        "              `/links/${encodeURIComponent(linkType)}`,",
        "          ),",
        "        aggregate: (objectType: string, payload: ObjectAggregateRequest) =>",
        "          request<ObjectAggregationResult>(",
        "            `/api/objects/${encodeURIComponent(objectType)}/aggregate`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "        subscribe: (objectType: string, payload: ObjectSubscriptionRequest = {}, options = {}) =>",
        "          streamObjectSubscription<GenericObject>(clientOptions, objectType, payload, options),",
        "      },",
    ]
    lines.extend(_ts_object_client_lines(surface.objects))
    lines.extend(
        [
            "    },",
            "    actions: {",
            "      list: (options: { cursor?: string; limit?: number } = {}) => {",
            "        const query = new URLSearchParams();",
            "        if (options.cursor) query.set('cursor', options.cursor);",
            "        if (options.limit !== undefined) query.set('limit', String(options.limit));",
            "        const suffix = query.size > 0 ? `?${query.toString()}` : '';",
            "        return request<ActionCatalogPage>(`/api/actions${suffix}`);",
            "      },",
            "      get: (actionApiName: string) =>",
            "        request<ActionCatalogItem>(`/api/actions/${encodeURIComponent(actionApiName)}`),",
            "      schema: (actionApiName: string) =>",
            "        request<Record<string, unknown>>(`/api/actions/${encodeURIComponent(actionApiName)}/schema`),",
            "      validate: (actionApiName: string, payload: ActionPlanRequest) =>",
            (
                "        request<ActionValidationResponse>("
                "`/api/actions/${encodeURIComponent(actionApiName)}/validate`, {"
            ),
            '          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),',
            "        }),",
            (
                "      apply: (actionApiName: string, payload: ActionPlanRequest, "
                "options: { idempotencyKey: string }) =>"
            ),
            ("        request<ActionApplyResponse>(`/api/actions/${encodeURIComponent(actionApiName)}/apply`, {"),
            '          method: "POST",',
            "          headers: {",
            '            "Content-Type": "application/json",',
            ('            "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "actions.apply"),'),
            "          },",
            "          body: JSON.stringify(payload),",
            "        }),",
            (
                "      uploadParameter: (actionApiName: string, parameterName: string, "
                "payload: ActionMediaUploadRequest) => {"
            ),
            "        const form = new FormData();",
            "        form.append('objectType', payload.objectType);",
            "        form.append('objectId', payload.objectId);",
            "        form.append('file', payload.file, payload.fileName ?? 'upload.bin');",
            "        if (payload.suppliedMimeType) form.append('suppliedMimeType', payload.suppliedMimeType);",
            "        if (payload.format) form.append('format', payload.format);",
            "        return request<ActionMediaUploadResult>(",
            (
                "          `/api/actions/${encodeURIComponent(actionApiName)}/parameters/"
                "${encodeURIComponent(parameterName)}/uploads`,"
            ),
            "          { method: 'POST', headers: { 'Idempotency-Key': requireIdempotencyKey(",
            "            payload.idempotencyKey, 'actions.uploadParameter',",
            "          ) }, body: form },",
            "        );",
            "      },",
            "      plan: (actionApiName: string, payload: ActionPlanRequest) =>",
            "        request<ActionExecutionPlanResponse>(`/api/actions/${encodeURIComponent(actionApiName)}/plan`, {",
            '          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),',
            "        }),",
            "      previewBatch: (actionApiName: string, payload: ActionBatchSelection) =>",
            (
                "        request<ActionBatchPreview>("
                "`/api/actions/${encodeURIComponent(actionApiName)}/preview-batch`, {"
            ),
            '          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),',
            "        }),",
            (
                "      applyBatch: (actionApiName: string, payload: ReviewedBatchRequest,"
                " options: { idempotencyKey: string }) => {"
            ),
            "        if (!/^[a-f0-9]{64}$/.test(payload.expectedPlanHash ?? ''))",
            "          throw new Error('actions.applyBatch requires a valid expectedPlanHash');",
            (
                "        return request<ActionBatchApplyResponse>("
                "`/api/actions/${encodeURIComponent(actionApiName)}/apply-batch`, {"
            ),
            '          method: "POST", headers: { "Content-Type": "application/json",',
            '            "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "actions.applyBatch") },',
            "          body: JSON.stringify(payload),",
            "        });",
            "      },",
            "      dryRun: (actionApiName: string, payload: ActionPlanRequest) =>",
            (
                "        request<ActionExecutionPlanResponse>("
                "`/api/actions/${encodeURIComponent(actionApiName)}/dry-run`, {"
            ),
            '          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),',
            "        }),",
            "      logs: (options: { cursor?: string; limit?: number } = {}) => {",
            "        const query = new URLSearchParams();",
            "        if (options.cursor) query.set('cursor', options.cursor);",
            "        if (options.limit !== undefined) query.set('limit', String(options.limit));",
            "        const suffix = query.size > 0 ? `?${query.toString()}` : '';",
            "        return request<ActionLogListResult>(`/api/actions/logs${suffix}`);",
            "      },",
            "      notificationPolicies: {",
            "        list: (options: { cursor?: string; limit?: number } = {}) => {",
            "          const query = new URLSearchParams();",
            "          if (options.cursor) query.set('cursor', options.cursor);",
            "          if (options.limit !== undefined) query.set('limit', String(options.limit));",
            "          const suffix = query.size > 0 ? `?${query.toString()}` : '';",
            ("          return request<ActionNotificationPolicyPage>(`/api/actions/notification-policies${suffix}`);"),
            "        },",
            "        get: (policyName: string) => request<ActionNotificationPolicy>(",
            "          `/api/actions/notification-policies/${encodeURIComponent(policyName)}` ,",
            "        ),",
            (
                "        create: (payload: ActionNotificationPolicyCreateRequest, "
                "options: { idempotencyKey: string }) => request<ActionNotificationPolicy>("
            ),
            "          `/api/actions/notification-policies`,",
            "          { method: 'POST', headers: { 'Content-Type': 'application/json',",
            (
                "            'Idempotency-Key': requireIdempotencyKey(options?.idempotencyKey, "
                "'actions.notificationPolicies.create'), }, body: JSON.stringify(payload) },"
            ),
            "        ),",
            (
                "        update: (policyName: string, payload: ActionNotificationPolicyUpdateRequest, "
                "options: { idempotencyKey: string }) => request<ActionNotificationPolicy>("
            ),
            "          `/api/actions/notification-policies/${encodeURIComponent(policyName)}` ,",
            "          { method: 'PUT', headers: { 'Content-Type': 'application/json',",
            (
                "            'Idempotency-Key': requireIdempotencyKey(options?.idempotencyKey, "
                "'actions.notificationPolicies.update'), }, body: JSON.stringify(payload) },"
            ),
            "        ),",
            (
                "        disable: (policyName: string, payload: ActionNotificationPolicyDisableRequest, "
                "options: { idempotencyKey: string }) => request<ActionNotificationPolicy>("
            ),
            "          `/api/actions/notification-policies/${encodeURIComponent(policyName)}` ,",
            "          { method: 'DELETE', headers: { 'Content-Type': 'application/json',",
            (
                "            'Idempotency-Key': requireIdempotencyKey(options?.idempotencyKey, "
                "'actions.notificationPolicies.disable'), }, body: JSON.stringify(payload) },"
            ),
            "        ),",
            "      },",
            "      effects: {",
            (
                "        list: (options: { status?: ActionEffectReceipt['status']; cursor?: string; "
                "limit?: number } = {}) => {"
            ),
            "          const query = new URLSearchParams();",
            "          if (options.status) query.set('status', options.status);",
            "          if (options.cursor) query.set('cursor', options.cursor);",
            "          if (options.limit !== undefined) query.set('limit', String(options.limit));",
            "          const suffix = query.size > 0 ? `?${query.toString()}` : '';",
            "          return request<ActionEffectReceiptPage>(`/api/actions/effects${suffix}`);",
            "        },",
            "        get: (receiptId: string) => request<ActionEffectReceipt>(",
            "          `/api/actions/effects/${encodeURIComponent(receiptId)}` ,",
            "        ),",
            (
                "        cancel: (receiptId: string, payload: ActionEffectCancelRequest | undefined, "
                "options: { idempotencyKey: string }) => request<ActionEffectReceipt>("
            ),
            "          `/api/actions/effects/${encodeURIComponent(receiptId)}/cancel`,",
            "          { method: 'POST', headers: { 'Content-Type': 'application/json',",
            (
                "            'Idempotency-Key': requireIdempotencyKey(options?.idempotencyKey, "
                "'actions.effects.cancel'), }, body: JSON.stringify(payload ?? {}) },"
            ),
            "        ),",
            (
                "        retry: (receiptId: string, options: { idempotencyKey: string }) => "
                "request<ActionEffectReceipt>("
            ),
            "          `/api/actions/effects/${encodeURIComponent(receiptId)}/retry`,",
            "          { method: 'POST', headers: {",
            (
                "            'Idempotency-Key': requireIdempotencyKey(options?.idempotencyKey, "
                "'actions.effects.retry'), } },"
            ),
            "        ),",
            (
                "        reconcile: (receiptId: string, payload: ActionEffectReconcileRequest, "
                "options: { idempotencyKey: string }) => request<ActionEffectReceipt>("
            ),
            "          `/api/actions/effects/${encodeURIComponent(receiptId)}/reconcile`,",
            "          { method: 'POST', headers: { 'Content-Type': 'application/json',",
            (
                "            'Idempotency-Key': requireIdempotencyKey(options?.idempotencyKey, "
                "'actions.effects.reconcile'), }, body: JSON.stringify(payload) },"
            ),
            "        ),",
            "      },",
            "      branches: {",
            "        diff: (branchId: string) =>",
            (
                "          request<Record<string, unknown>>("
                "`/api/actions/branches/${encodeURIComponent(branchId)}/diff`),"
            ),
            "        object: (branchId: string, objectType: string, objectId: string) =>",
            (
                "          request<Record<string, unknown>>(`/api/actions/branches/"
                "${encodeURIComponent(branchId)}/objects/${encodeURIComponent(objectType)}/"
                "${encodeURIComponent(objectId)}`),"
            ),
            "        link: (branchId: string, linkType: string, fromObjectId: string, toObjectId: string) =>",
            (
                "          request<Record<string, unknown>>(`/api/actions/branches/"
                "${encodeURIComponent(branchId)}/links/${encodeURIComponent(linkType)}/"
                "${encodeURIComponent(fromObjectId)}/${encodeURIComponent(toObjectId)}`),"
            ),
            "      },",
            "      runs: {",
            (
                "        start: (actionApiName: string, payload: ActionPlanRequest, "
                "options: { idempotencyKey: string; waitSeconds?: number }) =>"
            ),
            (
                "          request<ActionRun>(`/api/actions/${encodeURIComponent(actionApiName)}/runs` + "
                "`${options?.waitSeconds === undefined ? '' : `?waitSeconds=${options.waitSeconds}`}`, {"
            ),
            '            method: "POST",',
            "            headers: {",
            '              "Content-Type": "application/json",',
            '              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "actions.runs.start"),',
            "            },",
            "            body: JSON.stringify(payload),",
            "          }),",
            (
                "        startBatch: (actionApiName: string, payload: ActionFunctionBatchRunRequest, "
                "options: { idempotencyKey: string; waitSeconds?: number }) =>"
            ),
            (
                "          request<ActionRun>(`/api/actions/${encodeURIComponent(actionApiName)}/batch-runs` + "
                "`${options?.waitSeconds === undefined ? '' : `?waitSeconds=${options.waitSeconds}`}`, {"
            ),
            '            method: "POST",',
            "            headers: {",
            '              "Content-Type": "application/json",',
            (
                '              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, '
                '"actions.runs.startBatch"),'
            ),
            "            },",
            "            body: JSON.stringify(payload),",
            "          }),",
            "        list: (filters: { cursor?: string; limit?: number } = {}) => {",
            "          const params = new URLSearchParams();",
            "          if (filters.cursor) params.set('cursor', filters.cursor);",
            "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
            "          const suffix = params.toString() ? `?${params.toString()}` : '';",
            "          return request<ActionRunListResult>(`/api/actions/runs${suffix}`);",
            "        },",
            "        get: (runId: string) => request<ActionRun>(`/api/actions/runs/${encodeURIComponent(runId)}`),",
            (
                "        events: (runId: string, options: StreamFoundryLiteOperationEventsOptions<ActionRunEvent> & "
                "{ lastEventId?: string | number } = {}) => {"
            ),
            "          const { lastEventId, ...streamOptions } = options;",
            "          return streamFoundryLiteOperationEvents<ActionRunEvent>(",
            "            `/api/actions/runs/${encodeURIComponent(runId)}/events`,",
            "            {",
            "              ...clientOptions,",
            "              ...streamOptions,",
            "              headers: {",
            "                ...(clientOptions.headers ?? {}),",
            "                ...(streamOptions.headers ?? {}),",
            "                ...(lastEventId === undefined ? {} : { 'Last-Event-ID': String(lastEventId) }),",
            "              },",
            "            },",
            "          );",
            "        },",
            (
                "        cancel: (runId: string, payload: ActionRunCancelRequest = {}, "
                "options: { idempotencyKey: string }) =>"
            ),
            "          request<ActionRun>(`/api/actions/runs/${encodeURIComponent(runId)}/cancel`, {",
            '            method: "POST",',
            "            headers: {",
            '              "Content-Type": "application/json",',
            '              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "actions.runs.cancel"),',
            "            },",
            "            body: JSON.stringify(payload),",
            "          }),",
            "        revertEligibility: (runId: string) =>",
            (
                "          request<ActionRevertEligibility>("
                "`/api/actions/runs/${encodeURIComponent(runId)}/revert-eligibility`),"
            ),
            "        revert: (runId: string, options: { idempotencyKey: string }) =>",
            "          request<ActionRevertResult>(`/api/actions/runs/${encodeURIComponent(runId)}/revert`, {",
            '            method: "POST",',
            "            headers: {",
            '              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "actions.runs.revert"),',
            "            },",
            "          }),",
            "      },",
        ]
    )
    lines.extend(_ts_action_client_lines(surface.actions))
    lines.extend(["    },", "    interfaces: {"])
    lines.extend(_ts_interface_client_lines(surface))
    lines.extend(["    },", "    functions: {"])
    lines.extend(_ts_function_client_lines(surface))
    lines += [
        "    },",
        "    virtualTables: {",
        "      register: (connectionRid: string, payload: VirtualTableRegisterRequest) =>",
        "        request<VirtualTablePayload>(",
        "          `/api/sources/${encodeURIComponent(connectionRid)}/virtual-tables`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      discover: (connectionRid: string, payload: VirtualTableDiscoverRequest) =>",
        "        request<VirtualTableDiscoverResult>(",
        "          `/api/sources/${encodeURIComponent(connectionRid)}/virtual-tables/discover`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      registerMany: (connectionRid: string, payload: VirtualTableBulkRegisterRequest) =>",
        "        request<VirtualTableBulkRegisterResult>(",
        "          `/api/sources/${encodeURIComponent(connectionRid)}/virtual-tables/bulk`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      previewAutoRegistration: (connectionRid: string, payload: VirtualTableAutoRegisterRequest) =>",
        "        request<VirtualTableAutoRegistrationPlan>(",
        "          `/api/sources/${encodeURIComponent(connectionRid)}/virtual-tables/auto-registration/preview`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      runAutoRegistration: (connectionRid: string, payload: VirtualTableAutoRegisterRequest) =>",
        "        request<VirtualTableBulkRegisterResult>(",
        "          `/api/sources/${encodeURIComponent(connectionRid)}/virtual-tables/auto-registration/run`,",
        "          {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      list: (connectionRid: string) =>",
        "        request<VirtualTableList>(`/api/sources/${encodeURIComponent(connectionRid)}/virtual-tables`),",
        "      get: (rid: string) => request<VirtualTablePayload>(`/api/virtual-tables/${encodeURIComponent(rid)}`),",
        "      schemaDrift: (rid: string) =>",
        "        request<VirtualTableSchemaDrift>(",
        "          `/api/virtual-tables/${encodeURIComponent(rid)}/schema-drift`,",
        "        ),",
        "      delete: (rid: string) =>",
        "        request<VirtualTableDeleteResult>(`/api/virtual-tables/${encodeURIComponent(rid)}`, {",
        '          method: "DELETE",',
        "        }),",
        "    },",
        "    objectSets: {",
        "      summaries: (filters: { objectType?: string } = {}) => {",
        "        const suffix = filters.objectType ? `&objectType=${encodeURIComponent(filters.objectType)}` : '';",
        "        return request<ObjectSetSummaries>(`/api/object-sets?view=summary${suffix}`);",
        "      },",
        "      list: (filters: { objectType?: string } = {}) => {",
        "        const suffix = filters.objectType ? `?objectType=${encodeURIComponent(filters.objectType)}` : '';",
        "        return request<ObjectSetQueryResult>(`/api/object-sets${suffix}`);",
        "      },",
        "      create: (payload: ObjectSetCreateRequest, options: { idempotencyKey: string }) =>",
        "        request<ObjectSetPayload>(`/api/object-sets`, {",
        '        method: "POST",',
        '        headers: { "Content-Type": "application/json",',
        '          "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "objectSets.create") },',
        "        body: JSON.stringify(payload),",
        "      }),",
        "      searchAround: (payload: SearchAroundRequest) =>",
        "        request<LinkedObjectSet>(`/api/object-sets/search-around`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json" },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      get: (id: string) => request<ObjectSetPayload>(`/api/object-sets/${encodeURIComponent(id)}`),",
        "    },",
        "    materializations: {",
        "      run: (apiName: string) => request<MaterializationRunResult>(",
        "        `/api/materializations/${encodeURIComponent(apiName)}/run`,",
        '        { method: "POST" },',
        "      ),",
        "      list: () => request<MaterializationSpecList>(`/api/materializations`),",
        "    },",
        "    aip: {",
        *aip_studio.IMPLEMENTATION,
        *aip_logic.IMPLEMENTATION,
        "      models: { list: () => request<{ models: AipModelChoice[] }>(`/api/aip/models`) },",
        "      builder: {",
        "        validate: (payload: AipBuilderValidateRequest) =>",
        "          request<AipBuilderValidationResult>(`/api/aip/builder/validate`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        run: (payload: AipBuilderRunRequest) =>",
        "          request<AipBuilderRunResult>(`/api/aip/builder/run`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      agent: {",
        "        run: (payload: AipAgentRunRequest) =>",
        "          request<AipAgentRunResult>(`/api/aip/agent/run`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      fde: {",
        "        catalog: () => request<AipFdeCatalog>(`/api/aip/fde/catalog`),",
        "        run: (payload: AipFdeRunRequest) =>",
        "          request<AipFdeRunResult>(`/api/aip/fde/run`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        approveMcpConfirmation: (applicationId: string, challengeId: string) =>",
        "          request<AipFdeMcpConfirmationApproval>(",
        (
            "            `/api/aip/fde/mcp/${encodeURIComponent(applicationId)}/confirmations/"
            "${encodeURIComponent(challengeId)}/approve`,"
        ),
        '            { method: "POST" },',
        "          ),",
        "      },",
        "      pilot: {",
        "        plan: (payload: AipPilotPlanRequest) =>",
        "          request<AipPilotPlan>(`/api/aip/pilot/plan`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        generate: (payload: { plan: AipPilotPlan }, options: { idempotencyKey: string }) =>",
        "          request<AipPilotApplicationBundle>(`/api/aip/pilot/applications`, {",
        '            method: "POST",',
        (
            '            headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "aip.pilot.generate") },'
        ),
        "            body: JSON.stringify(payload),",
        "          }),",
        "        get: (rid: string) =>",
        "          request<AipPilotApplicationBundle>(`/api/aip/pilot/applications/${encodeURIComponent(rid)}`),",
        "        getOperating: (applicationId: string) =>",
        (
            "          request<AipPilotOperatingApplicationBundle>(`/api/aip/pilot/operating-applications/"
            "${encodeURIComponent(applicationId)}`),"
        ),
        "        queryObjects: (applicationId: string, objectType: string, payload: ObjectQueryRequest = {}) =>",
        (
            "          request<ObjectQueryResult<GenericObject>>(`/api/aip/pilot/operating-applications/"
            "${encodeURIComponent(applicationId)}/objects/${encodeURIComponent(objectType)}/query`, {"
        ),
        '            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),',
        "          }),",
        (
            "        startAction: (applicationId: string, actionType: string, payload: ActionPlanRequest, "
            "options: { idempotencyKey: string; waitSeconds?: number }) => {"
        ),
        "          const params = new URLSearchParams();",
        "          if (options?.waitSeconds !== undefined) params.set('waitSeconds', String(options.waitSeconds));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        (
            "          return request<ActionRun>(`/api/aip/pilot/operating-applications/"
            "${encodeURIComponent(applicationId)}/actions/${encodeURIComponent(actionType)}/runs${suffix}`, {"
        ),
        (
            '            method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "aip.pilot.startAction") },'
        ),
        "            body: JSON.stringify(payload),",
        "          });",
        "        },",
        "      },",
        "      citations: {",
        "        resolveNavigation: (payload: AipCitationNavigationResolveRequest) =>",
        "          request<CitationNavigationResolution>(`/api/aip/citations/navigation/resolve`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      evals: {",
        "        run: (payload: AipEvalRunRequest) =>",
        "          request<AipEvalRunResult>(`/api/aip/evals/run`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      releases: {",
        "        promote: (payload: AipReleasePromotionRequest) =>",
        "          request<AipReleasePromotionResult>(`/api/aip/releases/promote`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "    },",
        "    media: {",
        "      sets: {",
        "        create: (payload: MediaSetCreateRequest) => request<MediaSet>(`/api/media/sets`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json" },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "        get: (mediaSetId: string) =>",
        "          request<MediaSet>(`/api/media/sets/${encodeURIComponent(mediaSetId)}`),",
        "      },",
        "      transactions: {",
        "        open: (",
        "          mediaSetId: string,",
        "          payload: MediaOpenTransactionRequest,",
        "          options: { idempotencyKey: string },",
        "        ) =>",
        "          request<MediaOpenTransactionResult>(",
        "            `/api/media/sets/${encodeURIComponent(mediaSetId)}/transactions`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "media.transactions.open"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        upload: (mediaSetId: string, mediaTransactionId: string, payload: MediaUploadRequest) =>",
        "          request<MediaStagedUpload>(",
        "            `/api/media/sets/${encodeURIComponent(mediaSetId)}/transactions/` +",
        "              `${encodeURIComponent(mediaTransactionId)}/uploads`,",
        '            { method: "POST", body: mediaUploadFormData(payload) },',
        "          ),",
        "        commit: (mediaTransactionId: string) =>",
        "          request<MediaCommitResult>(",
        "            `/api/media/transactions/${encodeURIComponent(mediaTransactionId)}/commit`,",
        '            { method: "POST" },',
        "          ),",
        "      },",
        "      versions: {",
        "        process: (mediaItemVersionId: string, payload: MediaProcessRequest) =>",
        "          request<MediaProcessingOutcome>(",
        "            `/api/media/versions/${encodeURIComponent(mediaItemVersionId)}/process`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        readContent: (mediaItemVersionId: string, options: { signal?: AbortSignal } = {}) =>",
        "          requestBlob(",
        "            `/api/media/versions/${encodeURIComponent(mediaItemVersionId)}/content`,",
        "            { signal: options.signal },",
        "          ),",
        "      },",
        "      derivatives: {",
        "        get: (mediaDerivativeId: string) =>",
        "          request<MediaDerivative>(`/api/media/derivatives/${encodeURIComponent(mediaDerivativeId)}`),",
        "        contentUnits: (mediaDerivativeId: string, filters: MediaContentUnitFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.afterOrdinal !== undefined) params.set('afterOrdinal', String(filters.afterOrdinal));",
        "          if (filters.pageNumber !== undefined) params.set('pageNumber', String(filters.pageNumber));",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<MediaContentUnitList>(",
        "            `/api/media/derivatives/${encodeURIComponent(mediaDerivativeId)}/content-units${suffix}`,",
        "          );",
        "        },",
        "        index: (mediaDerivativeId: string, payload: MediaIndexDerivativeRequest) =>",
        "          request<MediaIndexingOutcome>(",
        "            `/api/media/derivatives/${encodeURIComponent(mediaDerivativeId)}/index`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
        "      content: {",
        "        promoteGeneration: (payload: MediaContentPromoteRequest) =>",
        "          request<Record<string, unknown>>(`/api/media/content/generations/promote`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        search: (payload: MediaSearchRequest) =>",
        "          request<MediaContentSearchHit[]>(`/api/media/content/search`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      visual: {",
        "        indexDerivative: (mediaDerivativeId: string, payload: MediaIndexDerivativeRequest) =>",
        "          request<MediaIndexingOutcome>(",
        "            `/api/media/visual/derivatives/${encodeURIComponent(mediaDerivativeId)}/index`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        promoteGeneration: (payload: MediaVisualPromoteRequest) =>",
        "          request<Record<string, unknown>>(`/api/media/visual/generations/promote`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        search: (payload: MediaVisualSearchRequest) =>",
        "          request<MediaContentSearchHit[]>(`/api/media/visual/search`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      processingRuns: {",
        "        list: (filters: MediaProcessingRunFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.sourceMediaItemVersionId) {",
        "            params.set('sourceMediaItemVersionId', filters.sourceMediaItemVersionId);",
        "          }",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<MediaProcessingRun[]>(`/api/media/processing-runs${suffix}`);",
        "        },",
        "        get: (mediaProcessingRunId: string) =>",
        "          request<MediaProcessingRun>(",
        "            `/api/media/processing-runs/${encodeURIComponent(mediaProcessingRunId)}`,",
        "          ),",
        "      },",
        "      processors: {",
        "        list: () => request<{ available: boolean; items: MediaProcessorDescriptor[] }>(",
        "          `/api/media/processors`,",
        "        ),",
        "      },",
        "      references: {",
        "        bind: (payload: MediaBindReferenceRequest, options: { idempotencyKey: string }) =>",
        "          request<MediaReferenceBinding>(`/api/media/references/bind`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "media.references.bind"),'),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        resolve: (payload: MediaReferenceResolveRequest) => {",
        "          const params = new URLSearchParams();",
        "          params.set('holderType', payload.holderType);",
        "          params.set('holderId', payload.holderId);",
        "          params.set('propertyName', payload.propertyName);",
        "          for (const item of payload.allowedClassifications ?? []) {",
        "            params.append('allowedClassifications', item);",
        "          }",
        "          return request<MediaReference>(`/api/media/references/resolve?${params.toString()}`);",
        "        },",
        "      },",
        "    },",
        "    code: {",
        "      workspace: () => {",
        "        const url = `/api/code/branches`;",
        "        return request<CodeWorkspace>(url);",
        "      },",
        "      impact: (branchId,commitId) => {",
        "        const url = '/api/code/branches/'+encodeURIComponent(branchId)+'/impact';",
        "        return request<CodeImpact>(url+(commitId?'?commitId='+encodeURIComponent(commitId):''));",
        "      },",
        "      build: (branchId,payload,options) => {",
        "        const url = '/api/code/branches/'+encodeURIComponent(branchId)+'/builds';",
        "        const key=requireIdempotencyKey(options?.idempotencyKey,'code.build');",
        "        return request<CodeReceipt>(url, {",
        "          method:'POST',",
        "          headers:{'Content-Type':'application/json','Idempotency-Key':key},",
        "          body:JSON.stringify(payload),",
        "        });",
        "      },",
        "      getBuild: (branchId,buildId) => {",
        "        const url = '/api/code/branches/'+encodeURIComponent(branchId)+'/builds/';",
        "        return request<CodeBuild>(url+encodeURIComponent(buildId));",
        "      },",
        "      compareRows: (branchId,buildId,query) => {",
        "        const url = '/api/code/branches/'+encodeURIComponent(branchId)+'/builds/';",
        "        const params = new URLSearchParams({source:query.source,name:query.name,key:query.key});",
        "        for (const name of query.additionalKeys ?? []) params.append('additionalKey', name);",
        "        if (query.inputVersion !== undefined) params.set('inputVersion', query.inputVersion);",
        "        return request<CodeRowComparison>(url+encodeURIComponent(buildId)+'/compare?'+params);",
        "      },",
        "      exploreOutput: (branchId,buildId,payload) => {",
        "        const url = '/api/code/branches/'+encodeURIComponent(branchId)+'/builds/';",
        "        return request<DatasetExplorationResult>(url+encodeURIComponent(buildId)+'/explore',{",
        "          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),",
        "        });",
        "      },",
        "      getBranch: (branchId, commitId, includeSync) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}`;",
        "        const suffix = commitId ? '?commitId=' + encodeURIComponent(commitId) : '';",
        "        const sync = includeSync ? (suffix ? '&' : '?') + 'includeSync=true' : '';",
        "        return request<CodeBranchDetails>(url + suffix + sync);",
        "      },",
        "      getFile: (branchId, apiName, commitId) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}/files/` +",
        "          encodeURIComponent(apiName);",
        "        const suffix = commitId ? '?commitId=' + encodeURIComponent(commitId) : '';",
        "        return request<TransformSqlFile>(url + suffix);",
        "      },",
        "      getPullRequest: (pullId) => {",
        "        const url = `/api/code/pull-requests/${encodeURIComponent(pullId)}`;",
        "        return request<CodePullDetails>(url);",
        "      },",
        "      createBranch: (payload, options) => {",
        "        const url = `/api/code/branches`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.createBranch');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      commit: (branchId, payload, options) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}/commits`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.commit');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      check: (branchId, payload, options) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}/checks`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.check');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      tag: (branchId, payload, options) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}/tags`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.tag');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      archive: (branchId, payload, options) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}/archive`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.archive');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      propose: (branchId, payload, options) => {",
        "        const url = `/api/code/branches/${encodeURIComponent(branchId)}/pull-requests`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.propose');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      review: (pullId, payload, options) => {",
        "        const url = `/api/code/pull-requests/${encodeURIComponent(pullId)}/reviews`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.review');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "      merge: (pullId, payload, options) => {",
        "        const url = `/api/code/pull-requests/${encodeURIComponent(pullId)}/merge`;",
        "        const key = requireIdempotencyKey(options?.idempotencyKey, 'code.merge');",
        "        return request<CodeReceipt>(url, {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },",
        "          body: JSON.stringify(payload),",
        "        });",
        "      },",
        "    },",
        "    explorations: {",
        '      list: () => request<SavedExplorationList>("/api/explorations"),',
        "      get: (id, options = {}) => {",
        "        const params = new URLSearchParams();",
        '        if (options.version !== undefined) params.set("version", String(options.version));',
        '        if (options.before !== undefined) params.set("before", String(options.before));',
        "        const query = params.toString();",
        "        return request<SavedExploration>(",
        '          `/api/explorations/${encodeURIComponent(id)}` + (query ? "?" + query : ""),',
        "        );",
        "      },",
        "      create: (payload, options) =>",
        "        request<SavedExplorationReceipt>(`/api/explorations`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "explorations.create") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      save: (id, payload, options) =>",
        "        request<SavedExplorationReceipt>(`/api/explorations/${encodeURIComponent(id)}/versions`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "explorations.save") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      favorite: (id, payload, options) =>",
        "        request<SavedExplorationReceipt>(`/api/explorations/${encodeURIComponent(id)}/favorite`, {",
        '          method: "PUT",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "explorations.favorite") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "    },",
        "    shortcuts: {",
        "      get: () => request<WorkspaceShortcuts>(`/api/workspace/shortcuts`),",
        "      save: (payload, options) =>",
        "        request<ShortcutReceipt>(`/api/workspace/shortcuts`, {",
        '          method: "PUT",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "shortcuts.save") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "    },",
        "    workshop: {",
        "      get: (ref, options = {}) => {",
        "        const params = new URLSearchParams();",
        '        if (options.version !== undefined) params.set("version", String(options.version));',
        '        if (options.before !== undefined) params.set("before", String(options.before));',
        '        if (options.published !== undefined) params.set("published", String(options.published));',
        "        const query = params.toString();",
        "        return request<WorkshopModule>(",
        '          `/api/workshop/modules/${encodeURIComponent(ref)}` + (query ? "?" + query : ""),',
        "        );",
        "      },",
        "      save: (ref, payload, options) =>",
        "        request<WorkshopReceipt>(`/api/workshop/modules/${encodeURIComponent(ref)}/versions`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "workshop.save") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      publish: (ref, version, payload, options) =>",
        (
            "        request<WorkshopReceipt>(`/api/workshop/modules/${encodeURIComponent(ref)}"
            "/versions/${version}/publish`, {"
        ),
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "workshop.publish") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      restore: (ref, version, payload, options) =>",
        (
            "        request<WorkshopReceipt>(`/api/workshop/modules/${encodeURIComponent(ref)}"
            "/versions/${version}/restore`, {"
        ),
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "workshop.restore") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      describe: (ref, version, payload, options) =>",
        (
            "        request<WorkshopReceipt>(`/api/workshop/modules/${encodeURIComponent(ref)}"
            "/versions/${version}/description`, {"
        ),
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "workshop.describe") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      configure: (ref, payload, options) =>",
        "        request<WorkshopReceipt>(`/api/workshop/modules/${encodeURIComponent(ref)}/settings`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "workshop.configure") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "    },",
        "    worksheets: {",
        '      list: () => request<SqlWorksheetList>("/api/sql/worksheets"),',
        "      get: (id, options = {}) => {",
        "        const params = new URLSearchParams();",
        '        if (options.version !== undefined) params.set("version", String(options.version));',
        '        if (options.before !== undefined) params.set("before", String(options.before));',
        "        const query = params.toString();",
        "        return request<SqlWorksheet>(",
        '          `/api/sql/worksheets/${encodeURIComponent(id)}` + (query ? "?" + query : ""),',
        "        );",
        "      },",
        "      create: (payload, options) =>",
        "        request<SqlWorksheetReceipt>(`/api/sql/worksheets`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "worksheets.create") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      save: (id, payload, options) =>",
        "        request<SqlWorksheetReceipt>(`/api/sql/worksheets/${encodeURIComponent(id)}`, {",
        '          method: "PUT",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "worksheets.save") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      updateDraft: (id, payload, options) =>",
        "        request<SqlWorksheetReceipt>(`/api/sql/worksheets/${encodeURIComponent(id)}/draft`, {",
        '          method: "PUT",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "worksheets.updateDraft") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "    },",
        "    transforms: {",
        "      getSqlFile: (apiName: string, runId?: string) => {",
        "        const path = `/api/transforms/${encodeURIComponent(apiName)}/source`;",
        "        return request<TransformSqlFile>(runId ? path + '?runId=' + encodeURIComponent(runId) : path);",
        "      },",
        "      objectSqlCatalog: () => request<SqlObjectCatalog>('/api/sql/objects'),",
        "      queryObjectsSql: (payload: ObjectSqlQueryRequest) =>",
        "        request<DatasetSqlResult>('/api/sql/objects/query', {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json' },",
        "          body: JSON.stringify(payload),",
        "        }),",
        "      sqlPermissions: () => request<SqlPermissions>('/api/sql/permissions'),",
        "      downloadSqlPreview: (payload, options) =>",
        "        request<SqlCsvDownload>('/api/sql/download', {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '            options?.idempotencyKey, "transforms.downloadSqlPreview") },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      queryDatasets: (payload: DatasetSqlQueryRequest) =>",
        "        request<DatasetSqlResult>('/api/sql/query', {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json' },",
        "          body: JSON.stringify(payload),",
        "        }),",
        "      previewSql: (payload: TransformSqlPreviewRequest) =>",
        "        request<TransformSqlPreview>('/api/transforms/sql/preview', {",
        "          method: 'POST',",
        "          headers: { 'Content-Type': 'application/json' },",
        "          body: JSON.stringify(payload),",
        "        }),",
        "      registerSql: (payload: TransformSqlRegisterRequest) =>",
        "        request<TransformRow & {revision: string}>(`/api/transforms/sql`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json" },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "      run: (apiName: string, expectedRevision?: string) =>",
        "        request<TransformRunResult>(",
        "          `/api/transforms/${encodeURIComponent(apiName)}/run` +",
        "            (expectedRevision ? '?expectedRevision=' + encodeURIComponent(expectedRevision) : ''),",
        '          { method: "POST" },',
        "        ),",
        "      previewDue: (options: TransformSchedulerTickRequest = {}) => {",
        "        const params = new URLSearchParams();",
        "        if (options.maxRuns !== undefined) params.set('maxRuns', String(options.maxRuns));",
        "        const suffix = params.toString() ? `?${params.toString()}` : '';",
        "        return request<TransformSchedulerTickResult>(`/api/transforms/scheduler/due${suffix}`);",
        "      },",
        "      tick: (payload: TransformSchedulerTickRequest = {}) =>",
        "        request<TransformSchedulerTickResult>(`/api/transforms/scheduler/tick`, {",
        '          method: "POST",',
        '          headers: { "Content-Type": "application/json" },',
        "          body: JSON.stringify(payload),",
        "        }),",
        "    },",
        "    pipelines: {",
        "      nodeTypes: () =>",
        "        request<{ schemaVersion: 2; items: PipelineNodeDescriptorPayload[] }>(`/api/pipelines/node-types`),",
        "      trainedModels: () =>",
        "        request<{ available: boolean; items: TrainedModelDescriptor[]; count: number }>(",
        "          `/api/pipelines/trained-models`,",
        "        ),",
        "      branches: {",
        "        create: (payload: PipelineBranchCreateRequest, options: { idempotencyKey: string }) =>",
        "          request<PipelineBranch>(`/api/pipelines/branches`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, '
            '"pipelines.branches.create"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: (filters: { status?: string; limit?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<PipelineListResult<PipelineBranch>>(`/api/pipelines/branches${suffix}`);",
        "        },",
        "        get: (branchId: string) =>",
        "          request<PipelineBranch>(`/api/pipelines/branches/${encodeURIComponent(branchId)}`),",
        (
            "        updateGraph: (branchId: string, payload: PipelineGraphUpdateRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<PipelineBranch>(`/api/pipelines/branches/${encodeURIComponent(branchId)}/graph`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "pipelines.branches.updateGraph"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        diff: (branchId: string) =>",
        "          request<Record<string, unknown>>(`/api/pipelines/branches/${encodeURIComponent(branchId)}/diff`),",
        "        rebase: (branchId: string, payload: PipelineBranchRebaseRequest) =>",
        "          request<PipelineBranch>(`/api/pipelines/branches/${encodeURIComponent(branchId)}/rebase`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        (
            "        propose: (branchId: string, payload: PipelineBranchProposeRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<PipelineProposal>(`/api/pipelines/branches/${encodeURIComponent(branchId)}/propose`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, '
            '"pipelines.branches.propose"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        abandon: (branchId: string) =>",
        "          request<PipelineBranch>(`/api/pipelines/branches/${encodeURIComponent(branchId)}/abandon`, {",
        '            method: "POST",',
        "          }),",
        "      },",
        "      graph: {",
        "        validate: (branchId: string) =>",
        (
            "          request<Record<string, unknown>>("
            "`/api/pipelines/branches/${encodeURIComponent(branchId)}/validate`),"
        ),
        "        suggestCasts: (branchId: string, nodeId: string) =>",
        "          request<Record<string, unknown>>(",
        (
            "            `/api/pipelines/branches/${encodeURIComponent(branchId)}/nodes/"
            "${encodeURIComponent(nodeId)}/casts`,"
        ),
        "          ),",
        "        previewNode: (branchId: string, nodeId: string, options: PipelinePreviewNodeRequest = {}) =>",
        "          request<Record<string, unknown>>(",
        (
            "            `/api/pipelines/branches/${encodeURIComponent(branchId)}/nodes/"
            "${encodeURIComponent(nodeId)}/preview`,"
        ),
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(options),",
        "            },",
        "          ),",
        "        stats: (branchId: string, nodeId: string, options: PipelinePreviewNodeRequest = {}) =>",
        "          request<Record<string, unknown>>(",
        (
            "            `/api/pipelines/branches/${encodeURIComponent(branchId)}/nodes/"
            "${encodeURIComponent(nodeId)}/stats`,"
        ),
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(options),",
        "            },",
        "          ),",
        "        runTests: (branchId: string) =>",
        (
            "          request<Record<string, unknown>>("
            "`/api/pipelines/branches/${encodeURIComponent(branchId)}/tests/run`, {"
        ),
        '            method: "POST",',
        "          }),",
        "      },",
        "      proposals: {",
        "        list: (filters: { status?: string; limit?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<PipelineListResult<PipelineProposal>>(`/api/pipelines/proposals${suffix}`);",
        "        },",
        "        get: (proposalId: string) =>",
        "          request<PipelineProposal>(`/api/pipelines/proposals/${encodeURIComponent(proposalId)}`),",
        "        assign: (proposalId: string, payload: PipelineProposalAssignRequest) =>",
        "          request<PipelineProposal>(`/api/pipelines/proposals/${encodeURIComponent(proposalId)}/assign`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        decide: (proposalId: string, payload: PipelineProposalDecisionRequest) =>",
        "          request<PipelineProposal>(`/api/pipelines/proposals/${encodeURIComponent(proposalId)}/decision`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        execute: (proposalId: string) =>",
        "          request<PipelineVersion>(`/api/pipelines/proposals/${encodeURIComponent(proposalId)}/execute`, {",
        '            method: "POST",',
        "          }),",
        "        withdraw: (proposalId: string) =>",
        "          request<PipelineProposal>(`/api/pipelines/proposals/${encodeURIComponent(proposalId)}/withdraw`, {",
        '            method: "POST",',
        "          }),",
        "      },",
        "      versions: {",
        "        list: (pipelineId: string, filters: { limit?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<PipelineListResult<PipelineVersion>>(",
        "            `/api/pipelines/${encodeURIComponent(pipelineId)}/versions${suffix}`,",
        "          );",
        "        },",
        "        get: (versionId: string) =>",
        "          request<PipelineVersion>(`/api/pipelines/versions/${encodeURIComponent(versionId)}`),",
        "      },",
        "      deployments: {",
        "        list: (pipelineId: string, filters: { limit?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<PipelineListResult<PipelineDeployment>>(",
        "            `/api/pipelines/${encodeURIComponent(pipelineId)}/deployments${suffix}`,",
        "          );",
        "        },",
        "      },",
        "      previewRuns: {",
        (
            "        create: (branchId: string, payload: PipelinePreviewRunCreateRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<PipelinePreviewRun>(",
        "            `/api/pipelines/branches/${encodeURIComponent(branchId)}/preview-runs`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        '                "Content-Type": "application/json",',
        (
            '                "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "pipelines.previewRuns.create"),'
        ),
        "              },",
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        get: (previewRunId: string) =>",
        "          request<PipelinePreviewRun>(`/api/pipelines/preview-runs/${encodeURIComponent(previewRunId)}`),",
        "        cancel: (previewRunId: string) =>",
        "          request<PipelinePreviewRun>(",
        "            `/api/pipelines/preview-runs/${encodeURIComponent(previewRunId)}/cancel`,",
        '            { method: "POST" },',
        "          ),",
        "      },",
        (
            "      deploy: (pipelineId: string, versionId: string, payload: PipelineDeployRequest = {}, "
            "options: { idempotencyKey: string }) =>"
        ),
        "        request<PipelineDeploymentResult>(",
        "          `/api/pipelines/${encodeURIComponent(pipelineId)}/deploy/${encodeURIComponent(versionId)}`,",
        "          {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "pipelines.deploy"),'),
        "            },",
        "            body: JSON.stringify(payload),",
        "          },",
        "        ),",
        "      runs: {",
        (
            "        start: (pipelineId: string, payload: PipelineRunStartRequest = {}, "
            "options: { idempotencyKey: string; waitSeconds?: number }) =>"
        ),
        (
            "          request<PipelineRun>(`/api/pipelines/${encodeURIComponent(pipelineId)}/runs` + "
            "`${options?.waitSeconds === undefined ? '' : `?waitSeconds=${options.waitSeconds}`}`, {"
        ),
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "pipelines.runs.start"),'),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        list: (pipelineId: string, filters: { cursor?: string; limit?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.cursor) params.set('cursor', filters.cursor);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<PipelineListResult<PipelineRun>>(",
        "            `/api/pipelines/${encodeURIComponent(pipelineId)}/runs${suffix}`,",
        "          );",
        "        },",
        "        get: (runId: string) => request<PipelineRun>(`/api/pipelines/runs/${encodeURIComponent(runId)}`),",
        (
            "        events: (runId: string, options: "
            "StreamFoundryLiteOperationEventsOptions<PipelineRunEvent> & "
            "{ lastEventId?: string | number } = {}) => {"
        ),
        "          const { lastEventId, ...streamOptions } = options;",
        "          return streamFoundryLiteOperationEvents<PipelineRunEvent>(",
        "            `/api/pipelines/runs/${encodeURIComponent(runId)}/events`,",
        "            {",
        "              ...clientOptions,",
        "              ...streamOptions,",
        "              headers: {",
        "                ...(clientOptions.headers ?? {}),",
        "                ...(streamOptions.headers ?? {}),",
        "                ...(lastEventId === undefined ? {} : { 'Last-Event-ID': String(lastEventId) }),",
        "              },",
        "            },",
        "          );",
        "        },",
        "        timeline: (runId: string) =>",
        "          request<Record<string, unknown>>(`/api/pipelines/runs/${encodeURIComponent(runId)}/timeline`),",
        (
            "        cancel: (runId: string, payload: PipelineRunCancelRequest = {}, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<PipelineRun>(`/api/pipelines/runs/${encodeURIComponent(runId)}/cancel`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        ('              "Idempotency-Key": requireIdempotencyKey(options?.idempotencyKey, "pipelines.runs.cancel"),'),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      schedules: {",
        (
            "        upsert: (pipelineId: string, payload: PipelineScheduleUpsertRequest, "
            "options: { idempotencyKey: string }) =>"
        ),
        "          request<PipelineSchedule>(`/api/pipelines/${encodeURIComponent(pipelineId)}/schedule`, {",
        '            method: "PUT",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "pipelines.schedules.upsert"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        get: (pipelineId: string) =>",
        "          request<PipelineSchedule | null>(`/api/pipelines/${encodeURIComponent(pipelineId)}/schedule`),",
        "        pause: (pipelineId: string, options: { idempotencyKey: string }) =>",
        "          request<PipelineSchedule>(",
        "            `/api/pipelines/${encodeURIComponent(pipelineId)}/schedule/pause`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        (
            '                "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "pipelines.schedules.pause"),'
        ),
        "              },",
        "            },",
        "          ),",
        "        resume: (pipelineId: string, options: { idempotencyKey: string }) =>",
        "          request<PipelineSchedule>(",
        "            `/api/pipelines/${encodeURIComponent(pipelineId)}/schedule/resume`,",
        "            {",
        '              method: "POST",',
        "              headers: {",
        (
            '                "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "pipelines.schedules.resume"),'
        ),
        "              },",
        "            },",
        "          ),",
        "        delete: (pipelineId: string, options: { idempotencyKey: string }) =>",
        "          request<Record<string, unknown>>(`/api/pipelines/${encodeURIComponent(pipelineId)}/schedule`, {",
        '            method: "DELETE",',
        "            headers: {",
        (
            '              "Idempotency-Key": requireIdempotencyKey('
            'options?.idempotencyKey, "pipelines.schedules.delete"),'
        ),
        "            },",
        "          }),",
        "        previewDue: (options: { maxRuns?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.maxRuns !== undefined) params.set('maxRuns', String(options.maxRuns));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<PipelineListResult<PipelineSchedule>>(`/api/pipelines/scheduler/due${suffix}`);",
        "        },",
        "        tick: (options: { maxRuns?: number } = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.maxRuns !== undefined) params.set('maxRuns', String(options.maxRuns));",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<Record<string, unknown>>(`/api/pipelines/scheduler/tick${suffix}`, {",
        '            method: "POST",',
        "          });",
        "        },",
        "      },",
        "    },",
        "    operations: {",
    ]
    lines.extend(_ts_operation_client_lines())
    lines.extend(["    },", "  };", "}", ""])
    return lines


def _ts_object_client_lines(objects: Sequence[ObjectClientSurface]) -> list[str]:
    lines: list[str] = []
    for object_def in objects:
        path_name = json.dumps(object_def.api_name)
        lines.extend(
            [
                f"      {object_def.api_name}: {{",
                "        get: (id: string, options?: { explain?: boolean }) => {",
                "          const suffix = options?.explain ? '?explain=true' : '';",
                (
                    f"          return request<{object_def.response_type}>(`/api/objects/{object_def.api_name}/"
                    "${encodeURIComponent(id)}${suffix}`);"
                ),
                "        },",
                "        query: (payload: ObjectQueryRequest = {}) =>",
                (
                    f"          request<ObjectQueryResult<{object_def.response_type}>>"
                    f"(`/api/objects/{object_def.api_name}/query`, {{"
                ),
                '            method: "POST",',
                f"            headers: {{ 'Content-Type': 'application/json', 'X-Foundry-Lite-Object': {path_name} }},",
                "            body: JSON.stringify(payload),",
                "          }),",
                "        aggregate: (payload: ObjectAggregateRequest) =>",
                (f"          request<ObjectAggregationResult>(`/api/objects/{object_def.api_name}/aggregate`, {{"),
                '            method: "POST",',
                f"            headers: {{ 'Content-Type': 'application/json', 'X-Foundry-Lite-Object': {path_name} }},",
                "            body: JSON.stringify(payload),",
                "          }),",
                "      },",
            ]
        )
    return lines


def _ts_action_client_lines(actions: Sequence[ActionClientSurface]) -> list[str]:
    lines: list[str] = []
    for action_def in actions:
        target = "payload.objectType" if action_def.target_kind == "interface" else json.dumps(action_def.target)
        action_name = json.dumps(action_def.api_name)
        batch_operation_name = json.dumps(f"{action_def.api_name}.applyBatch")
        validate_payload_type = action_def.payload_type.replace("ApplyRequest", "ValidateRequest")
        batch_payload_type = action_def.payload_type.replace("ApplyRequest", "ApplyBatchRequest")
        lines.extend(
            [
                f"      {action_def.api_name}: {{",
                "        uploadParameter: (parameterName: string, payload: ActionMediaUploadRequest) => {",
                "          const form = new FormData();",
                f"          form.append('objectType', {target});",
                "          form.append('objectId', payload.objectId);",
                "          form.append('file', payload.file, payload.fileName ?? 'upload.bin');",
                "          if (payload.suppliedMimeType) form.append('suppliedMimeType', payload.suppliedMimeType);",
                "          if (payload.format) form.append('format', payload.format);",
                f"          return request<ActionMediaUploadResult>(`/api/actions/{action_def.api_name}/parameters/"
                + "${encodeURIComponent(parameterName)}/uploads`, {",
                "            method: 'POST',",
                "            headers: { 'Idempotency-Key': requireIdempotencyKey(",
                f"              payload.idempotencyKey, '{action_def.api_name}.uploadParameter',",
                "            ) },",
                "            body: form,",
                "          });",
                "        },",
                f"        validate: (payload: {validate_payload_type}) =>",
                f"          request<ActionValidationResponse>(`/api/actions/{action_def.api_name}/validate`, {{",
                '            method: "POST",',
                '            headers: { "Content-Type": "application/json" },',
                "            body: JSON.stringify({",
                f"              target: {{ objectType: {target}, objectId: payload.objectId }},",
                "              expectedObjectVersion: payload.expectedObjectVersion,",
                "              params: payload.params,",
                "            }),",
                "          }),",
                f"        plan: (payload: {validate_payload_type}) =>",
                f"          request<ActionExecutionPlanResponse>(`/api/actions/{action_def.api_name}/plan`, {{",
                '            method: "POST",',
                '            headers: { "Content-Type": "application/json" },',
                "            body: JSON.stringify({",
                f"              target: {{ objectType: {target}, objectId: payload.objectId }},",
                "              expectedObjectVersion: payload.expectedObjectVersion,",
                "              params: payload.params,",
                "            }),",
                "          }),",
                f"        dryRun: (payload: {validate_payload_type}) =>",
                f"          request<ActionExecutionPlanResponse>(`/api/actions/{action_def.api_name}/dry-run`, {{",
                '            method: "POST",',
                '            headers: { "Content-Type": "application/json" },',
                "            body: JSON.stringify({",
                f"              target: {{ objectType: {target}, objectId: payload.objectId }},",
                "              expectedObjectVersion: payload.expectedObjectVersion,",
                "              params: payload.params,",
                "            }),",
                "          }),",
                f"        apply: (payload: {action_def.payload_type}) =>",
                f"          request<ActionApplyResponse>(`/api/actions/{action_def.api_name}/apply`, {{",
                '            method: "POST",',
                "            headers: {",
                '              "Content-Type": "application/json",',
                '              "Idempotency-Key": requireIdempotencyKey(',
                "                payload.idempotencyKey,",
                f"                {action_name},",
                "              ),",
                "            },",
                "            body: JSON.stringify({",
                f"              target: {{ objectType: {target}, objectId: payload.objectId }},",
                "              expectedObjectVersion: payload.expectedObjectVersion,",
                "              params: payload.params,",
                "            }),",
                "          }),",
                f"        applyBatch: (payload: {batch_payload_type}, options: {{ idempotencyKey: string }}) =>",
                f"          request<ActionBatchApplyResponse>(`/api/actions/{action_def.api_name}/apply-batch`, {{",
                '            method: "POST",',
                "            headers: {",
                '              "Content-Type": "application/json",',
                '              "Idempotency-Key": requireIdempotencyKey(',
                "                options?.idempotencyKey,",
                f"                {batch_operation_name},",
                "              ),",
                "            },",
                "            body: JSON.stringify({",
                f"              objectType: {target},",
                "              targets: payload.targets,",
                "              params: payload.params,",
                "            }),",
                "          }),",
                "      },",
            ]
        )
    return lines


def _ts_interface_client_lines(surface: SdkClientSurface) -> list[str]:
    lines: list[str] = []
    for interface_def in surface.interfaces:
        if interface_def.api_name == "generic":
            lines.extend(
                [
                    "      generic: {",
                    "        query: (interfaceType: string, payload: InterfaceQueryRequest = {}) =>",
                    "          request<ObjectQueryResult<GenericObject>>(",
                    "            `/api/interfaces/${encodeURIComponent(interfaceType)}/query`,",
                    (
                        '            { method: "POST", headers: { "Content-Type": "application/json" }, '
                        "body: JSON.stringify(payload) },"
                    ),
                    "          ),",
                    "      },",
                ]
            )
            continue
        lines.extend(
            [
                f"      {interface_def.api_name}: {{",
                "        query: (payload: InterfaceQueryRequest = {}) =>",
                "          request<ObjectQueryResult<GenericObject>>(",
                f"            `/api/interfaces/{interface_def.api_name}/query`,",
                (
                    '            { method: "POST", headers: { "Content-Type": "application/json" }, '
                    "body: JSON.stringify(payload) },"
                ),
                "          ),",
                "      },",
            ]
        )
    return lines


def _ts_function_client_lines(surface: SdkClientSurface) -> list[str]:
    lines: list[str] = []
    for function_def in surface.functions:
        if function_def.api_name == "generic":
            lines.extend(
                [
                    "      generic: {",
                    "        execute: (functionType: string, payload: FunctionExecuteRequest = {}) =>",
                    "          request<FunctionExecutionResult>(",
                    "            `/api/functions/${encodeURIComponent(functionType)}/execute`,",
                    (
                        '            { method: "POST", headers: { "Content-Type": "application/json" }, '
                        "body: JSON.stringify(payload) },"
                    ),
                    "          ),",
                    "      },",
                ]
            )
            continue
        lines.extend(
            [
                f"      {function_def.api_name}: {{",
                "        execute: (payload: FunctionExecuteRequest = {}) =>",
                "          request<FunctionExecutionResult>(",
                f"            `/api/functions/{function_def.api_name}/execute`,",
                (
                    '            { method: "POST", headers: { "Content-Type": "application/json" }, '
                    "body: JSON.stringify(payload) },"
                ),
                "          ),",
                "      },",
            ]
        )
    return lines


def _ts_operation_client_lines() -> list[str]:
    return [
        "      admin: {",
        "        overview: () => request<AdminReadinessOverview>(`/api/operations/admin/overview`),",
        "        taskPlan: () => request<AdminTaskPlan>(`/api/operations/admin/task-plan`),",
        "      },",
        "      runs: {",
        "        list: (filters: RuntimeRunQueryFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.runType) params.set('runType', String(filters.runType));",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.since) params.set('since', filters.since);",
        "          if (filters.until) params.set('until', filters.until);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          if (filters.cursor) params.set('cursor', filters.cursor);",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<RuntimeRunQueryResult>(`/api/operations/runs${suffix}`);",
        "        },",
        "        detail: (runType: string, runId: string) => request<RuntimeRunDetail>(",
        "          `/api/operations/runs/${encodeURIComponent(runType)}/${encodeURIComponent(runId)}`,",
        "        ),",
        "        promptArtifact: (runId: string, artifactId: string) => request<PromptArtifactReadResult>(",
        "          `/api/operations/runs/ai/${encodeURIComponent(runId)}` +",
        "            `/prompt-artifacts/${encodeURIComponent(artifactId)}`,",
        "        ),",
        "      },",
        "      backupRestore: {",
        "        preflight: (payload: BackupRestorePreflightRequest = {}) =>",
        "          request<BackupRestorePreflightReport>(`/api/operations/backup-restore/preflight`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        createArtifact: (payload: BackupRestoreArtifactCreateRequest = {}) =>",
        "          request<BackupRestoreArtifactReceipt>(`/api/operations/backup-restore/artifacts`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        restoreArtifact: (payload: BackupRestoreArtifactRestoreRequest) =>",
        "          request<BackupRestoreArtifactRestoreReport>(`/api/operations/backup-restore/artifacts/restore`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        executeArtifactRestore: (payload: BackupRestoreArtifactRestoreRequest) =>",
        (
            "          request<BackupRestoreArtifactRestoreReport>("
            "`/api/operations/backup-restore/artifacts/restore/execute`, {"
        ),
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        startRestoreMode: (payload: BackupRestoreModeStartRequest = {}) =>",
        "          request<BackupRestoreModeReport>(`/api/operations/backup-restore/restore-mode/start`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        restoreModeStatus: (restoreId: string) =>",
        "          request<BackupRestoreModeReport>(",
        "            `/api/operations/backup-restore/restore-mode/${encodeURIComponent(restoreId)}`,",
        "          ),",
        (
            "        postRestoreValidation: (restoreId: string, payload: "
            "BackupRestorePostRestoreValidationRequest = {}) =>"
        ),
        "          request<BackupRestorePostRestoreValidationReport>(",
        (
            "            `/api/operations/backup-restore/restore-mode/"
            "${encodeURIComponent(restoreId)}/post-restore-validation`,"
        ),
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        approveResume: (restoreId: string, payload: BackupRestoreResumeApprovalRequest = {}) =>",
        "          request<BackupRestoreModeReport>(",
        "            `/api/operations/backup-restore/restore-mode/${encodeURIComponent(restoreId)}/approve-resume`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        recoveryOverview: () =>",
        "          request<BackupRestoreRecoveryOverview>(`/api/operations/recovery/overview`),",
        "      },",
        "      outbox: {",
        "        publishPending: (payload: OutboxPublishRequest = {}) =>",
        "          request<OutboxPublishBatchResult>(`/api/operations/outbox/publish`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "      },",
        "      deadLetterRecords: {",
        "        list: (filters: { status?: DeadLetterRecordStatus } = {}) => {",
        "          const suffix = filters.status ? `?status=${encodeURIComponent(filters.status)}` : '';",
        "          return request<DeadLetterRecord[]>(`/api/operations/dead-letter-records${suffix}`);",
        "        },",
        "        get: (id: string) =>",
        "          request<DeadLetterRecord>(`/api/operations/dead-letter-records/${encodeURIComponent(id)}`),",
        "        retry: (id: string, options: { idempotencyKey: string }) =>",
        "          request<DeadLetterRecordRetryResult>(",
        "            `/api/operations/dead-letter-records/${encodeURIComponent(id)}/retry`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "operations.deadLetterRecords.retry") },'
        ),
        "            },",
        "          ),",
        "        retryTransform: (id: string, options: { idempotencyKey: string }) =>",
        "          request<TransformRecordDlqRetryResult>(",
        "            `/api/operations/dead-letter-records/${encodeURIComponent(id)}/retry-transform`,",
        "            {",
        '              method: "POST",',
        (
            '              headers: { "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "operations.deadLetterRecords.retryTransform") },'
        ),
        "            },",
        "          ),",
        "        bulkRetry: (ids: string[], options: { idempotencyKey: string }) =>",
        "          request<DeadLetterRecordBulkRetryResult>(`/api/operations/dead-letter-records/bulk-retry`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "operations.deadLetterRecords.bulkRetry"),'
        ),
        "            },",
        "            body: JSON.stringify({ ids }),",
        "          }),",
        "        discard: (id: string) =>",
        "          request<DeadLetterRecordDiscardResult>(",
        "            `/api/operations/dead-letter-records/${encodeURIComponent(id)}/discard`,",
        '            { method: "POST" },',
        "          ),",
        "      },",
        "      deadLetterEvents: {",
        "        retry: (id: string) => request<RuntimeRetryResult>(",
        "          `/api/operations/dead-letter-events/${encodeURIComponent(id)}/retry`,",
        '          { method: "POST" },',
        "        ),",
        "      },",
        "      icebergMaintenance: {",
        "        planReadOnly: (datasetRef: string, options: IcebergMaintenancePlanOptions = {}) => {",
        "          const params = new URLSearchParams();",
        "          params.set('datasetRef', datasetRef);",
        "          if (options.branch) params.set('branch', options.branch);",
        "          if (options.smallFileThresholdBytes !== undefined) {",
        "            params.set('smallFileThresholdBytes', String(options.smallFileThresholdBytes));",
        "          }",
        "          if (options.fileCountThreshold !== undefined) {",
        "            params.set('fileCountThreshold', String(options.fileCountThreshold));",
        "          }",
        "          if (options.readAmplificationThreshold !== undefined) {",
        "            params.set('readAmplificationThreshold', String(options.readAmplificationThreshold));",
        "          }",
        "          if (options.retentionMinSnapshots !== undefined) {",
        "            params.set('retentionMinSnapshots', String(options.retentionMinSnapshots));",
        "          }",
        "          return request<IcebergMaintenancePlan>(`/api/operations/maintenance/iceberg?${params.toString()}`);",
        "        },",
        "        plan: (datasetRef: string, options: IcebergMaintenancePlanOptions = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.branch) params.set('branch', options.branch);",
        "          if (options.smallFileThresholdBytes !== undefined) {",
        "            params.set('smallFileThresholdBytes', String(options.smallFileThresholdBytes));",
        "          }",
        "          if (options.fileCountThreshold !== undefined) {",
        "            params.set('fileCountThreshold', String(options.fileCountThreshold));",
        "          }",
        "          if (options.readAmplificationThreshold !== undefined) {",
        "            params.set('readAmplificationThreshold', String(options.readAmplificationThreshold));",
        "          }",
        "          if (options.retentionMinSnapshots !== undefined) {",
        "            params.set('retentionMinSnapshots', String(options.retentionMinSnapshots));",
        "          }",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<IcebergMaintenancePlan>(",
        "            `/api/operations/maintenance/iceberg/${encodeURIComponent(datasetRef)}/plan${suffix}`,",
        '            { method: "POST" },',
        "          );",
        "        },",
        "        run: (datasetRef: string, options: IcebergMaintenancePlanOptions = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (options.branch) params.set('branch', options.branch);",
        "          if (options.smallFileThresholdBytes !== undefined) {",
        "            params.set('smallFileThresholdBytes', String(options.smallFileThresholdBytes));",
        "          }",
        "          if (options.fileCountThreshold !== undefined) {",
        "            params.set('fileCountThreshold', String(options.fileCountThreshold));",
        "          }",
        "          if (options.readAmplificationThreshold !== undefined) {",
        "            params.set('readAmplificationThreshold', String(options.readAmplificationThreshold));",
        "          }",
        "          if (options.retentionMinSnapshots !== undefined) {",
        "            params.set('retentionMinSnapshots', String(options.retentionMinSnapshots));",
        "          }",
        "          const suffix = params.toString() ? `?${params.toString()}` : '';",
        "          return request<IcebergMaintenanceRun>(",
        "            `/api/operations/maintenance/iceberg/${encodeURIComponent(datasetRef)}/run${suffix}`,",
        '            { method: "POST" },',
        "          );",
        "        },",
        "      },",
        "      index: {",
        "        replayObjectType: (objectType: string) => request<ObjectIndexRebuildResult>(",
        "          `/api/operations/index/${encodeURIComponent(objectType)}/replay`,",
        '          { method: "POST" },',
        "        ),",
        "        replayFailedRun: (runId: string) => request<ObjectIndexRebuildResult>(",
        "          `/api/operations/runs/index/${encodeURIComponent(runId)}/replay`,",
        '          { method: "POST" },',
        "        ),",
        "        replayOntologyReindex: (objectType: string, payload: OntologyObjectReindexRequest) =>",
        "          request<OntologyObjectReindexResult>(",
        "            `/api/operations/index/${encodeURIComponent(objectType)}/ontology-reindex`,",
        '            { method: "POST", headers: { "Content-Type": "application/json" }, '
        "body: JSON.stringify(payload) },",
        "          ),",
        "      },",
        "      lineage: {",
        "        graph: (options = {}) => {",
        "          const params = new URLSearchParams();",
        '          if (options.branch) params.set("branch", options.branch);',
        '          if (options.versionId) params.set("versionId", options.versionId);',
        "          const query = params.toString();",
        '          return request<DatasetLineageGraph>("/api/operations/lineage/graph" + (query ? "?" + query : ""));',
        "        },",
        "        createFile: (payload, options) =>",
        '          request<{ resource: ResourceItem }>("/api/operations/lineage/files", {',
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '              options?.idempotencyKey, "operations.lineage.createFile") },',
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.resource),",
        "        getFile: (rid) =>",
        "          request<LineageGraphFile>(`/api/operations/lineage/files/${encodeURIComponent(rid)}`),",
        "        updateFile: (rid, payload, options) =>",
        "          request<{ resource: ResourceItem }>(`/api/operations/lineage/files/${encodeURIComponent(rid)}`, {",
        '            method: "PUT",',
        '            headers: { "Content-Type": "application/json", "Idempotency-Key": requireIdempotencyKey(',
        '              options?.idempotencyKey, "operations.lineage.updateFile") },',
        "            body: JSON.stringify(payload),",
        "          }).then((body) => body.resource),",
        "        logic: (versionId: string) => request<LineageLogic>(",
        '          "/api/operations/lineage/logic?" + new URLSearchParams({ versionId }).toString(),',
        "        ),",
        "        get: (resourceId: string) => {",
        "          const params = new URLSearchParams();",
        "          params.set('resourceId', resourceId);",
        "          return request<LineageEdge[]>(`/api/operations/lineage?${params.toString()}`);",
        "        },",
        "      },",
        "      observability: {",
        "        detect: (payload: ObservabilityDetectRequest) =>",
        "          request<ObservabilityReport>(`/api/operations/observability/detect`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        detectAndRecord: (payload: ObservabilityDetectRequest) =>",
        "          request<ObservabilityStoredReport>(`/api/operations/observability/detect-and-record`, {",
        '            method: "POST",',
        '            headers: { "Content-Type": "application/json" },',
        "            body: JSON.stringify(payload),",
        "          }),",
        "        listIncidents: (filters: ObservabilityIncidentListFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const query = params.toString();",
        "          return request<StoredObservabilityIncident[]>(",
        "            `/api/operations/observability/incidents${query ? `?${query}` : ''}`,",
        "          );",
        "        },",
        "        acknowledgeIncident: (incidentId: string) =>",
        "          request<StoredObservabilityIncident>(",
        "            `/api/operations/observability/incidents/${encodeURIComponent(incidentId)}/acknowledge`,",
        '            { method: "POST" },',
        "          ),",
        "        resolveIncident: (incidentId: string, payload: ObservabilityIncidentResolveRequest = {}) =>",
        "          request<StoredObservabilityIncident>(",
        "            `/api/operations/observability/incidents/${encodeURIComponent(incidentId)}/resolve`,",
        (
            '            { method: "POST", headers: { "Content-Type": "application/json" }, '
            "body: JSON.stringify(payload) },"
        ),
        "          ),",
        "      },",
        "      reconciliation: {",
        "        list: (filters: ActionWritebackQueueFilters = {}) => {",
        "          const params = new URLSearchParams();",
        "          if (filters.status) params.set('status', filters.status);",
        "          if (filters.limit !== undefined) params.set('limit', String(filters.limit));",
        "          const query = params.toString();",
        "          return request<ActionWritebackQueueResult>(",
        "            `/api/operations/reconciliation/writebacks${query ? `?${query}` : ''}`,",
        "          );",
        "        },",
        "        resolve: (writebackId: string, payload: ActionWritebackReconciliationRequest) =>",
        "          request<ActionWritebackReconciliationResult>(",
        "            `/api/operations/reconciliation/${encodeURIComponent(writebackId)}/resolve`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "        approveRecovery: (writebackId: string, payload: ActionWritebackRecoveryApprovalRequest) =>",
        "          request<ActionWritebackRecoveryItem>(",
        "            `/api/operations/reconciliation/${encodeURIComponent(writebackId)}/approve-recovery`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
        "      transforms: {",
        "        retry: (runId: string) => request<TransformRetryResult>(",
        "          `/api/operations/runs/transform/${encodeURIComponent(runId)}/retry`,",
        '          { method: "POST" },',
        "        ),",
        "      },",
        "      workflows: {",
        (
            "        startConnectorSync: "
            "(payload: ConnectorSyncWorkflowStartRequest, options: { idempotencyKey: string }) =>"
        ),
        "          request<ProductWorkflowRun>(`/api/operations/workflows/connector-sync/start`, {",
        '            method: "POST",',
        "            headers: {",
        '              "Content-Type": "application/json",',
        (
            '              "Idempotency-Key": '
            'requireIdempotencyKey(options?.idempotencyKey, "operations.workflows.startConnectorSync"),'
        ),
        "            },",
        "            body: JSON.stringify(payload),",
        "          }),",
        "        get: (workflowRunId: string) =>",
        "          request<ProductWorkflowRun>(`/api/operations/workflows/${encodeURIComponent(workflowRunId)}`),",
        "        cancel: (workflowRunId: string, payload: ProductWorkflowCancelRequest = {}) =>",
        "          request<ProductWorkflowRun>(",
        "            `/api/operations/workflows/${encodeURIComponent(workflowRunId)}/cancel`,",
        "            {",
        '              method: "POST",',
        '              headers: { "Content-Type": "application/json" },',
        "              body: JSON.stringify(payload),",
        "            },",
        "          ),",
        "      },",
    ]
