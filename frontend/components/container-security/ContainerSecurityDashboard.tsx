'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Play,
  SlidersHorizontal,
  Search,
  Sparkles,
  GitPullRequest,
  Box,
  FileCode2,
  Server,
  AlertTriangle,
  RefreshCw,
  Loader2,
  GitBranch,
  CheckCircle2,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { useScope } from '@/context/ScopeContext';
import {
  ACCENT,
  SEV_STYLES,
  STATUS_STYLES,
  TARGET_LABEL,
  type ContainerTargetConfig,
  type ContainerWorkspaceFinding,
  type ContainerWorkspaceState,
} from './containerTypes';
import {
  ContainerAutoFixModal,
  ContainerFindingDrawer,
  RunContainerScanModal,
} from './ContainerSecurityModals';

interface ContainerSecurityDashboardProps {
  projectIdProp?: string | null;
  repositoryIdProp?: string | null;
  repositoryName?: string;
  embedded?: boolean;
  onBack?: () => void;
}

const DEFAULT_CONFIG: ContainerTargetConfig = {
  id: '',
  project_id: '',
  repository_id: null,
  targets: { image: true, registry: false, dockerfile: true, k8s: true },
  image_ref: '',
  registry_provider: 'Docker Hub',
  registry_repo: '',
  dockerfile_path: 'Dockerfile',
  k8s_path: 'k8s/',
  checks: { cve: true, dockerfile: true, misconfig: true, secrets: true, base: true },
  auto_pr: false,
  auto_merge: false,
};

export const ContainerSecurityDashboard: React.FC<ContainerSecurityDashboardProps> = ({
  projectIdProp,
  repositoryIdProp,
  embedded = false,
}) => {
  const { currentProject, currentRepository } = useScope();
  const projectId = projectIdProp || currentProject?.id || null;
  const repositoryId = repositoryIdProp || currentRepository?.id || null;

  const [state, setState] = useState<ContainerWorkspaceState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Popup & Drawer states (Single-page workflow — zero separate-page redirects)
  const [isScanModalOpen, setIsScanModalOpen] = useState<boolean>(false);
  const [drawerFinding, setDrawerFinding] = useState<ContainerWorkspaceFinding | null>(null);
  const [autoFixFinding, setAutoFixFinding] = useState<ContainerWorkspaceFinding | null>(null);

  // Findings table filters
  const [q, setQ] = useState<string>('');
  const [fSev, setFSev] = useState<string>('all');
  const [fStatus, setFStatus] = useState<string>('all');
  const [fType, setFType] = useState<string>('all');
  const [fTgt, setFTgt] = useState<string>('all');

  const fetchState = useCallback(async () => {
    setErrorMsg(null);
    try {
      const data = await api.containers.workspace.state({ projectId, repositoryId });
      setState(data);
    } catch (e: any) {
      setErrorMsg(e?.message || 'Failed to load Container Security workspace.');
    } finally {
      setLoading(false);
    }
  }, [projectId, repositoryId]);

  useEffect(() => {
    setLoading(true);
    fetchState();
  }, [fetchState]);

  const config = state?.config || DEFAULT_CONFIG;
  const latestScan = state?.latest_scan || null;
  const findings = state?.findings || [];
  const repository = state?.repository || { connected: false, repository_name: null, dockerfiles: [], k8s_files: [] };
  const tools = state?.tools || { trivy: false, syft: false, docker: false, checkov: false, osv_api: true, ast_analyzers: true };

  const handleToggleAutomation = async (field: 'auto_pr' | 'auto_merge') => {
    const nextVal = !config[field];
    setState((prev) =>
      prev ? { ...prev, config: { ...prev.config, [field]: nextVal } } : prev
    );
    try {
      await api.containers.workspace.saveConfig({
        project_id: projectId || config.project_id || undefined,
        repository_id: repositoryId || config.repository_id || undefined,
        [field]: nextVal,
      });
    } catch {
      await fetchState();
    }
  };

  const handleFindingUpdated = (updated: ContainerWorkspaceFinding) => {
    setState((prev) => {
      if (!prev) return prev;
      const nextFindings = prev.findings.map((f) => (f.id === updated.id ? updated : f));
      const total = nextFindings.length;
      const verified = nextFindings.filter((f) => f.status === 'verified').length;
      const pending = nextFindings.filter((f) => f.status === 'generated' || f.status === 'pr').length;
      const avail = nextFindings.filter((f) => f.status === 'open' && f.fix_available).length;
      const unavail = nextFindings.filter((f) => f.status === 'open' && !f.fix_available).length;
      return {
        ...prev,
        findings: nextFindings,
        summary: {
          ...prev.summary,
          total,
          verified,
          pending,
          fix_available: avail,
          fix_unavailable: unavail,
          coverage_pct: total > 0 ? Math.round((verified / total) * 100) : 0,
          severity: {
            Critical: nextFindings.filter((f) => f.severity === 'Critical' && f.status !== 'verified').length,
            High: nextFindings.filter((f) => f.severity === 'High' && f.status !== 'verified').length,
            Medium: nextFindings.filter((f) => f.severity === 'Medium' && f.status !== 'verified').length,
            Low: nextFindings.filter((f) => f.severity === 'Low' && f.status !== 'verified').length,
          },
        },
      };
    });
    if (drawerFinding?.id === updated.id) setDrawerFinding(updated);
    if (autoFixFinding?.id === updated.id) setAutoFixFinding(updated);
  };

  const filteredFindings = useMemo(() => {
    const query = q.trim().toLowerCase();
    return findings.filter((f) => {
      if (fSev !== 'all' && f.severity !== fSev) return false;
      if (fStatus !== 'all' && f.status !== fStatus) return false;
      if (fType !== 'all' && f.finding_type !== fType) return false;
      if (fTgt !== 'all' && f.target_kind !== fTgt) return false;
      if (query) {
        const hay = `${f.title} ${f.rule_id} ${f.package_name} ${f.target_name} ${(f.breadcrumbs || []).join(' ')}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });
  }, [findings, q, fSev, fStatus, fType, fTgt]);

  const totalCount = state?.summary.total ?? findings.length;
  const verifiedCount = state?.summary.verified ?? 0;
  const coveragePct = state?.summary.coverage_pct ?? 0;
  const ringCircumference = 150.8; // r=24
  const ringOffset = totalCount === 0 ? ringCircumference : ringCircumference * (1 - verifiedCount / totalCount);

  const openAutoFixFromRow = (f: ContainerWorkspaceFinding) => {
    if (!f.fix_available) {
      setDrawerFinding(f);
      return;
    }
    setDrawerFinding(null);
    setAutoFixFinding(f);
  };

  return (
    <div style={{ width: '100%', background: embedded ? 'transparent' : '#F8FAFC', minHeight: embedded ? 'auto' : '100%' }}>
      <div style={{ maxWidth: '1240px', margin: '0 auto', padding: embedded ? '8px 0' : '20px 24px 36px', display: 'flex', flexDirection: 'column', gap: '16px', boxSizing: 'border-box' }}>
        {/* Compact Header (No duplicate sidebar/topbar, No 6-step flow stepper) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700, letterSpacing: '-0.02em', color: '#0F1222' }}>
                Container Security
              </h1>
              {repository.connected && repository.repository_name && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '11.5px', fontWeight: 500, color: '#3A4054', background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '999px', padding: '2px 9px' }}>
                  <GitBranch size={11} />
                  {repository.repository_name}
                </span>
              )}
            </div>
            <p style={{ margin: 0, fontSize: '12.5px', color: '#5B6175' }}>
              Image CVEs, Dockerfile hardening, layer secrets & Kubernetes manifests — single-page scan & PR workflow.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={() => setIsScanModalOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '36px', padding: '0 14px', border: 0, background: ACCENT, borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer' }}
            >
              <Play size={12} fill="#FFFFFF" />
              Run scan
            </button>
            <button
              type="button"
              onClick={() => setIsScanModalOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '36px', padding: '0 12px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '12.5px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
            >
              <SlidersHorizontal size={13} />
              Configure
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={config.auto_pr}
              onClick={() => handleToggleAutomation('auto_pr')}
              title="Automatically open GitHub PR after sandbox verification tests pass"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '36px', padding: '0 11px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '12.5px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
            >
              <span style={{ position: 'relative', width: '28px', height: '16px', borderRadius: '999px', background: config.auto_pr ? ACCENT : '#CBD0DD', flexShrink: 0 }}>
                <span style={{ position: 'absolute', top: '2px', left: config.auto_pr ? '14px' : '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#FFFFFF', transition: 'left 0.15s' }} />
              </span>
              Auto PR
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={config.auto_merge}
              onClick={() => handleToggleAutomation('auto_merge')}
              title="Automatically merge verified PRs into base branch"
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '36px', padding: '0 11px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '12.5px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
            >
              <span style={{ position: 'relative', width: '28px', height: '16px', borderRadius: '999px', background: config.auto_merge ? ACCENT : '#CBD0DD', flexShrink: 0 }}>
                <span style={{ position: 'absolute', top: '2px', left: config.auto_merge ? '14px' : '2px', width: '12px', height: '12px', borderRadius: '50%', background: '#FFFFFF', transition: 'left 0.15s' }} />
              </span>
              Auto merge
            </button>
          </div>
        </div>

        {/* Loading / Error State */}
        {loading && !state ? (
          <div style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', padding: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontSize: '13px', color: '#5B6175' }}>
            <Loader2 size={16} color={ACCENT} className="animate-spin" />
            Loading Container Security workspace...
          </div>
        ) : errorMsg ? (
          <div style={{ background: '#FDE8E8', border: '1px solid #F9C6C6', borderRadius: '12px', padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', color: '#B42318', fontSize: '13px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <AlertTriangle size={16} />
              <span>{errorMsg}</span>
            </div>
            <button type="button" onClick={fetchState} style={{ height: '32px', padding: '0 12px', border: '1px solid #B42318', background: '#FFFFFF', color: '#B42318', borderRadius: '7px', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
              Retry
            </button>
          </div>
        ) : !latestScan ? (
          /* First-run Honest Empty State — popup trigger right on same page */
          <div style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '14px', padding: '28px 24px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '18px' }}>
            <div style={{ maxWidth: '580px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ fontSize: '15px', fontWeight: 600, color: '#0F1222' }}>
                No container scans recorded yet for this project
              </div>
              <p style={{ margin: 0, fontSize: '13px', lineHeight: 1.55, color: '#5B6175' }}>
                Click <strong>Run scan</strong> to open the scan popup and audit Docker images, OCI registries, repository Dockerfiles, and Kubernetes manifests. Detected findings, layers, AI remediations, and pull requests appear directly on this page.
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px', fontSize: '11.5px', color: '#3A4054' }}>
                <span style={{ background: '#F0F1F6', padding: '3px 8px', borderRadius: '6px' }}>Syft SBOM: {tools.syft ? 'Ready' : 'Missing'}</span>
                <span style={{ background: '#F0F1F6', padding: '3px 8px', borderRadius: '6px' }}>Checkov: {tools.checkov ? 'Ready' : 'Missing'}</span>
                <span style={{ background: '#F0F1F6', padding: '3px 8px', borderRadius: '6px' }}>Docker Daemon: {tools.docker ? 'Installed' : 'CLI Missing'}</span>
                <span style={{ background: '#F0F1F6', padding: '3px 8px', borderRadius: '6px' }}>Trivy: {tools.trivy ? 'Ready' : 'Syft+OSV Fallback'}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIsScanModalOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '38px', padding: '0 16px', border: 0, background: '#111322', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer' }}
            >
              <Play size={12} fill="#FFFFFF" />
              Configure & Run Scan
            </button>
          </div>
        ) : (
          <>
            {/* Scan Status / Partial Notice */}
            {latestScan.status === 'FAILED' && (
              <div style={{ padding: '12px 14px', borderRadius: '10px', background: '#FDE8E8', border: '1px solid #F9C6C6', color: '#B42318', fontSize: '12.5px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                <div><strong>Last scan failed:</strong> {latestScan.error_message || 'Scanner execution error'}</div>
                <button type="button" onClick={() => setIsScanModalOpen(true)} style={{ height: '30px', padding: '0 10px', border: '1px solid #B42318', borderRadius: '7px', background: '#FFFFFF', color: '#B42318', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
                  Re-configure
                </button>
              </div>
            )}

            {/* Compact Scan Metadata Strip */}
            <section style={{ display: 'flex', flexWrap: 'wrap', gap: '10px 28px', background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', padding: '11px 18px' }}>
              {[
                { label: 'Last scan', value: latestScan.last_scan_human },
                { label: 'Duration', value: `${latestScan.duration_seconds}s` },
                { label: 'Repository / branch', value: `${latestScan.repository_name || 'Workspace'} / ${latestScan.branch_name || 'main'}` },
                { label: 'Engines executed', value: (latestScan.engines_used || []).join(', ') || 'Deterministic AST' },
                { label: 'Primary target', value: latestScan.primary_target || '-' },
              ].map((m) => (
                <div key={m.label} style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 }}>
                  <span style={{ fontSize: '11px', color: '#5B6175' }}>{m.label}</span>
                  <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#0F1222' }}>{m.value}</span>
                </div>
              ))}
            </section>

            {/* Compact 3-Card Summary Row */}
            <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '12px' }}>
              {/* Card 1: Fix Coverage Ring */}
              <div style={{ gridColumn: 'span 1', display: 'flex', alignItems: 'center', gap: '16px', background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', padding: '14px 18px' }}>
                <div style={{ position: 'relative', width: '64px', height: '64px', flexShrink: 0 }}>
                  <svg width="64" height="64" viewBox="0 0 60 60" style={{ transform: 'rotate(-90deg)' }}>
                    <circle cx="30" cy="30" r="24" fill="none" stroke="#ECEEF4" strokeWidth="5.5" />
                    <circle
                      cx="30"
                      cy="30"
                      r="24"
                      fill="none"
                      stroke="#1F9D55"
                      strokeWidth="5.5"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                    />
                  </svg>
                  <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px', fontWeight: 700, color: '#0F1222' }}>
                    {coveragePct}%
                  </div>
                </div>
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div>
                    <div style={{ fontSize: '11.5px', color: '#5B6175' }}>Fix coverage</div>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: '#0F1222' }}>{verifiedCount} of {totalCount} verified</div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '4px 12px', fontSize: '11.5px' }}>
                    <span style={{ color: '#3A4054' }}><span style={{ color: '#1F9D55' }}>●</span> Verified: <strong>{state?.summary.verified ?? 0}</strong></span>
                    <span style={{ color: '#3A4054' }}><span style={{ color: ACCENT }}>●</span> Fix avail: <strong>{state?.summary.fix_available ?? 0}</strong></span>
                    <span style={{ color: '#3A4054' }}><span style={{ color: '#8A90A5' }}>●</span> Manual: <strong>{state?.summary.fix_unavailable ?? 0}</strong></span>
                    <span style={{ color: '#3A4054' }}><span style={{ color: '#E0A800' }}>●</span> In PR: <strong>{state?.summary.pending ?? 0}</strong></span>
                  </div>
                </div>
              </div>

              {/* Card 2: Targets & Total Findings */}
              <div style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', padding: '14px 18px', display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '10px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: '12.5px', color: '#5B6175' }}>Scanned targets</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#0F1222' }}>{state?.summary.targets_count ?? latestScan.targets_summary.length}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: '12.5px', color: '#5B6175' }}>Total findings</span>
                  <span style={{ fontSize: '20px', fontWeight: 700, color: '#0F1222' }}>{totalCount}</span>
                </div>
              </div>

              {/* Card 3: Open Severity Counts */}
              <div style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', padding: '14px 18px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '10px 16px', alignContent: 'center' }}>
                {(['Critical', 'High', 'Medium', 'Low'] as const).map((sev) => (
                  <div key={sev}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: '#5B6175' }}>
                      <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: SEV_STYLES[sev].dot }} />
                      {sev}
                    </div>
                    <div style={{ fontSize: '19px', fontWeight: 700, color: '#0F1222', marginTop: '2px' }}>
                      {state?.summary.severity[sev] ?? 0}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            {/* Container Targets Clickable Filter Cards */}
            {(latestScan.targets_summary || []).length > 0 && (
              <section style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <h2 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#0F1222' }}>Container targets</h2>
                  <span style={{ fontSize: '12px', color: '#5B6175' }}>Click a target to filter findings</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 260px), 1fr))', gap: '10px' }}>
                  {latestScan.targets_summary.map((t, idx) => {
                    const active = fTgt === t.kind;
                    const mine = findings.filter((f) => f.target_kind === t.kind);
                    const Icon = t.kind === 'img' ? Box : t.kind === 'df' ? FileCode2 : Server;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setFTgt(active ? 'all' : t.kind)}
                        style={{
                          textAlign: 'left',
                          padding: '12px 14px',
                          borderRadius: '12px',
                          background: active ? '#FAFBFD' : '#FFFFFF',
                          border: active ? '1.5px solid #0F1222' : '1px solid #E6E8EF',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', width: '100%' }}>
                          <div style={{ display: 'flex', gap: '9px', minWidth: 0 }}>
                            <Icon size={17} color="#2A2F45" style={{ flexShrink: 0, marginTop: '2px' }} />
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', fontWeight: 600, color: '#0F1222', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {t.name}
                              </div>
                              <div style={{ fontSize: '11.5px', color: t.error ? '#B42318' : '#5B6175' }}>
                                {t.error ? t.status : t.sub}
                              </div>
                            </div>
                          </div>
                          <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#3A4054', background: '#F0F1F6', padding: '2px 8px', borderRadius: '999px', whiteSpace: 'nowrap' }}>
                            {mine.length} findings
                          </span>
                        </div>
                        <div className="kavach-stack-xs" style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '3px 12px', fontSize: '11.5px', width: '100%' }}>
                          {(t.info || []).slice(0, 3).map((kv, i) => (
                            <React.Fragment key={i}>
                              <span style={{ color: '#5B6175' }}>{kv.k}</span>
                              <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#2A2F45', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{kv.v}</span>
                            </React.Fragment>
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Findings Table */}
            <section style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '14px', overflow: 'hidden' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 18px', borderBottom: '1px solid #E6E8EF' }}>
                <h2 style={{ margin: 0, fontSize: '14.5px', fontWeight: 600, color: '#0F1222' }}>
                  Findings <span style={{ fontWeight: 500, color: '#6B7185' }}>({filteredFindings.length})</span>
                </h2>
                {(q || fSev !== 'all' || fStatus !== 'all' || fType !== 'all' || fTgt !== 'all') && (
                  <button
                    type="button"
                    onClick={() => { setQ(''); setFSev('all'); setFStatus('all'); setFType('all'); setFTgt('all'); }}
                    style={{ border: 0, background: 'transparent', padding: 0, fontSize: '12px', fontWeight: 600, color: ACCENT, cursor: 'pointer' }}
                  >
                    Clear filters
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', padding: '10px 18px', borderBottom: '1px solid #E6E8EF', background: '#FAFBFD' }}>
                <div style={{ flex: '1 1 200px', maxWidth: '300px', display: 'flex', alignItems: 'center', gap: '8px', height: '34px', padding: '0 10px', border: '1px solid #E6E8EF', background: '#FFFFFF', borderRadius: '8px' }}>
                  <Search size={14} color="#5B6175" />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="Search findings, CVE, package..."
                    style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', fontSize: '12.5px', outline: 'none' }}
                  />
                </div>
                <select value={fSev} onChange={(e) => setFSev(e.target.value)} style={{ height: '34px', padding: '0 8px', border: '1px solid #E6E8EF', borderRadius: '8px', background: '#FFFFFF', fontSize: '12.5px', color: '#0F1222' }}>
                  <option value="all">All severities</option>
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
                <select value={fStatus} onChange={(e) => setFStatus(e.target.value)} style={{ height: '34px', padding: '0 8px', border: '1px solid #E6E8EF', borderRadius: '8px', background: '#FFFFFF', fontSize: '12.5px', color: '#0F1222' }}>
                  <option value="all">All statuses</option>
                  <option value="open">Open</option>
                  <option value="generated">Fix generated</option>
                  <option value="pr">PR created</option>
                  <option value="verified">Verified</option>
                </select>
                <select value={fType} onChange={(e) => setFType(e.target.value)} style={{ height: '34px', padding: '0 8px', border: '1px solid #E6E8EF', borderRadius: '8px', background: '#FFFFFF', fontSize: '12.5px', color: '#0F1222' }}>
                  <option value="all">All finding types</option>
                  <option value="vuln">Vulnerability (CVE)</option>
                  <option value="dockerfile">Dockerfile</option>
                  <option value="secret">Exposed secret</option>
                  <option value="k8s">Kubernetes</option>
                  <option value="base">Base image</option>
                </select>
                <select value={fTgt} onChange={(e) => setFTgt(e.target.value)} style={{ height: '34px', padding: '0 8px', border: '1px solid #E6E8EF', borderRadius: '8px', background: '#FFFFFF', fontSize: '12.5px', color: '#0F1222' }}>
                  <option value="all">All targets</option>
                  <option value="img">Container image</option>
                  <option value="df">Dockerfile</option>
                  <option value="k8s">Kubernetes YAML</option>
                </select>
              </div>

              <div style={{ overflowX: 'auto' }}>
                <div style={{ minWidth: '940px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'minmax(220px,2.2fr) 96px minmax(180px,1.7fr) 130px 115px 125px', alignItems: 'center', padding: '9px 18px', background: '#F9FAFC', borderBottom: '1px solid #E6E8EF', fontSize: '11px', fontWeight: 600, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#5B6175' }}>
                    <div>Finding</div><div>Severity</div><div>Source</div><div>Fix</div><div>Status</div><div style={{ textAlign: 'right' }}>Action</div>
                  </div>
                  {filteredFindings.length === 0 ? (
                    <div style={{ padding: '24px 18px', fontSize: '13px', color: '#5B6175', display: 'flex', alignItems: 'center', gap: '8px' }}>
                      {findings.length === 0 ? (
                        <>
                          <CheckCircle2 size={16} color="#1F9D55" />
                          <span>0 container security findings detected on the scanned targets.</span>
                        </>
                      ) : (
                        <span>No findings match the current filters.</span>
                      )}
                    </div>
                  ) : (
                    filteredFindings.map((f) => {
                      const sv = SEV_STYLES[f.severity] || SEV_STYLES.Medium;
                      const st = STATUS_STYLES[f.status] || STATUS_STYLES.open;
                      return (
                        <div
                          key={f.id}
                          style={{ display: 'grid', gridTemplateColumns: 'minmax(220px,2.2fr) 96px minmax(180px,1.7fr) 130px 115px 125px', alignItems: 'center', padding: '12px 18px', borderBottom: '1px solid #EEF0F5' }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', paddingRight: '12px', minWidth: 0 }}>
                            <button
                              type="button"
                              onClick={() => setDrawerFinding(f)}
                              style={{ border: 0, background: 'transparent', padding: 0, textAlign: 'left', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer', lineHeight: 1.35 }}
                            >
                              {f.title}
                            </button>
                            <span style={{ fontSize: '11.5px', color: '#5B6175' }}>
                              {f.rule_id} · {TARGET_LABEL[f.target_kind] || f.target_kind}
                            </span>
                          </div>
                          <div>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 600, padding: '3px 8px', borderRadius: '999px', background: sv.bg, color: sv.fg }}>
                              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: sv.dot }} />
                              {f.severity}
                            </span>
                          </div>
                          <div style={{ paddingRight: '12px', fontSize: '11.5px', color: '#3A4054', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {(f.breadcrumbs || []).filter(Boolean).join(' › ')}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px', minWidth: 0 }}>
                            <span style={{ fontSize: '12px', fontWeight: 600, color: f.fix_available ? '#146C3A' : '#5B6175' }}>
                              {f.fix_available ? 'Fix available' : 'Manual mitigation'}
                            </span>
                            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '11px', color: '#5B6175', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {f.fix_label}
                            </span>
                          </div>
                          <div>
                            <span style={{ display: 'inline-flex', fontSize: '11.5px', fontWeight: 600, padding: '3px 8px', borderRadius: '999px', background: st.bg, color: st.fg }}>
                              {st.label}
                            </span>
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            {f.status === 'open' && f.fix_available && (
                              <button
                                type="button"
                                onClick={() => openAutoFixFromRow(f)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', height: '30px', padding: '0 10px', border: 0, borderRadius: '7px', background: ACCENT, color: '#FFFFFF', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                <Sparkles size={12} />
                                Auto Fix
                              </button>
                            )}
                            {f.status === 'open' && !f.fix_available && (
                              <button
                                type="button"
                                onClick={() => setDrawerFinding(f)}
                                style={{ height: '30px', padding: '0 10px', border: '1px solid #D9DCE6', borderRadius: '7px', background: '#FFFFFF', color: '#0F1222', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Recommendation
                              </button>
                            )}
                            {f.status === 'generated' && (
                              <button
                                type="button"
                                onClick={() => openAutoFixFromRow(f)}
                                style={{ height: '30px', padding: '0 10px', border: '1px solid #C9C6F5', borderRadius: '7px', background: '#F4F3FE', color: '#3730A3', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Continue fix
                              </button>
                            )}
                            {(f.status === 'pr' || f.status === 'verified') && (
                              <button
                                type="button"
                                onClick={() => openAutoFixFromRow(f)}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', height: '30px', padding: '0 10px', border: '1px solid #BFE6CD', borderRadius: '7px', background: '#F1FBF5', color: '#146C3A', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                <GitPullRequest size={12} />
                                {f.pr_number ? `PR #${f.pr_number}` : 'Verified'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 18px', fontSize: '12px', color: '#5B6175', background: '#FAFBFD' }}>
                <span>Showing {filteredFindings.length} of {totalCount} findings</span>
                <button
                  type="button"
                  onClick={() => setIsScanModalOpen(true)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', border: 0, background: 'transparent', color: ACCENT, fontWeight: 600, fontSize: '12px', cursor: 'pointer' }}
                >
                  <RefreshCw size={12} />
                  Scan again
                </button>
              </div>
            </section>
          </>
        )}
      </div>

      {/* Run Container Scan Modal Popup */}
      <RunContainerScanModal
        isOpen={isScanModalOpen}
        onClose={() => setIsScanModalOpen(false)}
        projectId={projectId}
        repositoryId={repositoryId}
        config={config}
        repository={repository}
        tools={tools}
        onScanComplete={fetchState}
        onOpenFinding={(f) => setDrawerFinding(f)}
      />

      {/* Right Finding Details Drawer */}
      <ContainerFindingDrawer
        finding={drawerFinding}
        layers={latestScan?.layers_snapshot || []}
        onClose={() => setDrawerFinding(null)}
        onStartAutoFix={openAutoFixFromRow}
      />

      {/* Real Auto Fix & Pull Request Modal */}
      <ContainerAutoFixModal
        finding={autoFixFinding}
        autoPR={config.auto_pr}
        autoMerge={config.auto_merge}
        onToggleAutoPR={() => handleToggleAutomation('auto_pr')}
        onToggleAutoMerge={() => handleToggleAutomation('auto_merge')}
        onClose={() => setAutoFixFinding(null)}
        onUpdated={handleFindingUpdated}
      />
    </div>
  );
};

