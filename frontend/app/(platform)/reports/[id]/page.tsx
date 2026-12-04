'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Eye, X } from 'lucide-react';
import { ReportPaperViewer } from '@/components/reports/ReportPaperViewer';
import { KavachLogo } from '@/components/common/KavachLogo';
import { toast } from '@/lib/toast';
import { workspaceReportsApi, type GeneratedReportRow } from '@/lib/api/workspace';
import { getTemplateSpec } from '@/lib/reports/templateRegistry';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

export default function GeneratedReportPreviewPage() {
  const params = useParams();
  const id = params?.id as string;
  const [report, setReport] = useState<GeneratedReportRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [paperModalOpen, setPaperModalOpen] = useState(false);
  const [downloadingFmt, setDownloadingFmt] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    workspaceReportsApi
      .get(id)
      .then(setReport)
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    if (!paperModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPaperModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [paperModalOpen]);

  if (loading) return <div className="kv-page">Loading report…</div>;
  if (!report) return <div className="kv-page">Report not found.</div>;

  const spec = getTemplateSpec(report.report_id);
  const payload: any = report.payload || {};
  const pm = payload.preview_model || {};
  const meta = payload.metadata || {};
  const findings: any[] = Array.isArray(payload.findings_register) ? payload.findings_register : [];
  const recommendations: Array<{ priority?: string; action: string }> =
    Array.isArray(pm.recommendations) && pm.recommendations.length > 0
      ? pm.recommendations
      : payload.remediation_actions || [];
  const affectedResources: Array<{ resource: string; count: number; highest_severity: string }> =
    Array.isArray(pm.affected_resources) ? pm.affected_resources : [];
  const stats: Array<{ label: string; value: string; color: string }> =
    Array.isArray(pm.stats) && pm.stats.length > 0
      ? pm.stats.slice(0, 4)
      : [
          { label: 'Total findings', value: String(findings.length), color: '#2563EB' },
          { label: 'Critical', value: String(report.critical_count || 0), color: '#B91C1C' },
          { label: 'High', value: String(report.high_count || 0), color: '#C2410C' },
          { label: 'Medium', value: String(report.medium_count || 0), color: '#B45309' },
        ];
  const breakdownRows: Array<{ label: string; count: number; color: string }> =
    Array.isArray(pm.breakdown_rows) && pm.breakdown_rows.length > 0
      ? pm.breakdown_rows
      : [
          { label: 'Critical', count: report.critical_count || 0, color: '#B91C1C' },
          { label: 'High', count: report.high_count || 0, color: '#C2410C' },
          { label: 'Medium', count: report.medium_count || 0, color: '#B45309' },
          { label: 'Low', count: report.low_count || 0, color: '#6B7280' },
        ];
  const totalBr = breakdownRows.reduce((acc, r) => acc + Number(r.count || 0), 0);
  const maxBr = Math.max(1, ...breakdownRows.map((r) => Number(r.count || 0)));

  const handleDownload = async (fmt: string, activeSections?: string[]) => {
    setDownloadingFmt(fmt);
    try {
      await workspaceReportsApi.downloadGenerated(report.id, fmt, activeSections || report.sections);
      toast.success(`Downloaded ${fmt} report`);
    } catch (e: any) {
      toast.error(e?.message || 'Download failed');
    } finally {
      setDownloadingFmt(null);
    }
  };

  return (
    <div className="kv-page" style={{ gap: 18 }}>
      <KvBackButton
        href="/reports"
        label="Back to reports"
        trail={[{ label: 'Reports', href: '/reports' }, { label: report.title }]}
      />

      <div className="kv-hd">
        <div>
          <div style={{ marginBottom: 8 }}>
            <KavachLogo size={20} textSize={14} />
          </div>
          <h1>{report.title}</h1>
          <p className="kv-sub">
            <span className="kv-pill ok" style={{ marginRight: 8 }}>
              {report.status}
            </span>
            {meta.scope_summary || report.scope || 'Organization'} · {meta.timeframe || report.timeframe || '30d'} ·{' '}
            {spec.subtitle}
          </p>
        </div>
        <div className="kv-btns" style={{ flexWrap: 'wrap' }}>
          <button
            type="button"
            className="kv-out"
            onClick={() => setPaperModalOpen(true)}
          >
            <Eye size={15} /> Preview PDF Layout
          </button>
          <button
            type="button"
            className="kv-out"
            disabled={downloadingFmt === 'CSV'}
            onClick={() => handleDownload('CSV')}
          >
            {downloadingFmt === 'CSV' ? 'Downloading…' : 'CSV'}
          </button>
          <button
            type="button"
            className="kv-out"
            disabled={downloadingFmt === 'JSON'}
            onClick={() => handleDownload('JSON')}
          >
            {downloadingFmt === 'JSON' ? 'Downloading…' : 'JSON'}
          </button>
          <Link href="/reports/schedules/new" className="kv-out">
            Schedule
          </Link>
          <button
            type="button"
            className="kv-cta"
            disabled={downloadingFmt === 'PDF'}
            onClick={() => handleDownload('PDF')}
          >
            {downloadingFmt === 'PDF' ? 'Generating PDF…' : 'Download PDF'}
          </button>
        </div>
      </div>

      {/* Compact Executive Summary & KPI Grid (zero dead vertical space) */}
      <div className="kavach-grid-4" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
        {stats.map((s) => (
          <div key={s.label} className="kv-sc" style={{ background: '#FFFFFF' }}>
            <small>
              <i style={{ background: s.color === '#4F46E5' ? '#2563EB' : s.color }} />
              {s.label}
            </small>
            <b>{s.value}</b>
          </div>
        ))}
      </div>

      <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 16 }}>
        <section className="kv-card" style={{ padding: 20 }}>
          <b style={{ fontSize: 15, display: 'block', marginBottom: 8 }}>Executive summary</b>
          <p style={{ margin: 0, color: '#374151', fontSize: 13.5, lineHeight: 1.65 }}>
            {pm.summary_text ||
              payload.executive_summary ||
              'No findings for this scope. Generate or scan a repository to populate live PostgreSQL telemetry.'}
          </p>
          <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <b style={{ fontSize: 13.5 }}>Recommended actions</b>
            {recommendations.length === 0 ? (
              <span style={{ fontSize: 13, color: '#6B7280' }}>No immediate remediation actions queued.</span>
            ) : (
              recommendations.slice(0, 5).map((r, i) => (
                <div key={i} style={{ fontSize: 13, color: '#374151', lineHeight: 1.5 }}>
                  <b>{r.priority || `P${i}`}:</b> {r.action}
                </div>
              ))
            )}
          </div>
        </section>

        <section className="kv-card" style={{ padding: 20 }}>
          <b style={{ fontSize: 15, display: 'block', marginBottom: 12 }}>
            {pm.breakdown_heading || 'Severity breakdown'}
          </b>
          {breakdownRows.map((b) => {
            const w = totalBr > 0 ? Math.max(b.count > 0 ? 6 : 0, Math.round((Number(b.count) / maxBr) * 100)) : 0;
            return (
              <div key={b.label} className="kv-br" style={{ gridTemplateColumns: '110px 1fr 40px' }}>
                <span>{b.label}</span>
                <u><i style={{ width: `${w}%`, background: b.color === '#4F46E5' ? '#2563EB' : b.color }} /></u>
                <b>{b.count}</b>
              </div>
            );
          })}
          <div style={{ marginTop: 16, borderTop: '1px solid #EEF0F5', paddingTop: 12, fontSize: 12, color: '#6B7280', display: 'flex', flexDirection: 'column', gap: 4 }}>
            <div><b>Report ID:</b> {meta.report_id || report.report_id}</div>
            <div><b>Generated by:</b> {meta.generated_by || report.created_by || 'system'}</div>
            <div style={{ wordBreak: 'break-all' }}>
              <b>SHA-256 Provenance:</b> <span className="kv-mono">{payload?.provenance?.canonical_payload_hash || report.provenance_hash || '—'}</span>
            </div>
          </div>
        </section>
      </div>

      {/* Full Detailed Findings & Package Register Table */}
      <section className="kv-card" style={{ overflow: 'hidden' }}>
        <div className="kv-cardh">
          <div>
            <b>{pm.top_heading || 'Tracked findings & components'}</b>
            <p>Authoritative records persisted in PostgreSQL ({findings.length} shown).</p>
          </div>
          <span className="kv-chip">{findings.length} records</span>
        </div>
        {findings.length === 0 ? (
          <div style={{ padding: 28, textAlign: 'center', color: '#6B7280', fontSize: 13.5 }}>
            No findings recorded for this report scope.
          </div>
        ) : (
          <div className="kavach-table-responsive">
            <table className="kv-rt2">
              <thead>
                <tr>
                  <th>Finding / CVE</th>
                  <th>Package / Rule</th>
                  <th>Severity</th>
                  <th>Location / File</th>
                  <th>Status</th>
                  <th>Assignee</th>
                  <th>Remediation</th>
                </tr>
              </thead>
              <tbody>
                {findings.slice(0, 50).map((f, idx) => (
                  <tr key={`${f.id || idx}`}>
                    <td>
                      <b>{f.title || 'Finding'}</b>
                      <div style={{ fontSize: 11.5, color: '#6B7280' }}>{f.repository || 'Workspace'}</div>
                    </td>
                    <td><span className="kv-mono">{f.package_ref || f.rule_id || '—'}</span></td>
                    <td><span className="kv-chip">{f.severity || 'Medium'}</span></td>
                    <td><span className="kv-mono">{f.file_path || f.location || '—'}</span></td>
                    <td><span className="kv-pill mu">{f.status || 'Open'}</span></td>
                    <td style={{ fontSize: 12.5, color: '#374151' }}>{f.assignee || 'Unassigned'}</td>
                    <td style={{ fontSize: 12, color: '#4B5563', maxWidth: 260 }}>{f.remediation || 'Apply patch and verify'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {affectedResources.length > 0 && (
        <section className="kv-card" style={{ overflow: 'hidden' }}>
          <div className="kv-cardh">
            <b>Affected repositories & resources</b>
          </div>
          <div className="kavach-table-responsive">
            <table className="kv-rt2">
              <thead>
                <tr>
                  <th>Repository / resource</th>
                  <th>Count</th>
                  <th>Highest severity</th>
                </tr>
              </thead>
              <tbody>
                {affectedResources.map((res, idx) => (
                  <tr key={`${res.resource}-${idx}`}>
                    <td><b>{res.resource}</b></td>
                    <td>{res.count}</td>
                    <td><span className="kv-chip">{res.highest_severity}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Popup Modal for 3-page A4 Paper Preview & Section Customizer */}
      {paperModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Report Paper Preview"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(15, 18, 34, 0.56)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setPaperModalOpen(false);
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 1180,
              maxHeight: '90vh',
              background: '#FFFFFF',
              borderRadius: 16,
              border: '1px solid #E5E7EB',
              boxShadow: '0 24px 60px rgba(15, 18, 34, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px 20px',
                borderBottom: '1px solid #E5E7EB',
                background: '#F9FAFB',
              }}
            >
              <div>
                <b style={{ fontSize: 15, color: '#111827' }}>{report.title} — Paper Preview</b>
                <div style={{ fontSize: 12, color: '#6B7280' }}>
                  Customize included sections or download PDF / CSV / JSON.
                </div>
              </div>
              <button
                type="button"
                className="kv-out"
                onClick={() => setPaperModalOpen(false)}
                aria-label="Close report preview"
              >
                <X size={15} /> Close
              </button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', padding: 20, background: '#F6F7FB' }}>
              <ReportPaperViewer
                spec={spec}
                data={report.payload}
                onDownload={(fmt, activeSections) => handleDownload(fmt, activeSections)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

