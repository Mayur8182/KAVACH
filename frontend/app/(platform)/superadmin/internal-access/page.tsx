'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '@/lib/api/client';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { toast } from '@/lib/toast';

export default function InternalAccessBreakGlassPage() {
  const [requests, setRequests] = useState<any[]>([]);
  const [organizations, setOrganizations] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tenantName, setTenantName] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [reqRes, orgRes] = await Promise.all([
        api.superadmin.getInternalAccessRequests(),
        api.superadmin.listTenants({ page: 1, page_size: 100 }).catch(() => ({ items: [] })),
      ]);
      setRequests(reqRes?.requests || []);
      const orgList = orgRes?.items || orgRes?.organizations || [];
      setOrganizations(orgList);
      setTenantName((prev) => prev || orgList[0]?.name || '');
    } catch (err: any) {
      setError(err?.message || 'Failed to load break-glass audit requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tenantName.trim() || !reason.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.superadmin.requestBreakGlassAccess({
        tenant_name: tenantName.trim(),
        reason: reason.trim(),
      });
      toast.success(`Break-glass access granted for ${tenantName} under immutable audit log.`);
      setReason('');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Break-glass request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (eventId: string) => {
    setRevokingId(eventId);
    try {
      await api.superadmin.revokeBreakGlassAccess(eventId);
      toast.success('Break-glass session revoked immediately.');
      await loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to revoke break-glass session.');
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <SuperAdminShell
      title="Break-Glass Internal Access Console"
      subtitle="Cryptographically audited emergency workspace diagnostic authorization & revocation"
      actions={
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh Log
        </button>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">{error}</div>
        )}

        {/* Request Emergency Break-Glass Authorization */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 shadow-xs">
          <div className="flex items-start gap-3 mb-4">
            <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
              <ShieldAlert className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Authorize Temporary Diagnostic Access</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every break-glass authorization creates an immutable `AuditEvent` record (60-minute emergency window) and can be revoked anytime.
              </p>
            </div>
          </div>

          <form onSubmit={handleRequestAccess} className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-end">
            <div className="md:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Target Organization</label>
              {organizations.length > 0 ? (
                <select
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                >
                  {organizations.map((org) => (
                    <option key={org.id} value={org.name}>
                      {org.name} ({org.domain || org.slug})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  required
                  value={tenantName}
                  onChange={(e) => setTenantName(e.target.value)}
                  placeholder="Enter target organization name"
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              )}
            </div>

            <div className="md:col-span-6">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Mandatory Audit Justification *
              </label>
              <input
                type="text"
                required
                minLength={5}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Customer ticket #1042 — diagnose failing GitHub webhook integration"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
              />
            </div>

            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={submitting || !tenantName.trim() || reason.trim().length < 5}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-50"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{submitting ? 'Logging...' : 'Authorize'}</span>
              </button>
            </div>
          </form>
        </div>

        {/* Break-Glass Audit History Table */}
        <div className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Break-Glass Access Audit Log</h2>
            <p className="text-xs text-slate-500 mt-0.5">Immutable authorization &amp; revocation history from `audit_events`.</p>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading break-glass audit records...</div>
          ) : requests.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-400">
              No break-glass emergency authorizations have been requested.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-4 py-3">Operator</th>
                    <th className="px-4 py-3">Target Organization</th>
                    <th className="px-4 py-3">Justification</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-5 py-3 text-right">Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {requests.map((req) => {
                    const isRevoked = req.status === 'REVOKED';
                    return (
                      <tr key={req.id} className="hover:bg-slate-50/50">
                        <td className="px-5 py-3.5 font-mono text-slate-500 whitespace-nowrap">
                          {req.timestamp ? new Date(req.timestamp).toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-slate-800">{req.requester}</td>
                        <td className="px-4 py-3.5 font-semibold text-slate-900">{req.tenant_name}</td>
                        <td className="px-4 py-3.5 text-slate-600 max-w-[300px] truncate">{req.reason}</td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                              isRevoked
                                ? 'bg-slate-100 text-slate-600'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {isRevoked ? <XCircle className="w-3 h-3" /> : <CheckCircle2 className="w-3 h-3" />}
                            {req.status}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          {!isRevoked && (
                            <button
                              type="button"
                              disabled={revokingId === req.id}
                              onClick={() => handleRevoke(req.id)}
                              className="px-2.5 py-1 rounded border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold hover:bg-rose-100"
                            >
                              {revokingId === req.id ? 'Revoking...' : 'Revoke'}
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
