'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  RefreshCw,
  AlertTriangle,
  Building2,
  Users,
  GitBranch,
  Sparkles,
} from 'lucide-react';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { api } from '@/lib/api/client';

export default function PlatformAnalyticsPage() {
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>(null);
  const [scanners, setScanners] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, infraRes] = await Promise.all([
        api.superadmin.getAnalyticsSummary(),
        api.superadmin.getInfrastructureStatus().catch(() => null),
      ]);
      setSummary(res?.summary || res || null);
      setScanners(Array.isArray(infraRes?.scanners) ? infraRes.scanners : []);
    } catch (err: any) {
      console.error('Failed to query usage analytics:', err);
      setError(err?.message || 'Failed to aggregate platform analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const engineCounts: Record<string, number> = summary?.scanner_executions_by_engine || {};

  return (
    <SuperAdminShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1">
              <Activity className="w-4 h-4 text-[#0F172A]" />
              <span>Platform Intelligence &amp; Usage</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Platform Analytics &amp; Consumption
            </h1>
            <p className="text-sm text-[#475569] mt-1">
              Authoritative usage telemetry, scanner throughput, and organizational activity metrics.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={fetchAnalytics}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#0F172A] border border-[#E2E8F0] rounded-lg text-xs font-semibold hover:bg-[#F8FAFC] transition-colors shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Sync Metrics</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-[#FEF2F2] border border-[#FEE2E2] rounded-xl text-xs text-[#991B1B] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475569]">Total Organizations</span>
              <Building2 className="w-4 h-4 text-[#94A3B8]" />
            </div>
            <p className="text-2xl font-bold font-mono text-[#0F172A] mt-2">
              {loading ? '—' : summary?.total_tenants ?? 0}
            </p>
            <p className="text-[11px] text-[#16A34A] font-medium mt-1">
              {summary?.active_tenants ?? 0} Active Tenants
            </p>
          </div>

          <div className="p-5 bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475569]">User Accounts</span>
              <Users className="w-4 h-4 text-[#94A3B8]" />
            </div>
            <p className="text-2xl font-bold font-mono text-[#0F172A] mt-2">
              {loading ? '—' : summary?.total_users ?? 0}
            </p>
            <p className="text-[11px] text-[#475569] font-mono mt-1">
              {summary?.active_users ?? 0} Active Users
            </p>
          </div>

          <div className="p-5 bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475569]">Total Scans Executed</span>
              <GitBranch className="w-4 h-4 text-[#94A3B8]" />
            </div>
            <p className="text-2xl font-bold font-mono text-[#0F172A] mt-2">
              {loading ? '—' : summary?.total_scans_executed ?? 0}
            </p>
            <p className="text-[11px] text-[#2563EB] font-medium mt-1">
              {summary?.completed_scans ?? 0} Completed · {summary?.failed_scans ?? 0} Failed
            </p>
          </div>

          <div className="p-5 bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#475569]">MCP Tool Calls &amp; CVEs</span>
              <Sparkles className="w-4 h-4 text-[#94A3B8]" />
            </div>
            <p className="text-2xl font-bold font-mono text-[#0F172A] mt-2">
              {loading ? '—' : (summary?.total_mcp_tool_invocations ?? 0).toLocaleString()}
            </p>
            <p className="text-[11px] text-[#475569] font-mono mt-1">
              {summary?.total_vulnerabilities_tracked ?? 0} Findings Tracked
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="p-6 bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
            <h3 className="text-sm font-bold text-[#0F172A] mb-1">Scanner Engine Executions &amp; Status</h3>
            <p className="text-xs text-[#475569] mb-4">
              Live host binary probes combined with persisted execution counts per scanner.
            </p>
            <div className="space-y-3">
              {scanners.length > 0 ? (
                scanners.map((sc: any) => (
                  <div key={sc.name} className="flex items-center justify-between text-xs py-1.5 border-b border-[#F3F4F6]">
                    <div>
                      <span className="font-mono font-bold text-[#0F172A]">{sc.name}</span>
                      <span className="text-[11px] text-[#64748B] ml-2">({engineCounts[sc.name] || 0} runs)</span>
                    </div>
                    <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${sc.status === 'OPERATIONAL' ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-[#FEF3C7] text-[#92400E]'}`}>
                      {sc.status}
                    </span>
                  </div>
                ))
              ) : (
                <div className="text-xs text-[#94A3B8]">
                  {Object.keys(engineCounts).length === 0
                    ? 'No scanner executions recorded yet.'
                    : Object.entries(engineCounts).map(([engine, count]) => (
                        <div key={engine} className="flex items-center justify-between text-xs py-1.5 border-b border-[#F3F4F6]">
                          <span className="font-mono font-bold text-[#0F172A]">{engine}</span>
                          <span className="font-mono text-[#475569]">{count} executions</span>
                        </div>
                      ))}
                </div>
              )}
            </div>
          </div>

          <div className="p-6 bg-white rounded-xl border border-[#E2E8F0] shadow-sm">
            <h3 className="text-sm font-bold text-[#0F172A] mb-1">Telemetry Integrity</h3>
            <p className="text-xs text-[#475569] mb-4">
              Deterministic verification rules enforced across platform queries.
            </p>
            <div className="space-y-2 text-xs text-[#475569]">
              <div className="p-2.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between">
                <span>Telemetry Source</span>
                <span className="font-mono font-bold text-[#0F172A]">{summary?.telemetry_source || 'Database'}</span>
              </div>
              <div className="p-2.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between">
                <span>Findings Tracked</span>
                <span className="font-mono font-bold text-[#0F172A]">{summary?.total_vulnerabilities_tracked ?? 0}</span>
              </div>
              <div className="p-2.5 rounded bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-between">
                <span>SuperAdmin RBAC</span>
                <span className="font-mono font-bold text-[#16A34A]">is_superuser=True</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
