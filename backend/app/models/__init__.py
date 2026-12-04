from app.models.base import Base, TimestampMixin
from app.models.billing import (
    CreditAccount,
    CreditTransaction,
    BillingInvoice,
)
from app.models.email_models import (
    EmailDeliveryLog,
    WorkspaceNotificationSettings,
)
from app.models.support_models import (
    PlatformAnnouncement,
    AnnouncementDeliveryLog,
    SupportTicket,
    SupportTicketReply,
)
from app.models.hubspot_models import (
    HubspotSyncLog,
)
from app.models.user import User
from app.models.project import Project
from app.models.agent import Agent
from app.models.audit_event import AuditEvent
from app.models.api_security import (
    ApiTarget,
    ApiEndpoint,
    ApiTestPlan,
    ApiSecurityScan,
    ApiFinding,
    ApiAttackPath,
    ApiReport,
    ApiTestCase,
)
from app.models.intent import Intent
from app.models.blueprint import (
    SecurityBlueprint,
    SecurityRequirement,
    SecurityRequirementEvidence,
    SecurityRequirementDependency,
)
from app.models.scan import (
    SecurityScan,
    ScannerExecution,
    SecurityFinding,
    RequirementVerificationResult,
    ScanExecutionTask,
    ExecutionEvent,
)
from app.models.policy import (
    SecurityPolicy,
    SecurityPolicyVersion,
    SecurityDecision,
    DecisionEvidence,
    SecurityApproval,
    PolicyRule,
    PolicyTestCase,
    PolicyException,
    PolicyEnforcementEvent,
    PolicySet,
)
from app.models.report import (
    GeneratedReport,
    ReportSchedule,
    ReportDeliveryLog,
)
from app.models.investigation import (
    SecurityInvestigation,
    InvestigationEvidence,
    InvestigationHypothesis,
)
from app.models.remediation import (
    RemediationPlan,
    RemediationPlanVersion,
    RemediationPatch,
    RemediationValidation,
    RemediationAttempt,
    RemediationReview,
    RemediationEvidence,
    AutofixJob,
)
from app.models.sbom import SBOMJob, SBOMDocument, SBOMComponent
from app.models.docker_models import (
    DockerImage,
    ContainerImageFinding,
    ContainerRegistry,
    DockerfileScan,
    DockerfileFinding,
    ContainerConfigItem,
    ContainerConfigFinding,
)
from app.models.container_scan_models import (
    ContainerImageScanJob,
    ContainerScanSchedule,
    ContainerTargetConfig,
    ContainerWorkspaceScan,
    ContainerWorkspaceFinding,
)
from app.models.supply_chain_models import (
    SupplyChainScan,
    SupplyChainPullRequest,
    SupplyChainFinding,
)
from app.models.container_runtime_models import (
    ContainerRuntimeAlert,
    ContainerRuntimeEvent,
    ContainerRuntimePolicy,
)
from app.models.kubernetes_models import (
    KubernetesCluster,
    KubernetesNamespace,
    KubernetesWorkload,
    KubernetesPod,
    KubernetesSecurityObservation,
    KubernetesDeployment,
)
from app.models.cicd import (
    CICDPipeline,
    CICDPipelineRun,
    CICDEnvironment,
    CICDIntegration,
    CICDTemplate,
)
from app.models.model_security import (
    ModelSource,
    ModelAsset,
    ModelVersion,
    ModelArtifact,
    ModelScan,
    ModelFinding,
    ModelRemediationJob,
    ModelComplianceEvidence,
    ModelEndpoint,
    ModelBehavioralTestRun,
)
from app.models.license_compliance import (
    LicenseComplianceRecord,
    LicensePolicy,
    LicenseScanJob,
    LicenseException,
)
from app.models.package_health import (
    PackageHealthRecord,
    PackageMaintenanceEvent,
)
from app.models.dependency_remediation import (
    DependencyRemediationItem,
    RemediationActivityLog,
)
from app.models.dependency_policies import (
    DependencyPolicy,
    DependencyPackageRule,
    DependencyPolicyException,
    DependencyPolicyEvaluationEvent,
)
from app.models.dependency_cicd import (
    DependencyPipelineRun,
    DependencyPipelineStage,
    DependencyQualityGate,
)
from app.models.iac_compliance import IaCComplianceCheck
from app.models.iac_governance import (
    IaCQualityGateRecord,
    IaCPolicyExceptionRecord,
    IaCCustomRuleRecord,
    IaCSettingsRecord,
)
from app.models.iac_plan_models import IaCPlanAnalysis
import app.models.github  # noqa: F401
from app.models.github import (  # noqa: F401
    GitHubInstallation,
    GitHubRepository,
    GitHubPullRequest,
    GitHubCommit,
    GitHubSecurityJob,
    GitHubWebhookEvent,
    RepositoryAssignment,
)
from app.models.dependency_scans import (  # noqa: F401
    DependencyScanJob,
    DependencyScanSchedule,
)
from app.models.dependency_settings import (  # noqa: F401
    DependencyGeneralSettings,
    DependencyRegistryIntegration,
    DependencyScannerConfig,
    DependencyAccessRule,
    DependencyNotificationChannel,
    DependencyAuditLog,
)
import app.contracts.models  # noqa: F401
import app.qa.models  # noqa: F401
import app.data.models  # noqa: F401
import app.models.authorization  # noqa: F401
import app.models.mcp  # noqa: F401
from app.models.organization import (  # noqa: F401
    Organization,
    Workspace,
    OrganizationSubscription,
    ProductEntitlement,
    TenantInvoice,
    TenantEnvironment,
    TenantResourceAllocation,
)
from app.models.invitation import Invitation, OrganizationMember  # noqa: F401
from app.models.code_config import CodeSecurityConfig  # noqa: F401
from app.models.task_queue import BackgroundTask
import app.models.threat_intel_models  # noqa: F401
try:
    import app.response.models  # noqa: F401
except ImportError:
    pass

from app.models.hotspot import (  # noqa: F401
    Hotspot,
    HotspotComment,
    HotspotHistory,
    HotspotRule,
)
from app.models.integration_models import (  # noqa: F401
    RealIntegration,
    RealIntegrationRepository,
    RealIntegrationProject,
    RealIntegrationEvent,
    RealIntegrationSyncJob,
    RealWebhookEndpoint,
    RealWebhookDelivery,
    RealApiKey,
    RealCiCdConfig,
)
from app.models.sales_demo_models import (  # noqa: F401
    DemoRequest,
    SalesQualification,
    CustomerPOC,
    SalesProposalQuote,
    SalesAgreement,
    EnterpriseOnboarding,
    DemoWorkspaceSession,
    Lead,
    SecurityExpert,
    DemoAppointment,
    EnterpriseInquiry,
    DemoWorkspace,
)
from app.models.account import (  # noqa: F401
    UserProfile,
    UserAccountSettings,
    UserPersonalAccessToken,
    UserNotificationPreferences,
    UserConnectedAccount,
)
from app.models.iac_drift_models import (  # noqa: F401
    IaCDriftResource,
    IaCDriftEvent,
    IaCDriftConfig,
    IaCBaselineState,
    IaCDriftGlobalSettings,
    IaCIgnoredResource,
)
from app.models.plan import (
    SubscriptionPlan,
    PlanVersion,
    FeatureCatalog,
    PlanAuditEvent,
    FeatureAuditEvent,
    PlanEntitlement,
)
from app.models.tenant_plan import (
    TenantPlanAssignment,
    TenantEntitlementOverride,
    TenantLimitOverride,
    TenantUsageRecord,
    TenantPlanAuditEvent,
)
from app.models.quota_seat_trial import (
    QuotaPolicy,
    QuotaAlertRule,
    QuotaAlertEvent,
    SeatPolicy,
    SeatLimitOverride,
    OrganizationTrial,
    TrialEvent,
)
from app.models.ai_assistant import (
    AIConversation,
    AIMessage,
    AIActionExecution,
)
from app.models.repository_intelligence import (
    RepositorySnapshot,
    RepositoryFileIndex,
    RepositoryCodeSymbol,
    RepositoryApiEndpoint,
    RepositoryArchitectureMap,
    RepositoryDependencyRelation,
    RepositorySyncEvent,
)


from app.models.oauth import (
    OAuthClient,
    OAuthAuthorizationCode,
    OAuthToken,
    OAuthPendingTransaction,
    OAuthSigningKey,
    MCPClientContext,
)

from app.models.code_audit_models import (
    CodeAuditRun,
    CodeAuditFinding,
    CodeAuditScoreCard,
    CodeAuditTechnicalDebtReport,
    CodeAuditAutofixProposal,
)
from app.models.mcp_security import (  # noqa: F401
    MCPUpstreamServer,
    MCPToolSnapshot,
    MCPFirewallRule,
    MCPRuntimeEvent,
    MCPSecretVaultEntry,
    MCPSimulationRun,
)
from app.models.universal_security import (  # noqa: F401
    SpecialistAgentExecution,
    SecurityMemoryRecord,
    UniversalSecurityAssessment,
)

# Attack models are deferred to avoid a circular dependency:
# app.attack.models → app.models.base → app.models.__init__ → app.attack.models
_ATTACK_MODEL_NAMES = {
    "AttackSurfaceAsset",
    "AttackApiEndpoint",
    "AttackDiscoveryRun",
    "AttackDastRun",
    "AttackPentest",
    "AttackFindingRecord",
    "AttackEvidenceItem",
    "AttackPathGraphRecord",
    "AttackSchedule",
    "AttackReport",
    "AttackPolicy",
    "PentestTargetVerification",
    "PentestIdentity",
    "PentestDiscoveredAsset",
    "PentestAgentExecution",
    "PentestExecutionLog",
    # Phase 1 — Scope, Orchestration, Remediation
    "AssessmentScope",
    "PentestAgentTask",
    "PentestAgentMessage",
    "PentestSharedMemory",
    "PentestToolExecution",
    "RemediationCodePatch",
    "RemediationPullRequest",
    "MergeApprovalPolicy",
    "PentestRetestRun",
}


def __getattr__(name: str):  # noqa: ANN001
    """Lazy-load attack models on first access to break the circular import."""
    if name in _ATTACK_MODEL_NAMES:
        import importlib  # noqa: PLC0415
        mod = importlib.import_module("app.attack.models")
        return getattr(mod, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")

__all__ = [
    "Base",
    "TimestampMixin",
    "PlatformAnnouncement",
    "AnnouncementDeliveryLog",
    "SupportTicket",
    "SupportTicketReply",
    "AIConversation",
    "AIMessage",
    "AIActionExecution",
    "IaCDriftResource",
    "IaCDriftEvent",
    "IaCDriftConfig",
    "IaCBaselineState",
    "IaCDriftGlobalSettings",
    "IaCIgnoredResource",
    "User",
    "Project",
    "Agent",
    "AuditEvent",
    "Intent",
    "SecurityBlueprint",
    "SecurityRequirement",
    "SecurityRequirementEvidence",
    "SecurityRequirementDependency",
    "SecurityScan",
    "ScannerExecution",
    "SecurityFinding",
    "RequirementVerificationResult",
    "SecurityPolicy",
    "SecurityPolicyVersion",
    "SecurityDecision",
    "DecisionEvidence",
    "SecurityApproval",
    "PolicyRule",
    "PolicyTestCase",
    "PolicyException",
    "PolicyEnforcementEvent",
    "SBOMJob",
    "SBOMDocument",
    "SBOMComponent",
    "DockerImage",
    "ContainerImageFinding",
    "ContainerRegistry",
    "CICDPipeline",
    "CICDPipelineRun",
    "CICDEnvironment",
    "CICDIntegration",
    "CICDTemplate",
    "LicenseComplianceRecord",
    "LicensePolicy",
    "LicenseScanJob",
    "LicenseException",
    "PackageHealthRecord",
    "PackageMaintenanceEvent",
    "DependencyRemediationItem",
    "RemediationActivityLog",
    "DependencyPipelineRun",
    "DependencyPipelineStage",
    "DependencyQualityGate",
    "BackgroundTask",
    "SubscriptionPlan",
    "PlanVersion",
    "FeatureCatalog",
    "PlanAuditEvent",
    "FeatureAuditEvent",
    "PlanEntitlement",
    "TenantPlanAssignment",
    "TenantEntitlementOverride",
    "TenantLimitOverride",
    "TenantUsageRecord",
    "TenantPlanAuditEvent",
    "QuotaPolicy",
    "QuotaAlertRule",
    "QuotaAlertEvent",
    "SeatPolicy",
    "SeatLimitOverride",
    "OrganizationTrial",
    "TrialEvent",
    "ModelSource",
    "ModelAsset",
    "ModelVersion",
    "ModelArtifact",
    "ModelScan",
    "ModelFinding",
    "ModelRemediationJob",
    "ModelComplianceEvidence",
    "ModelEndpoint",
    "ModelBehavioralTestRun",
    "OAuthClient",
    "OAuthAuthorizationCode",
    "OAuthToken",
    "OAuthPendingTransaction",
    "OAuthSigningKey",
    "MCPClientContext",
    "RepositorySnapshot",
    "RepositoryFileIndex",
    "RepositoryCodeSymbol",
    "RepositoryApiEndpoint",
    "RepositoryArchitectureMap",
    "RepositoryDependencyRelation",
    "RepositorySyncEvent",
    "CodeAuditRun",
    "CodeAuditFinding",
    "CodeAuditScoreCard",
    "CodeAuditTechnicalDebtReport",
    "CodeAuditAutofixProposal",
    "HubspotSyncLog",
    "MCPUpstreamServer",
    "MCPToolSnapshot",
    "MCPFirewallRule",
    "MCPRuntimeEvent",
    "MCPSecretVaultEntry",
    "MCPSimulationRun",
    "SpecialistAgentExecution",
    "SecurityMemoryRecord",
    "UniversalSecurityAssessment",
    "AttackSurfaceAsset",
    "AttackApiEndpoint",
    "AttackDiscoveryRun",
    "AttackDastRun",
    "AttackPentest",
    "AttackFindingRecord",
    "AttackEvidenceItem",
    "AttackPathGraphRecord",
    "AttackSchedule",
    "AttackReport",
    "AttackPolicy",
    "PentestTargetVerification",
    "PentestIdentity",
    "PentestDiscoveredAsset",
    "PentestAgentExecution",
    "PentestExecutionLog",
    "SupplyChainScan",
    "SupplyChainPullRequest",
    "SupplyChainFinding",
]

