'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  EyeOff,
  FileCode2,
  Filter,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { toast } from '@/lib/toast';

export default function SuperAdminVulnerabilitiesPage() {
  const [vulns, setVulns] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [severity, setSeverity] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.superadmin.getVulnerabilitiesAggregate({
        severity,
        status: statusFilter,
        search: search.trim() || undefined,
        limit: 100,
      });
      setVulns(res?.vulnerabilities || []);
      setSummary(res?.summary || null);
    } catch (err: any) {
      setError(err?.message || 'Failed to load global vulnerabilities inventory.');
    } finally {
      setLoading(false);
    }
  }, [severity, statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleTriage = async (findingId: string, nextStatus: string) => {
    setBusyId(findingId);
    try {
      await api.superadmin.updateVulnerabilityStatus(findingId, { status: nextStatus });
      toast.success(`Vulnerability marked ${nextStatus}.`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update finding state.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SuperAdminShell
      title="Global Vulnerability Inventory"
      subtitle="Aggregated static analysis, secrets, IaC, and container findings persisted across all workspaces"
      actions={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-medium text-slate-500">Total Persisted Findings</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{summary?.total_all ?? vulns.length}</div>
          </div>
          <div className="bg-white border border-rose-200 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-medium text-rose-700">Critical</div>
            <div className="text-2xl font-bold text-rose-700 mt-1">{summary?.critical ?? 0}</div>
          </div>
          <div className="bg-white border border-amber-200 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-medium text-amber-700">High</div>
            <div className="text-2xl font-bold text-amber-700 mt-1">{summary?.high ?? 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-medium text-slate-500">Open / Active</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{summary?.open ?? 0}</div>
          </div>
          <div className="bg-white border border-emerald-200 rounded-xl p-4 shadow-xs">
            <div className="text-[11px] font-medium text-emerald-700">Resolved / Suppressed</div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">
              {(summary?.resolved ?? 0) + (summary?.suppressed ?? 0)}
            </div>
          </div>
        </div>

        {/* Filter Bar + Table */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rule ID, title, or file path..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 min-h-[36px]"
              />
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <Filter className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="text-xs font-semibold border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 text-slate-700 min-h-[36px]"
              >
                <option value="ALL">All Severities</option>
                <option value="CRITICAL">Critical</option>
                <option value="HIGH">High</option>
                <option value="MEDIUM">Medium</option>
                <option value="LOW">Low</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs font-semibold border border-slate-200 rounded-lg px-2.5 py-1.5 bg-slate-50 text-slate-700 min-h-[36px]"
              >
                <option value="ALL">All Status</option>
                <option value="OPEN">Open</option>
                <option value="TRIAGED">Triaged</option>
                <option value="RESOLVED">Resolved</option>
                <option value="SUPPRESSED">Suppressed</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Aggregating findings from security scanners...</div>
          ) : vulns.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No vulnerability findings match current filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Severity</th>
                    <th className="px-4 py-3">Finding &amp; Rule ID</th>
                    <th className="px-4 py-3">File Location</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Detected</th>
                    <th className="px-5 py-3 text-right">Governance Triage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {vulns.map((v) => {
                    const busy = busyId === v.id;
                    const sev = (v.severity || 'HIGH').toUpperCase();
                    return (
                      <tr key={v.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${sev === 'CRITICAL'
                              ? 'bg-rose-50 text-rose-700 border border-rose-200'
                              : sev === 'HIGH'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                : sev === 'MEDIUM'
                                  ? 'bg-yellow-50 text-yellow-800'
                                  : 'bg-blue-50 text-blue-700'
                              }`}
                          >
                            {sev}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 max-w-[300px]">
                          <div className="font-semibold text-slate-900 truncate">{v.title}</div>
                          <div className="text-[11px] font-mono text-slate-500 truncate">{v.rule_id}</div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[11px] text-slate-600 max-w-[260px] truncate">
                          <span className="inline-flex items-center gap-1">
                            <FileCode2 className="w-3 h-3 text-slate-400 shrink-0" />
                            {v.file_path || '—'}
                            {v.line_number ? `:${v.line_number}` : ''}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${v.status === 'RESOLVED'
                              ? 'bg-emerald-50 text-emerald-700'
                              : v.status === 'SUPPRESSED' || v.status === 'FALSE_POSITIVE'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-indigo-50 text-indigo-700'
                              }`}
                          >
                            {v.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                          {v.created_at ? new Date(v.created_at).toLocaleDateString() : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                          {v.status !== 'TRIAGED' && v.status !== 'RESOLVED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriage(v.id, 'TRIAGED')}
                              className="px-2 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-semibold hover:bg-indigo-100"
                            >
                              Triage
                            </button>
                          )}
                          {v.status !== 'RESOLVED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriage(v.id, 'RESOLVED')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Resolve
                            </button>
                          )}
                          {v.status !== 'SUPPRESSED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriage(v.id, 'SUPPRESSED')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 bg-white text-slate-600 text-[11px] font-semibold hover:bg-slate-50"
                            >
                              <EyeOff className="w-3 h-3" /> Suppress
                            </button>
                          )}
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
