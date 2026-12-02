'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  Building2,
  Cpu,
  DollarSign,
  Flag,
  KeyRound,
  Lock,
  RefreshCw,
  Server,
  Shield,
  ShieldAlert,
  Terminal,
  Ticket,
  Users,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { LiveIndicator } from '@/components/ui/LiveIndicator';
import { useRealtimeStream } from '@/lib/hooks/useRealtimeStream';

interface StreamSnapshot {
  timestamp: string;
  metrics: {
    total_orgs: number;
    active_orgs: number;
    total_users: number;
    total_scans: number;
    running_scans: number;
    queued_scans: number;
    failed_scans: number;
    open_findings: number;
    critical_findings: number;
    open_incidents: number;
    open_tickets: number;
    running_tasks: number;
    queued_tasks: number;
    active_agents: number;
    ws?: { active_connections?: number; subscribed_projects?: number };
  };
  recent_scans: Array<{
    id: string;
    target_type: string;
    target_path: string;
    status: string;
    finding_count: number;
    created_at?: string;
  }>;
  recent_audit: Array<{
    id: string;
    action: string;
    actor_id: string;
    resource_type: string;
    status: string;
    timestamp?: string;
  }>;
}

export default function SuperAdminOverviewPage() {
  const [stats, setStats] = useState<any>(null);
  const [activity, setActivity] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const stream = useRealtimeStream<StreamSnapshot>('/api/v1/superadmin/stream');

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, actRes, alertsRes] = await Promise.all([
        api.superadmin.getOverviewStats(),
        api.superadmin.getOverviewActivity(10),
        api.superadmin.getSecurityAlerts().catch(() => ({ alerts: [] })),
      ]);
      setStats(statsRes);
      setActivity(actRes?.activity || []);
      setAlerts(alertsRes?.alerts || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load platform control telemetry.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSnapshot();
  }, [loadSnapshot]);

  const liveMetrics = stream.data?.metrics;
  const liveScans = stream.data?.recent_scans || [];
  const liveAudit = stream.data?.recent_audit || activity;

  const totalOrgs = liveMetrics?.total_orgs ?? stats?.organizations?.total ?? 0;
  const activeOrgs = liveMetrics?.active_orgs ?? stats?.organizations?.active ?? 0;
  const totalUsers = liveMetrics?.total_users ?? stats?.users?.total ?? 0;
  const mrrValue = stats?.billing?.mrr_usd ?? 0;
  const totalScans = liveMetrics?.total_scans ?? stats?.scans?.total ?? 0;
  const runningScans = liveMetrics?.running_scans ?? stats?.scans?.running ?? 0;
  const queuedScans = liveMetrics?.queued_scans ?? 0;
  const openFindings = liveMetrics?.open_findings ?? 0;
  const criticalFindings = liveMetrics?.critical_findings ?? stats?.findings?.critical_open ?? 0;
  const openIncidents = liveMetrics?.open_incidents ?? stats?.security_incidents ?? 0;
  const openTickets = liveMetrics?.open_tickets ?? 0;
  const activeAgents = liveMetrics?.active_agents ?? stats?.ai_agents?.active_sessions ?? 0;
  const queuedTasks = (liveMetrics?.running_tasks ?? 0) + (liveMetrics?.queued_tasks ?? 0);

  const scanners: any[] = stats?.scanners || [];
  const scannersOnline = scanners.filter((s) => s.status === 'OPERATIONAL' || s.status === 'FALLBACK IN-PROCESS').length;

  return (
    <SuperAdminShell>
      <div className="space-y-6 animate-fadeIn">
        {/* Header Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Founder Command Center</h1>
              <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-[11px] font-mono font-semibold">
                AUTHORITATIVE REAL-TIME
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Live database telemetry, active background scan workers, incident triage, and cross-tenant governance.
            </p>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <LiveIndicator status={stream.status} lastUpdated={stream.lastUpdated} onRefresh={stream.reconnect} />
            <button
              type="button"
              onClick={loadSnapshot}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
            <button onClick={loadSnapshot} className="px-3 py-1 rounded-md bg-white border border-rose-200 font-semibold">
              Retry
            </button>
          </div>
        )}

        {/* Active Security Alerts Strip */}
        {alerts.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {alerts.map((al) => (
              <Link
                key={al.id}
                href="/superadmin/security-ops"
                className="p-3.5 rounded-xl border border-amber-200 bg-amber-50/70 hover:bg-amber-50 transition-colors flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-xs font-bold text-slate-900">{al.title}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5">{al.description}</div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-mono font-bold shrink-0">
                  {al.severity}
                </span>
              </Link>
            ))}
          </div>
        )}

        {/* Primary Real-Time KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-3.5 kv-tabular">
          <Link href="/superadmin/tenants" className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>Organizations</span>
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">{loading ? '—' : totalOrgs}</div>
            <div className="text-[11px] text-emerald-700 mt-0.5 font-medium">{activeOrgs} active workspaces</div>
          </Link>

          <Link href="/superadmin/access" className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>Identities</span>
              <Users className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">{loading ? '—' : totalUsers}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{stats?.users?.superusers ?? 0} superadmins</div>
          </Link>

          <Link href="/superadmin/billing" className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>Platform MRR</span>
              <DollarSign className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : `$${Number(mrrValue).toLocaleString()}`}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">Active paid subscriptions</div>
          </Link>

          <Link href="/superadmin/scans" className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>Scans &amp; Queue</span>
              <Activity className="w-3.5 h-3.5 text-blue-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">{loading ? '—' : totalScans}</div>
            <div className="text-[11px] text-blue-700 mt-0.5 font-medium">
              {runningScans} running · {queuedScans} queued
            </div>
          </Link>

          <Link href="/superadmin/vulnerabilities" className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>Critical CVEs</span>
              <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
            </div>
            <div className="text-2xl font-bold text-rose-700 mt-1.5">{loading ? '—' : criticalFindings}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">{openFindings} total open findings</div>
          </Link>

          <Link href="/superadmin/security-ops" className="bg-white border border-slate-200 rounded-xl p-4 hover:border-slate-300 transition-colors shadow-xs">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
              <span>Incidents &amp; Agents</span>
              <Bot className="w-3.5 h-3.5 text-indigo-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">{loading ? '—' : openIncidents}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {activeAgents} agents · {openTickets} tickets
            </div>
          </Link>
        </div>

        {/* Middle Row: Quick Governance Controls + Scanner Engine Probes */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Control Matrix */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 shadow-xs flex flex-col justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Shield className="w-4 h-4 text-indigo-600" />
                <span>Executive Control Matrix</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Direct governance entrypoints across tenants, workers, policies, and emergency diagnostics.
              </p>

              <div className="grid grid-cols-2 gap-2.5 mt-4">
                {[
                  { label: 'Organizations', desc: 'Tenants & quotas', href: '/superadmin/tenants', icon: Building2 },
                  { label: 'Users & Access', desc: 'Roles & lockouts', href: '/superadmin/access', icon: KeyRound },
                  { label: 'Workers & Infra', desc: `${queuedTasks} queued jobs`, href: '/superadmin/infrastructure', icon: Server },
                  { label: 'Security Ops', desc: `${openIncidents} open incidents`, href: '/superadmin/security-ops', icon: ShieldAlert },
                  { label: 'Feature Flags', desc: 'Global module gates', href: '/superadmin/flags', icon: Flag },
                  { label: 'Break-Glass', desc: 'Emergency access vault', href: '/superadmin/internal-access', icon: Lock },
                ].map((c) => {
                  const Icon = c.icon;
                  return (
                    <Link
                      key={c.href}
                      href={c.href}
                      className="p-3 rounded-lg border border-slate-200 hover:border-slate-900 hover:bg-slate-50/70 transition-all group"
                    >
                      <div className="flex items-center justify-between">
                        <Icon className="w-4 h-4 text-slate-500 group-hover:text-indigo-600" />
                        <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-slate-900" />
                      </div>
                      <div className="text-xs font-semibold text-slate-900 mt-2">{c.label}</div>
                      <div className="text-[11px] text-slate-500 truncate">{c.desc}</div>
                    </Link>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
              <span>Live WebSockets: {liveMetrics?.ws?.active_connections ?? 0}</span>
              <Link href="/superadmin/support" className="text-indigo-600 font-semibold hover:underline inline-flex items-center gap-1">
                <Ticket className="w-3 h-3" /> {openTickets} open support tickets
              </Link>
            </div>
          </div>

          {/* Scanner Health Matrix */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-slate-600" />
                  <span>Deterministic Scanner &amp; Policy Runtimes</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Probed directly on execution host ({scannersOnline} / {scanners.length || 5} ready)
                </p>
              </div>
              <Link href="/superadmin/infrastructure" className="text-xs font-semibold text-indigo-600 hover:underline">
                Worker Console →
              </Link>
            </div>

            {scanners.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">Probing scanner host binaries...</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {scanners.map((sc) => {
                  const ok = sc.status === 'OPERATIONAL' || sc.status === 'FALLBACK IN-PROCESS';
                  return (
                    <div
                      key={sc.name}
                      className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/50 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 font-mono">{sc.name}</div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">{sc.version || 'Not installed'}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${
                          ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'
                        }`}
                      >
                        {sc.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Row: Live Recent Scans + Real-Time Audit Stream */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Live Scans Feed */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-600" />
                <span>Live Security Scans Feed</span>
              </h2>
              <Link href="/superadmin/scans" className="text-xs font-semibold text-indigo-600 hover:underline">
                View Queue →
              </Link>
            </div>
            {liveScans.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No recent scan executions recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {liveScans.map((s) => (
                  <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/60">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate font-mono">{s.target_path || s.target_type}</div>
                      <div className="text-[11px] text-slate-500">
                        {s.target_type} · {s.finding_count} findings
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${
                        s.status === 'COMPLETED'
                          ? 'bg-emerald-50 text-emerald-700'
                          : s.status === 'FAILED'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {s.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Live Audit Events */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-600" />
                <span>Live Cryptographic Audit Stream</span>
              </h2>
              <Link href="/superadmin/security" className="text-xs font-semibold text-indigo-600 hover:underline">
                Audit Vault →
              </Link>
            </div>
            {liveAudit.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No recent audit events logged yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {liveAudit.map((ev: any) => (
                  <div key={ev.id} className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/60">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 font-mono truncate">{ev.action}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {ev.actor_id || 'system'} · {ev.resource_type}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-slate-100 text-slate-700">
                        {ev.status}
                      </span>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : '—'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
