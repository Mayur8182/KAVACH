'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Search,
  RefreshCw,
  Mail,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Clock,
  Send,
  RotateCcw,
  Server,
} from 'lucide-react';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';

export default function NotificationsEmailLogsPage() {
  const [loading, setLoading] = useState(true);
  const [logs, setLogs] = useState<any[]>([]);
  const [summary, setSummary] = useState<Record<string, number> | null>(null);
  const [providerStatus, setProviderStatus] = useState<any>(null);
  const [templates, setTemplates] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [error, setError] = useState<string | null>(null);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  // Test Dispatch State
  const [showTestComposer, setShowTestComposer] = useState(false);
  const [testRecipient, setTestRecipient] = useState('');
  const [testTemplateId, setTestTemplateId] = useState('founder_welcome');
  const [sendingTest, setSendingTest] = useState(false);

  const fetchEmailLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [logsRes, tplRes] = await Promise.allSettled([
        api.superadmin.getEmailLogs(150, statusFilter),
        api.superadmin.listEmailTemplates(),
      ]);

      if (logsRes.status === 'fulfilled' && logsRes.value) {
        const val = logsRes.value;
        const rows = Array.isArray(val) ? val : Array.isArray(val.email_logs) ? val.email_logs : [];
        setLogs(rows);
        setSummary(val.summary || null);
        setProviderStatus(val.provider_status || null);
      } else if (logsRes.status === 'rejected') {
        setError(logsRes.reason?.message || 'Failed to load email delivery logs.');
      }

      if (tplRes.status === 'fulfilled' && Array.isArray(tplRes.value?.templates)) {
        setTemplates(tplRes.value.templates);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to aggregate email delivery telemetry.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    fetchEmailLogs();
  }, [fetchEmailLogs]);

  const handleRetry = async (logId: string) => {
    setRetryingId(logId);
    try {
      const res = await api.superadmin.retryEmailDelivery(logId);
      const outcomeStatus = res?.result?.status;
      if (res?.result?.success) {
        toast.success('Email delivery retried', { description: `Status: ${outcomeStatus || 'SENT'}` });
      } else {
        toast.error('Retry failed', { description: res?.result?.error || `Status: ${outcomeStatus || 'FAILED'}` });
      }
      await fetchEmailLogs();
    } catch (err: any) {
      toast.error('Retry error', { description: err?.message || 'Could not retry email delivery.' });
    } finally {
      setRetryingId(null);
    }
  };

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testRecipient.trim()) {
      toast.error('Recipient email is required');
      return;
    }
    setSendingTest(true);
    try {
      const res = await api.superadmin.sendTestEmail({
        template_id: testTemplateId,
        recipient_email: testRecipient.trim(),
      });
      const result = res?.result || {};
      if (result.success) {
        toast.success('Test email sent', { description: `Delivered to ${testRecipient} (${result.status})` });
        setShowTestComposer(false);
      } else {
        toast.error(`Email ${result.status || 'FAILED'}`, {
          description: result.error || 'Provider rejected or could not send email.',
        });
      }
      await fetchEmailLogs();
    } catch (err: any) {
      toast.error('Dispatch error', { description: err?.message || 'Failed to execute test dispatch.' });
    } finally {
      setSendingTest(false);
    }
  };

  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const term = search.toLowerCase();
    return (
      (l.recipient_email || '').toLowerCase().includes(term) ||
      (l.subject || '').toLowerCase().includes(term) ||
      (l.template_id || '').toLowerCase().includes(term) ||
      (l.status || '').toLowerCase().includes(term) ||
      (l.error_message || '').toLowerCase().includes(term)
    );
  });

  const isProviderReady = providerStatus ? Boolean(providerStatus.configured) : null;

  return (
    <SuperAdminShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1">
              <Mail className="w-4 h-4 text-[#0F172A]" />
              <span>Email & Notification Operations</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Email Delivery Logs & Transport Health
            </h1>
            <p className="text-sm text-[#475569] mt-1">
              Real-time SMTP / Resend delivery ledger from PostgreSQL <code className="font-mono text-xs">email_delivery_logs</code>.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              onClick={() => setShowTestComposer((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F172A] text-white rounded-lg text-xs font-semibold hover:bg-[#1E293B] transition-colors shadow-sm"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send Test Email</span>
            </button>
            <button
              onClick={fetchEmailLogs}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#0F172A] border border-[#E2E8F0] rounded-lg text-xs font-semibold hover:bg-[#F8FAFC] transition-colors shadow-sm disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Provider Readiness Banner */}
        {providerStatus && (
          <div
            className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${isProviderReady
              ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#14532D]'
              : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              }`}
          >
            <div className="flex items-start gap-2.5">
              {isProviderReady ? (
                <CheckCircle2 className="w-4 h-4 text-[#16A34A] mt-0.5 flex-shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-[#DC2626] mt-0.5 flex-shrink-0" />
              )}
              <div className="text-xs">
                <div className="font-semibold">
                  {isProviderReady
                    ? `Mail Transport CONFIGURED (${String(providerStatus.provider || 'smtp').toUpperCase()})`
                    : 'Mail Transport NOT CONFIGURED'}
                </div>
                <div className="opacity-85 mt-0.5">
                  {isProviderReady
                    ? `Sender: ${providerStatus.default_sender || 'Configured'} · Server: ${providerStatus.smtp_server ? `${providerStatus.smtp_server}:${providerStatus.smtp_port}` : 'api.resend.com'
                    }`
                    : providerStatus.reason || 'Configure MAIL_USERNAME & MAIL_PASSWORD (or RESEND_API_KEY) on backend.'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] font-mono">
              <Server className="w-3.5 h-3.5" />
              <span>{providerStatus.status}</span>
            </div>
          </div>
        )}

        {/* Metrics Summary */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              { label: 'Total Logged', val: summary.total ?? logs.length, key: 'ALL' },
              { label: 'Sent', val: summary.sent ?? 0, key: 'SENT' },
              { label: 'Failed', val: summary.failed ?? 0, key: 'FAILED' },
              { label: 'Not Configured', val: summary.not_configured ?? 0, key: 'NOT_CONFIGURED' },
              { label: 'Skipped (Pref)', val: summary.skipped ?? 0, key: 'SKIPPED_PREFERENCE' },
            ].map((item) => (
              <button
                key={item.key}
                onClick={() => setStatusFilter(item.key)}
                className={`text-left p-3.5 rounded-xl border transition-colors ${
                  statusFilter === item.key
                    ? 'bg-[#0F172A] text-white border-[#0F172A]'
                    : 'bg-white text-[#0F172A] border-[#E2E8F0] hover:bg-[#F8FAFC]'
                }`}
              >
                <div className="text-[11px] uppercase tracking-wider opacity-70">{item.label}</div>
                <div className="text-xl font-bold font-mono mt-1">{item.val}</div>
              </button>
            ))}
          </div>
        )}

        {/* Test Email Composer */}
        {showTestComposer && (
          <form
            onSubmit={handleSendTest}
            className="bg-white p-5 rounded-xl border border-[#E2E8F0] shadow-sm space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0F172A]">Dispatch Live Verification Email</h2>
              <button
                type="button"
                onClick={() => setShowTestComposer(false)}
                className="text-xs text-[#64748B] hover:text-[#0F172A]"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Recipient Email
                </label>
                <input
                  type="email"
                  required
                  placeholder="name@company.com"
                  value={testRecipient}
                  onChange={(e) => setTestRecipient(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#475569] mb-1">
                  Email Template ({templates.length || 'Approved'})
                </label>
                <select
                  value={testTemplateId}
                  onChange={(e) => setTestTemplateId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A] focus:outline-none focus:border-[#0F172A]"
                >
                  {templates.length > 0 ? (
                    templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.id} — {t.category}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="founder_welcome">founder_welcome</option>
                      <option value="auth_new_signin_detected">auth_new_signin_detected</option>
                      <option value="scan_completed">scan_completed</option>
                      <option value="support_inquiry_confirmation">support_inquiry_confirmation</option>
                    </>
                  )}
                </select>
              </div>
              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={sendingTest}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F172A] text-white rounded-lg text-xs font-semibold hover:bg-[#1E293B] disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{sendingTest ? 'Sending...' : 'Dispatch Sync Email'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {error && (
          <div className="p-4 bg-[#FEF2F2] border border-[#FEE2E2] rounded-xl text-xs text-[#991B1B] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Filter & Search Bar */}
        <div className="bg-white p-4 rounded-xl border border-[#E2E8F0] shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search recipient, template, subject, status, or error..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs focus:outline-none focus:border-[#0B0F17] text-[#0F172A]"
            />
          </div>
          <span className="text-xs text-[#94A3B8] font-mono">
            Showing {filtered.length} record{filtered.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Table */}
        <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F8FAFC] border-b border-[#E2E8F0] text-[#475569] font-mono uppercase text-[10px]">
                <tr>
                  <th className="px-5 py-3">Recipient</th>
                  <th className="px-4 py-3">Template & Subject</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Transport / Ref</th>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-12 text-center text-[#94A3B8]">
                      <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2 text-[#0F172A]" />
                      Querying email delivery logs...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-[#94A3B8]">
                      No email delivery records match the current filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((l) => {
                    const st = String(l.status || '').toUpperCase();
                    const isDelivered = st === 'DELIVERED' || st === 'SENT';
                    const isFailed = st === 'FAILED' || st === 'BOUNCED' || st === 'NOT_CONFIGURED';

                    return (
                      <tr key={l.id} className="hover:bg-[#F8FAFC] transition-colors align-top">
                        <td className="px-5 py-3.5 font-mono text-[#0F172A]">
                          <div>{l.recipient_email}</div>
                          {l.error_message && (
                            <div className="text-[11px] font-sans text-[#B91C1C] mt-1 max-w-xs break-words">
                              {l.error_message}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-[#0F172A]">
                            {l.subject || 'Transactional Notification'}
                          </div>
                          <div className="text-[11px] font-mono text-[#64748B] mt-0.5">
                            {l.template_id} · {l.category}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${isDelivered
                              ? 'bg-[#DCFCE7] text-[#166534]'
                              : isFailed
                                ? 'bg-[#FEE2E2] text-[#991B1B]'
                                : 'bg-[#FEF3C7] text-[#92400E]'
                              }`}
                          >
                            {isDelivered ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : isFailed ? (
                              <XCircle className="w-3 h-3" />
                            ) : (
                              <Clock className="w-3 h-3" />
                            )}
                            {st}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[#475569] text-[11px]">
                          <div>{l.provider || 'smtp'}</div>
                          {l.provider_message_id && (
                            <div className="text-[10px] text-[#94A3B8] truncate max-w-[160px]" title={l.provider_message_id}>
                              {l.provider_message_id}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-mono text-[#64748B] whitespace-nowrap">
                          {l.sent_at
                            ? new Date(l.sent_at).toLocaleString()
                            : l.created_at
                              ? new Date(l.created_at).toLocaleString()
                              : '—'}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          {!isDelivered && (
                            <button
                              onClick={() => handleRetry(l.id)}
                              disabled={retryingId === l.id}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-white border border-[#E2E8F0] rounded-md text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50"
                            >
                              <RotateCcw className={`w-3 h-3 ${retryingId === l.id ? 'animate-spin' : ''}`} />
                              <span>Retry</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </SuperAdminShell>
  );
}
