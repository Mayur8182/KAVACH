'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  Cloud,
  Code2,
  CreditCard,
  Database,
  ExternalLink,
  FolderGit2,
  GitBranch,
  KeyRound,
  LayoutDashboard,
  Lock,
  Play,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { useScope } from '@/context/ScopeContext';
import { useRealtimeStream } from '@/lib/hooks/useRealtimeStream';
import { LiveIndicator } from '@/components/ui/LiveIndicator';
import { KavachActivityWaveform, KavachScanIndicator } from '@/components/ui/KavachMotion';
import type {
  AttentionListResponse,
  HomeActivityResponse,
  HomeCoverageResponse,
  HomeOverviewResponse,
  HomeProductHealthResponse,
  SecurityStateResponse,
} from '@/types/api/home';

interface BillingOverview {
  account_id?: string;
  plan_tier: string;
  status: string;
  total_credits: number;
  consumed_credits: number;
  remaining_credits: number;
  usage_percent: number;
  total_scans_count?: number;
  open_findings_count?: number;
  critical_findings_count?: number;
  days_until_reset?: number;
}

interface HomeStreamPayload {
  timestamp?: string;
  overview?: HomeOverviewResponse;
  attention?: AttentionListResponse;
  recent_scans?: Array<{
    id: string;
    project_id: string;
    target_type: string;
    target_path: string;
    status: string;
    finding_count: number;
    created_at?: string;
  }>;
  active_tasks?: Array<{
    id: string;
    task_type: string;
    status: string;
    progress_percent: number;
    current_step?: string;
  }>;
  billing?: Partial<BillingOverview> | null;
}

const PRODUCT_META: Record<string, { href: string; icon: React.ComponentType<{ className?: string }> }> = {
  code: { href: '/code', icon: Code2 },
  cloud: { href: '/cloud', icon: Cloud },
  protect: { href: '/protect', icon: Shield },
  agent: { href: '/agent', icon: Bot },
  data: { href: '/data', icon: Database },
  attack: { href: '/attack', icon: Zap },
  soc: { href: '/soc', icon: Terminal },
  secrets: { href: '/code/secrets', icon: KeyRound },
};

export default function HomePage() {
  const { organizationId, projectId, environmentId } = useScope();
  const scopeHeaders = useMemo(
    () => ({
      organizationId: organizationId || undefined,
      projectId: projectId || undefined,
      environmentId: environmentId || undefined,
    }),
    [organizationId, projectId, environmentId]
  );

  const [user, setUser] = useState<any>(null);
  const [overview, setOverview] = useState<HomeOverviewResponse | null>(null);
  const [secState, setSecState] = useState<SecurityStateResponse | null>(null);
  const [attention, setAttention] = useState<AttentionListResponse | null>(null);
  const [health, setHealth] = useState<HomeProductHealthResponse | null>(null);
  const [coverage, setCoverage] = useState<HomeCoverageResponse | null>(null);
  const [activity, setActivity] = useState<HomeActivityResponse | null>(null);
  const [billing, setBilling] = useState<BillingOverview | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [scans, setScans] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const streamUrl = projectId
    ? `/api/v1/home/stream?project_id=${encodeURIComponent(projectId)}`
    : '/api/v1/home/stream';

  const streamHeaders = useMemo(() => {
    const h: Record<string, string> = {};
    if (organizationId) h['X-Organization-ID'] = organizationId;
    if (projectId) h['X-Project-ID'] = projectId;
    if (environmentId) h['X-Environment-ID'] = environmentId;
    return h;
  }, [organizationId, projectId, environmentId]);

  const stream = useRealtimeStream<HomeStreamPayload>(streamUrl, { headers: streamHeaders });

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uRes, ovRes, stRes, attRes, hlRes, covRes, actRes, billRes, txRes, scansRes] = await Promise.all([
        api.auth.me().catch(() => null),
        api.home.overview(scopeHeaders).catch(() => null),
        api.home.securityState(scopeHeaders).catch(() => null),
        api.home.attention({ ...scopeHeaders, limit: 6 }).catch(() => null),
        api.home.productHealth(scopeHeaders).catch(() => null),
        api.home.coverage(scopeHeaders).catch(() => null),
        api.home.activity({ ...scopeHeaders, limit: 8 }).catch(() => null),
        api.get<BillingOverview>('/api/v1/billing/overview').catch(() => null),
        api.get<any>('/api/v1/billing/transactions?limit=8').catch(() => null),
        api.get<any>('/api/v1/scans?limit=6').catch(() => null),
      ]);

      setUser(uRes);
      if (ovRes) setOverview(ovRes);
      if (stRes) setSecState(stRes);
      if (attRes) setAttention(attRes);
      if (hlRes) setHealth(hlRes);
      if (covRes) setCoverage(covRes);
      if (actRes) setActivity(actRes);
      if (billRes) setBilling(billRes);

      const txList = Array.isArray(txRes) ? txRes : txRes?.transactions || txRes?.items || [];
      setTransactions(txList);

      const scanList = Array.isArray(scansRes) ? scansRes : scansRes?.scans || scansRes?.items || [];
      setScans(scanList);
    } catch (err: any) {
      setError(err?.message || 'Unable to load workspace command telemetry.');
    } finally {
      setLoading(false);
    }
  }, [scopeHeaders]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Merge real-time SSE updates on top of initial state
  const liveOverview = stream.data?.overview || overview;
  const liveAttention = stream.data?.attention || attention;
  const liveRecentScans = stream.data?.recent_scans?.length ? stream.data.recent_scans : scans;
  const liveTasks = stream.data?.active_tasks || [];
  const liveBilling = stream.data?.billing
    ? { ...(billing || {}), ...stream.data.billing }
    : billing;

  const firstName = useMemo(() => {
    if (user?.name && user.name.trim()) return user.name.trim().split(' ')[0];
    if (user?.email) return user.email.split('@')[0];
    return 'Operator';
  }, [user]);

  const criticalOpen = liveOverview?.attention?.critical ?? 0;
  const highOpen = liveOverview?.attention?.high ?? 0;
  const openIncidents = (liveOverview?.incidents?.open ?? 0) + (liveOverview?.incidents?.investigating ?? 0);
  const codeCovered = coverage?.code?.covered ?? liveOverview?.coverage?.code?.covered ?? 0;
  const codeTotal = coverage?.code?.total ?? liveOverview?.coverage?.code?.total ?? 0;

  const postureState = secState?.state || 'UNKNOWN';
  const postureBadge =
    postureState === 'CRITICAL'
      ? { bg: 'bg-rose-50 border-rose-200 text-rose-700', label: 'CRITICAL ATTENTION' }
      : postureState === 'ATTENTION'
      ? { bg: 'bg-amber-50 border-amber-200 text-amber-800', label: 'NEEDS ATTENTION' }
      : postureState === 'HEALTHY'
      ? { bg: 'bg-emerald-50 border-emerald-200 text-emerald-700', label: 'POSTURE HEALTHY' }
      : { bg: 'bg-slate-100 border-slate-200 text-slate-700', label: 'UNSCANNED / UNKNOWN' };

  return (
    <div className="min-h-full bg-[#F8FAFC] p-5 md:p-7">
      <div className="max-w-7xl mx-auto space-y-6 animate-fadeIn">
        {/* Top Command Header */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 md:p-6 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-xl md:text-2xl font-bold text-slate-900 tracking-tight">
                Security Command Center · {firstName}
              </h1>
              <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-mono font-bold ${postureBadge.bg}`}>
                {postureBadge.label}
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Real-time repository, runtime, AI agent, cloud posture, and billing telemetry streamed directly from your workspace database.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <LiveIndicator status={stream.status} lastUpdated={stream.lastUpdated} onRefresh={stream.reconnect} />
            <button
              type="button"
              onClick={loadWorkspaceData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
            <Link
              href="/overview"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <LayoutDashboard className="w-3.5 h-3.5 text-indigo-600" />
              <span>Global Posture</span>
            </Link>
            <Link
              href="/code"
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 shadow-xs"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Run Security Scan</span>
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button onClick={loadWorkspaceData} className="px-3 py-1 rounded bg-white border border-rose-200 font-semibold">
              Retry
            </button>
          </div>
        )}

        {/* Active Background Jobs Live Banner (only when queued/running) */}
        {liveTasks.length > 0 && (
          <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-4 space-y-2.5 kv-motion-stage">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-indigo-950 flex items-center gap-2.5">
                <KavachActivityWaveform active bars={5} tone="blue" height={14} />
                <span>Active Real-Time Execution Pipeline ({liveTasks.length} running / queued)</span>
              </div>
              <Link href="/runs" className="text-xs font-semibold text-indigo-700 hover:underline">
                View Runs →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {liveTasks.slice(0, 4).map((t, idx) => (
                <div
                  key={t.id}
                  className="bg-white border border-indigo-100 rounded-lg p-3 space-y-1.5 kv-motion-card"
                  style={{ animationDelay: `${idx * 45}ms` }}
                >
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="font-mono font-semibold text-slate-900 truncate">{t.task_type}</span>
                    <KavachScanIndicator status={t.status} stage={`${t.status} · ${t.progress_percent ?? 0}%`} compact />
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 kv-scan-sweep transition-all duration-300"
                      style={{ width: `${Math.max(4, Math.min(100, t.progress_percent || 0))}%` }}
                    />
                  </div>
                  {t.current_step && <div className="text-[11px] text-slate-500 truncate">{t.current_step}</div>}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Primary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 kv-tabular">
          <Link href="/findings" className="bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Critical &amp; High Attention</span>
              <ShieldAlert className="w-4 h-4 text-rose-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading && !liveOverview ? '—' : criticalOpen + highOpen}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {criticalOpen} critical · {highOpen} high awaiting remediation
            </div>
          </Link>

          <Link href="/soc" className="bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Active Incidents</span>
              <AlertTriangle className="w-4 h-4 text-amber-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading && !liveOverview ? '—' : openIncidents}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {liveOverview?.incidents?.contained ?? 0} contained · {liveOverview?.incidents?.closed ?? 0} closed
            </div>
          </Link>

          <Link href="/repositories" className="bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Protected Repositories</span>
              <FolderGit2 className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading && !liveOverview ? '—' : `${codeCovered} / ${codeTotal}`}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {codeTotal > 0 ? `${Math.round((codeCovered / codeTotal) * 100)}% scan coverage` : 'Connect a repo to start'}
            </div>
          </Link>

          <Link href="/settings/billing" className="bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Scan Credits ({liveBilling?.plan_tier || 'Account'})</span>
              <CreditCard className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {liveBilling
                ? `${liveBilling.remaining_credits ?? 0} / ${liveBilling.total_credits ?? 0}`
                : loading
                ? '—'
                : 'Unavailable'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              {liveBilling
                ? `${liveBilling.consumed_credits ?? 0} consumed · ${liveBilling.status || 'Active'}`
                : 'Unable to fetch billing ledger'}
            </div>
          </Link>
        </div>

        {/* Middle Grid: Priority Findings Queue & Cross-Product Health */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Priority Attention Items */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-rose-600" /> Priority Remediation Queue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">Live high/critical security findings sorted by impact.</p>
              </div>
              <Link href="/findings" className="text-xs font-semibold text-indigo-600 hover:underline">
                All Findings →
              </Link>
            </div>

            {loading && !liveAttention ? (
              <div className="p-10 text-center text-xs text-slate-400">Loading findings telemetry...</div>
            ) : (liveAttention?.items || []).length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto" />
                <div className="text-sm font-semibold text-slate-900">Zero open critical/high attention items</div>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Connect repositories in Repositories or trigger a scan to inspect AST, secrets, dependency, and IaC posture.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {(liveAttention?.items || []).map((item) => (
                  <Link
                    key={item.id}
                    href="/findings"
                    className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-bold uppercase ${
                            item.severity === 'critical'
                              ? 'bg-rose-50 text-rose-700'
                              : item.severity === 'high'
                              ? 'bg-amber-50 text-amber-800'
                              : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {item.severity}
                        </span>
                        <span className="text-xs font-semibold text-slate-900 truncate">{item.title}</span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                        {item.product} · {item.resource}
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Product Health Matrix */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Security Module Health</h2>
                <p className="text-xs text-slate-500 mt-0.5">Live telemetry connectivity across Kavach domains.</p>
              </div>
              <Link href="/integrations" className="text-xs font-semibold text-indigo-600 hover:underline">
                Integrations →
              </Link>
            </div>

            {loading && !health ? (
              <div className="py-8 text-center text-xs text-slate-400">Checking module health...</div>
            ) : (health?.items || []).length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">No module health records returned.</div>
            ) : (
              <div className="space-y-2.5">
                {(health?.items || []).map((mod) => {
                  const meta = PRODUCT_META[mod.product.toLowerCase()] || { href: '/overview', icon: Shield };
                  const Icon = meta.icon;
                  const healthy = mod.status === 'HEALTHY';
                  const degraded = mod.status === 'DEGRADED' || mod.status === 'FAILED';
                  return (
                    <Link
                      key={mod.product}
                      href={meta.href}
                      className="p-3 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50/70 transition-all flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-slate-100 text-slate-700 shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">{mod.name}</div>
                          <div className="text-[11px] text-slate-500 truncate">{mod.message}</div>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                          healthy
                            ? 'bg-emerald-50 text-emerald-700'
                            : degraded
                            ? 'bg-rose-50 text-rose-700'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {mod.status}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Grid: Recent Security Scans & Real Credit / Activity Ledger */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Recent Real Scans */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-blue-600" /> Recent Security Scans
              </h2>
              <Link href="/runs" className="text-xs font-semibold text-indigo-600 hover:underline">
                Full History →
              </Link>
            </div>
            {liveRecentScans.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No security scans executed yet.{' '}
                <Link href="/code" className="text-indigo-600 font-semibold hover:underline">
                  Trigger your first scan
                </Link>
                .
              </div>
            ) : (
              <div className="divide-y divide-slate-100 kv-tabular">
                {liveRecentScans.slice(0, 6).map((sc: any) => (
                  <Link
                    key={sc.id}
                    href={`/runs/${sc.id}`}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/60"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold text-slate-900 truncate">
                        {sc.target_path || sc.target_type}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {sc.target_type} · {sc.finding_count ?? 0} findings
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                        sc.status === 'COMPLETED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : sc.status === 'FAILED'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {sc.status}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Credit Transactions & Audit Activity */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-600" /> Credit Ledger &amp; Audit Events
              </h2>
              <Link href="/audit-logs" className="text-xs font-semibold text-indigo-600 hover:underline">
                Audit Log →
              </Link>
            </div>
            {transactions.length === 0 && (activity?.items || []).length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">
                No credit transactions or recent audit activity recorded yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 kv-tabular">
                {transactions.slice(0, 4).map((tx: any) => (
                  <div key={`tx-${tx.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {tx.target_repo || tx.description || tx.activity_type}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{tx.activity_type}</div>
                    </div>
                    <span
                      className={`font-mono text-xs font-bold shrink-0 ${
                        tx.amount >= 0 ? 'text-emerald-700' : 'text-slate-700'
                      }`}
                    >
                      {tx.amount >= 0 ? `+${tx.amount}` : tx.amount} credits
                    </span>
                  </div>
                ))}
                {(activity?.items || []).slice(0, 4).map((ev) => (
                  <div key={`act-${ev.id}`} className="px-5 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold text-slate-900 truncate">{ev.action}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {ev.actor} · {ev.resource_type}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 shrink-0">
                      {ev.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
