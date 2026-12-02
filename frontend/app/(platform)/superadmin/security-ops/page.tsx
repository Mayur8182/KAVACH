'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { toast } from '@/lib/toast';

export default function SuperAdminSecurityOpsPage() {
  const [incidents, setIncidents] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create Incident Modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<'HIGH' | 'CRITICAL' | 'MEDIUM' | 'LOW'>('HIGH');
  const [environment, setEnvironment] = useState('PRODUCTION');
  const [incidentType, setIncidentType] = useState('CONTRACT_VIOLATION');
  const [creating, setCreating] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [incRes, alertsRes] = await Promise.all([
        api.superadmin.getSecurityIncidents({
          status_filter: statusFilter !== 'ALL' ? statusFilter : undefined,
          limit: 50,
        }),
        api.superadmin.getSecurityAlerts(),
      ]);
      setIncidents(incRes?.incidents || []);
      setAlerts(alertsRes?.alerts || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load security incidents & alerts.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setCreating(true);
    try {
      await api.superadmin.createSecurityIncident({
        title: title.trim(),
        description: description.trim() || undefined,
        severity,
        environment,
        incident_type: incidentType,
      });
      toast.success('Security incident opened and logged to audit trail.');
      setTitle('');
      setDescription('');
      setCreateOpen(false);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to open security incident.');
    } finally {
      setCreating(false);
    }
  };

  const handleTriage = async (incidentId: string, nextStatus: string) => {
    setBusyId(incidentId);
    try {
      await api.superadmin.updateSecurityIncident(incidentId, {
        status: nextStatus,
        containment_status: nextStatus === 'CONTAINED' ? 'COMPLETED' : undefined,
      });
      toast.success(`Incident updated to ${nextStatus}.`);
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update incident state.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <SuperAdminShell
      title="Security Operations & Incident Center"
      subtitle="Platform-wide incident response, deterministic security alerts, and containment workflow"
      actions={
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setCreateOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <Plus className="w-3.5 h-3.5" /> Open Incident
          </button>
        </div>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">{error}</div>
        )}

        {/* Deterministic Platform Alerts */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" /> Active Platform Telemetry Alerts ({alerts.length})
            </h2>
          </div>

          {alerts.length === 0 ? (
            <div className="p-4 rounded-lg bg-emerald-50/60 border border-emerald-200 text-emerald-800 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>All deterministic platform checks report zero active cross-tenant alerts.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {alerts.map((al) => (
                <div
                  key={al.id}
                  className={`p-3.5 rounded-xl border flex items-start justify-between gap-3 ${
                    al.severity === 'CRITICAL'
                      ? 'bg-rose-50/70 border-rose-200'
                      : 'bg-amber-50/70 border-amber-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert
                      className={`w-4 h-4 mt-0.5 shrink-0 ${
                        al.severity === 'CRITICAL' ? 'text-rose-600' : 'text-amber-600'
                      }`}
                    />
                    <div>
                      <div className="text-xs font-bold text-slate-900">{al.title}</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">{al.description}</div>
                    </div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold shrink-0 ${
                      al.severity === 'CRITICAL'
                        ? 'bg-rose-100 text-rose-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {al.severity}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Persisted Incidents Ledger */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900">Security Incidents Ledger</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Real `security_incidents` lifecycle tracking across all customer workspaces.
              </p>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {['ALL', 'DETECTED', 'TRIAGE', 'INVESTIGATING', 'CONTAINED', 'CLOSED'].map((st) => (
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
            <div className="p-10 text-center text-xs text-slate-400">Querying incidents table...</div>
          ) : incidents.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto" />
              <div className="text-sm font-semibold text-slate-900">No security incidents found</div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                There are zero recorded incidents matching filter `{statusFilter}`. Click &quot;Open Incident&quot; to log an incident manually if needed.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Key</th>
                    <th className="px-4 py-3">Title &amp; Summary</th>
                    <th className="px-4 py-3">Severity</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Environment</th>
                    <th className="px-4 py-3">Detected</th>
                    <th className="px-5 py-3 text-right">Triage Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {incidents.map((inc) => {
                    const busy = busyId === inc.id;
                    const closed = inc.status === 'CLOSED' || inc.status === 'FALSE_POSITIVE';
                    return (
                      <tr key={inc.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 font-mono font-bold text-slate-900">{inc.incident_key}</td>
                        <td className="px-4 py-3.5 max-w-[320px]">
                          <div className="font-semibold text-slate-900 truncate">{inc.title}</div>
                          {inc.description && (
                            <div className="text-[11px] text-slate-500 truncate mt-0.5">{inc.description}</div>
                          )}
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">{inc.type}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              inc.severity === 'CRITICAL'
                                ? 'bg-rose-50 text-rose-700'
                                : inc.severity === 'HIGH'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-blue-50 text-blue-700'
                            }`}
                          >
                            {inc.severity}
                          </span>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-100 text-slate-800">
                            {inc.status}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-600">{inc.environment || 'PRODUCTION'}</td>
                        <td className="px-4 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                          {inc.detected_at ? new Date(inc.detected_at).toLocaleString() : '—'}
                        </td>
                        <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                          {!closed && inc.status !== 'INVESTIGATING' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriage(inc.id, 'INVESTIGATING')}
                              className="px-2.5 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 text-[11px] font-semibold hover:bg-indigo-100"
                            >
                              Investigate
                            </button>
                          )}
                          {!closed && inc.status !== 'CONTAINED' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriage(inc.id, 'CONTAINED')}
                              className="px-2.5 py-1 rounded border border-amber-200 bg-amber-50 text-amber-800 text-[11px] font-semibold hover:bg-amber-100"
                            >
                              Contain
                            </button>
                          )}
                          {!closed && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleTriage(inc.id, 'CLOSED')}
                              className="px-2.5 py-1 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-semibold hover:bg-emerald-100"
                            >
                              Close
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

      {/* Open Incident Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Open Platform Security Incident</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateIncident} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Incident Title *</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Suspicious MCP privilege escalation attempt"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Severity</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                  >
                    <option value="CRITICAL">CRITICAL</option>
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Environment</label>
                  <select
                    value={environment}
                    onChange={(e) => setEnvironment(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                  >
                    <option value="PRODUCTION">PRODUCTION</option>
                    <option value="STAGING">STAGING</option>
                    <option value="DEVELOPMENT">DEVELOPMENT</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Classification</label>
                <input
                  type="text"
                  value={incidentType}
                  onChange={(e) => setIncidentType(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Evidence, affected resource, and immediate containment notes..."
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg bg-white hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || title.trim().length < 4}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  {creating ? 'Opening...' : 'Create Incident'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </SuperAdminShell>
  );
}
