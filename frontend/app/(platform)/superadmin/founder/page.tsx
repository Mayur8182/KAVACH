'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Building2,
  CheckCircle2,
  DollarSign,
  Flag,
  KeyRound,
  Layers,
  Lock,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  UserCheck,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';

export default function FounderProfilePage() {
  const [user, setUser] = useState<any>(null);
  const [stats, setStats] = useState<any>(null);
  const [audits, setAudits] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.auth.me().catch(() => null),
      api.superadmin.getOverviewStats().catch(() => null),
      api.superadmin.getSecurityAuditEvents(6).catch(() => ({ events: [] })),
    ]).then(([u, st, au]) => {
      setUser(u);
      setStats(st);
      setAudits(au?.events || []);
      setLoading(false);
    });
  }, []);

  return (
    <SuperAdminShell
      title="Founder SuperAdmin Authority"
      subtitle="Authenticated root operator identity, active security posture, and governance shortcuts"
    >
      <div className="space-y-6 animate-fadeIn">
        {/* Identity Card */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          {loading ? (
            <div className="py-8 text-xs text-slate-400">Verifying cryptographic operator profile...</div>
          ) : (
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-slate-900 text-white text-xl font-bold flex items-center justify-center shadow-xs shrink-0">
                  {(user?.name || user?.email || 'F').charAt(0).toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="text-lg font-bold text-slate-900">{user?.name || 'Platform Founder'}</h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-semibold">
                      <CheckCircle2 className="w-3 h-3" /> Founder SuperAdmin
                    </span>
                  </div>
                  <p className="text-xs font-mono text-slate-500 mt-1">{user?.email || '—'}</p>
                  <p className="text-[11px] text-slate-400 font-mono mt-0.5">
                    Identity ID: {user?.id || '—'} · Scope: Full Cross-Tenant Control Plane
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href="/superadmin/access"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <KeyRound className="w-3.5 h-3.5" /> Manage Admins
                </Link>
                <Link
                  href="/superadmin/internal-access"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                >
                  <Lock className="w-3.5 h-3.5" /> Break-Glass Log
                </Link>
                <Link
                  href="/home"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                >
                  <Layers className="w-3.5 h-3.5" /> Enter User Workspace
                </Link>
              </div>
            </div>
          )}
        </div>

        {/* Live Platform Pulse */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
              <span>Organizations Governed</span>
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats?.organizations?.total ?? '—'}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
              <span>Total Registered Users</span>
              <UserCheck className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats?.users?.total ?? '—'}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
              <span>Scans Orchestrated</span>
              <Activity className="w-3.5 h-3.5 text-blue-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats?.scans?.total ?? '—'}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-[11px] font-medium text-slate-500 flex items-center justify-between">
              <span>Open Critical Findings</span>
              <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
            </div>
            <div className="text-2xl font-bold text-rose-700 mt-1">{stats?.findings?.critical_open ?? '—'}</div>
          </div>
        </div>

        {/* Controls Grid + Audit History */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" /> Active Cryptographic Safeguards
            </h3>
            <p className="text-xs text-slate-500">
              All SuperAdmin privileges are enforced server-side (`require_superadmin_user`) and emitted to PostgreSQL audit storage.
            </p>
            <div className="space-y-2.5 pt-2">
              {[
                { label: 'JWT + Session Revocation Binding', state: 'ENFORCED' },
                { label: 'OPA Deterministic Policy Gate', state: 'AUTHORITATIVE' },
                { label: 'Cross-Tenant Audit Recording', state: 'IMMUTABLE' },
                { label: 'MFA / Superuser Lockout Guard', state: user?.mfa_enabled ? 'MFA ENABLED' : 'LOCAL GUARD' },
              ].map((s) => (
                <div key={s.label} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                  <span className="font-medium text-slate-800">{s.label}</span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                    {s.state}
                  </span>
                </div>
              ))}
            </div>
            <div className="pt-2 grid grid-cols-2 gap-2">
              <Link href="/superadmin/billing" className="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2">
                <DollarSign className="w-3.5 h-3.5 text-emerald-600" /> Billing Control
              </Link>
              <Link href="/superadmin/flags" className="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2">
                <Flag className="w-3.5 h-3.5 text-indigo-600" /> Feature Flags
              </Link>
              <Link href="/superadmin/infrastructure" className="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2">
                <Server className="w-3.5 h-3.5 text-blue-600" /> Worker Queue
              </Link>
              <Link href="/superadmin/security" className="p-2.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-2">
                <Shield className="w-3.5 h-3.5 text-slate-700" /> Full Audit Vault
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Terminal className="w-4 h-4 text-slate-600" /> Recent SuperAdmin Actions
              </h3>
              <Link href="/superadmin/security" className="text-xs font-semibold text-indigo-600 hover:underline">
                View All →
              </Link>
            </div>
            {audits.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-400">No privileged audit entries recorded yet.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {audits.map((ev) => (
                  <div key={ev.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-slate-900 truncate">{ev.action}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {ev.actor_id} · {ev.resource_type} {ev.resource_id ? `(${String(ev.resource_id).slice(0, 8)}...)` : ''}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold">
                        {ev.status}
                      </span>
                      <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                        {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : '—'}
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
