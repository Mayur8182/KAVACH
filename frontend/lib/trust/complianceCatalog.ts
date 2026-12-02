export type ComplianceStatus =
  | 'In Progress (Audit Readiness)'
  | 'Architecture Aligned'
  | 'Active Control'
  | 'Policy Enforced';

export interface ComplianceControlEntry {
  id: string;
  framework: string;
  status: ComplianceStatus;
  scope: string;
  evidence: string;
  lastUpdated: string;
  tone: 'amber' | 'emerald' | 'neutral';
}

export const COMPLIANCE_LAST_REVIEWED = 'December 2026';

export const COMPLIANCE_CONTROLS: ComplianceControlEntry[] = [
  {
    id: 'soc2-type-ii',
    framework: 'SOC 2 Type II',
    status: 'In Progress (Audit Readiness)',
    scope:
      'Trust Services Criteria (Security, Availability, Confidentiality) control design across PostgreSQL audit persistence, ephemeral scan workers, and RBAC.',
    evidence:
      'Control mapping ledger, OPA Rego policy evaluation logs, and access-control configuration reviewed internally; independent CPA Type II attestation has not been issued yet.',
    lastUpdated: COMPLIANCE_LAST_REVIEWED,
    tone: 'amber',
  },
  {
    id: 'iso-27001',
    framework: 'ISO/IEC 27001:2022',
    status: 'In Progress (Audit Readiness)',
    scope:
      'Information Security Management System (ISMS) control documentation, risk register, access reviews, and Annex A technical alignment.',
    evidence:
      'Internal ISMS policy documentation, least-privilege IAM configuration, and key-rotation procedures; formal accredited registrar certification is pending.',
    lastUpdated: COMPLIANCE_LAST_REVIEWED,
    tone: 'amber',
  },
  {
    id: 'slsa-level-3',
    framework: 'SLSA Level 3 Provenance',
    status: 'Architecture Aligned',
    scope:
      'Isolated build & execution environments, tamper-evident PostgreSQL SHA-256/Ed25519 audit records, and reproducible verification gates.',
    evidence:
      'Execution receipts record input hashes, scanner rule versions, policy decisions, and diff artifacts before remediation commits are permitted.',
    lastUpdated: COMPLIANCE_LAST_REVIEWED,
    tone: 'emerald',
  },
  {
    id: 'opa-rego-policy',
    framework: 'OPA Rego Deterministic Policy Engine',
    status: 'Policy Enforced',
    scope:
      'All MCP tool invocations, privilege escalations, secret redaction rules, and merge gates are evaluated deterministically rather than by probabilistic LLM judgment.',
    evidence:
      'Evaluated per request in the policy decision path with rule ID, input summary, allow/deny result, and timestamp stored in audit logs.',
    lastUpdated: COMPLIANCE_LAST_REVIEWED,
    tone: 'emerald',
  },
  {
    id: 'gdpr-dpdp',
    framework: 'EU/UK GDPR & India DPDP Act 2023',
    status: 'Active Control',
    scope:
      'Data minimization, Article 28 Data Processing Agreement (/dpa), published subprocessors registry (/subprocessors), zero foundation-model training on customer code, and DSAR fulfillment.',
    evidence:
      'Published DPA, transparent Subprocessors page, ephemeral worker cleanup after scans, and dedicated privacy@kavachsecurity.me grievance channel.',
    lastUpdated: COMPLIANCE_LAST_REVIEWED,
    tone: 'emerald',
  },
];

export const RUNTIME_VERIFICATION_DISTINCTION = {
  realExecution:
    'In active workspaces connected via CLI or GitHub/Cloud credentials, Kavach runs real deterministic analyzers (Semgrep, Gitleaks, Trivy, OSV, Checkov, and OPA Rego policies) in isolated worker processes and persists verifiable findings in PostgreSQL.',
  illustrativeWorkflows:
    'Public marketing previews and interactive walkthroughs demonstrate platform workflows with clearly scoped sample scenarios; unconfigured integrations report NOT CONNECTED rather than simulating scan results.',
};

