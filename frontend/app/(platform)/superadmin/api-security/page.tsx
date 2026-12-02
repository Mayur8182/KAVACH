'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, ExternalLink, Globe, RefreshCw, ShieldAlert, Zap } from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';

export default function SuperAdminApiSecurityPage() {
  const [summary, setSummary] = useState<any>(null);
  const [targets, setTargets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sumRes, targRes] = await Promise.all([
        api.superadmin.getApiSecuritySummary(),
        api.superadmin.listApiSecurityTargets(50),
      ]);
      setSummary(sumRes || {});
      setTargets(targRes?.targets || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load API Security posture.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <SuperAdminShell
      title="Global API Security Control"
      subtitle="Platform-wide monitored API specifications, discovered endpoints, and OWASP API Top 10 findings"
      actions={
        <div className="flex items-center gap-2">
          <Link
            href="/api-security"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <ExternalLink className="w-3.5 h-3.5" /> Open API Security Suite
          </Link>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
        )}

        {/* KPI Cards mapped strictly to backend `/superadmin/api-security/summary` */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Registered API Targets</span>
              <Globe className="w-4 h-4 text-slate-400" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : summary?.total_targets ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">OpenAPI / REST / GraphQL specs</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Discovered Endpoints</span>
              <Zap className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : summary?.total_endpoints ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Mapped API attack surfaces</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>API Findings Detected</span>
              <ShieldAlert className="w-4 h-4 text-rose-600" />
            </div>
            <div className="text-2xl font-bold text-rose-700 mt-1.5">
              {loading ? '—' : summary?.total_findings ?? 0}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Auth, BOLA, and schema flaws</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>BOLA / Rate Limit Split</span>
              <Activity className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading
                ? '—'
                : `${summary?.vulnerability_breakdown?.bola_idor ?? 0} / ${summary?.vulnerability_breakdown?.rate_limiting ?? 0}`}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">BOLA vs rate-limit &amp; other issues</div>
          </div>
        </div>

        {/* Monitored Targets Directory */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Monitored API Targets Directory</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real persisted `ApiTarget` specifications across customer environments.
            </p>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading monitored API targets...</div>
          ) : targets.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No API targets have been onboarded yet. Add an OpenAPI spec or target URL in the API Security workspace.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Target Name &amp; Base URL</th>
                    <th className="px-4 py-3">Environment</th>
                    <th className="px-4 py-3">Spec &amp; Auth</th>
                    <th className="px-4 py-3">Endpoints</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Last Analyzed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {targets.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50/50">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">{t.name}</div>
                        <div className="text-[11px] text-slate-500 font-mono truncate max-w-[320px]">{t.base_url}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold">
                          {t.environment || 'PRODUCTION'}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-slate-600 font-mono text-[11px]">
                        {t.spec_type || 'OPENAPI'} · {t.auth_type || 'NONE'}
                      </td>
                      <td className="px-4 py-3.5 font-mono font-semibold text-slate-900">{t.endpoints_count ?? 0}</td>
                      <td className="px-4 py-3.5">
                        <span className="px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 font-mono text-[10px] font-bold">
                          {t.status || 'ACTIVE'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-slate-500">
                        {t.last_analyzed_at ? new Date(t.last_analyzed_at).toLocaleString() : 'Never analyzed'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </SuperAdminShell>
  );
}
