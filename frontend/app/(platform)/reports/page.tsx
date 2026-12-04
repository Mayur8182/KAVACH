'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ChevronDown,
  FileText,
  MoreHorizontal,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  workspaceReportsApi,
  type GeneratedReportRow,
  type ReportScheduleRow,
} from '@/lib/api/workspace';
import { REPORT_TEMPLATES } from '@/lib/reports/templateRegistry';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

function ReportsHubContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab') || 'all';
  const normalizedRawTab = ['all', 'scheduled', 'templates', 'exports'].includes(rawTab) ? rawTab : 'all';
  const [activeTab, setActiveTab] = useState<string>(normalizedRawTab);

  useEffect(() => {
    setActiveTab(normalizedRawTab);
  }, [normalizedRawTab]);

  const [reports, setReports] = useState<GeneratedReportRow[]>([]);
  const [schedules, setSchedules] = useState<ReportScheduleRow[]>([]);
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [counts, setCounts] = useState({ all_reports: 0, scheduled: 0, templates: 14, exports: 0 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [tplCategory, setTplCategory] = useState('all');
  const [downloadMenuId, setDownloadMenuId] = useState<string | null>(null);

  const setTab = (t: string) => {
    setActiveTab(t);
    router.replace(`/reports${t === 'all' ? '' : `?tab=${t}`}`, { scroll: false });
    setDownloadMenuId(null);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [repRes, schedRes, delRes] = await Promise.all([
        workspaceReportsApi.list({ search, report_type: typeFilter, status: statusFilter, format: formatFilter }),
        workspaceReportsApi.listSchedules(),
        workspaceReportsApi.listDeliveries(),
      ]);
      setReports(repRes.items || []);
      setCounts(repRes.counts || { all_reports: 0, scheduled: 0, templates: 14, exports: 0 });
      setSchedules(schedRes || []);
      setDeliveries(delRes || []);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load reports');
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, statusFilter, formatFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const [generatingSlug, setGeneratingSlug] = useState<string | null>(null);

  const handleDownload = async (rep: GeneratedReportRow, fmt: string) => {
    setDownloadMenuId(null);
    try {
      await workspaceReportsApi.downloadGenerated(rep.id, fmt, rep.sections);
      toast.success(`Downloaded ${rep.title} (${fmt})`);
    } catch (err: any) {
      toast.error(err.message || 'Download failed');
    }
  };

  const handleQuickGenerateTemplate = async (tpl: (typeof REPORT_TEMPLATES)[number]) => {
    setGeneratingSlug(tpl.slug);
    try {
      const res = await workspaceReportsApi.generate({
        report_id: tpl.reportId,
        template_slug: tpl.slug,
        format: 'PDF',
        scope: 'Organization',
        timeframe: '30d',
      });
      toast.success(`${tpl.title} generated`);
      router.push(`/reports/${res.report_uuid}`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to generate report');
    } finally {
      setGeneratingSlug(null);
    }
  };

  const handleDeleteReport = async (rep: GeneratedReportRow) => {
    if (!window.confirm(`Delete report "${rep.title}"?`)) return;
    try {
      await workspaceReportsApi.remove(rep.id);
      toast.success('Report deleted');
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete report');
    }
  };

  const handleToggleSchedule = async (s: ReportScheduleRow) => {
    const next = s.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await workspaceReportsApi.updateSchedule(s.id, { status: next });
      toast.success(`Schedule ${next === 'ACTIVE' ? 'resumed' : 'paused'}`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update schedule');
    }
  };

  const handleDeleteSchedule = async (s: ReportScheduleRow) => {
    if (!window.confirm(`Delete schedule "${s.name}"?`)) return;
    try {
      await workspaceReportsApi.removeSchedule(s.id);
      toast.success('Schedule deleted');
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete schedule');
    }
  };

  const handleRunScheduleNow = async (s: ReportScheduleRow) => {
    try {
      await workspaceReportsApi.runScheduleNow(s.id);
      toast.success(`Generated report from schedule "${s.name}"`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to run schedule');
    }
  };

  const filteredTemplates = REPORT_TEMPLATES.filter((t) => {
    if (tplCategory !== 'all' && t.category !== tplCategory) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return t.title.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="kv-page">
      <div className="kv-hd">
        <div>
          <h1>Reports</h1>
          <p className="kv-sub">Create, schedule, and manage security reports for your organization.</p>
        </div>
        <div className="kv-btns">
          {activeTab === 'scheduled' ? (
            <Link href="/reports/schedules/new" className="kv-cta">
              <Plus size={16} /> Create schedule
            </Link>
          ) : (
            <Link href="/reports/create" className="kv-cta">
              <Plus size={16} /> Create report
            </Link>
          )}
        </div>
      </div>

      <section className="kv-card">
        <div className="kv-tabs">
          <button type="button" className={`kv-tab ${activeTab === 'all' ? 'on' : ''}`} onClick={() => setTab('all')}>
            All reports <span className="kv-cnt">{counts.all_reports}</span>
          </button>
          <button type="button" className={`kv-tab ${activeTab === 'scheduled' ? 'on' : ''}`} onClick={() => setTab('scheduled')}>
            Scheduled <span className="kv-cnt">{schedules.length}</span>
          </button>
          <button type="button" className={`kv-tab ${activeTab === 'templates' ? 'on' : ''}`} onClick={() => setTab('templates')}>
            Templates <span className="kv-cnt">{REPORT_TEMPLATES.length}</span>
          </button>
          <button type="button" className={`kv-tab ${activeTab === 'exports' ? 'on' : ''}`} onClick={() => setTab('exports')}>
            Exports <span className="kv-cnt">{counts.exports}</span>
          </button>
        </div>

        {/* Tab 1 & 4: All Reports / Exports */}
        {(activeTab === 'all' || activeTab === 'exports') && (
          <>
            <div className="kv-tool">
              <label className="kv-gs">
                <Search size={16} />
                <input type="search" placeholder="Search reports…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <KvSelect
                value={typeFilter}
                onChange={setTypeFilter}
                ariaLabel="Report type filter"
                minWidth={190}
                options={[
                  { value: 'all', label: 'Type: All' },
                  ...REPORT_TEMPLATES.map((t) => ({ value: t.reportId, label: t.title })),
                ]}
              />
              <KvSelect
                value={statusFilter}
                onChange={setStatusFilter}
                ariaLabel="Report status filter"
                minWidth={145}
                options={[
                  { value: 'all', label: 'Status: All' },
                  { value: 'READY', label: 'Ready' },
                  { value: 'GENERATING', label: 'Generating' },
                  { value: 'FAILED', label: 'Failed' },
                ]}
              />
              <KvSelect
                value={formatFilter}
                onChange={setFormatFilter}
                ariaLabel="Report format filter"
                minWidth={145}
                options={[
                  { value: 'all', label: 'Format: All' },
                  { value: 'PDF', label: 'PDF' },
                  { value: 'CSV', label: 'CSV' },
                  { value: 'JSON', label: 'JSON' },
                ]}
              />
            </div>

            {loading ? (
              <div style={{ padding: 40, textAlign: 'center', color: '#6B7280' }}>Loading reports…</div>
            ) : reports.length === 0 ? (
              /* ReportsEmpty.dc.html */
              <div style={{ padding: '56px 24px 64px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                <div style={{ width: 72, height: 72, borderRadius: 20, background: '#EEF0FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <ShieldCheck size={36} />
                </div>
                <h2 style={{ margin: '20px 0 8px', fontSize: 26, letterSpacing: '-.02em' }}>Create your first report</h2>
                <p style={{ margin: 0, maxWidth: 520, color: '#6B7280', fontSize: 15, lineHeight: 1.6 }}>
                  Generate security reports for your code, cloud, infrastructure and compliance to track risks, fixes and security posture over time.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 14, marginTop: 28, width: '100%', maxWidth: 920, textAlign: 'left' }}>
                  {REPORT_TEMPLATES.slice(0, 4).map((t) => (
                    <Link
                      key={t.slug}
                      href={`/reports/templates/${t.slug}`}
                      style={{ display: 'flex', gap: 12, alignItems: 'center', padding: 14, border: '1px solid #E5E7EB', borderRadius: 12, textDecoration: 'none', color: '#111827' }}
                    >
                      <span style={{ width: 34, height: 34, borderRadius: 8, background: '#EEF0FF', color: '#4F46E5', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <FileText size={16} />
                      </span>
                      <span>
                        <b style={{ display: 'block', fontSize: 14 }}>{t.title}</b>
                        <span style={{ fontSize: 12, color: '#6B7280' }}>{t.subtitle}</span>
                      </span>
                    </Link>
                  ))}
                </div>
                <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
                  <Link href="/reports/create" className="kv-cta">
                    + Create report
                  </Link>
                  <button type="button" className="kv-out" style={{ border: 0, color: '#4F46E5' }} onClick={() => setTab('templates')}>
                    Explore report templates
                  </button>
                </div>
              </div>
            ) : (
              <div className="kv-tbl" style={{ overflowX: 'auto', minHeight: 280 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'minmax(240px,1fr) 150px 80px 130px 140px 210px',
                    gap: 12,
                    alignItems: 'center',
                    padding: '0 20px',
                    height: 44,
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#6B7280',
                    textTransform: 'uppercase',
                    letterSpacing: '.07em',
                    background: '#F9FAFB',
                    borderTop: '1px solid #E5E7EB',
                    borderBottom: '1px solid #E5E7EB',
                    minWidth: 900,
                  }}
                >
                  <div>Report</div>
                  <div>Type</div>
                  <div>Format</div>
                  <div>Status</div>
                  <div>Created</div>
                  <div style={{ textAlign: 'right' }}>Action</div>
                </div>

                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(240px,1fr) 150px 80px 130px 140px 210px',
                      gap: 12,
                      alignItems: 'center',
                      padding: '12px 20px',
                      minHeight: 74,
                      borderBottom: '1px solid #F0F1F5',
                      minWidth: 900,
                      position: 'relative',
                    }}
                  >
                    <div>
                      <Link href={`/reports/${rep.id}`} style={{ fontWeight: 600, color: '#111827', textDecoration: 'none' }}>
                        {rep.title}
                      </Link>
                      <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
                        {rep.repository} · {rep.branch} · {rep.timeframe}
                      </div>
                    </div>
                    <div>
                      <span className="kv-chip">{rep.report_type}</span>
                    </div>
                    <div style={{ color: '#6B7280', fontSize: 13 }}>{rep.format}</div>
                    <div>
                      <span className={`kv-pill ${rep.status === 'READY' ? 'ok' : rep.status === 'FAILED' ? 'er' : 'dr'}`}>
                        {rep.status === 'READY' ? 'Ready' : rep.status}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: '#374151' }}>
                      {rep.created_at ? new Date(rep.created_at).toLocaleDateString() : 'Today'}
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, position: 'relative' }}>
                      <button
                        type="button"
                        className="kv-cta"
                        style={{ height: 38, padding: '0 14px' }}
                        onClick={() => setDownloadMenuId(downloadMenuId === rep.id ? null : rep.id)}
                      >
                        Download <ChevronDown size={14} />
                      </button>
                      <button
                        type="button"
                        className="kv-ib"
                        style={{ width: 38, height: 38 }}
                        aria-label={`More actions for ${rep.title}`}
                        onClick={() => handleDeleteReport(rep)}
                        title="Delete report"
                      >
                        <Trash2 size={15} />
                      </button>

                      {downloadMenuId === rep.id && (
                        <div
                          style={{
                            position: 'absolute',
                            top: 44,
                            right: 44,
                            width: 220,
                            background: '#fff',
                            border: '1px solid #E5E7EB',
                            borderRadius: 12,
                            boxShadow: '0 12px 32px rgba(17,24,39,.14)',
                            padding: 6,
                            zIndex: 20,
                          }}
                        >
                          <Link
                            href={`/reports/${rep.id}`}
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              padding: '8px 10px',
                              borderRadius: 8,
                              textDecoration: 'none',
                              color: '#111827',
                              borderBottom: '1px solid #F0F1F5',
                              marginBottom: 4,
                            }}
                          >
                            <b style={{ fontSize: 13 }}>Open preview</b>
                            <span style={{ fontSize: 12, color: '#6B7280' }}>View full 3-page report</span>
                          </Link>
                          {[
                            ['PDF', 'Formatted report'],
                            ['CSV', 'Raw findings'],
                            ['JSON', 'For automation'],
                          ].map(([fmt, desc]) => (
                            <button
                              key={fmt}
                              type="button"
                              onClick={() => handleDownload(rep, fmt)}
                              style={{
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'flex-start',
                                width: '100%',
                                padding: '8px 10px',
                                border: 0,
                                background: 'transparent',
                                borderRadius: 8,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <b style={{ fontSize: 13 }}>{fmt}</b>
                              <span style={{ fontSize: 12, color: '#6B7280' }}>{desc}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* Tab 2: Scheduled */}
        {activeTab === 'scheduled' && (
          <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <b style={{ fontSize: 15 }}>Schedules</b>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6B7280' }}>Reports that run automatically. Times use each schedule&rsquo;s timezone.</p>
              </div>
              <Link href="/reports/schedules/new" className="kv-cta">
                + Create schedule
              </Link>
            </div>

            {schedules.length === 0 ? (
              <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 36, textAlign: 'center', color: '#6B7280' }}>
                No schedules configured yet. Create a schedule to automate weekly or monthly security reports.
              </div>
            ) : (
              <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden' }}>
                {schedules.map((s) => (
                  <div
                    key={s.id}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(200px,1fr) 130px 140px 100px 250px',
                      gap: 12,
                      alignItems: 'center',
                      padding: '14px 16px',
                      borderBottom: '1px solid #F0F1F5',
                    }}
                  >
                    <div>
                      <b>{s.name}</b>
                      <div style={{ fontSize: 12, color: '#6B7280', marginTop: 2 }}>
                        Recipients: {s.recipients?.length ? s.recipients.join(', ') : 'None'}
                      </div>
                    </div>
                    <div style={{ fontSize: 13, textTransform: 'capitalize' }}>{s.recurrence}</div>
                    <div style={{ fontSize: 12, color: '#6B7280' }}>
                      {s.next_run_at ? new Date(s.next_run_at).toLocaleDateString() : '—'}
                    </div>
                    <div>
                      <span className={`kv-pill ${s.status === 'ACTIVE' ? 'ok' : s.status === 'FAILED' ? 'er' : 'dr'}`}>
                        {s.status === 'ACTIVE' ? 'Active' : s.status === 'FAILED' ? 'Failed' : 'Paused'}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                      <button type="button" className="kv-out" style={{ height: 36, padding: '0 10px' }} onClick={() => handleRunScheduleNow(s)}>
                        Run now
                      </button>
                      <Link href={`/reports/schedules/${s.id}/edit`} className="kv-out" style={{ height: 36, padding: '0 10px' }}>
                        Edit
                      </Link>
                      <button type="button" className="kv-out" style={{ height: 36, padding: '0 10px' }} onClick={() => handleToggleSchedule(s)}>
                        {s.status === 'ACTIVE' ? 'Pause' : 'Resume'}
                      </button>
                      <button type="button" className="kv-ib" style={{ width: 36, height: 36 }} onClick={() => handleDeleteSchedule(s)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {deliveries.length > 0 && (
              <div>
                <b style={{ fontSize: 15, display: 'block', marginBottom: 10 }}>Delivery history</b>
                <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden' }}>
                  {deliveries.slice(0, 10).map((d) => (
                    <div
                      key={d.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '160px 1fr 110px 1fr',
                        gap: 12,
                        alignItems: 'center',
                        padding: '12px 16px',
                        borderBottom: '1px solid #F0F1F5',
                        fontSize: 13,
                      }}
                    >
                      <span style={{ color: '#6B7280' }}>{d.run_at ? new Date(d.run_at).toLocaleString() : '—'}</span>
                      <b>{d.report_name}</b>
                      <span className={`kv-pill ${d.status === 'DELIVERED' ? 'ok' : 'er'}`}>{d.status}</span>
                      <span style={{ color: '#6B7280' }}>{d.details}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Templates (All 14 Templates!) */}
        {activeTab === 'templates' && (
          <div style={{ padding: 20 }}>
            <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
              <label className="kv-gs">
                <Search size={16} />
                <input type="search" placeholder="Search templates…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <KvSelect
                value={tplCategory}
                onChange={setTplCategory}
                ariaLabel="Template category filter"
                minWidth={180}
                options={[
                  { value: 'all', label: 'Category: All' },
                  ...Array.from(new Set(REPORT_TEMPLATES.map((t) => t.category))).map((c) => ({
                    value: c,
                    label: c,
                  })),
                ]}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 300px), 1fr))', gap: 18 }}>
              {filteredTemplates.map((tpl) => (
                <article key={tpl.slug} className="kv-card" style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                  <div style={{ height: 120, background: '#F5F6FA', borderBottom: '1px solid #E5E7EB', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <svg viewBox="0 0 152 106" width="152" height="96" role="img" aria-label={`${tpl.title} preview`}>
                      <rect x=".5" y=".5" width="151" height="105" rx="8" fill="#fff" stroke="#E5E7EB" />
                      <rect x="14" y="12" width="44" height="6" rx="3" fill="#111827" />
                      <rect x="14" y="23" width="76" height="4" rx="3" fill="#D1D5DB" />
                      <rect x="14" y="38" width="31" height="20" rx="4" fill="#fff" stroke="#E5E7EB" />
                      <rect x="49" y="38" width="31" height="20" rx="4" fill="#fff" stroke="#E5E7EB" />
                      <rect x="84" y="38" width="31" height="20" rx="4" fill="#fff" stroke="#E5E7EB" />
                      <rect x="14" y="68" width="124" height="6" rx="3" fill="#4F46E5" />
                      <rect x="14" y="80" width="96" height="6" rx="3" fill="#D1D5DB" />
                    </svg>
                  </div>
                  <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                    <b style={{ fontSize: 16 }}>{tpl.title}</b>
                    <p style={{ margin: 0, fontSize: 13, color: '#6B7280', lineHeight: 1.5, flex: 1 }}>{tpl.subtitle}</p>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {tpl.tags.map((tg) => (
                        <span key={tg} className="kv-chip" style={{ fontSize: 11 }}>
                          {tg}
                        </span>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                      <Link href={`/reports/templates/${tpl.slug}`} className="kv-out" style={{ flex: 1 }}>
                        Preview
                      </Link>
                      <button
                        type="button"
                        className="kv-cta"
                        style={{ flex: 1, justifyContent: 'center' }}
                        disabled={generatingSlug === tpl.slug}
                        onClick={() => handleQuickGenerateTemplate(tpl)}
                      >
                        {generatingSlug === tpl.slug ? 'Generating…' : 'Quick generate'}
                      </button>
                      <Link
                        href={`/reports/create?template=${tpl.slug}`}
                        className="kv-out"
                        style={{ padding: '0 10px' }}
                        title="Customize scope, filters & delivery schedule"
                      >
                        Custom
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="kv-page">Loading reports…</div>}>
      <ReportsHubContent />
    </Suspense>
  );
}
