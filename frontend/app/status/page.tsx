'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Activity, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

interface GatewayStatus {
  status: string;
  gateway_name: string;
  mcp_protocol_version: string;
  server_version: string;
  registered_tools_count: number;
  active_sessions_count: number;
  policy_engine: string;
  transports: string[];
}

interface ScannerToolHealth {
  scanner_name: string;
  scanner_type: string;
  tool_name: string;
  status: string;
  is_available: boolean;
}

export default function StatusPage() {
  const [statusData, setStatusData] = useState<GatewayStatus | null>(null);
  const [scannerHealth, setScannerHealth] = useState<ScannerToolHealth[]>([]);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    setStatusError(null);
    const t0 = performance.now();
    try {
      const [mcpRes, toolsRes] = await Promise.all([
        fetch('/api/v1/mcp/status', { cache: 'no-store' }),
        fetch('/api/v1/scans/tools/health', { cache: 'no-store' }),
      ]);

      if (!mcpRes.ok) {
        throw new Error(`MCP Gateway returned HTTP ${mcpRes.status}`);
      }
      const mcpJson = (await mcpRes.json()) as GatewayStatus;
      setStatusData(mcpJson);

      if (toolsRes.ok) {
        const toolsJson = (await toolsRes.json()) as ScannerToolHealth[];
        setScannerHealth(Array.isArray(toolsJson) ? toolsJson : []);
      }

      setLatencyMs(Math.round(performance.now() - t0));
      setLastChecked(new Date());
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to reach status endpoints.';
      setStatusError(msg);
      setStatusData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const interval = setInterval(() => void fetchStatus(), 30000);
    return () => clearInterval(interval);
  }, [fetchStatus]);

  const gatewayOnline = statusData?.status === 'ONLINE';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: '#FFFFFF', color: '#0F172A', fontFamily: 'var(--font-sans, -apple-system, sans-serif)' }}>
      <SecuLayerHeader />

      <main style={{ flex: 1, maxWidth: '1080px', width: '100%', margin: '0 auto', padding: '48px 24px 80px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px', marginBottom: '32px' }}>
          <div>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', backgroundColor: '#F4F4F5', borderRadius: '16px', color: '#09090B', fontSize: '12px', fontWeight: 600, marginBottom: '10px' }}>
              <Activity size={13} color={gatewayOnline ? '#047857' : '#B45309'} aria-hidden="true" />
              <span>Live Infrastructure Telemetry</span>
            </div>
            <h1 style={{ fontSize: '36px', fontWeight: 800, margin: '0 0 6px', letterSpacing: '-0.02em', color: '#0F172A' }}>
              Kavach System Status
            </h1>
            <p style={{ margin: 0, fontSize: '14px', color: '#64748B' }}>
              Real-time operational health of Kavach MCP gateway endpoints, security scanners, and policy engines.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchStatus()}
            disabled={loading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '8px 16px',
              borderRadius: '8px',
              backgroundColor: '#FAFAFA',
              border: '1px solid #E4E4E7',
              fontSize: '13px',
              fontWeight: 600,
              color: '#09090B',
              cursor: loading ? 'not-allowed' : 'pointer',
            }}
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>Refresh Telemetry</span>
          </button>
        </div>

        <div
          style={{
            padding: '20px 24px',
            backgroundColor: statusError ? '#FEF2F2' : gatewayOnline ? '#ECFDF5' : '#FFFBEB',
            border: `1px solid ${statusError ? '#FECACA' : gatewayOnline ? '#A7F3D0' : '#FDE68A'}`,
            borderRadius: '12px',
            marginBottom: '36px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span
              style={{
                display: 'inline-block',
                width: '12px',
                height: '12px',
                borderRadius: '50%',
                backgroundColor: statusError ? '#DC2626' : gatewayOnline ? '#059669' : '#D97706',
              }}
            />
            <div>
              <div style={{ fontSize: '16px', fontWeight: 700, color: '#0F172A' }}>
                {loading && !statusData
                  ? 'Checking control plane telemetry...'
                  : statusError
                  ? 'Backend Telemetry Unreachable'
                  : gatewayOnline
                  ? 'MCP Control Plane Operational'
                  : 'Control Plane Degraded'}
              </div>
              <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '2px' }}>
                {statusError
                  ? statusError
                  : `Gateway: ${statusData?.gateway_name || 'Kavach MCP Gateway'}${
                      latencyMs !== null ? ` · Latency: ${latencyMs}ms` : ''
                    }`}
              </div>
            </div>
          </div>
          {lastChecked && (
            <div style={{ fontSize: '12px', color: '#475569', fontFamily: 'monospace' }}>
              Last checked: {lastChecked.toLocaleTimeString()}
            </div>
          )}
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '36px' }}>
          <div style={{ padding: '20px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FFFFFF' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#71717A', textTransform: 'uppercase', marginBottom: '6px' }}>
              Registered MCP Tools
            </div>
            <div style={{ fontSize: '28px', fontWeight: 800, color: '#09090B' }}>
              {statusData ? statusData.registered_tools_count : '—'}
            </div>
            <div style={{ fontSize: '12px', color: '#52525B', marginTop: '4px' }}>Live tool registry count</div>
          </div>

          <div style={{ padding: '20px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FFFFFF' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#71717A', textTransform: 'uppercase', marginBottom: '6px' }}>
              Active Agent Sessions
            </div>
            <div style={{ fontSize: '28px', fontWeight: 800, color: '#09090B' }}>
              {statusData ? statusData.active_sessions_count : '—'}
            </div>
            <div style={{ fontSize: '12px', color: '#52525B', marginTop: '4px' }}>PostgreSQL backed sessions</div>
          </div>

          <div style={{ padding: '20px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FFFFFF' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#71717A', textTransform: 'uppercase', marginBottom: '6px' }}>
              MCP Protocol Version
            </div>
            <div style={{ fontSize: '24px', fontWeight: 800, color: '#09090B', fontFamily: 'monospace' }}>
              {statusData?.mcp_protocol_version || '—'}
            </div>
            <div style={{ fontSize: '12px', color: '#52525B', marginTop: '4px' }}>Reported by gateway</div>
          </div>

          <div style={{ padding: '20px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FFFFFF' }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: '#71717A', textTransform: 'uppercase', marginBottom: '6px' }}>
              Policy Engine
            </div>
            <div style={{ fontSize: '16px', fontWeight: 700, color: '#09090B' }}>
              {statusData?.policy_engine || 'OPA Rego Gate'}
            </div>
            <div style={{ fontSize: '12px', color: '#52525B', marginTop: '4px' }}>Deterministic evaluation</div>
          </div>
        </div>

        <section style={{ marginBottom: '40px' }}>
          <h2 style={{ fontSize: '20px', fontWeight: 700, margin: '0 0 16px', color: '#0F172A' }}>
            Scanner &amp; Engine Availability
          </h2>
          <div className="kavach-table-responsive" style={{ border: '1px solid #E4E4E7', borderRadius: '10px' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px', textAlign: 'left', minWidth: '520px' }}>
              <thead>
                <tr style={{ backgroundColor: '#F4F4F5', color: '#09090B', borderBottom: '1px solid #E4E4E7' }}>
                  <th style={{ padding: '12px 18px' }}>Engine</th>
                  <th style={{ padding: '12px 18px' }}>Category</th>
                  <th style={{ padding: '12px 18px' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {scannerHealth.length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ padding: '16px 18px', color: '#64748B' }}>
                      {loading ? 'Querying live scanner telemetry...' : 'No scanner telemetry reported yet.'}
                    </td>
                  </tr>
                ) : (
                  scannerHealth.map((s) => (
                    <tr key={s.scanner_name} style={{ borderBottom: '1px solid #F1F5F9' }}>
                      <td style={{ padding: '12px 18px', fontWeight: 600, color: '#09090B' }}>
                        {s.scanner_name} ({s.tool_name})
                      </td>
                      <td style={{ padding: '12px 18px', color: '#64748B' }}>{s.scanner_type}</td>
                      <td style={{ padding: '12px 18px' }}>
                        <span
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            padding: '2px 8px',
                            borderRadius: '12px',
                            fontSize: '11.5px',
                            fontWeight: 700,
                            backgroundColor: s.is_available ? '#ECFDF5' : '#FEF2F2',
                            color: s.is_available ? '#047857' : '#B91C1C',
                          }}
                        >
                          {s.is_available ? (
                            <CheckCircle2 size={12} color="#047857" aria-hidden="true" />
                          ) : (
                            <AlertTriangle size={12} color="#B91C1C" aria-hidden="true" />
                          )}
                          <span>{s.status}</span>
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div style={{ paddingTop: '20px', borderTop: '1px solid #E4E4E7', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', fontSize: '13px' }}>
          <Link href="/trust" style={{ color: '#09090B', fontWeight: 600, textDecoration: 'none' }}>
            Visit Trust Center &rarr;
          </Link>
          <Link href="/platform" style={{ color: '#09090B', fontWeight: 600, textDecoration: 'none' }}>
            Platform Architecture &rarr;
          </Link>
        </div>
      </main>

      <EnterpriseFooter />
    </div>
  );
}
