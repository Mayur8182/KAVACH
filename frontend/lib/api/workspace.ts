import { getAuthToken } from '@/lib/auth/token';

const API_BASE =
  typeof window !== 'undefined'
    ? ''
    : process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000';

async function req<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const url = `${API_BASE}${path}`;
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      msg = data?.detail || data?.message || msg;
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export interface WorkspacePolicyRule {
  field: string;
  condition: string;
  value: string;
  rule?: string;
  severity?: string;
  description?: string;
}

export interface WorkspacePolicy {
  id: string;
  project_id?: string | null;
  name: string;
  description: string;
  policy_type: string;
  domain: string;
  scope: string;
  status: 'ACTIVE' | 'DRAFT' | 'DISABLED' | string;
  priority: number;
  current_version: number;
  created_by: string;
  created_at?: string | null;
  updated_at?: string | null;
  enforcement: 'monitor' | 'warn' | 'block' | string;
  min_severity: string;
  applies_to: string;
  match_logic: 'all' | 'any' | string;
  repositories: string[];
  branches: string;
  paths_scope: string;
  excluded_paths: string[];
  rules: WorkspacePolicyRule[];
  last_dry_run?: {
    ran_at: string;
    repository: string;
    branch: string;
    total_evaluated: number;
    matched_count: number;
    sample_matches: Array<{ id: string; title: string; severity: string; file_path?: string; status: string }>;
  } | null;
  versions?: Array<{
    id: string;
    version: number;
    change_reason?: string;
    created_by: string;
    created_at?: string;
    active: boolean;
  }>;
}

export interface PolicySetItem {
  id: string;
  name: string;
  description: string;
  scope: string;
  status: 'ACTIVE' | 'DRAFT' | 'DISABLED' | string;
  target_repos: string[];
  policy_ids: string[];
  policies_count: number;
  enforcement_overrides: Record<string, string>;
  conflict_resolution: string;
  created_by: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface PolicyTemplateItem {
  id: string;
  name: string;
  description: string;
  category: string;
  framework: string;
  default_scope: string;
  enforcement: string;
  version: string;
  rules: WorkspacePolicyRule[];
  permissions: Array<{ name: string; detail: string }>;
}

export const workspacePoliciesApi = {
  list: (params?: { search?: string; scope?: string; policy_type?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.scope && params.scope !== 'all') q.set('scope', params.scope);
    if (params?.policy_type && params.policy_type !== 'all') q.set('policy_type', params.policy_type);
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    const qs = q.toString();
    return req<{
      items: WorkspacePolicy[];
      stats: {
        total_policies: number;
        active_policies: number;
        draft_policies: number;
        policy_sets: number;
        templates: number;
        last_updated: { name: string; updated_at: string } | null;
      };
    }>(`/api/v1/policies${qs ? `?${qs}` : ''}`);
  },
  get: (id: string) => req<WorkspacePolicy>(`/api/v1/policies/${id}`),
  create: (payload: Record<string, any>) =>
    req<WorkspacePolicy>('/api/v1/policies', { method: 'POST', body: JSON.stringify(payload) }),
  update: (id: string, payload: Record<string, any>) =>
    req<WorkspacePolicy>(`/api/v1/policies/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  remove: (id: string) => req<{ deleted: boolean }>(`/api/v1/policies/${id}`, { method: 'DELETE' }),
  dryRun: (id: string, payload: { repository?: string; branch?: string }) =>
    req<any>(`/api/v1/policies/${id}/dry-run`, { method: 'POST', body: JSON.stringify(payload) }),
  checkConflicts: (payload: Record<string, any>) =>
    req<{ conflicts: Array<{ policy_id: string; policy_name: string; message: string }>; has_conflicts: boolean }>(
      '/api/v1/policies/check-conflicts',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  dryRunPreview: (payload: Record<string, any>) =>
    req<{
      policy_id: string;
      policy_name: string;
      repository: string;
      branch: string;
      status: string;
      summary: string;
      matched_count: number;
      would_block_count: number;
      sample_matches: Array<{ id: string; title: string; severity: string; repository?: string }>;
    }>('/api/v1/policies/dry-run-preview', { method: 'POST', body: JSON.stringify(payload) }),

  listSets: (params?: { search?: string; scope?: string; status?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.scope && params.scope !== 'all') q.set('scope', params.scope);
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    const qs = q.toString();
    return req<PolicySetItem[]>(`/api/v1/policies/sets${qs ? `?${qs}` : ''}`);
  },
  getSet: (id: string) => req<PolicySetItem>(`/api/v1/policies/sets/${id}`),
  createSet: (payload: Record<string, any>) =>
    req<PolicySetItem>('/api/v1/policies/sets', { method: 'POST', body: JSON.stringify(payload) }),
  updateSet: (id: string, payload: Record<string, any>) =>
    req<PolicySetItem>(`/api/v1/policies/sets/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  removeSet: (id: string) => req<{ deleted: boolean }>(`/api/v1/policies/sets/${id}`, { method: 'DELETE' }),

  listTemplates: (params?: { category?: string; search?: string }) => {
    const q = new URLSearchParams();
    if (params?.category && params.category !== 'all') q.set('category', params.category);
    if (params?.search) q.set('search', params.search);
    const qs = q.toString();
    return req<PolicyTemplateItem[]>(`/api/v1/policies/templates${qs ? `?${qs}` : ''}`);
  },
  getTemplate: (id: string) => req<PolicyTemplateItem>(`/api/v1/policies/templates/${id}`),
  listRepositoryOptions: () => req<string[]>('/api/v1/policies/repositories-options'),
  useTemplate: (id: string, activate = false) =>
    req<WorkspacePolicy>(`/api/v1/policies/templates/${id}/use?activate=${activate}`, { method: 'POST' }),

  history: (params?: { search?: string; resource_type?: string; action?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.resource_type && params.resource_type !== 'all') q.set('resource_type', params.resource_type);
    if (params?.action && params.action !== 'all') q.set('action', params.action);
    const qs = q.toString();
    return req<{ items: any[]; total: number }>(`/api/v1/policies/history${qs ? `?${qs}` : ''}`);
  },
};

export interface GeneratedReportRow {
  id: string;
  report_uuid: string;
  report_id: string;
  title: string;
  report_type: string;
  scope: string;
  repository: string;
  branch: string;
  timeframe: string;
  format: string;
  status: string;
  progress: number;
  sections: string[];
  retention_days: number;
  total_findings: number;
  critical_count: number;
  high_count: number;
  medium_count: number;
  low_count: number;
  fixed_count: number;
  executive_posture_score?: number | null;
  provenance_hash?: string | null;
  created_by: string;
  created_at?: string | null;
  download_url: string;
  preview_url: string;
  payload?: any;
}

export interface ReportScheduleRow {
  id: string;
  name: string;
  report_id: string;
  report_type: string;
  scope: string;
  repository?: string | null;
  branch: string;
  timeframe: string;
  format: string;
  recurrence: 'weekly' | 'monthly' | string;
  day_of_period: string;
  run_time: string;
  timezone_name: string;
  recipients: string[];
  retention_days: number;
  auto_delete: boolean;
  status: 'ACTIVE' | 'PAUSED' | 'FAILED' | string;
  next_run_at?: string | null;
  last_run_at?: string | null;
  created_by: string;
  created_at?: string | null;
}

export const workspaceReportsApi = {
  list: (params?: { search?: string; report_type?: string; status?: string; format?: string }) => {
    const q = new URLSearchParams();
    if (params?.search) q.set('search', params.search);
    if (params?.report_type && params.report_type !== 'all') q.set('report_type', params.report_type);
    if (params?.status && params.status !== 'all') q.set('status', params.status);
    if (params?.format && params.format !== 'all') q.set('format', params.format);
    const qs = q.toString();
    return req<{
      items: GeneratedReportRow[];
      counts: { all_reports: number; scheduled: number; templates: number; exports: number };
    }>(`/api/v1/reports${qs ? `?${qs}` : ''}`);
  },
  get: (uuid: string) => req<GeneratedReportRow>(`/api/v1/reports/${uuid}`),
  generate: (payload: Record<string, any>) =>
    req<any>('/api/v1/reports/generate', { method: 'POST', body: JSON.stringify(payload) }),
  remove: (uuid: string) => req<{ deleted: boolean }>(`/api/v1/reports/${uuid}`, { method: 'DELETE' }),
  catalogue: () => req<{ total_reports: number; reports: any[] }>('/api/v1/reports/catalogue'),
  getTemplateData: (reportId: string, params?: { repository?: string; timeframe?: string; templateSlug?: string }) => {
    const q = new URLSearchParams();
    if (params?.repository) q.set('repository', params.repository);
    if (params?.timeframe) q.set('timeframe', params.timeframe);
    if (params?.templateSlug) q.set('template_slug', params.templateSlug);
    const qs = q.toString();
    return req<any>(`/api/v1/reports/templates/${reportId}/data${qs ? `?${qs}` : ''}`);
  },
  downloadUrl: (
    reportId: string,
    format = 'PDF',
    timeframe = '30d',
    repository?: string,
    templateSlug?: string,
    sections?: string[]
  ) => {
    const q = new URLSearchParams({ format, timeframe });
    if (repository) q.set('repository', repository);
    if (templateSlug) q.set('template_slug', templateSlug);
    if (sections?.length) q.set('sections', sections.join(','));
    return `${API_BASE}/api/v1/reports/download/${reportId}?${q.toString()}`;
  },
  downloadFile: async (
    reportId: string,
    format = 'PDF',
    timeframe = '30d',
    repository?: string,
    templateSlug?: string,
    sections?: string[]
  ) => {
    const q = new URLSearchParams({ format, timeframe });
    if (repository && repository !== 'All repositories') q.set('repository', repository);
    if (templateSlug) q.set('template_slug', templateSlug);
    if (sections?.length) q.set('sections', sections.join(','));
    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}/api/v1/reports/download/${reportId}?${q.toString()}`, { headers });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const err = await res.json();
        msg = err?.detail || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?([^"]+)"?/);
    const ext = format.toLowerCase() === 'sarif' ? 'sarif' : format.toLowerCase();
    const filename = m ? m[1] : `${reportId.toLowerCase()}_report.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  downloadGenerated: async (reportUuid: string, format = 'PDF', sections?: string[]) => {
    const q = new URLSearchParams({ format });
    if (sections?.length) q.set('sections', sections.join(','));
    const token = getAuthToken();
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    const res = await fetch(`${API_BASE}/api/v1/reports/${reportUuid}/download?${q.toString()}`, {
      headers,
      credentials: 'include',
    });
    if (!res.ok) {
      let msg = `Download failed (${res.status})`;
      try {
        const err = await res.json();
        msg = err?.detail || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const blob = await res.blob();
    const cd = res.headers.get('Content-Disposition') || '';
    const m = cd.match(/filename="?([^"]+)"?/);
    const ext = format.toLowerCase() === 'sarif' ? 'sarif' : format.toLowerCase();
    const filename = m ? m[1] : `kavach_report_${reportUuid.slice(0, 8)}.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  listSchedules: () => req<ReportScheduleRow[]>('/api/v1/reports/schedules'),
  getSchedule: (id: string) => req<ReportScheduleRow>(`/api/v1/reports/schedules/${id}`),
  createSchedule: (payload: Record<string, any>) =>
    req<ReportScheduleRow>('/api/v1/reports/schedules', { method: 'POST', body: JSON.stringify(payload) }),
  updateSchedule: (id: string, payload: Record<string, any>) =>
    req<ReportScheduleRow>(`/api/v1/reports/schedules/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  removeSchedule: (id: string) => req<{ deleted: boolean }>(`/api/v1/reports/schedules/${id}`, { method: 'DELETE' }),
  runScheduleNow: (id: string) =>
    req<{ status: string; report_uuid: string; delivery_id: string }>(`/api/v1/reports/schedules/${id}/run-now`, {
      method: 'POST',
    }),

  listDeliveries: (scheduleId?: string) =>
    req<any[]>(`/api/v1/reports/deliveries${scheduleId ? `?schedule_id=${scheduleId}` : ''}`),
  retryDelivery: (id: string) =>
    req<{ id: string; status: string }>(`/api/v1/reports/deliveries/${id}/retry`, { method: 'POST' }),
};

