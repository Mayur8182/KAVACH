'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck,
  Search,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Terminal,
} from 'lucide-react';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { api } from '@/lib/api/client';

export default function PlatformSecurityPage() {
  const [loading, setLoading] = useState(true);
  const [logType, setLogType] = useState<'all' | 'audit' | 'scan_execution' | 'email'>('all');
  const [logs, setLogs] = useState<any[]>([]);
  const [counts, setCounts] = useState<{ audit: number; scan_execution: number; email: number }>({
    audit: 0,
    scan_execution: 0,
    email: 0,
  });
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const fetchLogs = useCallback(() => {
    setLoading(true);
    setError(null);
    api.superadmin
      .getUnifiedLogs({ log_type: logType, limit: 150 })
      .then((res) => {
        setLogs(Array.isArray(res?.logs) ? res.logs : []);
        if (res?.counts) setCounts(res.counts);
      })
      .catch((err) => setError(err?.message || 'Failed to retrieve platform logs'))
      .finally(() => setLoading(false));
  }, [logType]);

  useEffect(() => {
    fetchLogs();
  }, [fetchLogs]);

  const filteredLogs = logs.filter((l) => {
    if (!search.trim()) return true;
    const term = search.toLowerCase();
    return (
      (l.event || '').toLowerCase().includes(term) ||
      (l.actor || '').toLowerCase().includes(term) ||
      (l.target || '').toLowerCase().includes(term) ||
      (l.message || '').toLowerCase().includes(term) ||
      (l.status || '').toLowerCase().includes(term)
    );
  });

  return (
    <SuperAdminShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-slate-200">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-blue-600 mb-1">
              <ShieldCheck className="w-4 h-4" />
              <span>Platform Trust, Audit Vault &amp; Runtime Logs</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">
              Security Audit Vault &amp; System Logs
            </h1>
            <p className="text-sm text-slate-500 mt-1">
              Unified searchable stream across security audit events, scanner execution logs, and transactional email delivery logs.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={fetchLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-slate-700 border border-slate-200 rounded-lg text-xs font-semibold hover:bg-slate-50 transition-colors shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh Logs</span>
            </button>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg text-xs font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Audit Vault: Active</span>
            </span>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-5 bg-slate-900 text-white rounded-2xl border border-slate-800 shadow-sm space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono text-blue-400 font-bold uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="w-4 h-4" /> System Architectural Directive
            </span>
            <span className="text-[10px] bg-blue-500/20 text-blue-300 border border-blue-400/30 px-2 py-0.5 rounded font-mono">
              RULE #13 &amp; #20
            </span>
          </div>
          <blockquote className="text-sm font-semibold text-slate-100 italic border-l-2 border-blue-500 pl-4 py-1">
            &ldquo;LLM proposes. Deterministic security systems decide. Runtime evidence proves.&rdquo;
          </blockquote>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { key: 'all', label: 'All Streams' },
                { key: 'audit', label: `Audit Events (${counts.audit})` },
                { key: 'scan_execution', label: `Scan Execution Logs (${counts.scan_execution})` },
                { key: 'email', label: `Email Logs (${counts.email})` },
              ].map((t) => (
                <button
                  key={t.key}
                  onClick={() => setLogType(t.key as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    logType === t.key
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search logs by event, actor, target, message..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {loading ? (
            <div className="p-12 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
              <RefreshCw className="w-5 h-5 animate-spin text-blue-600" />
              <span>Querying platform log streams…</span>
            </div>
          ) : filteredLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400 flex flex-col items-center gap-2">
              <Terminal className="w-5 h-5 text-slate-300" />
              <span>No log entries recorded for this filter yet.</span>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-sans font-semibold">
                  <tr>
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-4 py-3">Stream</th>
                    <th className="px-4 py-3">Event / Action</th>
                    <th className="px-4 py-3">Actor / Engine</th>
                    <th className="px-4 py-3">Target</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-[11px]">
                  {filteredLogs.map((l) => {
                    const ok = ['SUCCESS', 'APPROVED', 'SENT', 'DELIVERED', 'COMPLETED'].includes((l.status || '').toUpperCase());
                    const bad = ['FAILED', 'ERROR', 'BOUNCED', 'DENIED', 'BLOCKED'].includes((l.status || '').toUpperCase());
                    return (
                      <tr key={l.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 text-slate-500 whitespace-nowrap">
                          {l.timestamp ? new Date(l.timestamp).toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-3.5 uppercase text-[10px] font-bold text-blue-700">{l.stream}</td>
                        <td className="px-4 py-3.5 font-bold text-slate-900 font-sans">{l.event}</td>
                        <td className="px-4 py-3.5 text-slate-600">{l.actor || 'system'}</td>
                        <td className="px-4 py-3.5 text-slate-600 max-w-[200px] truncate">{l.target}</td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-sans font-semibold ${
                              ok
                                ? 'bg-emerald-50 text-emerald-700'
                                : bad
                                ? 'bg-rose-50 text-rose-700'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {l.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-slate-500 max-w-xs truncate" title={l.message}>
                          {l.message || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </SuperAdminShell>
  );
}
