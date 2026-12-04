'use client';

import React, { useEffect, useState } from 'react';
import { ReportTemplateSpec } from '@/lib/reports/templateRegistry';
import { KavachLogo } from '@/components/common/KavachLogo';
import '@/components/redesign/redesign.css';

interface ReportPaperViewerProps {
  spec: ReportTemplateSpec;
  data?: any;
  isTemplatePreview?: boolean;
  onDownload?: (format: string, activeSections?: string[]) => void;
  onUseTemplate?: () => void;
  onQuickGenerate?: () => void;
  quickGenerating?: boolean;
}

export function ReportPaperViewer({
  spec,
  data,
  isTemplatePreview = false,
  onDownload,
  onUseTemplate,
  onQuickGenerate,
  quickGenerating = false,
}: ReportPaperViewerProps) {
  const [sections, setSections] = useState({
    summary: true,
    breakdown: true,
    topFindings: true,
    detailedFindings: true,
    affectedResources: true,
    recommendations: true,
    metadata: true,
    pageNumbers: true,
  });

  useEffect(() => {
    const incoming: string[] | undefined = data?.sections;
    if (Array.isArray(incoming) && incoming.length > 0) {
      const s = new Set(incoming.map((x) => x.toLowerCase()));
      setSections((prev) => ({
        ...prev,
        summary: s.has('summary'),
        breakdown: s.has('severity') || s.has('breakdown'),
        topFindings: s.has('findings') || s.has('topfindings'),
        detailedFindings: s.has('findings') || s.has('detailedfindings'),
        affectedResources: s.has('findings') || s.has('affectedresources') || s.has('compliance') || s.has('policies'),
        recommendations: s.has('remediation') || s.has('recommendations'),
        metadata: s.has('metadata') || true,
        pageNumbers: true,
      }));
    }
  }, [data?.sections]);

  const pm = data?.preview_model || null;
  const findings: any[] = data?.findings_register || [];
  const meta = data?.metadata || {};

  const critCount = findings.filter((f) => String(f.severity || '').toLowerCase() === 'critical').length;
  const highCount = findings.filter((f) => String(f.severity || '').toLowerCase() === 'high').length;
  const medCount = findings.filter((f) => String(f.severity || '').toLowerCase() === 'medium').length;
  const lowCount = findings.filter((f) => String(f.severity || '').toLowerCase() === 'low').length;

  const statItems: Array<{ label: string; value: string; color: string }> =
    Array.isArray(pm?.stats) && pm.stats.length > 0
      ? pm.stats.slice(0, 4)
      : spec.stats.map((label, i) => ({
          label,
          value: data ? '0' : '—',
          color: i === 0 ? '#2563EB' : i === 1 ? '#B91C1C' : i === 2 ? '#C2410C' : '#B45309',
        }));

  const breakdownRows: Array<{ label: string; count: number; color: string }> =
    Array.isArray(pm?.breakdown_rows) && pm.breakdown_rows.length > 0
      ? pm.breakdown_rows
      : spec.breakdownRows.map((label, idx) => ({
          label,
          count:
            idx === 0 ? critCount : idx === 1 ? highCount : idx === 2 ? medCount : lowCount,
          color: idx === 0 ? '#B91C1C' : idx === 1 ? '#C2410C' : idx === 2 ? '#B45309' : '#6B7280',
        }));

  const totalBr = breakdownRows.reduce((acc, r) => acc + Number(r.count || 0), 0);
  const maxBr = Math.max(1, ...breakdownRows.map((r) => Number(r.count || 0)));

  const topHeading = pm?.top_heading || spec.topHeading;
  const breakdownHeading = pm?.breakdown_heading || spec.breakdownHeading;
  const topCols: string[] = Array.isArray(pm?.top_cols) && pm.top_cols.length > 0 ? pm.top_cols : spec.topCols;
  const topRows: string[][] = Array.isArray(pm?.top_rows)
    ? pm.top_rows
    : findings.slice(0, 8).map((f, idx) => [
        String(f.title || f.rule_id || f.id || `FND-${idx + 1}`),
        String(f.rule_id || f.category || spec.category),
        String(f.severity || 'Medium'),
        String(f.file_path || f.resource || '—'),
        String(f.status || 'Open'),
      ]);

  const detailFields: Array<{ label: string; value: string }> =
    Array.isArray(pm?.detail_fields) && pm.detail_fields.length > 0
      ? pm.detail_fields
      : spec.detailFields.map((label) => ({
          label,
          value: data ? 'Not available' : 'Populated from PostgreSQL on generation',
        }));

  const affectedResources: Array<{ resource: string; count: number; highest_severity: string }> =
    Array.isArray(pm?.affected_resources) ? pm.affected_resources : [];

  const recommendations: Array<{ priority?: string; action: string }> =
    Array.isArray(pm?.recommendations) && pm.recommendations.length > 0
      ? pm.recommendations
      : data?.remediation_actions || [];

  const reportTitle = pm?.title || meta.title || spec.title;
  const activeSectionKeys = Object.entries(sections)
    .filter(([, enabled]) => enabled)
    .map(([key]) => key);

  const toggleSection = (key: keyof typeof sections) => {
    setSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <div className="kv-dgrid">
      {/* Left: 3-Page A4 Paper Viewer matching Download PDF 1:1 */}
      <div className="kv-viewer">
        {/* Page 1 of 3 */}
        <article className="kv-paper" aria-label="Report page 1">
          <div className="kv-ph">
            <KavachLogo size={20} textSize={14} />
            <span>
              {reportTitle} · Confidential{isTemplatePreview ? ' · Live template preview' : ''}
            </span>
          </div>

          <h2>{reportTitle}</h2>
          <p style={{ margin: 0, color: '#6B7280', fontSize: 13 }}>
            {meta.scope_summary || 'Organization'} · {meta.timeframe || 'Last 30 days'} ·{' '}
            {meta.generated_at_utc ? new Date(meta.generated_at_utc).toLocaleString() : 'Live PostgreSQL query'}
          </p>

          {sections.summary && (
            <>
              <h3>Executive summary</h3>
              <p style={{ margin: 0, color: '#374151', fontSize: 13, lineHeight: 1.6 }}>
                {pm?.summary_text ||
                  data?.executive_summary ||
                  'No findings for this scope. Generate this report or run scans to populate deterministic telemetry.'}
              </p>

              <div className="kv-sg">
                {statItems.map((st, i) => (
                  <div key={`${st.label}-${i}`} className="kv-sc">
                    <small>
                      <i style={{ background: st.color || '#4F46E5' }} />
                      {st.label}
                    </small>
                    <b>{st.value}</b>
                  </div>
                ))}
              </div>
            </>
          )}

          {sections.breakdown && (
            <>
              <h3>{breakdownHeading}</h3>
              {breakdownRows.map((row, idx) => {
                const count = Number(row.count || 0);
                const pct = totalBr > 0 ? Math.round((count / maxBr) * 100) : 0;
                const barColor =
                  row.color ||
                  (idx === 0 ? '#B91C1C' : idx === 1 ? '#C2410C' : idx === 2 ? '#B45309' : '#6B7280');
                return (
                  <div key={`${row.label}-${idx}`} className="kv-br">
                    <span>{row.label}</span>
                    <u>
                      <i style={{ width: `${pct}%`, background: barColor }} />
                    </u>
                    <b>{!data && isTemplatePreview ? '—' : count}</b>
                  </div>
                );
              })}
            </>
          )}

          {sections.pageNumbers && (
            <div className="kv-pf">
              <span>Kavach · Confidential</span>
              <span>Page 1 of 3</span>
            </div>
          )}
        </article>

        {/* Page 2 of 3 */}
        <article className="kv-paper" aria-label="Report page 2">
          <div className="kv-ph">
            <KavachLogo size={20} textSize={14} />
            <span>
              {reportTitle} · Confidential{isTemplatePreview ? ' · Live template preview' : ''}
            </span>
          </div>

          {sections.topFindings && (
            <>
              <h3>{topHeading}</h3>
              {topRows.length === 0 ? (
                <div style={{ border: '1px dashed #D1D5DB', borderRadius: 10, padding: 16, textAlign: 'center', color: '#6B7280' }}>
                  No findings for this scope.
                </div>
              ) : (
                <div className="kavach-table-responsive">
                  <table className="kv-rt2">
                  <thead>
                    <tr>
                      {topCols.map((c) => (
                        <th key={c}>{c}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {topRows.slice(0, 12).map((row, idx) => (
                      <tr key={idx}>
                        <td><b>{row[0] || '—'}</b></td>
                        <td>{row[1] || '—'}</td>
                        <td>
                          <span className="kv-chip">{row[2] || 'Info'}</span>
                        </td>
                        <td>
                          <span className="kv-mono">{row[3] || '—'}</span>
                        </td>
                        <td>{row[4] || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </>
          )}

          {sections.detailedFindings && (
            <>
              <h3>Detailed fields</h3>
              <p style={{ margin: '0 0 10px', color: '#6B7280', fontSize: 12 }}>
                Authoritative record attributes from PostgreSQL. Unavailable attributes are shown as &ldquo;Not available&rdquo;.
              </p>
              <div className="kv-fx">
                {detailFields.map((item) => (
                  <div key={item.label}>
                    <small>{item.label}</small>
                    <div
                      style={{
                        fontSize: 12,
                        color: '#111827',
                        padding: '6px 8px',
                        background: '#F9FAFB',
                        borderRadius: 6,
                        border: '1px solid #F0F1F5',
                        wordBreak: 'break-word',
                      }}
                    >
                      {item.value || 'Not available'}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {sections.pageNumbers && (
            <div className="kv-pf">
              <span>Kavach · Confidential</span>
              <span>Page 2 of 3</span>
            </div>
          )}
        </article>

        {/* Page 3 of 3 */}
        <article className="kv-paper" aria-label="Report page 3">
          <div className="kv-ph">
            <KavachLogo size={20} textSize={14} />
            <span>
              {reportTitle} · Confidential{isTemplatePreview ? ' · Live template preview' : ''}
            </span>
          </div>

          {sections.affectedResources && (
            <>
              <h3>Affected repository / resource</h3>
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
                  {affectedResources.length === 0 ? (
                    <tr>
                      <td colSpan={3} style={{ textAlign: 'center', color: '#6B7280' }}>
                        No affected repositories for this scope.
                      </td>
                    </tr>
                  ) : (
                    affectedResources.slice(0, 10).map((res, idx) => (
                      <tr key={`${res.resource}-${idx}`}>
                        <td><b>{res.resource}</b></td>
                        <td>{res.count}</td>
                        <td>{res.highest_severity || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              </div>
            </>
          )}

          {sections.recommendations && (
            <>
              <h3>Recommended actions</h3>
              {recommendations.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: '#6B7280' }}>
                  No remediation actions queued for this scope.
                </p>
              ) : (
                <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
                  {recommendations.slice(0, 6).map((item, idx) => (
                    <li key={idx} style={{ margin: '8px 0' }}>
                      {item.priority ? `${item.priority}: ` : ''}{item.action}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}

          {sections.metadata && (
            <>
              <h3>Report metadata</h3>
              <div className="kavach-table-responsive">
                <table className="kv-rt2">
                <tbody>
                  <tr>
                    <td style={{ width: '38%', color: '#6B7280' }}>Report type</td>
                    <td><b>{reportTitle}</b></td>
                  </tr>
                  <tr>
                    <td style={{ color: '#6B7280' }}>Report ID</td>
                    <td><span className="kv-mono">{meta.report_id || spec.reportId}</span></td>
                  </tr>
                  <tr>
                    <td style={{ color: '#6B7280' }}>Scope</td>
                    <td>{meta.scope_summary || 'Organization'}</td>
                  </tr>
                  <tr>
                    <td style={{ color: '#6B7280' }}>Date range</td>
                    <td>{meta.timeframe || 'Last 30 days'}</td>
                  </tr>
                  <tr>
                    <td style={{ color: '#6B7280' }}>Generated by</td>
                    <td>{meta.generated_by || 'Kavach Reporting Engine'}</td>
                  </tr>
                  <tr>
                    <td style={{ color: '#6B7280' }}>Data source</td>
                    <td>Kavach PostgreSQL scan records</td>
                  </tr>
                  <tr>
                    <td style={{ color: '#6B7280' }}>Provenance hash</td>
                    <td><span className="kv-mono">{data?.provenance?.canonical_payload_hash || 'Calculated on generation'}</span></td>
                  </tr>
                </tbody>
              </table>
              </div>
            </>
          )}

          {sections.pageNumbers && (
            <div className="kv-pf">
              <span>Kavach · Confidential</span>
              <span>Page 3 of 3</span>
            </div>
          )}
        </article>
      </div>

      {/* Right Sidebar */}
      <div className="kv-stack">
        <section className="kv-card">
          <div className="kv-cardh">
            <b>{isTemplatePreview ? 'Template actions' : 'Download'}</b>
          </div>
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {isTemplatePreview && onQuickGenerate ? (
              <button
                type="button"
                className="kv-cta"
                style={{ width: '100%', justifyContent: 'center' }}
                disabled={quickGenerating}
                onClick={onQuickGenerate}
              >
                {quickGenerating ? 'Generating report…' : 'Generate report now'}
              </button>
            ) : null}
            {isTemplatePreview && onUseTemplate ? (
              <button type="button" className="kv-out" style={{ width: '100%', justifyContent: 'center' }} onClick={onUseTemplate}>
                Customize options
              </button>
            ) : null}
            {onDownload && (
              <>
                <button
                  type="button"
                  className={isTemplatePreview ? 'kv-out' : 'kv-cta'}
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={() => onDownload('PDF', activeSectionKeys)}
                >
                  Download PDF
                </button>
                <button type="button" className="kv-out" style={{ width: '100%' }} onClick={() => onDownload('CSV', activeSectionKeys)}>
                  Download CSV
                </button>
                <button type="button" className="kv-out" style={{ width: '100%' }} onClick={() => onDownload('JSON', activeSectionKeys)}>
                  Download JSON
                </button>
              </>
            )}
          </div>
        </section>

        <section className="kv-card">
          <div className="kv-cardh">
            <b>{isTemplatePreview ? 'Template details' : 'Report details'}</b>
          </div>
          <div className="kv-kv">
            <span>Type</span>
            <b>{reportTitle}</b>
          </div>
          <div className="kv-kv">
            <span>Pages</span>
            <b>3</b>
          </div>
          <div className="kv-kv">
            <span>Data source</span>
            <b>PostgreSQL scan records</b>
          </div>
        </section>

        <section className="kv-card">
          <div className="kv-cardh">
            <b>Sections</b>
          </div>
          {[
            ['summary', 'Executive summary'],
            ['breakdown', breakdownHeading],
            ['topFindings', topHeading],
            ['detailedFindings', 'Detailed findings'],
            ['affectedResources', 'Affected repository / resource'],
            ['recommendations', 'Recommended actions'],
            ['metadata', 'Report metadata'],
            ['pageNumbers', 'Page numbers'],
          ].map(([key, label]) => (
            <label
              key={key}
              className="kv-swr"
              style={{ minHeight: 44, padding: '6px 20px', fontWeight: 500 }}
            >
              <span>{label}</span>
              <input
                type="checkbox"
                role="switch"
                className="kv-sw"
                checked={sections[key as keyof typeof sections]}
                onChange={() => toggleSection(key as keyof typeof sections)}
              />
            </label>
          ))}
        </section>

        <section className="kv-card">
          <div className="kv-cardh">
            <b>Fields included</b>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, padding: 16 }}>
            {spec.detailFields.map((f) => (
              <span key={f} className="kv-chip" style={{ fontSize: 11 }}>
                {f}
              </span>
            ))}
          </div>
        </section>

        <section className="kv-card">
          <div className="kv-cardh">
            <b>When there&rsquo;s no data</b>
          </div>
          <div style={{ padding: 16 }}>
            <div style={{ border: '1px dashed #D1D5DB', borderRadius: 10, padding: 14, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
              If the scope has no records, the report states &ldquo;No findings for this scope&rdquo; — identical across preview and PDF.
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
