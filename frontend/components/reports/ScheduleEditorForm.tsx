'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Info, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import { workspaceReportsApi, type ReportScheduleRow } from '@/lib/api/workspace';
import { REPORT_TEMPLATES } from '@/lib/reports/templateRegistry';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

interface ScheduleEditorFormProps {
  mode: 'create' | 'edit';
  initialSchedule?: ReportScheduleRow | null;
}

export function ScheduleEditorForm({ mode, initialSchedule }: ScheduleEditorFormProps) {
  const router = useRouter();
  const [reportId, setReportId] = useState(initialSchedule?.report_id || 'KAV-RPT-01');
  const [scope, setScope] = useState(initialSchedule?.scope || 'Organization');
  const [timeframe, setTimeframe] = useState(initialSchedule?.timeframe || '30d');
  const [format, setFormat] = useState(initialSchedule?.format || 'PDF');
  const [recurrence, setRecurrence] = useState<'weekly' | 'monthly'>((initialSchedule?.recurrence as any) || 'weekly');
  const [dayOfPeriod, setDayOfPeriod] = useState(initialSchedule?.day_of_period || 'Monday');
  const [runTime, setRunTime] = useState(initialSchedule?.run_time || '09:00');
  const [timezoneName, setTimezoneName] = useState(initialSchedule?.timezone_name || 'UTC');
  const [recipients, setRecipients] = useState<string[]>(initialSchedule?.recipients || []);
  const [recipientInput, setRecipientInput] = useState('');
  const [retentionDays, setRetentionDays] = useState(initialSchedule?.retention_days || 90);
  const [autoDelete, setAutoDelete] = useState(initialSchedule?.auto_delete ?? true);
  const [status, setStatus] = useState(initialSchedule?.status || 'ACTIVE');
  const [deliveries, setDeliveries] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (mode === 'edit' && initialSchedule?.id) {
      workspaceReportsApi
        .listDeliveries(initialSchedule.id)
        .then(setDeliveries)
        .catch(() => {});
    }
  }, [mode, initialSchedule?.id]);

  const addRecipient = () => {
    const val = recipientInput.trim();
    if (!val || !val.includes('@')) {
      toast.error('Enter a valid email address');
      return;
    }
    if (!recipients.includes(val)) {
      setRecipients([...recipients, val]);
    }
    setRecipientInput('');
  };

  const handleSave = async () => {
    if (recipients.length === 0) {
      toast.error('Add at least one valid email address to schedule delivery.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        report_id: reportId,
        scope,
        timeframe,
        format,
        recurrence,
        day_of_period: dayOfPeriod,
        run_time: runTime,
        timezone_name: timezoneName,
        recipients,
        retention_days: retentionDays,
        auto_delete: autoDelete,
        status,
      };
      if (mode === 'edit' && initialSchedule?.id) {
        await workspaceReportsApi.updateSchedule(initialSchedule.id, payload);
        toast.success('Schedule updated');
      } else {
        await workspaceReportsApi.createSchedule(payload);
        toast.success('Schedule created');
      }
      router.push('/reports?tab=scheduled');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save schedule');
    } finally {
      setSaving(false);
    }
  };

  const handleRunNow = async () => {
    if (!initialSchedule?.id) return;
    try {
      await workspaceReportsApi.runScheduleNow(initialSchedule.id);
      toast.success('Report generated and delivery logged');
      const logs = await workspaceReportsApi.listDeliveries(initialSchedule.id);
      setDeliveries(logs);
    } catch (err: any) {
      toast.error(err.message || 'Run failed');
    }
  };

  const handleDelete = async () => {
    if (!initialSchedule?.id) return;
    if (!window.confirm('Delete this schedule?')) return;
    try {
      await workspaceReportsApi.removeSchedule(initialSchedule.id);
      toast.success('Schedule deleted');
      router.push('/reports?tab=scheduled');
    } catch (err: any) {
      toast.error(err.message || 'Delete failed');
    }
  };

  return (
    <div className="kv-page">
      <KvBackButton
        href="/reports?tab=scheduled"
        label="Back to schedules"
        trail={[
          { label: 'Reports', href: '/reports' },
          { label: 'Scheduled', href: '/reports?tab=scheduled' },
          { label: mode === 'edit' ? initialSchedule?.name || 'Edit schedule' : 'Create schedule' },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>
            {mode === 'edit' ? 'Edit schedule' : 'Create schedule'}{' '}
            <span className={`kv-pill ${mode === 'edit' && status === 'ACTIVE' ? 'ok' : 'dr'}`} style={{ fontSize: 12 }}>
              {mode === 'edit' ? status : 'Not saved'}
            </span>
          </h1>
          <p className="kv-sub">Reports run on this schedule and are emailed to the recipients below.</p>
        </div>
        <div className="kv-btns">
          <Link href="/reports?tab=scheduled" className="kv-out">
            Cancel
          </Link>
          <button type="button" className="kv-cta" disabled={saving} onClick={handleSave}>
            {saving ? 'Saving…' : 'Save schedule'}
          </button>
        </div>
      </div>

      <div className="kv-dgrid">
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>Report</b>
                <p>What gets generated.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <span>Report type *</span>
                <KvSelect
                  value={reportId}
                  onChange={setReportId}
                  ariaLabel="Report type"
                  style={{ width: '100%' }}
                  options={REPORT_TEMPLATES.map((t) => ({ value: t.reportId, label: t.title }))}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <span>Scope *</span>
                <KvSelect
                  value={scope}
                  onChange={setScope}
                  ariaLabel="Scope"
                  style={{ width: '100%' }}
                  options={[
                    { value: 'Organization', label: 'Organization' },
                    { value: 'All repositories', label: 'All repositories' },
                    { value: 'Cloud accounts', label: 'Cloud accounts' },
                  ]}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <span>Reporting period</span>
                <KvSelect
                  value={timeframe}
                  onChange={setTimeframe}
                  ariaLabel="Reporting period"
                  style={{ width: '100%' }}
                  options={[
                    { value: '7d', label: 'Last 7 days' },
                    { value: '30d', label: 'Last 30 days' },
                    { value: '90d', label: 'Last 90 days' },
                  ]}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <span>Format</span>
                <KvSelect
                  value={format}
                  onChange={setFormat}
                  ariaLabel="Format"
                  style={{ width: '100%' }}
                  options={[
                    { value: 'PDF', label: 'PDF' },
                    { value: 'CSV', label: 'CSV' },
                    { value: 'JSON', label: 'JSON' },
                  ]}
                />
              </div>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>Recurrence</b>
                <p>When it runs.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 }}>
                {[
                  ['weekly', 'Weekly', 'Every week'],
                  ['monthly', 'Monthly', 'Every month'],
                ].map(([val, title, desc]) => (
                  <label
                    key={val}
                    style={{
                      display: 'flex',
                      gap: 10,
                      alignItems: 'center',
                      padding: 12,
                      border: `1px solid ${recurrence === val ? '#4F46E5' : '#E5E7EB'}`,
                      background: recurrence === val ? '#F5F5FF' : '#fff',
                      borderRadius: 10,
                      cursor: 'pointer',
                    }}
                  >
                    <input type="radio" name="rec" checked={recurrence === val} onChange={() => setRecurrence(val as any)} style={{ accentColor: '#4F46E5' }} />
                    <span>
                      <b style={{ display: 'block', fontSize: 14 }}>{title}</b>
                      <span style={{ fontSize: 12, color: '#6B7280' }}>{desc}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <span>Day</span>
                  <KvSelect
                    value={dayOfPeriod}
                    onChange={setDayOfPeriod}
                    ariaLabel="Day of period"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'Monday', label: 'Monday' },
                      { value: 'Wednesday', label: 'Wednesday' },
                      { value: 'Friday', label: 'Friday' },
                      { value: '1', label: '1st of month' },
                    ]}
                  />
                </div>
                <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  Time
                  <input className="kv-in" type="time" value={runTime} onChange={(e) => setRunTime(e.target.value)} />
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                  <span>Timezone *</span>
                  <KvSelect
                    value={timezoneName}
                    onChange={setTimezoneName}
                    ariaLabel="Timezone"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'UTC', label: 'UTC' },
                      { value: 'Asia/Kolkata', label: 'Asia/Kolkata' },
                      { value: 'America/New_York', label: 'America/New_York' },
                    ]}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, padding: 12, background: '#F5F6FA', borderRadius: 10, fontSize: 13, color: '#374151' }}>
                <Info size={16} color="#4F46E5" />
                <span>Monthly schedules on the 29th–31st run on the last day of shorter months.</span>
              </div>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <div>
                <b>Recipients</b>
                <p>Who receives each report.</p>
              </div>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="kv-in"
                  placeholder="Add an email address and press Enter"
                  value={recipientInput}
                  onChange={(e) => setRecipientInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addRecipient();
                    }
                  }}
                />
                <button type="button" className="kv-out" onClick={addRecipient}>
                  Add
                </button>
              </div>
              {recipients.length === 0 ? (
                <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#B91C1C', fontSize: 13 }}>
                  <AlertTriangle size={14} /> Add at least one valid email address to schedule delivery.
                </span>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {recipients.map((r) => (
                    <span key={r} className="kv-chip">
                      {r}
                      <button type="button" onClick={() => setRecipients(recipients.filter((x) => x !== r))} style={{ border: 0, background: 'transparent', cursor: 'pointer', display: 'flex' }}>
                        <X size={14} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Delivery history</b>
            </div>
            {deliveries.length === 0 ? (
              <div style={{ padding: 20, color: '#6B7280', fontSize: 13 }}>No deliveries yet. Each run and its result will be listed here.</div>
            ) : (
              <div className="kavach-table-responsive">
                <table className="kv-rt2">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Report</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {deliveries.map((d) => (
                    <tr key={d.id}>
                      <td>{d.run_at ? new Date(d.run_at).toLocaleString() : '—'}</td>
                      <td><b>{d.report_name}</b></td>
                      <td><span className={`kv-pill ${d.status === 'DELIVERED' ? 'ok' : 'er'}`}>{d.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </section>
        </div>

        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Execution</b>
            </div>
            <div className="kv-kv">
              <span>Status</span>
              <b>{mode === 'edit' ? status : 'Not saved'}</b>
            </div>
            <div className="kv-kv">
              <span>Next execution</span>
              <b>{initialSchedule?.next_run_at ? new Date(initialSchedule.next_run_at).toLocaleString() : '—'}</b>
            </div>
            <div className="kv-kv">
              <span>Previous execution</span>
              <b>{initialSchedule?.last_run_at ? new Date(initialSchedule.last_run_at).toLocaleString() : '—'}</b>
            </div>
            <div style={{ padding: 20 }}>
              <button type="button" className="kv-out" style={{ width: '100%' }} disabled={mode !== 'edit'} onClick={handleRunNow}>
                Run now
              </button>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Manage</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 13 }}>
                  <b>Schedule active</b>
                </span>
                <input
                  type="checkbox"
                  checked={status === 'ACTIVE'}
                  disabled={mode !== 'edit'}
                  onChange={(e) => setStatus(e.target.checked ? 'ACTIVE' : 'PAUSED')}
                  style={{ width: 18, height: 18, accentColor: '#4F46E5' }}
                />
              </label>
              <button type="button" className="kv-out dng" style={{ width: '100%' }} disabled={mode !== 'edit'} onClick={handleDelete}>
                Delete schedule
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

