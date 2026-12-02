'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Play,
  RefreshCw,
  Server,
  StopCircle,
  Wifi,
  XCircle,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { toast } from '@/lib/toast';

export default function InfrastructureStatusPage() {
  const [infra, setInfra] = useState<any>(null);
  const [tasksData, setTasksData] = useState<{ summary: any; tasks: any[] }>({ summary: {}, tasks: [] });
  const [taskFilter, setTaskFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [infraRes, tasksRes] = await Promise.all([
        api.superadmin.getInfrastructureStatus(),
        api.superadmin.listBackgroundTasks({ status: taskFilter, limit: 40 }).catch(() => ({ summary: {}, tasks: [] })),
      ]);
      setInfra(infraRes);
      setTasksData(tasksRes || { summary: {}, tasks: [] });
    } catch (err: any) {
      setError(err?.message || 'Failed to probe system runtime and database health.');
    } finally {
      setLoading(false);
    }
  }, [taskFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleTaskAction = async (taskId: string, action: 'cancel' | 'retry') => {
    setBusyTaskId(taskId);
    try {
      if (action === 'cancel') {
        await api.superadmin.cancelBackgroundTask(taskId);
        toast.success('Background task cancelled.');
      } else {
        await api.superadmin.retryBackgroundTask(taskId);
        toast.success('Background task re-queued cleanly.');
      }
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || `Failed to ${action} task.`);
    } finally {
      setBusyTaskId(null);
    }
  };

  const scanners: any[] = infra?.scanners || [];
  const operationalCount = scanners.filter(
    (s) => s.status === 'OPERATIONAL' || s.status === 'FALLBACK IN-PROCESS'
  ).length;
  const database = infra?.database || {};
  const workers = infra?.workers || {};
  const realtime = infra?.realtime || {};
  const tableCounts = database.table_counts || {};

  return (
    <SuperAdminShell
      title="System Infrastructure & Worker Queue"
      subtitle="Live database metrics, WebSocket hub state, scanner CLI host binaries, and background job queue"
      actions={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 shadow-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Re-probe Runtime</span>
        </button>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">{error}</div>
        )}

        {/* Top Runtime KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Scanner Engines Ready</span>
              <Cpu className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : `${operationalCount} / ${scanners.length}`}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Host CLI availability check</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Database Store ({database.engine || 'SQL'})</span>
              <Database className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : database.status || 'UNKNOWN'}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono">
              {database.latency_ms != null ? `${database.latency_ms}ms latency` : '—'}
              {database.size_mb != null ? ` · ${database.size_mb} MB` : ''}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Background Queue</span>
              <Activity className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : `${workers.running ?? 0} active / ${workers.queued ?? 0} queued`}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono">
              {workers.completed ?? 0} completed · {workers.failed ?? 0} failed
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>WebSocket Hub</span>
              <Wifi className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              {loading ? '—' : `${realtime.active_connections ?? 0} sockets`}
            </div>
            <div className="text-[11px] text-slate-500 mt-1 font-mono">
              {realtime.subscribed_projects ?? 0} subscribed projects
            </div>
          </div>
        </div>

        {/* Database Record Inventory */}
        {Object.keys(tableCounts).length > 0 && (
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <h2 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
              <Database className="w-4 h-4 text-slate-600" /> PostgreSQL / SQLite Authoritative Row Counts
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3 kv-tabular">
              {Object.entries(tableCounts).map(([tbl, cnt]) => (
                <div key={tbl} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-mono uppercase text-slate-500 truncate">{tbl}</div>
                  <div className="text-lg font-bold text-slate-900 mt-0.5">{String(cnt)}</div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Security Scanner Binaries Table */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Server className="w-4 h-4 text-slate-600" /> Security Engine CLI Probes
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Live detection of installed scanner binaries in host execution PATH.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Executing scanner binary probes...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Engine</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Version</th>
                    <th className="px-4 py-3">Executable Path</th>
                    <th className="px-5 py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {scanners.map((sc) => {
                    const ok = sc.status === 'OPERATIONAL' || sc.status === 'FALLBACK IN-PROCESS';
                    return (
                      <tr key={sc.name} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 font-mono font-bold text-slate-900">{sc.name}</td>
                        <td className="px-4 py-3.5 text-slate-600">{sc.role}</td>
                        <td className="px-4 py-3.5 font-mono text-slate-700 max-w-[240px] truncate">{sc.version}</td>
                        <td className="px-4 py-3.5 font-mono text-slate-500 max-w-[260px] truncate">{sc.binary_path}</td>
                        <td className="px-5 py-3.5 text-right">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                            }`}
                          >
                            {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                            {sc.status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Background Worker Task Queue */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Background Worker Task Queue</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Real async worker execution records (`QUEUED`, `RUNNING`, `COMPLETED`, `FAILED`, `CANCELLED`).
              </p>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              {['ALL', 'QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setTaskFilter(st)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors ${
                    taskFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {tasksData.tasks.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">No background worker tasks match filter `{taskFilter}`.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Task Type</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Progress</th>
                    <th className="px-4 py-3">Step / Error</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-5 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tasksData.tasks.map((t) => {
                    const busy = busyTaskId === t.id;
                    return (
                      <tr key={t.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 font-mono font-semibold text-slate-900">
                          {t.task_type}
                          {t.retry_count > 0 && (
                            <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                              retry #{t.retry_count}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                              t.status === 'COMPLETED'
                                ? 'bg-emerald-50 text-emerald-700'
                                : t.status === 'FAILED'
                                ? 'bg-rose-50 text-rose-700'
                                : t.status === 'CANCELLED'
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {t.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-700">{t.progress_percent ?? 0}%</td>
                        <td className="px-4 py-3.5 max-w-[300px] truncate text-slate-600">
                          {t.error_message ? (
                            <span className="text-rose-700 font-medium">{t.error_message}</span>
                          ) : (
                            t.current_step || '—'
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-500">
                          {t.created_at ? new Date(t.created_at).toLocaleString() : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-2">
                          {(t.status === 'QUEUED' || t.status === 'RUNNING') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTaskAction(t.id, 'cancel')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
                            >
                              <StopCircle className="w-3 h-3" /> Cancel
                            </button>
                          )}
                          {(t.status === 'FAILED' || t.status === 'CANCELLED') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTaskAction(t.id, 'retry')}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-semibold hover:bg-indigo-100"
                            >
                              <Play className="w-3 h-3" /> Re-queue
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
