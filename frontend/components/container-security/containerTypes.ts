/**
 * Shared types and color tokens for unified Container Security Workspace.
 * Matches ContainerSecurity.dc.html palette in compact Kavach AppShell sizing.
 */

export type SeverityLevel = 'Critical' | 'High' | 'Medium' | 'Low';
export type FindingStatus = 'open' | 'generated' | 'pr' | 'verified';

export interface ContainerTargetConfig {
  id: string;
  project_id: string;
  repository_id: string | null;
  targets: {
    image: boolean;
    registry: boolean;
    dockerfile: boolean;
    k8s: boolean;
  };
  image_ref: string;
  registry_provider: string;
  registry_repo: string;
  dockerfile_path: string;
  k8s_path: string;
  checks: {
    cve: boolean;
    dockerfile: boolean;
    misconfig: boolean;
    secrets: boolean;
    base: boolean;
  };
  auto_pr: boolean;
  auto_merge: boolean;
}

export interface ContainerTargetSummary {
  kind: 'img' | 'df' | 'k8s';
  name: string;
  sub: string;
  status: string;
  error?: string;
  info: Array<{ k: string; v: string }>;
}

export interface ContainerLayerItem {
  n: number;
  cmd: string;
  size: string;
  source?: string;
}

export interface ContainerWorkspaceScan {
  id: string;
  project_id: string;
  repository_id: string | null;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  progress_pct: number;
  current_step: string;
  steps_status: Array<{ label: string; status: string; detail?: string }>;
  scan_logs: string[];
  engines_used: string[];
  targets_summary: ContainerTargetSummary[];
  layers_snapshot: ContainerLayerItem[];
  primary_target: string;
  repository_name: string;
  branch_name: string;
  duration_seconds: number;
  last_scan_human: string;
  findings_count: number;
  error_message: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface ContainerWorkspaceFinding {
  id: string;
  scan_id: string;
  project_id: string;
  repository_id: string | null;
  target_kind: 'img' | 'df' | 'k8s';
  target_name: string;
  finding_type: 'vuln' | 'dockerfile' | 'secret' | 'k8s' | 'base';
  check_key: string;
  severity: SeverityLevel;
  rule_id: string;
  title: string;
  description: string;
  cvss_score: string;
  cwe_id: string;
  package_name: string;
  installed_version: string;
  fixed_version: string;
  fix_available: boolean;
  fix_label: string;
  file_path: string;
  line_number: number | null;
  layer_index: number;
  layer_cmd: string;
  breadcrumbs: string[];
  pkg_details: Array<[string, string]>;
  cve_details: Array<[string, string]>;
  impact_list: string[];
  references_list: Array<{ label: string; url: string }>;
  evidence_file: string;
  evidence_lines: Array<[number, string, boolean]>;
  scanner_engine: string;
  policy_decision: string;
  audit_proof_hash: string;
  ai_analysis: string;
  recommendation: string;
  mitigation_cmd: string;
  behavior_impact: string;
  diff_file: string;
  diff_lines: Array<[number, 'ctx' | 'del' | 'add', string]>;
  status: FindingStatus;
  analysis_result: any;
  test_results: {
    all_passed?: boolean;
    checks?: Array<{ name: string; passed: boolean; result: string }>;
    tested_at?: string;
  };
  pr_number: number | null;
  pr_url: string;
  pr_branch: string;
  pr_merged: boolean;
  pr_state: string;
  rescan_result: {
    clean?: boolean;
    residual_count?: number;
    steps?: Array<{ label: string; status: string }>;
    verified_at?: string;
    proof?: string;
  };
  audit_trail: Array<{ event: string; actor: string; detail: string; timestamp: string }>;
}

export interface ContainerRepoDiscovery {
  connected: boolean;
  repository_id?: string | null;
  repository_name: string | null;
  branch?: string;
  dockerfiles: string[];
  k8s_files: string[];
}

export interface ContainerWorkspaceState {
  config: ContainerTargetConfig;
  repository: ContainerRepoDiscovery;
  tools: {
    trivy: boolean;
    syft: boolean;
    docker: boolean;
    checkov: boolean;
    osv_api: boolean;
    ast_analyzers: boolean;
  };
  latest_scan: ContainerWorkspaceScan | null;
  findings: ContainerWorkspaceFinding[];
  summary: {
    total: number;
    verified: number;
    pending: number;
    fix_available: number;
    fix_unavailable: number;
    coverage_pct: number;
    targets_count: number;
    severity: Record<SeverityLevel, number>;
  };
}

export const ACCENT = '#4F46E5';

export const SEV_STYLES: Record<SeverityLevel, { bg: string; fg: string; dot: string }> = {
  Critical: { bg: '#FDE8E8', fg: '#B42318', dot: '#D92D20' },
  High: { bg: '#FFEFDC', fg: '#9A4A06', dot: '#E8710A' },
  Medium: { bg: '#FEF5CF', fg: '#7A5200', dot: '#E0A800' },
  Low: { bg: '#F0F1F6', fg: '#3A4054', dot: '#8A90A5' },
};

export const STATUS_STYLES: Record<FindingStatus, { label: string; bg: string; fg: string }> = {
  open: { label: 'Open', bg: '#F0F1F6', fg: '#3A4054' },
  generated: { label: 'Fix generated', bg: '#ECEBFD', fg: '#3730A3' },
  pr: { label: 'PR created', bg: '#EAF1FE', fg: '#1D4ED8' },
  verified: { label: 'Verified', bg: '#E3F6EA', fg: '#146C3A' },
};

export const TARGET_LABEL: Record<string, string> = {
  img: 'Container image',
  df: 'Dockerfile',
  k8s: 'Kubernetes YAML',
};

export const TYPE_LABEL: Record<string, string> = {
  vuln: 'Vulnerability (CVE)',
  dockerfile: 'Dockerfile',
  secret: 'Exposed secret',
  k8s: 'Kubernetes',
  base: 'Base image',
};

