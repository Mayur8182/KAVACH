'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api/client';
import { useScope } from '@/context/ScopeContext';
import { getAuthToken } from '@/lib/auth/token';

/* ── Palette Tokens matching Kavach Supply Chain Spec ─────────────────────── */
const ACCENT = '#2A2CF0';

type SeverityLevel = 'Critical' | 'High' | 'Medium' | 'Low';
type FindingStatus = 'open' | 'pr' | 'merged' | 'verified' | 'ignored';

export interface SupplyChainAssignee {
  id: string | null;
  name: string;
  email: string;
  initials: string;
}

export interface SupplyChainTeamMember {
  id: string;
  name: string;
  email: string;
  initials: string;
  role: string;
  status: string;
}

export interface SupplyChainFindingItem {
  id: string;
  code: string;
  scan_id: string;
  project_id: string;
  repository_id: string | null;
  pr_id: string | null;
  sev: SeverityLevel;
  type: string;
  check_index: number;
  title: string;
  pkg: string;
  file: string;
  why: string;
  root_cause: string;
  path: string[];
  ev: string[];
  before: string;
  after: string;
  fix_available: boolean;
  status: FindingStatus;
  assignee?: SupplyChainAssignee | null;
  analysis_result?: any;
  test_results?: { all_passed?: boolean; checks?: Array<{ name: string; passed: boolean; result: string }> };
  rescan_result?: any;
  audit_trail: Array<{ t: string; when: string }>;
}

export interface SupplyChainPRItem {
  id: string;
  num: number;
  url: string;
  branch: string;
  base_branch: string;
  title: string;
  status: 'Open' | 'Merged' | 'Verified' | 'Closed' | 'Rolled back';
  ids: string[];
  changes: Array<{ file: string; before: string; after: string; title?: string }>;
  revert_pr_number?: number | null;
  error_message?: string | null;
}

export interface SupplyChainScanItem {
  id: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  current_step_index: number;
  total_checks?: number;
  current_step_label: string;
  checks_status: Array<{ label: string; engine?: string; status: string; detail?: string; duration_ms?: number }>;
  packages_scanned: number;
  direct_packages: number;
  transitive_packages: number;
  files_read: string[];
  engines_used?: string[];
  scan_logs?: string[];
  findings_count: number;
  has_sbom: boolean;
  error_message: string | null;
  elapsed_seconds?: number;
  estimated_total_seconds?: number;
  estimated_remaining_seconds?: number;
  last_scan_human: string;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface SupplyChainWorkspaceState {
  workspace: { project_id: string; name: string };
  repository: {
    connected: boolean;
    id: string | null;
    name: string | null;
    full_name: string | null;
    branch: string;
  };
  repositories: Array<{ id: string; name: string; full_name: string; branch: string }>;
  tools: { github_connected: boolean; has_token: boolean; osv_api: boolean; git_cli: boolean; npm_cli: boolean };
  preview_files: string[];
  latest_scan: SupplyChainScanItem | null;
  findings: SupplyChainFindingItem[];
  prs: SupplyChainPRItem[];
  team_members?: SupplyChainTeamMember[];
}

const SEV_STYLE: Record<SeverityLevel, [string, string, string]> = {
  Critical: ['#FDE8E8', '#B42318', '#D92D20'],
  High: ['#FFEFDC', '#9A4A06', '#E8710A'],
  Medium: ['#FEF5CF', '#7A5200', '#E0A800'],
  Low: ['#F0F1F6', '#3A4054', '#8A90A5'],
};

const ST_STYLE: Record<FindingStatus, [string, string, string]> = {
  open: ['Open', '#F0F1F6', '#3A4054'],
  pr: ['PR open', '#EAEAFE', '#2022C4'],
  merged: ['Merged, verifying', '#FEF5CF', '#7A5200'],
  verified: ['Verified', '#E3F6EA', '#146C3A'],
  ignored: ['Ignored', '#F0F1F6', '#6B7185'],
};

const PR_STYLE: Record<string, [string, string]> = {
  Open: ['#EAEAFE', '#2022C4'],
  Merged: ['#FEF5CF', '#7A5200'],
  Verified: ['#E3F6EA', '#146C3A'],
  Closed: ['#F0F1F6', '#3A4054'],
  'Rolled back': ['#FDE8E8', '#B42318'],
};

const PR_NOTE: Record<string, string> = {
  Open: 'Checks passed. Review the changes, then merge. Rollback closes this PR without merging.',
  Merged: 'Merged into base branch. Run verification to confirm the issues are gone.',
  Verified: 'Merged and verified by a new scan. Rollback reverts it and reopens the issues.',
  Closed: 'This PR was closed without merging. The issues are open again.',
  'Rolled back': 'The merged change was reverted. The issues are open again.',
};

const CHECK_DEFS = [
  {
    label: 'Malicious packages & typosquatting',
    help: 'OSV MAL-* malware advisories and Damerau-Levenshtein look-alike package checks.',
    icon: 'M12 3 2 20h20zM12 10v4M12 17h.01',
  },
  {
    label: 'Known CVEs & import reachability',
    help: 'Live OSV.dev batch advisories deduplicated per package with source reachability & npm overrides.',
    icon: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  },
  {
    label: 'Install scripts & lifecycle hooks',
    help: 'Detects external downloads in lifecycle scripts and hardens .npmrc ignore-scripts.',
    icon: 'M4 5h16v14H4zM8 9l3 3-3 3M13 15h4',
  },
  {
    label: 'Unpinned & drifting versions',
    help: 'Pins wildcards, semver ranges, and requirements using lockfiles & live registry metadata.',
    icon: 'M7 11V8a5 5 0 0 1 9.5-2M5 11h14v10H5z',
  },
  {
    label: 'Lockfile integrity & sync',
    help: 'Verifies lockfile presence, SupplyChainEngine HTTPS tarballs, and manifest drift.',
    icon: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
  },
  {
    label: 'CI pipelines & build provenance',
    help: 'Pins GitHub Actions to 40-char commit SHAs and checks SLSA OIDC id-token permissions.',
    icon: 'M6 3v12M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9c0 5-6 5-9 7',
  },
  {
    label: 'Container base image digests',
    help: 'Resolves mutable Docker FROM tags to immutable @sha256 OCI digests.',
    icon: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  },
  {
    label: 'Secrets exposure & license compliance',
    help: 'Scans .npmrc, workflows, and Dockerfiles for leaked tokens and copyleft licenses.',
    icon: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4',
  },
];

const SEV_ORDER: SeverityLevel[] = ['Critical', 'High', 'Medium', 'Low'];

export const SupplyChainWorkspace: React.FC = () => {
  const { currentProject, currentRepository, repositories: scopeRepos, setCurrentRepository } = useScope();
  const projectId = currentProject?.id || null;
  const scopeRepoId = currentRepository?.id || null;

  const [ws, setWs] = useState<SupplyChainWorkspaceState | null>(null);
  const [selectedRepoId, setSelectedRepoId] = useState<string | null>(scopeRepoId);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const toastTimerRef = useRef<any>(null);

  // Filters & dropdowns
  const [q, setQ] = useState('');
  const [sevF, setSevF] = useState<string>('all');
  const [typeF, setTypeF] = useState<string>('all');
  const [stF, setStF] = useState<string>('all');
  const [openDd, setOpenDd] = useState<string>(''); // '' | 'repo' | 'sev' | 'type' | 'st'

  // Slide-over drawer
  const [panelId, setPanelId] = useState<string>('');
  const [ptab, setPtab] = useState<'overview' | 'evidence' | 'fix' | 'activity'>('overview');

  // Auto Fix Modal state
  type FxStage = '' | 'analyze' | 'analyzeDone' | 'generate' | 'test' | 'testDone' | 'creating' | 'pr' | 'verify' | 'resolved';
  const [fxIds, setFxIds] = useState<string[]>([]);
  const [fxStage, setFxStage] = useState<FxStage>('');
  const [fxBusy, setFxBusy] = useState(false);
  const [fxError, setFxError] = useState<string | null>(null);
  const [fxRootCause, setFxRootCause] = useState('');
  const [fxWhy, setFxWhy] = useState('');
  const [fxPatches, setFxPatches] = useState<Array<{ file: string; before: string; after: string; rem: string }>>([]);
  const [fxTests, setFxTests] = useState<Array<{ name: string; passed: boolean; result: string }>>([]);
  const [fxActivePr, setFxActivePr] = useState<SupplyChainPRItem | null>(null);
  const [autoPR, setAutoPR] = useState(false);
  const [autoMerge, setAutoMerge] = useState(false);

  // PR, Assignee & Rollback modals
  const [prViewId, setPrViewId] = useState<string>('');
  const [rollPrId, setRollPrId] = useState<string>('');
  const [prBusy, setPrBusy] = useState(false);
  const [prModalErr, setPrModalErr] = useState<string | null>(null);
  const [assignBusyId, setAssignBusyId] = useState<string | null>(null);

  const pollTimerRef = useRef<any>(null);
  const mountedRef = useRef(true);
  const scanSyncedAtRef = useRef<number>(Date.now());
  const [, setScanClockTick] = useState(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (scopeRepoId && scopeRepoId !== selectedRepoId) {
      setSelectedRepoId(scopeRepoId);
    }
  }, [scopeRepoId]);

  const say = useCallback((msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMsg(msg);
    toastTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setToastMsg('');
    }, 3200);
  }, []);

  const fetchState = useCallback(
    async (repoOverride?: string | null, silent = false) => {
      if (!silent) setLoading(true);
      setLoadError(null);
      try {
        const data = await api.supplyChain.state({
          projectId,
          repositoryId: repoOverride !== undefined ? repoOverride : selectedRepoId,
        });
        if (!mountedRef.current) return;
        setWs(data);
        if (!selectedRepoId && data?.repository?.id) {
          setSelectedRepoId(data.repository.id);
        }
      } catch (err: any) {
        if (!mountedRef.current) return;
        setLoadError(err?.message || 'Unable to load Supply Chain workspace.');
      } finally {
        if (mountedRef.current && !silent) setLoading(false);
      }
    },
    [projectId, selectedRepoId]
  );

  useEffect(() => {
    fetchState(selectedRepoId);
  }, [projectId, selectedRepoId, fetchState]);

  // Live poll active scan continuously until COMPLETED, FAILED, or CANCELLED
  useEffect(() => {
    if (pollTimerRef.current) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    const activeScanId = ws?.latest_scan?.id;
    const activeStatus = ws?.latest_scan?.status;
    if (!activeScanId || (activeStatus !== 'QUEUED' && activeStatus !== 'RUNNING')) {
      return;
    }

    let cancelled = false;
    const scheduleNext = (delayMs: number) => {
      if (cancelled || !mountedRef.current) return;
      pollTimerRef.current = setTimeout(pollOnce, delayMs);
    };

    const pollOnce = async () => {
      if (cancelled || !mountedRef.current) return;
      try {
        const st = await api.supplyChain.scanStatus(activeScanId);
        if (cancelled || !mountedRef.current) return;
        if (st.status === 'COMPLETED' || st.status === 'FAILED' || st.status === 'CANCELLED') {
          await fetchState(selectedRepoId, true);
          if (st.status === 'COMPLETED' && typeof window !== 'undefined') {
            window.dispatchEvent(new Event('kavach:billing-updated'));
          }
          return;
        }
        setWs((prev) =>
          prev
            ? {
                ...prev,
                latest_scan: st,
                findings: Array.isArray(st.findings) ? st.findings : prev.findings,
              }
            : prev
        );
        scheduleNext(850);
      } catch {
        if (!cancelled && mountedRef.current) {
          scheduleNext(1500);
        }
      }
    };

    scheduleNext(750);

    return () => {
      cancelled = true;
      if (pollTimerRef.current) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [ws?.latest_scan?.id, ws?.latest_scan?.status, fetchState, selectedRepoId]);

  const findings = ws?.findings || [];
  const prs = ws?.prs || [];
  const latestScan = ws?.latest_scan || null;
  const repoInfo = ws?.repository;
  const repoList = ws?.repositories && ws.repositories.length > 0 ? ws.repositories : scopeRepos.map((r) => ({ id: r.id, name: r.name, full_name: r.full_name || r.name, branch: r.default_branch || 'main' }));

  const phase: 'idle' | 'scanning' | 'results' = !latestScan || latestScan.status === 'CANCELLED'
    ? 'idle'
    : latestScan.status === 'QUEUED' || latestScan.status === 'RUNNING'
    ? 'scanning'
    : 'results';

  const scanFailed = latestScan?.status === 'FAILED';

  // Sync live 1-second timer only while scanning so Elapsed & ETA countdowns stay smooth and accurate
  useEffect(() => {
    scanSyncedAtRef.current = Date.now();
  }, [latestScan?.id, latestScan?.current_step_index, latestScan?.elapsed_seconds, latestScan?.estimated_remaining_seconds]);

  useEffect(() => {
    if (phase !== 'scanning') return;
    const iv = setInterval(() => {
      if (mountedRef.current) setScanClockTick((t) => (t + 1) % 100000);
    }, 1000);
    return () => clearInterval(iv);
  }, [phase]);

  const handleSelectRepo = (r: { id: string; name: string; full_name: string; branch: string }) => {
    setOpenDd('');
    if (r.id === selectedRepoId) return;
    setPanelId('');
    setPrViewId('');
    setFxStage('');
    setSelectedRepoId(r.id);
    setCurrentRepository({ id: r.id, name: r.name, full_name: r.full_name, default_branch: r.branch });
  };

  const handleRunScan = async () => {
    if (phase === 'scanning') return;
    setOpenDd('');
    setPanelId('');
    setPrViewId('');
    setRollPrId('');
    setFxStage('');
    setLoadError(null);
    try {
      const created = await api.supplyChain.triggerScan({
        project_id: projectId || ws?.workspace?.project_id,
        repository_id: selectedRepoId || repoInfo?.id,
      });
      setWs((prev) => (prev ? { ...prev, latest_scan: created, findings: [] } : prev));
    } catch (err: any) {
      say(err?.message || 'Unable to start scan');
      setLoadError(err?.message || 'Unable to start supply chain scan.');
    }
  };

  const handleCancelScan = async () => {
    if (!latestScan) return;
    try {
      await api.supplyChain.cancelScan(latestScan.id);
      await fetchState(selectedRepoId, true);
      say('Scan cancelled');
    } catch (err: any) {
      say(err?.message || 'Could not cancel scan');
    }
  };

  const handleExportSbom = async () => {
    try {
      const url = api.supplyChain.exportSbomUrl({
        projectId: projectId || ws?.workspace?.project_id,
        repositoryId: selectedRepoId || repoInfo?.id,
        scanId: latestScan?.id,
      });
      const token = getAuthToken();
      const resp = await fetch(url, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!resp.ok) {
        const txt = await resp.text().catch(() => '');
        throw new Error(txt || 'Run a scan first to export CycloneDX SBOM.');
      }
      const blob = await resp.blob();
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `${(repoInfo?.name || 'repository').replace(/[^a-zA-Z0-9._-]/g, '-')}-cyclonedx-sbom.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(dlUrl);
      say('SBOM exported as CycloneDX 1.5 JSON');
    } catch (err: any) {
      say(err?.message || 'SBOM export unavailable');
    }
  };

  const handleToggleIgnore = async (findingId: string) => {
    try {
      await api.supplyChain.toggleIgnore(findingId);
      await fetchState(selectedRepoId, true);
    } catch (err: any) {
      say(err?.message || 'Failed to update finding status');
    }
  };

  /* ── 5-Step Real Auto Fix Pipeline Actions ──────────────────────────────── */
  const runAnalyze = async (ids: string[]) => {
    setFxError(null);
    setFxBusy(true);
    setFxStage('analyze');
    try {
      const res = await api.supplyChain.analyzeAutofix(ids);
      if (!mountedRef.current) return;
      setFxIds(res.finding_ids || ids);
      setFxWhy(res.why || '');
      setFxRootCause(res.root_cause || '');
      setFxStage('analyzeDone');
    } catch (err: any) {
      if (!mountedRef.current) return;
      setFxError(err?.message || 'Analysis failed.');
      setFxStage('analyzeDone');
    } finally {
      if (mountedRef.current) setFxBusy(false);
    }
  };

  const handleGenerate = async (idsOverride?: string[]) => {
    const ids = idsOverride || fxIds;
    setFxError(null);
    setFxBusy(true);
    try {
      const res = await api.supplyChain.generateAutofix(ids);
      if (!mountedRef.current) return;
      setFxPatches(res.patches || []);
      setFxStage('generate');
    } catch (err: any) {
      if (!mountedRef.current) return;
      setFxError(err?.message || 'Patch generation failed.');
    } finally {
      if (mountedRef.current) setFxBusy(false);
    }
  };

  const handleRunTests = async (idsOverride?: string[]) => {
    const ids = idsOverride || fxIds;
    setFxError(null);
    setFxBusy(true);
    setFxStage('test');
    try {
      const res = await api.supplyChain.testAutofix(ids);
      if (!mountedRef.current) return;
      setFxTests(res.checks || []);
      setFxStage('testDone');
      if (!res.all_passed) {
        setFxError('One or more sandbox verification checks failed.');
      }
    } catch (err: any) {
      if (!mountedRef.current) return;
      setFxError(err?.message || 'Sandbox verification failed.');
      setFxStage('testDone');
    } finally {
      if (mountedRef.current) setFxBusy(false);
    }
  };

  const handleCreatePr = async (idsOverride?: string[]) => {
    const ids = idsOverride || fxIds;
    setFxError(null);
    setFxBusy(true);
    setFxStage('creating');
    try {
      const pr = await api.supplyChain.createAutofixPr(ids);
      if (!mountedRef.current) return;
      setFxActivePr(pr);
      setFxStage('pr');
      say(`Pull request #${pr.num} created`);
      await fetchState(selectedRepoId, true);
    } catch (err: any) {
      if (!mountedRef.current) return;
      setFxError(err?.message || 'Failed creating Pull Request.');
      setFxStage('testDone');
    } finally {
      if (mountedRef.current) setFxBusy(false);
    }
  };

  const handleMergeAndVerify = async (prTarget?: SupplyChainPRItem | null) => {
    const targetPr = prTarget || fxActivePr;
    if (!targetPr) return;
    setFxError(null);
    setFxBusy(true);
    try {
      if (targetPr.status === 'Open') {
        const merged = await api.supplyChain.mergePr(targetPr.id);
        if (!mountedRef.current) return;
        setFxActivePr(merged);
      }
      setFxStage('verify');
      const verified = await api.supplyChain.verifyPr(targetPr.id);
      if (!mountedRef.current) return;
      setFxActivePr(verified.pr || targetPr);
      setFxStage('resolved');
      await fetchState(selectedRepoId, true);
      say('Verified: rescan confirms issue no longer reported');
    } catch (err: any) {
      if (!mountedRef.current) return;
      setFxError(err?.message || 'Merge or verification failed.');
      await fetchState(selectedRepoId, true);
    } finally {
      if (mountedRef.current) setFxBusy(false);
    }
  };

  // Auto-PR and Auto-Merge progression when toggles are enabled
  useEffect(() => {
    if (!fxStage || fxBusy || fxError) return;
    if (autoPR) {
      if (fxStage === 'analyzeDone') {
        const t = setTimeout(() => handleGenerate(), 450);
        return () => clearTimeout(t);
      }
      if (fxStage === 'generate') {
        const t = setTimeout(() => handleRunTests(), 650);
        return () => clearTimeout(t);
      }
      if (fxStage === 'testDone' && fxTests.every((t) => t.passed)) {
        const t = setTimeout(() => handleCreatePr(), 450);
        return () => clearTimeout(t);
      }
    }
    if (autoMerge && fxStage === 'pr' && fxActivePr) {
      const t = setTimeout(() => handleMergeAndVerify(fxActivePr), 650);
      return () => clearTimeout(t);
    }
  }, [autoPR, autoMerge, fxStage, fxBusy, fxError, fxTests, fxActivePr]);

  const openFixModal = (ids: string[]) => {
    const first = findings.find((f) => f.id === ids[0]);
    const linkedPr = first?.pr_id ? prs.find((p) => p.id === first.pr_id && p.status !== 'Closed' && p.status !== 'Rolled back') : null;
    setPanelId('');
    setPrViewId('');
    setFxError(null);
    setFxPatches([]);
    setFxTests([]);

    if (linkedPr && first && first.status !== 'open') {
      setFxIds(linkedPr.ids);
      setFxActivePr(linkedPr);
      if (first.status === 'pr') setFxStage('pr');
      else if (first.status === 'merged') {
        setFxStage('verify');
        handleMergeAndVerify(linkedPr);
      } else setFxStage('resolved');
      return;
    }

    setFxActivePr(null);
    setFxIds(ids);
    runAnalyze(ids);
  };

  const handleAssignFinding = async (findingId: string, member: SupplyChainTeamMember | null) => {
    setOpenDd('');
    setAssignBusyId(findingId);
    try {
      const updated = await api.supplyChain.assignFinding(findingId, {
        assignee_id: member ? member.id : null,
        assignee_name: member ? member.name : null,
        assignee_email: member ? member.email : null,
      });
      setWs((prev) =>
        prev
          ? {
              ...prev,
              findings: prev.findings.map((item) => (item.id === findingId ? { ...item, ...updated } : item)),
            }
          : prev
      );
      say(member ? `Assigned to ${member.name}` : 'Removed finding assignment');
    } catch (err: any) {
      say(err?.message || 'Unable to update assignee');
    } finally {
      setAssignBusyId(null);
    }
  };

  const handlePrModalPrimary = async (pr: SupplyChainPRItem) => {
    setPrModalErr(null);
    setPrBusy(true);
    try {
      if (pr.status === 'Open') {
        await api.supplyChain.mergePr(pr.id);
        say(`Pull request #${pr.num} merged`);
      } else if (pr.status === 'Merged') {
        await api.supplyChain.verifyPr(pr.id);
        say(`Pull request #${pr.num} verified clean`);
      }
      await fetchState(selectedRepoId, true);
    } catch (err: any) {
      setPrModalErr(err?.message || 'Action failed');
    } finally {
      setPrBusy(false);
    }
  };

  const handleRollback = async () => {
    if (!rollPrId) return;
    setPrBusy(true);
    setPrModalErr(null);
    try {
      const updated = await api.supplyChain.rollbackPr(rollPrId);
      setRollPrId('');
      await fetchState(selectedRepoId, true);
      say(updated.status === 'Closed' ? `PR #${updated.num} closed.` : `PR #${updated.num} rolled back.`);
    } catch (err: any) {
      setPrModalErr(err?.message || 'Rollback failed');
    } finally {
      setPrBusy(false);
    }
  };

  /* ── Computed View Models ────────────────────────────────────────────────── */
  const total = findings.length;
  const liveFindings = findings.filter((f) => f.status !== 'ignored');
  const fixableOpen = findings.filter((f) => f.status === 'open' && f.fix_available);
  const verN = findings.filter((f) => f.status === 'verified').length;
  const remain = liveFindings.filter((f) => f.status !== 'verified').length;
  const ignoredN = total - liveFindings.length;
  const activePrs = prs.filter((p) => p.status !== 'Closed' && p.status !== 'Rolled back');
  const openPrCount = prs.filter((p) => p.status === 'Open').length;
  const latestActivePr = activePrs[0] || prs[0] || null;
  const anyPr = findings.some((f) => f.status === 'pr') || !!fxStage;
  const anyMerged = findings.some((f) => f.status === 'merged');
  const allDone = phase === 'results' && !scanFailed && remain === 0 && (verN > 0 || total === 0);

  const sevRemaining = (k: SeverityLevel) =>
    findings.filter((f) => f.sev === k && f.status !== 'verified' && f.status !== 'ignored').length;

  const shownFindings = useMemo(() => {
    const query = q.trim().toLowerCase();
    return findings.filter(
      (f) =>
        (sevF === 'all' || f.sev === sevF) &&
        (typeF === 'all' || f.type === typeF) &&
        (stF === 'all' || f.status === stF) &&
        (!query || `${f.title} ${f.pkg} ${f.type} ${f.file}`.toLowerCase().includes(query))
    );
  }, [findings, q, sevF, typeF, stF]);

  const typesList = useMemo(
    () => ['all', ...Array.from(new Set(findings.map((f) => f.type)))],
    [findings]
  );

  // Flow stepper (Scan -> Review -> Fix -> Verify)
  const flowIdx =
    phase === 'idle' || phase === 'scanning' || scanFailed
      ? 0
      : allDone && total > 0
      ? 4
      : anyMerged
      ? 3
      : anyPr
      ? 2
      : 1;

  const flowSteps = ['Scan', 'Review', 'Fix', 'Verify'].map((label, idx) => {
    const done = idx < flowIdx;
    const cur = idx === flowIdx;
    return {
      label,
      n: done ? '✓' : String(idx + 1),
      done,
      cur,
      nBg: done ? '#1F9D55' : cur ? ACCENT : '#E6E8EF',
      nFg: done || cur ? '#FFFFFF' : '#5B6175',
      color: done || cur ? '#0F1222' : '#5B6175',
      weight: cur ? 600 : 500,
      lineBg: done ? '#1F9D55' : '#D9DCE6',
    };
  });

  const summaryText = scanFailed
    ? 'Scan failed'
    : phase === 'idle'
    ? 'Not scanned yet'
    : phase === 'scanning'
    ? 'Scanning…'
    : remain === 0
    ? total === 0
      ? 'Clean repository'
      : 'All clear'
    : `${remain} open of ${total} issues`;

  const panelFinding = findings.find((f) => f.id === panelId) || null;
  const viewedPr = prs.find((p) => p.id === prViewId) || null;
  const rollTargetPr = prs.find((p) => p.id === rollPrId) || null;

  const fxScope = findings.filter((f) => fxIds.includes(f.id));
  const fxMulti = fxScope.length > 1;
  const fxOne = fxScope[0];
  const fxHighestSev: SeverityLevel = fxScope.reduce<SeverityLevel>(
    (best, cur) => (SEV_ORDER.indexOf(cur.sev) < SEV_ORDER.indexOf(best) ? cur.sev : best),
    fxScope[0]?.sev || 'Medium'
  );
  const fxStepIdx =
    { analyze: 0, analyzeDone: 0, generate: 1, test: 2, testDone: 2, creating: 3, pr: 3, verify: 4, resolved: 5 }[fxStage || 'analyze'] || 0;

  const readsFiles =
    latestScan?.files_read && latestScan.files_read.length > 0
      ? latestScan.files_read
      : ws?.preview_files && ws.preview_files.length > 0
      ? ws.preview_files
      : ['package.json', 'package-lock.json', 'ci.yml', 'release.yml', 'Dockerfile'];

  const liveChecks = latestScan?.checks_status && latestScan.checks_status.length > 0 ? latestScan.checks_status : [];
  const totalChecks = latestScan?.total_checks || liveChecks.length || CHECK_DEFS.length;
  const scanStepsCompleted = Math.min(latestScan?.current_step_index || 0, totalChecks);
  const scanPct = `${Math.max(4, Math.round((scanStepsCompleted / Math.max(1, totalChecks)) * 100))}%`;
  const driftSec = Math.max(0, Math.floor((Date.now() - scanSyncedAtRef.current) / 1000));
  const liveElapsedSec = Math.max(0, Math.round((latestScan?.elapsed_seconds || 0) + (phase === 'scanning' ? driftSec : 0)));
  const liveRemainingSec = phase === 'scanning' && latestScan?.estimated_remaining_seconds != null
    ? Math.max(0, Math.round(latestScan.estimated_remaining_seconds - driftSec))
    : null;

  const filteredActive = sevF !== 'all' || typeF !== 'all' || stF !== 'all' || !!q.trim();

  return (
    <div style={{ minHeight: '100%', background: '#F6F7FB', color: '#0F1222', fontFamily: "'Inter', system-ui, sans-serif", width: '100%' }}>
      <style>{`
        @keyframes kavachScSpin { to { transform: rotate(360deg); } }
        .kavach-sc-spin { animation: kavachScSpin 0.8s linear infinite; }
        .kavach-sc-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); }
        .kavach-sc-kpi-cell { border-right: 1px solid #EEF0F5; border-bottom: 1px solid #EEF0F5; }
      `}</style>

      {openDd && (
        <button
          type="button"
          aria-label="Close dropdown"
          onClick={() => setOpenDd('')}
          style={{ position: 'fixed', inset: 0, zIndex: 20, border: 0, padding: 0, background: 'transparent', cursor: 'default' }}
        />
      )}

      <main style={{ padding: '14px 24px 28px', display: 'flex', flexDirection: 'column', gap: '10px', width: '100%', maxWidth: '1440px', margin: '0 auto', boxSizing: 'border-box' }}>
        {/* Top Row: Repository selector + Workflow Bar on left, Summary & Actions on right */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px 16px', minHeight: '40px' }}>
          {/* Compact Repository Switcher */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              disabled={phase === 'scanning' || fxBusy}
              onClick={() => setOpenDd(openDd === 'repo' ? '' : 'repo')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                height: '36px',
                padding: '0 12px',
                border: '1px solid #D9DCE6',
                background: '#FFFFFF',
                borderRadius: '9px',
                fontSize: '13px',
                color: '#0F1222',
                cursor: 'pointer',
              }}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
                <path d="M5 4a2 2 0 0 1 2-2h12v20H7a2 2 0 0 1-2-2zM5 18a2 2 0 0 1 2-2h12" />
              </svg>
              <span style={{ color: '#5B6175' }}>Repository</span>
              <b style={{ fontWeight: 600 }}>{repoInfo?.name || 'None selected'}</b>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#5B6175" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {openDd === 'repo' && (
              <div
                style={{
                  position: 'absolute',
                  top: '42px',
                  left: 0,
                  width: '280px',
                  maxWidth: 'calc(100vw - 32px)',
                  maxHeight: '360px',
                  overflowY: 'auto',
                  zIndex: 30,
                  background: '#FFFFFF',
                  border: '1px solid #E6E8EF',
                  borderRadius: '12px',
                  boxShadow: '0 12px 32px rgba(15,18,34,0.14)',
                  padding: '6px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '2px',
                }}
              >
                <span style={{ fontSize: '11.5px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#5B6175', padding: '7px 10px' }}>
                  Choose a repository to scan
                </span>
                {repoList.length === 0 ? (
                  <div style={{ padding: '10px', fontSize: '12.5px', color: '#5B6175' }}>
                    No GitHub repositories connected.{' '}
                    <Link href="/integrations" style={{ color: ACCENT, fontWeight: 600 }}>
                      Connect GitHub
                    </Link>
                  </div>
                ) : (
                  repoList.map((r) => {
                    const active = r.id === (selectedRepoId || repoInfo?.id);
                    return (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => handleSelectRepo(r)}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          minHeight: '40px',
                          padding: '0 10px',
                          border: 0,
                          borderRadius: '8px',
                          background: active ? '#F4F4FE' : '#FFFFFF',
                          fontSize: '13.5px',
                          fontWeight: 500,
                          color: '#0F1222',
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.full_name}</span>
                        {active && <span style={{ color: ACCENT, fontWeight: 700 }}>✓</span>}
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>

          {/* 4-Step Workflow Pill */}
          <nav aria-label="Workflow" style={{ overflowX: 'auto', maxWidth: '100%', paddingRight: '8px' }}>
            <ol style={{ listStyle: 'none', margin: 0, padding: '0 2px', display: 'flex', alignItems: 'center', gap: '10px', height: '32px', whiteSpace: 'nowrap' }}>
              {flowSteps.map((s, idx) => (
                <li key={s.label} style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '13px', fontWeight: s.weight, color: s.color }}>
                    <span
                      style={{
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        background: s.nBg,
                        color: s.nFg,
                        fontSize: '11px',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {s.n}
                    </span>
                    {s.label}
                  </span>
                  {idx < 3 && <span style={{ width: '24px', height: '2px', borderRadius: '2px', background: s.lineBg }} />}
                </li>
              ))}
            </ol>
          </nav>

          {/* Right Action Strip when results exist */}
          {phase === 'results' && !scanFailed && (
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 12px', marginLeft: 'auto' }}>
              <span style={{ fontSize: '13px', color: '#3A4054' }}>
                <b style={{ fontWeight: 600, color: '#0F1222' }}>{summaryText}</b>
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  onClick={handleExportSbom}
                  style={{ height: '34px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
                >
                  Export SBOM
                </button>
                <button
                  type="button"
                  onClick={handleRunScan}
                  disabled={fxBusy}
                  style={{ height: '34px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
                >
                  Scan again
                </button>
                {fixableOpen.length > 1 && (
                  <button
                    type="button"
                    onClick={() => openFixModal(fixableOpen.map((f) => f.id))}
                    style={{ height: '34px', padding: '0 16px', border: 0, background: ACCENT, color: '#FFFFFF', borderRadius: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                  >
                    Auto Fix all ({fixableOpen.length})
                  </button>
                )}
                {latestActivePr && (
                  <button
                    type="button"
                    onClick={() => setPrViewId(latestActivePr.id)}
                    style={{
                      height: '34px',
                      padding: '0 16px',
                      border: fixableOpen.length === 0 ? 0 : `1px solid ${ACCENT}`,
                      background: fixableOpen.length === 0 ? ACCENT : '#FFFFFF',
                      color: fixableOpen.length === 0 ? '#FFFFFF' : ACCENT,
                      borderRadius: '8px',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    View PR
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Loading / API Error Banner */}
        {loading && !ws ? (
          <div style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', padding: '32px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', fontSize: '13.5px', color: '#5B6175' }}>
            <span className="kavach-sc-spin" style={{ width: '16px', height: '16px', borderRadius: '50%', border: '2px solid #DEDFFC', borderTopColor: ACCENT }} />
            Loading Supply Chain workspace…
          </div>
        ) : loadError ? (
          <div style={{ background: '#FDE8E8', border: '1px solid #F7B7B5', borderRadius: '12px', padding: '14px 18px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', color: '#B42318', fontSize: '13.5px' }}>
            <span>{loadError}</span>
            <div style={{ display: 'flex', gap: '8px' }}>
              {loadError.includes('NOT CONNECTED') && (
                <Link href="/integrations" style={{ padding: '7px 12px', background: '#FFFFFF', border: '1px solid #B42318', borderRadius: '8px', fontSize: '12.5px', fontWeight: 600, color: '#B42318', textDecoration: 'none' }}>
                  Connect GitHub
                </Link>
              )}
              <button type="button" onClick={() => fetchState(selectedRepoId)} style={{ padding: '7px 12px', background: '#FFFFFF', border: '1px solid #D9DCE6', borderRadius: '8px', fontSize: '12.5px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}>
                Retry
              </button>
            </div>
          </div>
        ) : scanFailed ? (
          /* Honest Scan Failure Banner */
          <section style={{ background: '#FFFFFF', border: '1px solid #F7B7B5', borderRadius: '12px', padding: '20px 24px', maxWidth: '760px', margin: '12px auto', width: '100%', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px', marginBottom: '10px' }}>
              <div>
                <span style={{ display: 'inline-block', fontSize: '11.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#FDE8E8', color: '#B42318', marginBottom: '6px' }}>
                  SCAN FAILED
                </span>
                <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 600 }}>Could not complete scan of {repoInfo?.name || 'repository'}</h2>
              </div>
              <button type="button" onClick={handleRunScan} style={{ height: '38px', padding: '0 18px', border: 0, borderRadius: '9px', background: ACCENT, color: '#FFFFFF', fontSize: '13.5px', fontWeight: 600, cursor: 'pointer' }}>
                Retry scan
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.55, color: '#B42318' }}>
              {latestScan?.error_message || 'Scanner failed to read repository targets.'}
            </p>
          </section>
        ) : null}

        {/* IDLE VIEW */}
        {ws && !loading && phase === 'idle' && (
          <section style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', width: '100%', maxWidth: '760px', margin: '8px auto', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '14px', padding: '18px 20px', borderBottom: '1px solid #EEF0F5' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <h1 style={{ margin: 0, fontSize: '17px', fontWeight: 600 }}>
                  {repoInfo?.connected ? `Scan ${repoInfo.name}` : 'Connect a repository to scan'}
                </h1>
                <span style={{ fontSize: '13px', color: '#5B6175' }}>
                  {repoInfo?.connected
                    ? `Branch ${repoInfo.branch || 'main'} · code changes only through a pull request`
                    : 'Link a GitHub repository in Integrations before running supply chain analysis'}
                </span>
              </div>
              {repoInfo?.connected ? (
                <button
                  type="button"
                  onClick={handleRunScan}
                  style={{ height: '44px', padding: '0 22px', border: 0, background: ACCENT, color: '#FFFFFF', borderRadius: '9px', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                >
                  Run scan
                </button>
              ) : (
                <Link
                  href="/integrations"
                  style={{ display: 'inline-flex', alignItems: 'center', height: '42px', padding: '0 20px', background: ACCENT, color: '#FFFFFF', borderRadius: '9px', fontSize: '14px', fontWeight: 600, textDecoration: 'none' }}
                >
                  Connect GitHub
                </Link>
              )}
            </div>

            <ul aria-label="What gets checked" style={{ listStyle: 'none', margin: 0, padding: '6px 20px' }}>
              {CHECK_DEFS.map((c) => (
                <li key={c.label} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 0', borderBottom: '1px solid #F3F4F8' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={ACCENT} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: '0 0 16px' }}>
                    <path d={c.icon} />
                  </svg>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    <span style={{ fontSize: '13.5px', fontWeight: 600 }}>{c.label}</span>
                    <span style={{ fontSize: '12.5px', color: '#5B6175' }}>{c.help}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', padding: '10px 20px 16px', fontSize: '12px', color: '#5B6175' }}>
              <span style={{ marginRight: '4px' }}>Reads</span>
              {readsFiles.slice(0, 8).map((name) => (
                <span key={name} style={{ fontFamily: "'JetBrains Mono', monospace", padding: '3px 7px', borderRadius: '6px', background: '#F0F1F6', color: '#3A4054' }}>
                  {name}
                </span>
              ))}
            </div>
          </section>
        )}

        {/* SCANNING VIEW — Clean Layout matching Kavach Supply Chain Spec with Live Streaming & Real Timing */}
        {phase === 'scanning' && latestScan && (
          <section aria-label="Scan progress" style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', overflow: 'hidden' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px', padding: '16px 20px' }}>
              <span className="kavach-sc-spin" style={{ width: '20px', height: '20px', boxSizing: 'border-box', borderRadius: '50%', border: '2.5px solid #DEDFFC', borderTopColor: ACCENT }} />
              <div style={{ flex: '1 1 240px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                <span style={{ fontSize: '15px', fontWeight: 600 }}>Scanning {repoInfo?.name || 'repository'}</span>
                <span style={{ fontSize: '13px', color: '#5B6175' }}>{latestScan.current_step_label}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', fontVariantNumeric: 'tabular-nums' }}>
                <span style={{ fontSize: '13px', color: '#0F1222', fontWeight: 500 }}>
                  {scanStepsCompleted} / {totalChecks} checks · {latestScan.packages_scanned} packages
                </span>
                <span
                  data-testid="sc-scan-eta"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '2px 8px',
                    borderRadius: '999px',
                    background: '#EEF2FF',
                    fontSize: '12px',
                    color: '#1D4ED8',
                    fontWeight: 600,
                  }}
                >
                  {liveRemainingSec !== null && liveRemainingSec > 0 ? `~${liveRemainingSec}s left` : 'Finalizing…'} · Elapsed {liveElapsedSec}s
                </span>
              </div>
              <button
                type="button"
                onClick={handleCancelScan}
                style={{ height: '40px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '10px', fontSize: '13.5px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                Cancel
              </button>
            </div>
            <div style={{ height: '3px', background: '#ECEEF4' }}>
              <div style={{ height: '100%', width: scanPct, background: ACCENT, transition: 'width 0.35s ease' }} />
            </div>

            <div style={{ padding: '10px 20px', borderBottom: '1px solid #EEF0F5', fontSize: '13px', fontWeight: 600, color: '#3A4054', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
              <span>{findings.length} {findings.length === 1 ? 'issue' : 'issues'} found so far</span>
              <span style={{ fontSize: '12px', fontWeight: 500, color: '#5B6175' }}>
                {(latestScan.files_read || []).length} files · {(latestScan.engines_used || []).slice(0, 4).join(' · ')}
              </span>
            </div>
            {findings.map((f) => {
              const sv = SEV_STYLE[f.sev] || SEV_STYLE.Medium;
              return (
                <div key={f.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px', padding: '12px 20px', borderBottom: '1px solid #EEF0F5' }}>
                  <span style={{ width: '72px', flex: '0 0 72px', boxSizing: 'border-box', textAlign: 'center', fontSize: '12px', fontWeight: 600, padding: '3px 0', borderRadius: '999px', background: sv[0], color: sv[1] }}>
                    {f.sev}
                  </span>
                  <span style={{ flex: '1 1 220px', fontSize: '14px', fontWeight: 500 }}>{f.title}</span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>{f.pkg}</span>
                </div>
              );
            })}
            <div aria-hidden="true" style={{ display: 'flex', flexDirection: 'column', gap: '12px', padding: '16px 20px' }}>
              <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                <span style={{ width: '72px', height: '14px', borderRadius: '7px', background: '#ECEEF4' }} />
                <span style={{ width: '44%', height: '14px', borderRadius: '7px', background: '#ECEEF4' }} />
              </div>
              <div style={{ display: 'flex', gap: '14px', alignItems: 'center' }}>
                <span style={{ width: '72px', height: '14px', borderRadius: '7px', background: '#ECEEF4' }} />
                <span style={{ width: '32%', height: '14px', borderRadius: '7px', background: '#ECEEF4' }} />
              </div>
            </div>
          </section>
        )}

        {/* RESULTS VIEW */}
        {phase === 'results' && !scanFailed && latestScan && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {/* 4-Cell Summary Grid */}
            <section aria-label="Scan summary" className="kavach-sc-kpi-grid" style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', overflow: 'hidden' }}>
              <div className="kavach-sc-kpi-cell" style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#5B6175' }}>Issues found</span>
                <span style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.2 }}>{total}</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>
                  {SEV_ORDER.map((k) => {
                    const on = sevF === k;
                    const sv = SEV_STYLE[k];
                    const short = { Critical: 'Crit', High: 'High', Medium: 'Med', Low: 'Low' }[k];
                    return (
                      <button
                        key={k}
                        type="button"
                        aria-pressed={on}
                        title={k}
                        onClick={() => setSevF(on ? 'all' : k)}
                        style={{
                          height: '24px',
                          padding: '0 7px',
                          border: `1px solid ${on ? sv[1] : 'transparent'}`,
                          borderRadius: '6px',
                          background: sv[0],
                          color: sv[1],
                          fontSize: '11.5px',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {sevRemaining(k)} {short}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="kavach-sc-kpi-cell" style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#5B6175' }}>Packages scanned</span>
                <span style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.2 }}>{latestScan.packages_scanned}</span>
                <span style={{ fontSize: '12px', color: '#3A4054' }}>
                  {latestScan.direct_packages} direct · {latestScan.transitive_packages} transitive
                </span>
              </div>

              <div className="kavach-sc-kpi-cell" style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#5B6175' }}>Verified fixed</span>
                <span style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.2, color: '#146C3A' }}>
                  {verN} / {total}
                </span>
                <span style={{ fontSize: '12px', color: '#3A4054' }}>
                  {prs.length ? `${openPrCount} PR open · ${prs.length} created` : 'No pull request yet'}
                </span>
              </div>

              <div className="kavach-sc-kpi-cell" style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <span style={{ fontSize: '12px', color: '#5B6175' }}>Checks completed</span>
                <span style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.2 }}>{scanStepsCompleted} / {totalChecks}</span>
                <span style={{ fontSize: '12px', color: '#3A4054' }}>
                  {(latestScan.files_read || []).length} files · {liveElapsedSec}s · {ignoredN} ignored
                </span>
              </div>
            </section>

            {/* Filterable Issues Table */}
            <section style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '14px' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', padding: '12px 18px', borderBottom: '1px solid #EEF0F5' }}>
                <div style={{ flex: '1 1 220px', maxWidth: '320px', display: 'flex', alignItems: 'center', gap: '10px', height: '38px', padding: '0 12px', border: '1px solid #E6E8EF', background: '#F6F7FB', borderRadius: '10px', boxSizing: 'border-box' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5B6175" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                  <input
                    aria-label="Search packages or issues"
                    placeholder="Search packages or issues"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    style={{ flex: 1, minWidth: 0, border: 0, background: 'transparent', fontSize: '14px', color: '#0F1222', outline: 'none' }}
                  />
                </div>

                {/* Severity dropdown */}
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setOpenDd(openDd === 'sev' ? '' : 'sev')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      height: '38px',
                      padding: '0 12px',
                      border: `1px solid ${sevF === 'all' ? '#D9DCE6' : ACCENT}`,
                      background: sevF === 'all' ? '#FFFFFF' : '#F3F3FE',
                      borderRadius: '10px',
                      fontSize: '13.5px',
                      color: '#0F1222',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ color: '#5B6175' }}>Severity</span>
                    <b style={{ fontWeight: 600 }}>{sevF === 'all' ? 'All' : sevF}</b>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#5B6175" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  {openDd === 'sev' && (
                    <div style={{ position: 'absolute', zIndex: 30, background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', boxShadow: '0 14px 36px rgba(15,18,34,0.16)', padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px', top: '44px', left: 0, width: '220px' }}>
                      {[{ v: 'all', label: 'All', dot: '#C5C9D6', cnt: total }, ...SEV_ORDER.map((k) => ({ v: k, label: k, dot: SEV_STYLE[k][2], cnt: findings.filter((f) => f.sev === k).length }))].map((opt) => (
                        <button
                          key={opt.v}
                          type="button"
                          onClick={() => { setSevF(opt.v); setOpenDd(''); }}
                          style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '38px', padding: '0 10px', border: 0, borderRadius: '8px', fontSize: '13.5px', fontWeight: 500, color: '#0F1222', textAlign: 'left', background: sevF === opt.v ? '#F3F3FE' : '#FFFFFF', cursor: 'pointer' }}
                        >
                          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: opt.dot }} />
                          <span style={{ flex: 1 }}>{opt.label}</span>
                          <span style={{ fontSize: '12px', color: '#5B6175' }}>{opt.cnt}</span>
                          {sevF === opt.v && <span style={{ color: ACCENT, fontWeight: 700 }}>✓</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Type dropdown */}
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setOpenDd(openDd === 'type' ? '' : 'type')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      height: '38px',
                      padding: '0 12px',
                      border: `1px solid ${typeF === 'all' ? '#D9DCE6' : ACCENT}`,
                      background: typeF === 'all' ? '#FFFFFF' : '#F3F3FE',
                      borderRadius: '10px',
                      fontSize: '13.5px',
                      color: '#0F1222',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ color: '#5B6175' }}>Type</span>
                    <b style={{ fontWeight: 600 }}>{typeF === 'all' ? 'All' : typeF}</b>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#5B6175" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  {openDd === 'type' && (
                    <div style={{ position: 'absolute', zIndex: 30, background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', boxShadow: '0 14px 36px rgba(15,18,34,0.16)', padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px', top: '44px', left: 0, width: '230px' }}>
                      {typesList.map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => { setTypeF(t); setOpenDd(''); }}
                          style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '38px', padding: '0 10px', border: 0, borderRadius: '8px', fontSize: '13.5px', fontWeight: 500, color: '#0F1222', textAlign: 'left', background: typeF === t ? '#F3F3FE' : '#FFFFFF', cursor: 'pointer' }}
                        >
                          <span style={{ flex: 1 }}>{t === 'all' ? 'All' : t}</span>
                          <span style={{ fontSize: '12px', color: '#5B6175' }}>{t === 'all' ? total : findings.filter((f) => f.type === t).length}</span>
                          {typeF === t && <span style={{ color: ACCENT, fontWeight: 700 }}>✓</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Status dropdown */}
                <div style={{ position: 'relative' }}>
                  <button
                    type="button"
                    onClick={() => setOpenDd(openDd === 'st' ? '' : 'st')}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      height: '38px',
                      padding: '0 12px',
                      border: `1px solid ${stF === 'all' ? '#D9DCE6' : ACCENT}`,
                      background: stF === 'all' ? '#FFFFFF' : '#F3F3FE',
                      borderRadius: '10px',
                      fontSize: '13.5px',
                      color: '#0F1222',
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ color: '#5B6175' }}>Status</span>
                    <b style={{ fontWeight: 600 }}>{stF === 'all' ? 'All' : ST_STYLE[stF as FindingStatus]?.[0] || stF}</b>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#5B6175" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                  </button>
                  {openDd === 'st' && (
                    <div style={{ position: 'absolute', zIndex: 30, background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', boxShadow: '0 14px 36px rgba(15,18,34,0.16)', padding: '6px', display: 'flex', flexDirection: 'column', gap: '2px', top: '44px', left: 0, width: '220px' }}>
                      {[{ v: 'all', l: 'All', dot: '#C5C9D6' }, ...(['open', 'pr', 'merged', 'verified', 'ignored'] as FindingStatus[]).map((x) => ({ v: x, l: ST_STYLE[x][0], dot: ST_STYLE[x][2] }))].map((opt) => (
                        <button
                          key={opt.v}
                          type="button"
                          onClick={() => { setStF(opt.v); setOpenDd(''); }}
                          style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '38px', padding: '0 10px', border: 0, borderRadius: '8px', fontSize: '13.5px', fontWeight: 500, color: '#0F1222', textAlign: 'left', background: stF === opt.v ? '#F3F3FE' : '#FFFFFF', cursor: 'pointer' }}
                        >
                          <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: opt.dot }} />
                          <span style={{ flex: 1 }}>{opt.l}</span>
                          <span style={{ fontSize: '12px', color: '#5B6175' }}>{opt.v === 'all' ? total : findings.filter((f) => f.status === opt.v).length}</span>
                          {stF === opt.v && <span style={{ color: ACCENT, fontWeight: 700 }}>✓</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {filteredActive && (
                  <button
                    type="button"
                    onClick={() => { setSevF('all'); setTypeF('all'); setStF('all'); setQ(''); }}
                    style={{ height: '38px', padding: '0 10px', border: 0, background: 'transparent', fontSize: '13.5px', fontWeight: 600, color: ACCENT, cursor: 'pointer' }}
                  >
                    Clear filters
                  </button>
                )}
                <span style={{ marginLeft: 'auto', fontSize: '13px', color: '#5B6175' }}>{shownFindings.length} issues</span>
              </div>

              <div className="kavach-table-responsive" style={{ overflowX: 'auto' }}>
                <div style={{ minWidth: '1020px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '96px minmax(220px,2fr) 1.1fr 125px 220px 112px', gap: '12px', padding: '9px 18px', background: '#F9FAFC', borderBottom: '1px solid #E6E8EF', fontSize: '12px', fontWeight: 600, letterSpacing: '0.05em', textTransform: 'uppercase', color: '#5B6175' }}>
                    <div>Severity</div>
                    <div>Issue</div>
                    <div>Package</div>
                    <div>Type</div>
                    <div>Status &amp; Assignee</div>
                    <div style={{ textAlign: 'right' }}>Action</div>
                  </div>
                  {shownFindings.length === 0 ? (
                    <div style={{ padding: '26px 18px', fontSize: '14px', color: '#5B6175' }}>
                      {total === 0 ? 'Zero supply chain issues detected in this repository.' : 'No issues match these filters.'}
                    </div>
                  ) : (
                    shownFindings.map((f) => {
                      const sv = SEV_STYLE[f.sev] || SEV_STYLE.Medium;
                      const st = ST_STYLE[f.status] || ST_STYLE.open;
                      const hasPr = f.status === 'pr' || f.status === 'merged' || f.status === 'verified';
                      const assignKey = `assign:${f.id}`;
                      const teamMembers = ws?.team_members || [];
                      return (
                        <div
                          key={f.id}
                          style={{
                            display: 'grid',
                            gridTemplateColumns: '96px minmax(220px,2fr) 1.1fr 125px 220px 112px',
                            gap: '12px',
                            alignItems: 'center',
                            padding: '11px 18px',
                            borderBottom: '1px solid #EEF0F5',
                            background: panelId === f.id ? '#F4F4FE' : '#FFFFFF',
                          }}
                        >
                          <div>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: sv[0], color: sv[1] }}>
                              <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: sv[2] }} />
                              {f.sev}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => { setPanelId(f.id); setPtab('overview'); }}
                            style={{ textAlign: 'left', border: 0, background: 'transparent', padding: 0, fontSize: '14px', fontWeight: 600, lineHeight: 1.4, color: '#0F1222', cursor: 'pointer' }}
                          >
                            {f.title}
                          </button>
                          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', color: '#2A2F45', overflowWrap: 'anywhere' }}>{f.pkg}</div>
                          <div style={{ fontSize: '13px', color: '#3A4054' }}>{f.type}</div>
                          <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ display: 'inline-flex', fontSize: '12px', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: st[1], color: st[2], whiteSpace: 'nowrap' }}>
                              {st[0]}
                            </span>
                            <button
                              type="button"
                              disabled={assignBusyId === f.id}
                              onClick={() => setOpenDd(openDd === assignKey ? '' : assignKey)}
                              title={f.assignee ? `Assigned to ${f.assignee.name}` : 'Assign finding to team member'}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                                height: '24px',
                                padding: '0 8px',
                                border: f.assignee ? '1px solid #C7D2FE' : '1px dashed #CBD5E1',
                                borderRadius: '999px',
                                background: f.assignee ? '#EEF2FF' : '#FFFFFF',
                                color: f.assignee ? '#1E3A8A' : '#475569',
                                fontSize: '11.5px',
                                fontWeight: 600,
                                cursor: 'pointer',
                                maxWidth: '120px',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {assignBusyId === f.id ? (
                                'Saving…'
                              ) : f.assignee ? (
                                <>
                                  <span style={{ width: '16px', height: '16px', borderRadius: '50%', background: '#1D4ED8', color: '#fff', fontSize: '9.5px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                    {f.assignee.initials}
                                  </span>
                                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {f.assignee.name.split(' ')[0]}
                                  </span>
                                </>
                              ) : (
                                '+ Assign'
                              )}
                            </button>
                            {openDd === assignKey && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: '30px',
                                  left: 0,
                                  zIndex: 35,
                                  width: '240px',
                                  background: '#FFFFFF',
                                  border: '1px solid #E6E8EF',
                                  borderRadius: '12px',
                                  boxShadow: '0 14px 36px rgba(15,18,34,0.16)',
                                  padding: '6px',
                                  display: 'flex',
                                  flexDirection: 'column',
                                  gap: '2px',
                                }}
                              >
                                <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748B', padding: '4px 8px', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                                  Assign to team member
                                </div>
                                {teamMembers.map((m) => {
                                  const selected = f.assignee?.email?.toLowerCase() === m.email.toLowerCase();
                                  return (
                                    <button
                                      key={m.id}
                                      type="button"
                                      onClick={() => handleAssignFinding(f.id, m)}
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '8px',
                                        padding: '6px 8px',
                                        border: 0,
                                        borderRadius: '8px',
                                        background: selected ? '#EEF2FF' : '#FFFFFF',
                                        textAlign: 'left',
                                        cursor: 'pointer',
                                        fontSize: '12.5px',
                                      }}
                                    >
                                      <span style={{ width: '22px', height: '22px', borderRadius: '50%', background: '#1E293B', color: '#FFFFFF', fontSize: '10px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                        {m.initials}
                                      </span>
                                      <span style={{ flex: 1, minWidth: 0 }}>
                                        <b style={{ display: 'block', fontSize: '12.5px', color: '#0F172A', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                          {m.name}
                                        </b>
                                        <span style={{ fontSize: '11px', color: '#64748B' }}>
                                          {m.role} · {m.status}
                                        </span>
                                      </span>
                                      {selected && <span style={{ color: '#1D4ED8', fontWeight: 700 }}>✓</span>}
                                    </button>
                                  );
                                })}
                                {f.assignee && (
                                  <button
                                    type="button"
                                    onClick={() => handleAssignFinding(f.id, null)}
                                    style={{
                                      padding: '6px 8px',
                                      border: 0,
                                      borderTop: '1px solid #F1F5F9',
                                      background: '#FFFFFF',
                                      color: '#B91C1C',
                                      fontSize: '12px',
                                      fontWeight: 600,
                                      textAlign: 'left',
                                      cursor: 'pointer',
                                      borderRadius: '6px',
                                    }}
                                  >
                                    Clear assignment
                                  </button>
                                )}
                                <Link
                                  href="/settings?tab=team"
                                  style={{
                                    padding: '6px 8px',
                                    borderTop: '1px solid #F1F5F9',
                                    fontSize: '12px',
                                    fontWeight: 600,
                                    color: ACCENT,
                                    textDecoration: 'none',
                                  }}
                                >
                                  + Invite teammate in Settings →
                                </Link>
                              </div>
                            )}
                          </div>
                          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                            {f.status === 'open' && f.fix_available && (
                              <button
                                type="button"
                                onClick={() => openFixModal([f.id])}
                                style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '32px', padding: '0 12px', border: 0, borderRadius: '9px', background: ACCENT, color: '#FFFFFF', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
                                </svg>
                                Auto Fix
                              </button>
                            )}
                            {f.status === 'open' && !f.fix_available && (
                              <button
                                type="button"
                                onClick={() => { setPanelId(f.id); setPtab('fix'); }}
                                style={{ height: '32px', padding: '0 12px', border: '1px solid #D9DCE6', borderRadius: '9px', background: '#FFFFFF', color: '#0F1222', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Inspect
                              </button>
                            )}
                            {hasPr && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (f.pr_id) setPrViewId(f.pr_id);
                                  else openFixModal([f.id]);
                                }}
                                style={{ height: '32px', minWidth: '92px', padding: '0 12px', border: `1px solid ${ACCENT}`, borderRadius: '9px', background: '#FFFFFF', color: ACCENT, fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                View PR
                              </button>
                            )}
                            {f.status === 'ignored' && (
                              <button
                                type="button"
                                onClick={() => handleToggleIgnore(f.id)}
                                style={{ height: '32px', padding: '0 12px', border: '1px solid #D9DCE6', borderRadius: '9px', background: '#FFFFFF', color: '#0F1222', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}
                              >
                                Restore
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </section>

            <p style={{ margin: 0, fontSize: '12px', color: '#6B7185' }}>
              Scanned {latestScan.last_scan_human} · {repoInfo?.full_name || repoInfo?.name} ({repoInfo?.branch || 'main'}) · Verified with OSV.dev & deterministic manifest inspection.
            </p>
          </div>
        )}
      </main>

      {/* ── RIGHT SLIDE-OVER ISSUE DETAILS DRAWER ─────────────────────────────── */}
      {panelFinding && phase === 'results' && (
        <>
          <div onClick={() => setPanelId('')} style={{ position: 'fixed', inset: 0, background: 'rgba(15,18,34,0.22)', zIndex: 40 }} />
          <aside
            role="dialog"
            aria-label="Issue details"
            style={{ position: 'fixed', top: 0, right: 0, bottom: 0, width: '540px', maxWidth: '100vw', background: '#FFFFFF', borderLeft: '1px solid #E6E8EF', boxShadow: '-12px 0 40px rgba(15,18,34,0.1)', zIndex: 41, display: 'flex', flexDirection: 'column' }}
          >
            <header style={{ padding: '22px 26px 0', display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: SEV_STYLE[panelFinding.sev][0], color: SEV_STYLE[panelFinding.sev][1] }}>
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: SEV_STYLE[panelFinding.sev][2] }} />
                    {panelFinding.sev}
                  </span>
                  <span style={{ fontSize: '12px', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: ST_STYLE[panelFinding.status][1], color: ST_STYLE[panelFinding.status][2] }}>
                    {ST_STYLE[panelFinding.status][0]}
                  </span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>{panelFinding.code}</span>
                </div>
                <button
                  type="button"
                  aria-label="Close"
                  onClick={() => setPanelId('')}
                  style={{ width: '32px', height: '32px', border: '1px solid #E6E8EF', background: '#FFFFFF', borderRadius: '9px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5B6175', cursor: 'pointer' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              </div>
              <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 700, letterSpacing: '-0.01em', lineHeight: 1.3 }}>{panelFinding.title}</h2>
              <span style={{ fontSize: '13px', color: '#5B6175' }}>
                <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#2A2F45' }}>{panelFinding.pkg}</span> · {panelFinding.type}
              </span>

              {/* 4-segment lifecycle tracker */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '8px', paddingTop: '4px' }}>
                {(['Open', 'PR', 'Merged', 'Verified'] as const).map((lbl, i) => {
                  const pIdx = { open: 0, pr: 1, merged: 2, verified: 3, ignored: -1 }[panelFinding.status];
                  const done = pIdx >= 0 && (i < pIdx || (pIdx === 3 && i === 3));
                  const cur = pIdx >= 0 && i === pIdx && pIdx < 3;
                  return (
                    <div key={lbl} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <span style={{ height: '3px', borderRadius: '2px', background: done ? '#1F9D55' : cur ? ACCENT : '#E6E8EF' }} />
                      <span style={{ fontSize: '12px', fontWeight: cur ? 600 : 500, color: cur ? '#0F1222' : '#5B6175' }}>{lbl}</span>
                    </div>
                  );
                })}
              </div>

              {/* Tabs */}
              <nav role="tablist" style={{ display: 'flex', gap: '22px', borderBottom: '1px solid #E6E8EF', marginTop: '4px' }}>
                {([
                  ['overview', 'Overview'],
                  ['evidence', 'Evidence'],
                  ['fix', 'Remediation'],
                  ['activity', 'Activity'],
                ] as const).map(([key, lbl]) => {
                  const on = ptab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={on}
                      onClick={() => setPtab(key)}
                      style={{
                        border: 0,
                        background: 'transparent',
                        padding: '0 0 11px',
                        fontSize: '14px',
                        fontWeight: on ? 600 : 500,
                        color: on ? '#0F1222' : '#5B6175',
                        borderBottom: `2px solid ${on ? ACCENT : 'transparent'}`,
                        marginBottom: '-1px',
                        cursor: 'pointer',
                      }}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </nav>
            </header>

            <div style={{ flex: 1, overflowY: 'auto', padding: '20px 26px 24px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {ptab === 'overview' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>Why it matters</span>
                    <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.65, color: '#2A2F45' }}>{panelFinding.why}</p>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>Introduced through</span>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', color: '#2A2F45', padding: '12px 14px', border: '1px solid #E6E8EF', borderRadius: '10px' }}>
                      {(panelFinding.path || []).map((t, idx) => (
                        <span key={idx} style={{ paddingLeft: `${idx * 12}px` }}>
                          {idx ? '└ ' : ''}{t}
                        </span>
                      ))}
                    </div>
                  </div>
                  <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '120px 1fr', gap: '9px 12px', fontSize: '13.5px' }}>
                    <dt style={{ color: '#5B6175' }}>Type</dt>
                    <dd style={{ margin: 0 }}>{panelFinding.type}</dd>
                    <dt style={{ color: '#5B6175' }}>File</dt>
                    <dd style={{ margin: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px' }}>{panelFinding.file}</dd>
                    <dt style={{ color: '#5B6175' }}>Repository</dt>
                    <dd style={{ margin: 0 }}>{repoInfo?.full_name || repoInfo?.name || 'Repository'}</dd>
                    <dt style={{ color: '#5B6175' }}>Assigned to</dt>
                    <dd style={{ margin: 0 }}>
                      <select
                        aria-label="Assign finding"
                        value={panelFinding.assignee?.email || ''}
                        disabled={assignBusyId === panelFinding.id}
                        onChange={(e) => {
                          const em = e.target.value;
                          const mem = (ws?.team_members || []).find((m) => m.email === em) || null;
                          handleAssignFinding(panelFinding.id, mem);
                        }}
                        style={{
                          height: '32px',
                          padding: '0 10px',
                          borderRadius: '8px',
                          border: '1px solid #D9DCE6',
                          background: '#FFFFFF',
                          fontSize: '13px',
                          color: '#0F1222',
                        }}
                      >
                        <option value="">Unassigned</option>
                        {(ws?.team_members || []).map((m) => (
                          <option key={m.id} value={m.email}>
                            {m.name} ({m.role})
                          </option>
                        ))}
                      </select>
                    </dd>
                  </dl>
                </div>
              )}

              {ptab === 'evidence' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>What the scan found</span>
                  {(panelFinding.ev || []).map((line, i) => (
                    <div key={i} style={{ display: 'flex', gap: '10px', padding: '11px 14px', border: '1px solid #E6E8EF', borderRadius: '10px', fontSize: '14px', lineHeight: 1.5, color: '#2A2F45' }}>
                      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: SEV_STYLE[panelFinding.sev][2], marginTop: '8px', flex: '0 0 6px' }} />
                      {line}
                    </div>
                  ))}
                </div>
              )}

              {ptab === 'fix' && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>
                    Recommended change · <span style={{ fontFamily: "'JetBrains Mono', monospace", textTransform: 'none', letterSpacing: 0 }}>{panelFinding.file}</span>
                  </span>
                  <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflow: 'hidden', fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px' }}>
                    <div style={{ padding: '10px 14px', background: '#FDECEC', color: '#8A1C14', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.6 }}>
                      − {panelFinding.before}
                    </div>
                    <div style={{ padding: '10px 14px', background: '#E6F6EC', color: '#0F5E32', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.6 }}>
                      + {panelFinding.after}
                    </div>
                  </div>
                  <p style={{ margin: 0, fontSize: '13.5px', lineHeight: 1.6, color: '#5B6175' }}>
                    {panelFinding.fix_available
                      ? 'Auto Fix prepares this patch, runs sandbox validation tests, opens a GitHub pull request, and verifies it with a new scan.'
                      : 'This finding requires manual manifest/workflow review because automated lockfile/digest inference was unavailable.'}
                  </p>
                </div>
              )}

              {ptab === 'activity' && (
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  {(panelFinding.audit_trail || []).map((a, i) => (
                    <li key={i} style={{ display: 'flex', gap: '12px', fontSize: '14px', lineHeight: 1.5 }}>
                      <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#1F9D55', marginTop: '7px', flex: '0 0 8px' }} />
                      <span>
                        <span style={{ color: '#2A2F45' }}>{a.t}</span>
                        <br />
                        <span style={{ fontSize: '12.5px', color: '#6B7185' }}>{a.when}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </div>

            <footer style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', padding: '16px 26px 22px', borderTop: '1px solid #EEF0F5' }}>
              {panelFinding.status === 'open' && panelFinding.fix_available && (
                <button
                  type="button"
                  onClick={() => openFixModal([panelFinding.id])}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '40px', padding: '0 18px', border: 0, borderRadius: '10px', background: ACCENT, color: '#FFFFFF', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />
                  </svg>
                  Auto Fix
                </button>
              )}
              {(panelFinding.status === 'pr' || panelFinding.status === 'merged' || panelFinding.status === 'verified') && (
                <button
                  type="button"
                  onClick={() => {
                    setPanelId('');
                    if (panelFinding.pr_id) setPrViewId(panelFinding.pr_id);
                  }}
                  style={{ height: '40px', padding: '0 18px', border: 0, borderRadius: '10px', background: ACCENT, color: '#FFFFFF', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}
                >
                  View PR
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(panelFinding.after || panelFinding.before || '').catch(() => {});
                  say('Patch copied to clipboard');
                }}
                style={{ height: '40px', padding: '0 16px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                Copy patch
              </button>
              {(panelFinding.status === 'open' || panelFinding.status === 'ignored') && (
                <button
                  type="button"
                  onClick={() => handleToggleIgnore(panelFinding.id)}
                  style={{ height: '40px', padding: '0 16px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
                >
                  {panelFinding.status === 'ignored' ? 'Restore' : 'Ignore'}
                </button>
              )}
            </footer>
          </aside>
        </>
      )}

      {/* ── PULL REQUEST VIEW MODAL ──────────────────────────────────────────── */}
      {viewedPr && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 50, background: 'rgba(15,18,34,0.45)', overflowY: 'auto', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '36px 16px', boxSizing: 'border-box' }}>
          <div role="dialog" aria-label="Pull requests" style={{ width: '760px', maxWidth: '100%', maxHeight: '90dvh', overflowY: 'auto', background: '#FFFFFF', borderRadius: '16px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '18px 24px', borderBottom: '1px solid #E6E8EF' }}>
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Pull requests</h2>
              <button
                type="button"
                onClick={() => { setPrViewId(''); setPrModalErr(null); }}
                style={{ height: '38px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                Close
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', padding: '14px 24px 0' }}>
              {prs.map((p) => {
                const active = p.id === viewedPr.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setPrViewId(p.id); setPrModalErr(null); }}
                    style={{ height: '38px', padding: '0 14px', borderRadius: '999px', border: `1px solid ${active ? ACCENT : '#D9DCE6'}`, background: active ? '#F4F4FE' : '#FFFFFF', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
                  >
                    #{p.num} · {p.status}
                  </button>
                );
              })}
            </div>

            <div style={{ padding: '18px 24px', display: 'flex', flexDirection: 'column', gap: '14px', overflowY: 'auto' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '16px', fontWeight: 600 }}>#{viewedPr.num} {viewedPr.title}</span>
                <span style={{ fontSize: '12px', fontWeight: 600, padding: '3px 10px', borderRadius: '999px', background: (PR_STYLE[viewedPr.status] || PR_STYLE.Open)[0], color: (PR_STYLE[viewedPr.status] || PR_STYLE.Open)[1] }}>
                  {viewedPr.status}
                </span>
                {viewedPr.url && (
                  <a href={viewedPr.url} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 'auto', fontSize: '12.5px', fontWeight: 600, color: ACCENT, textDecoration: 'none' }}>
                    Open on GitHub ↗
                  </a>
                )}
              </div>
              <span style={{ fontSize: '13px', color: '#5B6175' }}>
                <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{viewedPr.branch}</span> into <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>{viewedPr.base_branch}</span>
              </span>
              <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: '#2A2F45' }}>{PR_NOTE[viewedPr.status] || ''}</p>
              {prModalErr && (
                <div style={{ padding: '10px 12px', borderRadius: '8px', background: '#FDE8E8', color: '#B42318', fontSize: '13px' }}>{prModalErr}</div>
              )}
              {(viewedPr.changes || []).map((c, idx) => (
                <div key={idx} style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflow: 'hidden', fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', lineHeight: 1.6 }}>
                  <div style={{ padding: '8px 14px', background: '#F9FAFC', borderBottom: '1px solid #E6E8EF', fontWeight: 500 }}>{c.file}</div>
                  <div style={{ padding: '8px 14px', background: '#FDECEC', color: '#8A1C14', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>− {c.before}</div>
                  <div style={{ padding: '8px 14px', background: '#E6F6EC', color: '#0F5E32', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>+ {c.after}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: '10px', padding: '16px 24px', borderTop: '1px solid #E6E8EF', background: '#FAFBFD' }}>
              {viewedPr.status !== 'Closed' && viewedPr.status !== 'Rolled back' && (
                <button
                  type="button"
                  disabled={prBusy}
                  onClick={() => setRollPrId(viewedPr.id)}
                  style={{ height: '42px', padding: '0 16px', border: '1px solid #F1B9B4', background: '#FFFFFF', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#B42318', cursor: 'pointer' }}
                >
                  Rollback
                </button>
              )}
              {(viewedPr.status === 'Open' || viewedPr.status === 'Merged') && (
                <button
                  type="button"
                  disabled={prBusy}
                  onClick={() => handlePrModalPrimary(viewedPr)}
                  style={{ height: '42px', padding: '0 18px', border: 0, background: ACCENT, borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: prBusy ? 0.6 : 1 }}
                >
                  {prBusy ? 'Working…' : viewedPr.status === 'Open' ? 'Merge pull request' : 'Run verification'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── ROLLBACK CONFIRMATION ALERTDIALOG ────────────────────────────────── */}
      {rollTargetPr && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 70, background: 'rgba(15,18,34,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div role="alertdialog" aria-label="Confirm rollback" style={{ width: '440px', maxWidth: '100%', background: '#FFFFFF', borderRadius: '16px', padding: '24px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Rollback PR #{rollTargetPr.num}?</h2>
            <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: '#5B6175' }}>
              {rollTargetPr.status === 'Open'
                ? 'The pull request will be closed on GitHub and nothing will be merged. Its issues stay open.'
                : 'A revert will undo the merged change on your base branch. Its issues will show as open again.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
              <button
                type="button"
                disabled={prBusy}
                onClick={() => setRollPrId('')}
                style={{ height: '42px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '10px', fontSize: '14px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
              >
                Keep the change
              </button>
              <button
                type="button"
                disabled={prBusy}
                onClick={handleRollback}
                style={{ height: '42px', padding: '0 18px', border: 0, borderRadius: '10px', background: '#B42318', color: '#FFFFFF', fontSize: '14px', fontWeight: 600, cursor: 'pointer', opacity: prBusy ? 0.6 : 1 }}
              >
                {prBusy ? 'Reverting…' : 'Yes, rollback'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── AUTO FIX 5-STAGE MODAL ───────────────────────────────────────────── */}
      {fxStage && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 60, background: 'rgba(15,18,34,0.45)', overflowY: 'auto', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '36px 16px', boxSizing: 'border-box' }}>
          <div role="dialog" aria-label="Auto Fix" style={{ width: '700px', maxWidth: '100%', maxHeight: '90dvh', overflowY: 'auto', background: '#FFFFFF', borderRadius: '16px', boxShadow: '0 24px 60px rgba(15,18,34,0.18),0 2px 6px rgba(15,18,34,0.06)', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 20px 0' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600, letterSpacing: '-0.01em' }}>Auto Fix</h2>
                <span style={{ fontSize: '13px', color: '#5B6175' }}>Generate and apply a deterministic fix via GitHub PR</span>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setFxStage('')}
                style={{ width: '34px', height: '34px', marginRight: '-8px', border: 0, background: 'transparent', borderRadius: '8px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#5B6175', cursor: 'pointer' }}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            </div>

            <ol style={{ listStyle: 'none', margin: '12px 20px 0', padding: 0, display: 'flex', gap: '8px' }}>
              {['Analyze', 'Generate', 'Test', 'Pull request', 'Verify'].map((lbl, idx) => {
                const bar = idx < fxStepIdx ? '#1F9D55' : idx === fxStepIdx ? ACCENT : '#E6E8EF';
                const col = idx < fxStepIdx ? '#5B6175' : idx === fxStepIdx ? ACCENT : '#6B7185';
                return (
                  <li key={lbl} style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <span style={{ height: '3px', borderRadius: '2px', background: bar }} />
                    <span style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '12.5px', fontWeight: idx === fxStepIdx ? 600 : 500, color: col }}>
                      {idx < fxStepIdx ? '✓ ' : ''}{lbl}
                    </span>
                  </li>
                );
              })}
            </ol>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', margin: '14px 20px 0', paddingBottom: '12px', borderBottom: '1px solid #E6E8EF' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: SEV_STYLE[fxHighestSev][2] }} />
              <span style={{ fontSize: '15px', fontWeight: 600 }}>
                {fxMulti ? `${fxScope.length} supply chain issues` : fxOne?.title || 'Supply chain fix'}
              </span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', color: '#5B6175' }}>
                {fxMulti ? repoInfo?.full_name : fxOne?.pkg}
              </span>
              <span style={{ fontSize: '12px', fontWeight: 600, color: SEV_STYLE[fxHighestSev][1], background: SEV_STYLE[fxHighestSev][0], padding: '2px 8px', borderRadius: '6px' }}>
                {fxHighestSev}
              </span>
              <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#3A4054', background: '#F0F1F6', padding: '2px 8px', borderRadius: '6px' }}>
                {fxMulti ? 'Batch' : fxOne?.code}
              </span>
            </div>

            {fxError && (
              <div style={{ margin: '14px 20px 0', padding: '10px 14px', borderRadius: '10px', background: '#FDE8E8', border: '1px solid #F7B7B5', color: '#B42318', fontSize: '13px', lineHeight: 1.5, display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <span>{fxError}</span>
                {(fxError.includes('401') || fxError.includes('AUTHENTICATION') || fxError.includes('NOT CONNECTED') || fxError.includes('NOT CONFIGURED') || fxError.includes('Bad credentials')) && (
                  <Link href="/integrations" style={{ color: '#2A2CF0', fontWeight: 600, textDecoration: 'underline', width: 'fit-content' }}>
                    Reconnect GitHub in Integrations →
                  </Link>
                )}
              </div>
            )}

            {/* Stage 1: Analyze */}
            {(fxStage === 'analyze' || fxStage === 'analyzeDone') && (
              <div style={{ padding: '16px 20px 20px', minHeight: '220px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>AI analysis</span>
                    <span style={{ fontSize: '13px', color: '#5B6175' }}>{fxStage === 'analyzeDone' ? '3 of 3' : 'Running…'}</span>
                  </div>
                  <div style={{ height: '4px', borderRadius: '2px', background: '#ECEEF4', overflow: 'hidden' }}>
                    <div style={{ height: '100%', borderRadius: '2px', background: ACCENT, width: fxStage === 'analyzeDone' ? '100%' : '55%' }} />
                  </div>
                </div>
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {['Reading manifests and lockfile', 'Resolving dependency tree', 'Choosing minimal safe patch'].map((lbl, idx) => (
                    <li key={lbl} style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '14px', color: fxStage === 'analyzeDone' ? '#5B6175' : '#0F1222' }}>
                      <span style={{ width: '16px', display: 'flex', justifyContent: 'center' }}>{fxStage === 'analyzeDone' ? '✓' : idx === 1 ? '•' : ''}</span>
                      {lbl}
                    </li>
                  ))}
                </ol>
                {fxStage === 'analyzeDone' && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', paddingTop: '16px', borderTop: '1px solid #EEF0F5' }}>
                    {!fxMulti && fxOne ? (
                      <>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '4px' }}>Description</div>
                          <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: '#2A2F45' }}>{fxWhy || fxOne.why}</p>
                        </div>
                        <div>
                          <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185', marginBottom: '4px' }}>Root cause</div>
                          <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: '#2A2F45' }}>{fxRootCause || fxOne.root_cause}</p>
                        </div>
                      </>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '12px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>
                          {fxScope.length} issues will be fixed together
                        </div>
                        {fxScope.map((item) => (
                          <div key={item.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px' }}>
                            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: SEV_STYLE[item.sev][2] }} />
                            <span style={{ fontWeight: 600 }}>{item.title}</span>
                            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12px', color: '#5B6175' }}>{item.pkg}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Stage 2: Generate Patch */}
            {fxStage === 'generate' && (
              <div style={{ padding: '16px 20px 20px', minHeight: '220px', display: 'flex', flexDirection: 'column', gap: '18px' }}>
                {fxPatches.map((p, idx) => (
                  <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '13px', fontWeight: 500 }}>{p.file}</span>
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px' }}>
                        <span style={{ color: '#146C3A' }}>+1</span> <span style={{ color: '#B42318' }}>-1</span>
                      </span>
                    </div>
                    <div style={{ border: '1px solid #E6E8EF', borderRadius: '10px', overflowX: 'auto', fontFamily: "'JetBrains Mono', monospace", fontSize: '12.5px', lineHeight: 1.6 }}>
                      <div style={{ display: 'flex', background: '#FDECEC', color: '#8A1C14', padding: '8px 0' }}>
                        <span style={{ width: '44px', flex: '0 0 44px', textAlign: 'right', paddingRight: '12px', color: '#B42318' }}>−</span>
                        <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', paddingRight: '14px' }}>{p.before}</span>
                      </div>
                      <div style={{ display: 'flex', background: '#E6F6EC', color: '#0F5E32', padding: '8px 0' }}>
                        <span style={{ width: '44px', flex: '0 0 44px', textAlign: 'right', paddingRight: '12px', color: '#146C3A' }}>+</span>
                        <span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', paddingRight: '14px' }}>{p.after}</span>
                      </div>
                    </div>
                  </div>
                ))}
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '12px 14px', border: '1px solid #E6E8EF', borderRadius: '10px', fontSize: '13.5px', color: '#5B6175' }}>
                  <span>
                    Patch will target <b style={{ fontWeight: 600, color: '#0F1222' }}>{repoInfo?.full_name || repoInfo?.name}</b> on <b style={{ fontWeight: 600, color: '#0F1222' }}>{repoInfo?.branch || 'main'}</b>
                  </span>
                </div>
              </div>
            )}

            {/* Stage 3: Sandbox Tests */}
            {(fxStage === 'test' || fxStage === 'testDone' || fxStage === 'creating') && (
              <div style={{ padding: '16px 20px 20px', minHeight: '220px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '16px' }}>
                  <div>
                    <div style={{ fontSize: '15px', fontWeight: 600 }}>Verification tests</div>
                    <div style={{ fontSize: '13px', color: '#5B6175' }}>Run against the patched files in an isolated sandbox.</div>
                  </div>
                  {fxTests.length > 0 && (
                    <span style={{ fontSize: '13px', fontWeight: 600, color: fxTests.every((t) => t.passed) ? '#146C3A' : '#B42318', background: fxTests.every((t) => t.passed) ? '#E3F6EA' : '#FDE8E8', padding: '4px 10px', borderRadius: '999px' }}>
                      {fxTests.filter((t) => t.passed).length} / {fxTests.length} passing
                    </span>
                  )}
                </div>
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, border: '1px solid #E6E8EF', borderRadius: '12px' }}>
                  {(fxTests.length > 0
                    ? fxTests
                    : [
                        { name: 'Manifest & config syntax validation', passed: false, result: 'Running…' },
                        { name: 'Package manifest dry-run resolution', passed: false, result: '' },
                        { name: 'Patch integrity & diff verification', passed: false, result: '' },
                        { name: 'Supply chain re-check', passed: false, result: '' },
                      ]
                  ).map((t) => (
                    <li key={t.name} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '8px 16px', padding: '13px 16px', borderTop: '1px solid #EEF0F5', marginTop: '-1px', fontSize: '14px', color: '#1E2236' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '10px', fontWeight: 500 }}>
                        <span>{t.passed ? '✓' : '•'}</span>
                        {t.name}
                      </span>
                      <span style={{ fontSize: '12.5px', fontWeight: 600, color: t.passed ? '#146C3A' : '#5B6175', textAlign: 'right', maxWidth: '340px', overflowWrap: 'anywhere' }}>{t.result}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Stage 4: PR Created */}
            {fxStage === 'pr' && fxActivePr && (
              <div style={{ padding: '16px 20px 20px', minHeight: '200px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', padding: '18px 20px', border: '1px solid #E6E8EF', borderRadius: '12px' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '15px', fontWeight: 600 }}>#{fxActivePr.num} {fxActivePr.title}</span>
                    <span style={{ fontSize: '12px', fontWeight: 600, padding: '3px 9px', borderRadius: '999px', background: '#EAEAFE', color: '#2022C4' }}>
                      {autoMerge ? 'Open, merging when checks pass' : fxActivePr.status}
                    </span>
                    {fxActivePr.url && (
                      <a href={fxActivePr.url} target="_blank" rel="noopener noreferrer" style={{ marginLeft: 'auto', fontSize: '12.5px', fontWeight: 600, color: ACCENT, textDecoration: 'none' }}>
                        Open on GitHub ↗
                      </a>
                    )}
                  </div>
                  <div style={{ fontSize: '13.5px', color: '#5B6175', lineHeight: 1.6 }}>
                    Branch <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#2A2F45' }}>{fxActivePr.branch}</span> into <span style={{ fontFamily: "'JetBrains Mono', monospace", color: '#2A2F45' }}>{fxActivePr.base_branch}</span> · {(fxActivePr.changes || []).length} patch(es) · all checks passed
                  </div>
                </div>
              </div>
            )}

            {/* Stage 5: Verifying & Resolved */}
            {fxStage === 'verify' && (
              <div style={{ padding: '16px 20px 20px', minHeight: '200px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
                <span style={{ fontSize: '13px', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase', color: '#6B7185' }}>
                  Live Verification Scan
                </span>
                <div style={{ height: '4px', borderRadius: '2px', background: '#ECEEF4', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: '75%', background: ACCENT }} />
                </div>
                <p style={{ margin: 0, fontSize: '14px', color: '#2A2F45' }}>
                  Fetching updated source from merged branch and re-running deterministic Supply Chain checks…
                </p>
              </div>
            )}

            {fxStage === 'resolved' && (
              <div style={{ padding: '16px 20px 20px', minHeight: '180px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '20px 22px', border: '1px solid #BFE6CD', background: '#F1FBF5', borderRadius: '12px' }}>
                  <span style={{ fontSize: '16px', fontWeight: 600, color: '#146C3A' }}>
                    {fxScope.length} {fxScope.length === 1 ? 'issue' : 'issues'} fixed and verified
                  </span>
                  <span style={{ fontSize: '14px', color: '#146C3A', lineHeight: 1.6 }}>
                    The live post-merge verification scan confirmed zero remaining occurrences. Statuses are updated.
                  </span>
                </div>
              </div>
            )}

            {/* Modal Bottom Bar: Auto-PR / Auto-Merge Toggles + CTA */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '10px 16px', padding: '12px 20px', borderTop: '1px solid #E6E8EF', background: '#FAFBFD' }}>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 18px' }}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoPR}
                  onClick={() => setAutoPR(!autoPR)}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '40px', padding: 0, border: 0, background: 'transparent', fontSize: '12.5px', fontWeight: 500, color: '#2A2F45', cursor: 'pointer' }}
                >
                  <span aria-hidden="true" style={{ display: 'flex', justifyContent: autoPR ? 'flex-end' : 'flex-start', width: '30px', height: '18px', padding: '2px', boxSizing: 'border-box', borderRadius: '999px', background: autoPR ? ACCENT : '#8A90A5' }}>
                    <span style={{ width: '14px', height: '14px', borderRadius: '50%', background: '#FFFFFF' }} />
                  </span>
                  Auto PR when tests pass
                </button>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoMerge}
                  onClick={() => setAutoMerge(!autoMerge)}
                  style={{ display: 'flex', alignItems: 'center', gap: '8px', height: '40px', padding: 0, border: 0, background: 'transparent', fontSize: '12.5px', fontWeight: 500, color: '#2A2F45', cursor: 'pointer' }}
                >
                  <span aria-hidden="true" style={{ display: 'flex', justifyContent: autoMerge ? 'flex-end' : 'flex-start', width: '30px', height: '18px', padding: '2px', boxSizing: 'border-box', borderRadius: '999px', background: autoMerge ? ACCENT : '#8A90A5' }}>
                    <span style={{ width: '14px', height: '14px', borderRadius: '50%', background: '#FFFFFF' }} />
                  </span>
                  Auto-merge when checks pass
                </button>
              </div>
              <div style={{ display: 'flex', gap: '8px', marginLeft: 'auto' }}>
                <button
                  type="button"
                  onClick={() => setFxStage('')}
                  style={{ height: '36px', padding: '0 14px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
                >
                  {fxStage === 'resolved' ? 'Close' : 'Cancel'}
                </button>
                {fxStage === 'analyzeDone' && (
                  <button type="button" disabled={fxBusy} onClick={() => handleGenerate()} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: fxBusy ? 0.6 : 1 }}>
                    {fxBusy ? 'Generating…' : 'Generate fix'}
                  </button>
                )}
                {fxStage === 'generate' && (
                  <button type="button" disabled={fxBusy} onClick={() => handleRunTests()} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: fxBusy ? 0.6 : 1 }}>
                    {fxBusy ? 'Running tests…' : 'Run tests'}
                  </button>
                )}
                {fxStage === 'testDone' && (
                  <button
                    type="button"
                    disabled={fxBusy || !fxTests.every((t) => t.passed)}
                    onClick={() => handleCreatePr()}
                    style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: fxBusy || !fxTests.every((t) => t.passed) ? 0.6 : 1 }}
                  >
                    Create pull request
                  </button>
                )}
                {fxStage === 'pr' && (
                  <button type="button" disabled={fxBusy} onClick={() => handleMergeAndVerify()} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer', opacity: fxBusy ? 0.6 : 1 }}>
                    {fxBusy ? 'Merging & verifying…' : 'Merge pull request'}
                  </button>
                )}
                {fxStage === 'resolved' && (
                  <button type="button" onClick={() => setFxStage('')} style={{ height: '36px', padding: '0 16px', border: 0, background: ACCENT, borderRadius: '8px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', cursor: 'pointer' }}>
                    Back to findings
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notification */}
      {toastMsg && (
        <div role="status" style={{ position: 'fixed', top: '24px', left: '50%', transform: 'translateX(-50%)', zIndex: 80, display: 'flex', alignItems: 'center', gap: '10px', padding: '10px 16px', background: '#FFFFFF', borderRadius: '10px', boxShadow: '0 8px 24px rgba(15,18,34,0.14)', fontSize: '13.5px', color: '#1E2236' }}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1F9D55" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="m8 12 3 3 5-6" />
          </svg>
          {toastMsg}
        </div>
      )}
    </div>
  );
};

