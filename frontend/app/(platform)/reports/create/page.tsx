'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Info } from 'lucide-react';
import { toast } from '@/lib/toast';
import { workspaceReportsApi } from '@/lib/api/workspace';
import { REPORT_TEMPLATES, getTemplateSpec } from '@/lib/reports/templateRegistry';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

function CreateReportContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialSlug = searchParams.get('template') || 'overview';
  const initialSpec = getTemplateSpec(initialSlug);

  const [selectedSlug, setSelectedSlug] = useState(initialSpec.slug);
  const [scope, setScope] = useState('Organization');
  const [timeframe, setTimeframe] = useState('30d');
  const [sections, setSections] = useState<string[]>(['Summary', 'Findings', 'Severity']);
  const [format, setFormat] = useState('PDF');
  const [deliveryMode, setDeliveryMode] = useState<'once' | 'weekly' | 'monthly'>('once');
  const [timezone, setTimezone] = useState('UTC');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [recipientInput, setRecipientInput] = useState('');
  const [retentionDays, setRetentionDays] = useState(90);

  const [generating, setGenerating] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<any>(null);

  const spec = getTemplateSpec(selectedSlug);

  const toggleSection = (s: string) => {
    setSections((prev) => (prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]));
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      const res = await workspaceReportsApi.generate({
        report_id: spec.reportId,
        template_slug: spec.slug,
        format,
        scope,
        timeframe,
        sections,
        retention_days: retentionDays,
        delivery_mode: deliveryMode,
        recipients,
        timezone_name: timezone,
      });
      setGeneratedReport(res);
      toast.success(`${spec.title} is ready!`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate report');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="kv-page">
      <KvBackButton
        href="/reports"
        label="Back to reports"
        trail={[{ label: 'Reports', href: '/reports' }, { label: 'Create report' }]}
      />

      <div className="kv-hd">
        <div>
          <h1>Create report</h1>
          <p className="kv-sub">Seven steps, one page. Your choices are summarized on the right.</p>
        </div>
        <div className="kv-btns">
          <Link href="/reports" className="kv-out">
            Cancel
          </Link>
        </div>
      </div>

      {/* 7-Step Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 16px', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 12, flexWrap: 'wrap' }}>
        {['1 Type', '2 Scope', '3 Period', '4 Sections', '5 Format', '6 Delivery', '7 Generate'].map((step, i) => (
          <React.Fragment key={step}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: i === 0 ? '#111827' : '#6B7280' }}>
              <span style={{ width: 24, height: 24, borderRadius: '50%', background: '#EEF0FF', color: '#3F35C9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>
                {i + 1}
              </span>
              {step.slice(2)}
            </span>
            {i < 6 && <span style={{ flex: 1, height: 1, background: '#E5E7EB', minWidth: 12 }} />}
          </React.Fragment>
        ))}
      </div>

      <div className="kv-dgrid">
        <div className="kv-stack">
          {/* Step 1: Report type */}
          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>1 · Report type</b>
                <p>Each type has its own template.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: 10 }}>
              {REPORT_TEMPLATES.map((t) => {
                const checked = selectedSlug === t.slug;
                return (
                  <label
                    key={t.slug}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: 12,
                      border: `1px solid ${checked ? '#4F46E5' : '#E5E7EB'}`,
                      background: checked ? '#F5F5FF' : '#fff',
                      borderRadius: 10,
                      cursor: 'pointer',
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    <input type="radio" name="rt" checked={checked} onChange={() => setSelectedSlug(t.slug)} style={{ accentColor: '#4F46E5' }} />
                    {t.title}
                  </label>
                );
              })}
            </div>
          </section>

          {/* Step 2: Scope */}
          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>2 · Scope</b>
                <p>Choose what the report covers.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10 }}>
              {['Organization', 'Multiple repositories', 'Individual repository', 'Teams / Departments', 'Cloud accounts'].map((sc) => (
                <label
                  key={sc}
                  style={{
                    display: 'flex',
                    gap: 10,
                    alignItems: 'center',
                    padding: 12,
                    border: `1px solid ${scope === sc ? '#4F46E5' : '#E5E7EB'}`,
                    background: scope === sc ? '#F5F5FF' : '#fff',
                    borderRadius: 10,
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <input type="radio" name="sc" checked={scope === sc} onChange={() => setScope(sc)} style={{ accentColor: '#4F46E5' }} />
                  {sc}
                </label>
              ))}
            </div>
          </section>

          {/* Step 3: Period */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>3 · Reporting period</b>
            </div>
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
              {[
                ['7d', 'Last 7 days'],
                ['30d', 'Last 30 days'],
                ['90d', 'Last 90 days'],
                ['1y', 'Last 12 months'],
              ].map(([val, lbl]) => (
                <label
                  key={val}
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'center',
                    padding: 12,
                    border: `1px solid ${timeframe === val ? '#4F46E5' : '#E5E7EB'}`,
                    background: timeframe === val ? '#F5F5FF' : '#fff',
                    borderRadius: 10,
                    cursor: 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  <input type="radio" name="pd" checked={timeframe === val} onChange={() => setTimeframe(val)} style={{ accentColor: '#4F46E5' }} />
                  {lbl}
                </label>
              ))}
            </div>
          </section>

          {/* Step 4: Sections */}
          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>4 · Sections</b>
                <p>Sections that don&rsquo;t apply to the chosen type are skipped.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
              {['Summary', 'Findings', 'Severity', 'Remediation', 'Policies', 'Compliance'].map((sec) => (
                <label key={sec} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, cursor: 'pointer' }}>
                  <input type="checkbox" checked={sections.includes(sec)} onChange={() => toggleSection(sec)} style={{ width: 16, height: 16, accentColor: '#4F46E5' }} />
                  {sec}
                </label>
              ))}
            </div>
          </section>

          {/* Step 5: Format */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>5 · Format</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                {[
                  ['PDF', 'Formatted report'],
                  ['CSV', 'Findings table'],
                  ['JSON', 'For automation'],
                ].map(([fmt, desc]) => (
                  <label
                    key={fmt}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: 12,
                      border: `1px solid ${format === fmt ? '#4F46E5' : '#E5E7EB'}`,
                      background: format === fmt ? '#F5F5FF' : '#fff',
                      borderRadius: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <input type="radio" name="fm" checked={format === fmt} onChange={() => setFormat(fmt)} style={{ accentColor: '#4F46E5' }} />
                    <span>
                      <b style={{ display: 'block', fontSize: 14 }}>{fmt}</b>
                      <span style={{ fontSize: 12, color: '#6B7280' }}>{desc}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, padding: 12, background: '#F5F6FA', borderRadius: 10, fontSize: 13, color: '#374151' }}>
                <Info size={16} color="#4F46E5" />
                <span>The preview and the export are built from the same PostgreSQL records, so they always match.</span>
              </div>
            </div>
          </section>

          {/* Step 6: Delivery */}
          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>6 · Delivery</b>
                <p>Required for scheduled reports; optional for one-off reports.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                {[
                  ['once', 'Generate once', 'Create it now'],
                  ['weekly', 'Schedule weekly', 'Repeats every week'],
                  ['monthly', 'Schedule monthly', 'Repeats every month'],
                ].map(([val, title, desc]) => (
                  <label
                    key={val}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: 12,
                      border: `1px solid ${deliveryMode === val ? '#4F46E5' : '#E5E7EB'}`,
                      background: deliveryMode === val ? '#F5F5FF' : '#fff',
                      borderRadius: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <input type="radio" name="dv" checked={deliveryMode === val} onChange={() => setDeliveryMode(val as any)} style={{ accentColor: '#4F46E5' }} />
                    <span>
                      <b style={{ display: 'block', fontSize: 14 }}>{title}</b>
                      <span style={{ fontSize: 12, color: '#6B7280' }}>{desc}</span>
                    </span>
                  </label>
                ))}
              </div>

              <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <span>Timezone</span>
                  <KvSelect
                    value={timezone}
                    onChange={setTimezone}
                    ariaLabel="Timezone"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'UTC', label: 'UTC' },
                      { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' },
                      { value: 'America/New_York', label: 'America/New_York (EST)' },
                    ]}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <span>Keep generated reports for</span>
                  <KvSelect
                    value={String(retentionDays)}
                    onChange={(val) => setRetentionDays(Number(val))}
                    ariaLabel="Keep generated reports for"
                    style={{ width: '100%' }}
                    options={[
                      { value: '30', label: '30 days' },
                      { value: '90', label: '90 days' },
                      { value: '365', label: '365 days' },
                    ]}
                  />
                </div>
              </div>

              {deliveryMode !== 'once' && (
                <div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="kv-in"
                      placeholder="Add recipient email and press Add"
                      value={recipientInput}
                      onChange={(e) => setRecipientInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="kv-out"
                      onClick={() => {
                        if (recipientInput.includes('@') && !recipients.includes(recipientInput.trim())) {
                          setRecipients([...recipients, recipientInput.trim()]);
                          setRecipientInput('');
                        }
                      }}
                    >
                      Add
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
                    {recipients.map((r) => (
                      <span key={r} className="kv-chip">
                        {r}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Step 7: Generate */}
          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>7 · Generate and preview</b>
                <p>Generated from your PostgreSQL scan records. Nothing is created until you press Generate.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button type="button" className="kv-cta" disabled={generating} onClick={handleGenerate}>
                  {generating ? 'Generating…' : 'Generate report'}
                </button>
                <button
                  type="button"
                  className="kv-out"
                  disabled={!generatedReport}
                  onClick={() => router.push(`/reports/${generatedReport.report_uuid}`)}
                >
                  Preview
                </button>
                <button
                  type="button"
                  className="kv-out"
                  disabled={!generatedReport}
                  onClick={() =>
                    workspaceReportsApi
                      .downloadGenerated(generatedReport.report_uuid, format, sections)
                      .then(() => toast.success(`Downloaded ${spec.title} (${format})`))
                      .catch((e: any) => toast.error(e.message || 'Download failed'))
                  }
                >
                  Download
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* Right Summary */}
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Summary</b>
            </div>
            <div className="kv-kv">
              <span>Type</span>
              <b>{spec.title}</b>
            </div>
            <div className="kv-kv">
              <span>Scope</span>
              <b>{scope}</b>
            </div>
            <div className="kv-kv">
              <span>Period</span>
              <b>{timeframe}</b>
            </div>
            <div className="kv-kv">
              <span>Sections</span>
              <b>{sections.length} of 6</b>
            </div>
            <div className="kv-kv">
              <span>Format</span>
              <b>{format}</b>
            </div>
            <div className="kv-kv">
              <span>Delivery</span>
              <b style={{ textTransform: 'capitalize' }}>{deliveryMode === 'once' ? 'Generate once' : `Schedule ${deliveryMode}`}</b>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function CreateReportPage() {
  return (
    <Suspense fallback={<div className="kv-page">Loading report builder…</div>}>
      <CreateReportContent />
    </Suspense>
  );
}

