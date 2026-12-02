'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Play,
  RefreshCw,
  Search,
  StopCircle,
  Terminal,
  X,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/lib/toast';

export default function SuperAdminScansPage() {
  const [scans, setScans] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Confirm Dialog for Cancel
  const [cancelTarget, setCancelTarget] = useState<string | null>(null);

  // Logs Modal
  const [selectedLogs, setSelectedLogs] = useState<any>(null);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const loadScans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.superadmin.getScansQueue({
        status_filter: statusFilter !== 'ALL' ? statusFilter : undefined,
        search: search.trim() || undefined,
        limit: 75,
      });
      setScans(res?.scans || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to query global security scans queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadScans();
  }, [loadScans]);

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setBusyId(cancelTarget);
    try {
      await api.superadmin.cancelScan(cancelTarget);
      toast.success('Security scan cancelled.');
      setCancelTarget(null);
      await loadScans();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to cancel scan.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRetryScan = async (scanId: string) => {
    setBusyId(scanId);
    try {
      const res = await api.superadmin.retryScan(scanId);
      toast.success(`Scan queued for retry (${String(res?.scan_id || '').slice(0, 8)}).`);
      await loadScans();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to retry scan.');
    } finally {
      setBusyId(null);
    }
  };

  const handleInspectLogs = async (scanId: string) => {
    setLoadingLogs(true);
    setSelectedLogs({ scan: { id: scanId, status: 'LOADING' }, scanner_executions: [], execution_events: [] });
    try {
      const logs = await api.superadmin.getScanLogs(scanId);
      setSelectedLogs(logs);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to fetch scan logs.');
      setSelectedLogs(null);
    } finally {
      setLoadingLogs(false);
    }
  };

  return (
    <SuperAdminShell
      title="Global Security Scans Queue"
      subtitle="Monitor cross-tenant scan telemetry, inspect scanner stdout/stderr events, abort or re-queue scans"
      actions={
        <button
          type="button"
          onClick={loadScans}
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

        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by project or target path..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 min-h-[36px]"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {['ALL', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors ${
                    statusFilter === st ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Querying global scan telemetry...</div>
          ) : scans.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No security scans match active filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Scan ID</th>
                    <th className="px-4 py-3">Project &amp; Target</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Findings</th>
                    <th className="px-4 py-3">Duration</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-5 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 kv-tabular">
                  {scans.map((s) => {
                    const st = (s.status || '').toUpperCase();
                    const isRunning = st === 'RUNNING' || st === 'QUEUED';
                    const isFailed = st === 'FAILED' || st === 'ERROR' || st === 'CANCELLED';
                    const busy = busyId === s.id;
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 font-mono text-slate-900">{s.id.slice(0, 10)}...</td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">{s.project_name || s.project_id.slice(0, 8)}</div>
                          <div className="text-[11px] font-mono text-slate-500 truncate max-w-[260px]">
                            {s.target_type} · {s.target_path || '—'}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              isRunning
                                ? 'bg-blue-50 text-blue-700'
                                : st === 'FAILED' || st === 'ERROR'
                                ? 'bg-rose-50 text-rose-700'
                                : st === 'CANCELLED'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {s.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono font-bold text-slate-900">{s.findings_count ?? 0}</td>
                        <td className="px-4 py-3.5 font-mono text-slate-600">
                          {typeof s.duration_seconds === 'number' ? `${s.duration_seconds}s` : '—'}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                          {s.created_at ? new Date(s.created_at).toLocaleString() : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleInspectLogs(s.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 bg-white text-slate-700 text-[11px] font-semibold hover:bg-slate-50"
                          >
                            <Terminal className="w-3 h-3" /> Logs
                          </button>
                          {isRunning && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setCancelTarget(s.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
                            >
                              <StopCircle className="w-3 h-3" /> Abort
                            </button>
                          )}
                          {isFailed && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleRetryScan(s.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-semibold hover:bg-indigo-100"
                            >
                              <Play className="w-3 h-3" /> Retry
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

      {/* Cancel Confirm Dialog */}
      <ConfirmDialog
        isOpen={Boolean(cancelTarget)}
        title="Abort Running Security Scan"
        description={`Cancel scan ${cancelTarget?.slice(0, 12)}? Execution workers will mark this scan CANCELLED immediately.`}
        severity="critical"
        confirmLabel="Abort Scan"
        onConfirm={handleConfirmCancel}
        onCancel={() => setCancelTarget(null)}
      />

      {/* Scan Logs Modal */}
      {selectedLogs && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Scan Execution Telemetry · {selectedLogs.scan?.project_name || selectedLogs.scan?.id}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {selectedLogs.scan?.id} · Status: {selectedLogs.scan?.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLogs(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              {loadingLogs ? (
                <div className="py-8 text-center text-xs text-slate-500">Loading scanner execution records...</div>
              ) : (
                <>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                      Scanner Executions ({(selectedLogs.scanner_executions || []).length})
                    </h4>
                    <div className="space-y-2">
                      {(selectedLogs.scanner_executions || []).map((ex: any) => (
                        <div key={ex.id} className="p-3 rounded-lg border border-slate-200 bg-slate-50 text-xs">
                          <div className="flex items-center justify-between font-mono font-bold">
                            <span className="text-slate-900">{ex.scanner_name}</span>
                            <span className={ex.status === 'COMPLETED' ? 'text-emerald-700' : 'text-rose-700'}>
                              {ex.status} · {ex.findings_count ?? 0} findings
                            </span>
                          </div>
                          {ex.error_message && (
                            <pre className="mt-2 p-2 rounded bg-rose-50 text-rose-800 text-[11px] overflow-x-auto">
                              {ex.error_message}
                            </pre>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
                      Chronological Execution Events ({(selectedLogs.execution_events || []).length})
                    </h4>
                    <div className="space-y-1.5">
                      {(selectedLogs.execution_events || []).map((ev: any) => (
                        <div key={ev.id} className="p-2.5 rounded border border-slate-100 text-xs font-mono text-slate-700 flex items-center justify-between">
                          <span>{ev.event_type || ev.message}</span>
                          <span className="text-[10px] text-slate-400">
                            {ev.created_at ? new Date(ev.created_at).toLocaleTimeString() : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </SuperAdminShell>
  );
}
