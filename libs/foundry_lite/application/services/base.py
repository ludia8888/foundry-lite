"""Application service helpers for base workflows."""

from __future__ import annotations

from collections.abc import Mapping
from pathlib import Path
from typing import ClassVar

from foundry_lite.application.dependencies import (
    ActionEffectExecutor,
    ActionExecutionRepository,
    ActionFunctionExecutor,
    ActionRunOrchestrator,
    CoreDependencies,
    MediaSourceWorkspace,
    OntologyDefinitionReader,
    OsdkDownloadTokenSigner,
    OsdkReleaseArtifactStore,
    SourceUploadStagingStore,
    TransformSourceStore,
)
from foundry_lite.application.dependency_release import (
    GovernedReleaseDeliveryConfig,
    GovernedReleaseLiveAttestationRepository,
    GovernedReleaseLiveAuthority,
    InfrastructureDeploymentAdapter,
    ReleaseDeliveryRepository,
    SourceControlReleasePort,
)
from foundry_lite.application.dependency_workspace_ports import (
    AipStudioRepository,
    CodeRepository,
    ExplorationRepository,
    OntologyDiscoveryRepository,
    WorkshopRepository,
    WorkspaceNavigationRepository,
)
from foundry_lite.application.pipeline_runtime_dependencies import (
    GovernedSemanticModelPort,
    MediaProcessorRegistry,
    PipelineExecutionRepository,
    SemanticRowCacheRepository,
    VirtualTableReader,
    VirtualTableRepository,
)
from foundry_lite.application.ports import (
    ActionRepository,
    AiEvalRepository,
    AiRunRepository,
    BackupArtifactStore,
    ComputeAdapter,
    ConnectorAdapter,
    ConnectorRegistryRepository,
    ContextProvider,
    DatasetQualityRepository,
    DatasetRepository,
    DatasetStorageAdapter,
    DatasetTransactionRepository,
    DatasetVersionRepository,
    MaterializationRepository,
    McpRateLimiter,
    MetadataRepository,
    ObjectIndexRepository,
    ObjectIndexRowHashRepository,
    ObjectReadRepository,
    ObjectSetRepository,
    OntologyRepository,
    ResourceCatalogRepository,
    RuntimeRepository,
    SqlWorksheetRepository,
    StreamAdapter,
    TransactionManager,
    TransformRepository,
    WorkflowAdapter,
)
from foundry_lite.application.ports.action_notification_policy_repository import ActionNotificationPolicyRepository
from foundry_lite.application.ports.citation_source import CitationSourceVerifier
from foundry_lite.application.ports.completion_model import CompletionModelAdapter
from foundry_lite.application.ports.content_index import ContentIndexAdapter
from foundry_lite.application.ports.embedding_model import EmbeddingModelAdapter
from foundry_lite.application.ports.erasure_repository import ErasureRepository
from foundry_lite.application.ports.external_media_reader import ExternalMediaReader
from foundry_lite.application.ports.insight_review_repository import InsightReviewRepository
from foundry_lite.application.ports.language_model import LanguageModelAdapter
from foundry_lite.application.ports.media_access_cache_repository import MediaAccessCacheRepository
from foundry_lite.application.ports.media_derivative_repository import MediaDerivativeRepository
from foundry_lite.application.ports.media_preview_renderer import MediaPreviewRendererAdapter
from foundry_lite.application.ports.media_processor import MediaProcessorAdapter
from foundry_lite.application.ports.media_reference_binding_repository import MediaReferenceBindingRepository
from foundry_lite.application.ports.media_repository import MediaRepository
from foundry_lite.application.ports.media_storage import MediaStorageAdapter
from foundry_lite.application.ports.model_registry_repository import ModelRegistryRepository
from foundry_lite.application.ports.oauth_session_repository import OAuthSessionRepository, OAuthTokenIssuer
from foundry_lite.application.ports.ontology_branch_repository import OntologyBranchRepository
from foundry_lite.application.ports.osdk_application_repository import OsdkApplicationRepository
from foundry_lite.application.ports.pipeline_repository import PipelineRepository
from foundry_lite.application.ports.search_adapter import SearchAdapter
from foundry_lite.application.ports.secret_provider import SecretProvider, SecretVault
from foundry_lite.application.ports.source_database_adapter import SourceDatabaseAdapter
from foundry_lite.application.ports.source_management_repository import SourceManagementRepository
from foundry_lite.application.ports.source_registry_repository import SourceRegistryRepository
from foundry_lite.application.ports.source_stream_adapter import SourceStreamAdapter
from foundry_lite.application.ports.tool_executor import ToolExecutor
from foundry_lite.application.ports.trained_model_inference import TrainedModelInferencePort
from foundry_lite.application.ports.vision_embedding_model import VisionEmbeddingModelAdapter
from foundry_lite.observability.tracing import trace_direct_public_methods
from foundry_lite.security.policy import PolicyService
from foundry_lite.security.tenant_context import bind_tenant_context_public_methods

CollaboratorMap = Mapping[str, object]

SERVICE_COLLABORATORS: Mapping[str, str] = {
    "action_apply_service": "ActionApplyService",
    "action_async_run_service": "ActionAsyncRunService",
    "action_batch_apply_service": "ActionBatchApplyService",
    "action_branch_service": "ActionBranchService",
    "action_definition_service": "ActionDefinitionService",
    "action_effect_delivery_service": "ActionEffectDeliveryService",
    "action_effect_operator_service": "ActionEffectOperatorService",
    "action_log_revert_service": "ActionLogRevertService",
    "action_media_service": "ActionMediaService",
    "action_media_runtime_service": "ActionMediaRuntimeService",
    "action_notification_policy_service": "ActionNotificationPolicyService",
    "action_planning_service": "ActionPlanningService",
    "action_service": "ActionService",
    "action_validation_service": "ActionValidationService",
    "action_writeback_service": "ActionWritebackService",
    "agent_runtime_service": "AgentRuntimeService",
    "studio_session_service": "StudioSessionService",
    "logic_execution_service": "LogicExecutionService",
    "action_proposal_service": "ActionProposalService",
    "approval_execution_service": "ApprovalExecutionService",
    "backup_restore_artifact_execution_service": "BackupRestoreArtifactExecutionService",
    "backup_restore_artifact_restore_service": "BackupRestoreArtifactRestoreService",
    "backup_restore_artifact_service": "BackupRestoreArtifactService",
    "backup_restore_mode_service": "BackupRestoreModeService",
    "backup_restore_preflight_service": "BackupRestorePreflightService",
    "backup_restore_service": "BackupRestoreService",
    "backup_restore_validation_service": "BackupRestoreValidationService",
    "builder_runtime_service": "BuilderRuntimeService",
    "citation_service": "CitationService",
    "connector_onboarding_service": "ConnectorOnboardingService",
    "source_management_service": "SourceManagementService",
    "source_onboarding_service": "SourceOnboardingService",
    "context_compiler_service": "ContextCompilerService",
    "content_unit_chunking_service": "ContentUnitChunkingService",
    "content_retrieval_service": "DefaultContentRetrievalService",
    "media_catalog_service": "MediaCatalogService",
    "media_indexing_service": "MediaIndexingService",
    "media_processing_service": "MediaProcessingService",
    "media_visual_search_service": "MediaVisualSearchService",
    "media_transaction_service": "MediaTransactionService",
    "media_upload_service": "MediaUploadService",
    "dataset_ingest_service": "DatasetIngestService",
    "dataset_quality_api_service": "DatasetQualityApiService",
    "dataset_quality_contract_service": "DatasetQualityContractService",
    "dataset_quality_runtime_service": "DatasetQualityRuntimeService",
    "dataset_quality_service": "DatasetQualityRuntimeService",
    "dataset_registry_service": "DatasetRegistryService",
    "dataset_transaction_service": "DatasetTransactionService",
    "dataset_version_service": "DatasetVersionService",
    "exact_dataset_version_reader_service": "ExactCommittedDatasetVersionReader",
    "demo_service": "DemoService",
    "function_execution_service": "FunctionExecutionService",
    "python_function_runtime_service": "PythonFunctionRuntimeService",
    "fde_application_tool_service": "FdeApplicationToolService",
    "fde_context_service": "FdeContextService",
    "fde_data_connection_tool_service": "FdeDataConnectionToolService",
    "fde_ontology_tool_service": "FdeOntologyToolService",
    "fde_pilot_service": "FdePilotService",
    "fde_platform_tool_service": "FdePlatformToolService",
    "iceberg_maintenance_service": "IcebergMaintenanceService",
    "insight_review_service": "InsightReviewService",
    "logic_runtime_service": "LogicRuntimeService",
    "model_gateway_service": "ModelGatewayService",
    "prompt_artifact_service": "PromptArtifactService",
    "materialization_service": "MaterializationService",
    "object_cdc_indexing_service": "ObjectCdcIndexingService",
    "object_indexing_service": "ObjectIndexingService",
    "object_index_rebuild_service": "ObjectIndexRebuildService",
    "object_index_record_mutation_service": "ObjectIndexRecordMutationService",
    "object_index_shadow_service": "ObjectIndexShadowService",
    "object_link_indexing_service": "ObjectLinkIndexingService",
    "object_links_service": "ObjectLinksService",
    "object_ontology_reindex_service": "ObjectOntologyReindexService",
    "object_query_service": "ObjectQueryService",
    "object_records_service": "ObjectRecordsService",
    "object_search_service": "ObjectSearchService",
    "object_sets_service": "ObjectSetsService",
    "object_subscription_service": "ObjectSubscriptionService",
    "osdk_access_session_service": "OsdkAccessSessionService",
    "osdk_application_client_service": "OsdkApplicationClientService",
    "osdk_application_idempotency_service": "OsdkApplicationIdempotencyService",
    "osdk_application_scope_service": "OsdkApplicationScopeService",
    "ontology_activation_service": "OntologyActivationService",
    "ontology_branch_service": "OntologyBranchService",
    "ontology_catalog_service": "OntologyCatalogService",
    "ontology_insights_service": "OntologyInsightsService",
    "ontology_lookup_service": "OntologyLookupService",
    "ontology_proposal_service": "OntologyProposalService",
    "ontology_reindex_contract_service": "OntologyReindexContractService",
    "ontology_service": "OntologyService",
    "osdk_application_service": "OsdkApplicationService",
    "osdk_application_sdk_service": "OsdkApplicationSdkService",
    "osdk_mcp_server_service": "OsdkMcpServerService",
    "osdk_oauth_session_service": "OsdkOAuthSessionService",
    "outbox_publisher_service": "OutboxPublisherService",
    "pipeline_async_run_service": "PipelineAsyncRunService",
    "pipeline_catalog_service": "PipelineCatalogService",
    "pipeline_compiler_service": "PipelineCompilerService",
    "pipeline_definition_service": "PipelineDefinitionService",
    "pipeline_deployment_service": "PipelineDeploymentService",
    "pipeline_governance_service": "PipelineGovernanceService",
    "pipeline_graph_v2_execution_service": "PipelineGraphV2ExecutionService",
    "pipeline_graph_v2_run_coordinator_service": "PipelineGraphV2RunCoordinatorService",
    "pipeline_graph_validation_service": "PipelineGraphValidationService",
    "pipeline_preview_service": "PipelinePreviewService",
    "pipeline_run_service": "PipelineRunService",
    "pipeline_scheduler_service": "PipelineSchedulerService",
    "record_dlq_service": "RecordDlqService",
    "resource_catalog_service": "ResourceCatalogService",
    "dataset_lineage_service": "DatasetLineageService",
    "runtime_service": "RuntimeService",
    "source_connection_test_service": "SourceConnectionTestService",
    "tool_broker_service": "ToolBrokerService",
    "transform_definition_service": "TransformDefinitionService",
    "transform_dlq_replay_service": "TransformDlqReplayService",
    "transform_graph_service": "TransformGraphService",
    "transform_run_service": "TransformRunService",
    "code_source_service": "CodeSourceService",
    "code_branch_service": "CodeBranchService",
    "code_review_service": "CodeReviewService",
    "code_check_service": "CodeCheckService",
    "code_build_service": "CodeBuildService",
    "transform_workspace_service": "TransformWorkspaceService",
    "transform_scheduler_service": "TransformSchedulerService",
    "transform_service": "TransformService",
    "visual_builder_service": "VisualBuilderService",
    "workflow_orchestration_service": "WorkflowOrchestrationService",
}


class CoreService:
    """Base class for constructor-injected application services.

    Each concrete service declares only the infrastructure dependencies it
    directly uses through ``required_dependencies`` and only the service
    collaborators it directly calls through ``required_collaborators``.

    This keeps ``FoundryLite`` as a thin facade rather than a multiple
    inheritance host, while making service coupling visible in code.
    """

    required_dependencies: ClassVar[tuple[str, ...]] = ()
    required_collaborators: ClassVar[tuple[str, ...]] = ()

    root: Path
    storage_root: Path
    backup_artifact_store: BackupArtifactStore
    compute_adapter: ComputeAdapter
    connector_adapter: ConnectorAdapter
    connector_registry_repository: ConnectorRegistryRepository
    source_management_repository: SourceManagementRepository
    source_registry_repository: SourceRegistryRepository
    source_stream_adapter: SourceStreamAdapter
    source_upload_staging_store: SourceUploadStagingStore
    dataset_repository: DatasetRepository
    dataset_transaction_repository: DatasetTransactionRepository
    dataset_version_repository: DatasetVersionRepository
    insight_review_repository: InsightReviewRepository
    object_index_repository: ObjectIndexRepository
    object_index_row_hash_repository: ObjectIndexRowHashRepository
    object_read_repository: ObjectReadRepository
    object_set_repository: ObjectSetRepository
    osdk_application_repository: OsdkApplicationRepository
    oauth_session_repository: OAuthSessionRepository
    oauth_token_issuer: OAuthTokenIssuer
    runtime_repository: RuntimeRepository
    erasure_repository: ErasureRepository
    search_adapter: SearchAdapter
    secret_provider: SecretProvider
    secret_vault: SecretVault
    source_database_adapter: SourceDatabaseAdapter
    stream_adapter: StreamAdapter
    workflow_adapter: WorkflowAdapter
    dataset_storage: DatasetStorageAdapter
    media_repository: MediaRepository
    media_derivative_repository: MediaDerivativeRepository
    media_reference_binding_repository: MediaReferenceBindingRepository
    media_access_cache_repository: MediaAccessCacheRepository
    media_storage: MediaStorageAdapter
    media_source_workspace: MediaSourceWorkspace
    media_processor: MediaProcessorAdapter
    media_processor_registry: MediaProcessorRegistry | None
    media_preview_renderer: MediaPreviewRendererAdapter
    external_media_reader: ExternalMediaReader
    content_index_adapter: ContentIndexAdapter
    embedding_model_adapter: EmbeddingModelAdapter
    completion_model_adapter: CompletionModelAdapter
    vision_embedding_model_adapter: VisionEmbeddingModelAdapter
    language_model_adapter: LanguageModelAdapter
    governed_semantic_model_port: GovernedSemanticModelPort
    trained_model_inference_port: TrainedModelInferencePort
    model_registry_repository: ModelRegistryRepository
    semantic_row_cache_repository: SemanticRowCacheRepository
    virtual_table_repository: VirtualTableRepository
    virtual_table_reader: VirtualTableReader
    context_provider: ContextProvider
    citation_source_verifier: CitationSourceVerifier
    prompt_artifact_store: object
    tool_executor: ToolExecutor
    engine: TransactionManager
    policy: PolicyService
    metadata_repository: MetadataRepository
    mcp_rate_limiter: McpRateLimiter
    insight_review_service: object
    action_repository: ActionRepository
    action_notification_policy_repository: ActionNotificationPolicyRepository
    action_effect_executor: ActionEffectExecutor
    action_execution_repository: ActionExecutionRepository
    action_function_executor: ActionFunctionExecutor
    action_run_orchestrator: ActionRunOrchestrator
    ai_eval_repository: AiEvalRepository
    ai_run_repository: AiRunRepository
    governed_release_delivery_config: GovernedReleaseDeliveryConfig
    source_control_release_adapter: SourceControlReleasePort
    infrastructure_deployment_adapter: InfrastructureDeploymentAdapter
    release_delivery_repository: ReleaseDeliveryRepository
    governed_release_live_attestation_repository: GovernedReleaseLiveAttestationRepository
    governed_release_live_authority: GovernedReleaseLiveAuthority
    ontology_repository: OntologyRepository
    ontology_branch_repository: OntologyBranchRepository
    ontology_definition_reader: OntologyDefinitionReader
    pipeline_repository: PipelineRepository
    pipeline_execution_repository: PipelineExecutionRepository
    resource_catalog_repository: ResourceCatalogRepository
    transform_repository: TransformRepository
    code_repository: CodeRepository
    ontology_discovery_repository: OntologyDiscoveryRepository
    exploration_repository: ExplorationRepository
    aip_studio_repository: AipStudioRepository
    workshop_repository: WorkshopRepository
    workspace_navigation_repository: WorkspaceNavigationRepository
    sql_worksheet_repository: SqlWorksheetRepository
    transform_source_store: TransformSourceStore
    osdk_release_artifact_store: OsdkReleaseArtifactStore
    osdk_download_token_signer: OsdkDownloadTokenSigner
    materialization_repository: MaterializationRepository
    dataset_quality_repository: DatasetQualityRepository

    def __init_subclass__(cls, **kwargs: object) -> None:
        super().__init_subclass__(**kwargs)
        bind_tenant_context_public_methods(cls, self_binding_base=CoreService)
        trace_direct_public_methods(cls)

    def __init__(self, **dependencies: object) -> None:
        expected = set(self.required_dependencies)
        provided = set(dependencies)
        missing = sorted(expected - provided)
        unexpected = sorted(provided - expected)
        if missing or unexpected:
            raise TypeError(
                f"{self.__class__.__name__} dependency mismatch: missing={missing}, unexpected={unexpected}"
            )
        for name, value in dependencies.items():
            setattr(self, name, value)

    def bind_collaborators(self, collaborators: CollaboratorMap) -> None:
        expected = set(self.required_collaborators)
        provided = set(collaborators)
        missing = sorted(expected - provided)
        unexpected = sorted(provided - expected)
        if missing or unexpected:
            raise TypeError(
                f"{self.__class__.__name__} collaborator mismatch: missing={missing}, unexpected={unexpected}"
            )
        for name, collaborator in collaborators.items():
            setattr(self, name, collaborator)


def dependency_kwargs(service_type: type[CoreService], dependencies: CoreDependencies) -> dict[str, object]:
    return {name: getattr(dependencies, name) for name in service_type.required_dependencies}


def build_service[ServiceT: CoreService](service_type: type[ServiceT], dependencies: CoreDependencies) -> ServiceT:
    return service_type(**dependency_kwargs(service_type, dependencies))


def collaborator_kwargs(service: CoreService, collaborators: CollaboratorMap) -> dict[str, object]:
    return {name: collaborators[name] for name in service.required_collaborators}
