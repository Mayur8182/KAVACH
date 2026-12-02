'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Headphones,
  RefreshCw,
  Mail,
  Send,
  Search,
  AlertTriangle,
  ExternalLink,
  Megaphone,
  CheckCircle2,
  Clock,
  MessageSquare,
} from 'lucide-react';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { KvSelect } from '@/components/redesign/KvSelect';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';

export default function SupportAndDiagnosticsPage() {
  const [activeTab, setActiveTab] = useState<'tickets' | 'announcements' | 'tenants'>('tickets');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Support Tickets State
  const [tickets, setTickets] = useState<any[]>([]);
  const [ticketCounts, setTicketCounts] = useState<Record<string, number>>({});
  const [ticketStatusFilter, setTicketStatusFilter] = useState('ALL');
  const [ticketSearch, setTicketSearch] = useState('');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyNextStatus, setReplyNextStatus] = useState<'IN_PROGRESS' | 'RESOLVED' | 'OPEN'>('IN_PROGRESS');
  const [sendingReply, setSendingReply] = useState(false);

  // Tenants & Announcements
  const [tenants, setTenants] = useState<any[]>([]);
  const [announcements, setAnnouncements] = useState<any[]>([]);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [priority, setPriority] = useState<'INFO' | 'WARNING' | 'CRITICAL'>('INFO');
  const [audience, setAudience] = useState<'ALL_TENANTS' | 'PRO_USERS' | 'ENTERPRISE'>('ALL_TENANTS');
  const [publishing, setPublishing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tRes, annRes, tenantRes] = await Promise.allSettled([
        api.superadmin.listSupportTickets({ status: ticketStatusFilter, search: ticketSearch, limit: 100 }),
        api.superadmin.listAnnouncements(25),
        api.superadmin.listTenants({ page_size: 50 }),
      ]);

      if (tRes.status === 'fulfilled' && tRes.value) {
        const list = tRes.value.tickets || [];
        setTickets(list);
        setTicketCounts(tRes.value.counts || {});
        if (list.length > 0 && !selectedTicketId) {
          setSelectedTicketId(list[0].id);
        }
      }
      if (annRes.status === 'fulfilled' && annRes.value?.announcements) {
        setAnnouncements(annRes.value.announcements);
      }
      if (tenantRes.status === 'fulfilled' && tenantRes.value) {
        const tv: any = tenantRes.value;
        const list = Array.isArray(tv) ? tv : tv.items || tv.tenants || [];
        setTenants(list);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load Support Center telemetry.');
    } finally {
      setLoading(false);
    }
  }, [ticketStatusFilter, ticketSearch, selectedTicketId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || tickets[0] || null;

  const handleReplySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const res = await api.superadmin.replySupportTicket(selectedTicket.id, {
        message: replyText.trim(),
        status: replyNextStatus,
      });
      const emailStatus = res?.email_result?.status;
      if (res?.email_result?.success) {
        toast.success(`Reply sent to ${selectedTicket.email}`, {
          description: `Ticket updated to ${replyNextStatus} · Email: ${emailStatus}`,
        });
      } else {
        toast.warning('Reply saved to ticket, but email delivery failed', {
          description: res?.email_result?.error || `Email status: ${emailStatus || 'NOT_CONFIGURED'}`,
        });
      }
      setReplyText('');
      await loadData();
    } catch (err: any) {
      toast.error('Failed to send reply', { description: err?.message || 'Unexpected error.' });
    } finally {
      setSendingReply(false);
    }
  };

  const handleStatusChange = async (ticketId: string, nextStatus: string) => {
    try {
      await api.superadmin.updateSupportTicket(ticketId, { status: nextStatus });
      toast.success(`Ticket status updated to ${nextStatus}`);
      await loadData();
    } catch (err: any) {
      toast.error('Failed to update status', { description: err?.message });
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      toast.error('Title and message are required.');
      return;
    }
    setPublishing(true);
    try {
      await api.superadmin.createAnnouncement({
        title: title.trim(),
        message: message.trim(),
        priority,
        target_audience: audience,
      });
      toast.success('Announcement published to database');
      setTitle('');
      setMessage('');
      loadData();
    } catch (err: any) {
      toast.error('Failed to publish announcement', { description: err?.message });
    } finally {
      setPublishing(false);
    }
  };

  return (
    <SuperAdminShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-6 border-b border-[#E2E8F0]">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#475569] mb-1">
              <Headphones className="w-4 h-4 text-[#0F172A]" />
              <span>Customer Support & Communications</span>
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
              Support Inbox, Inquiries & Broadcasts
            </h1>
            <p className="text-sm text-[#475569] mt-1">
              Manage every `/contact` and in-app support ticket, send direct email replies, and publish platform notices.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/superadmin/notifications"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#0F172A] border border-[#E2E8F0] rounded-lg text-xs font-semibold hover:bg-[#F8FAFC] shadow-sm"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email Delivery Logs</span>
            </Link>
            <button
              onClick={loadData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-[#0F172A] border border-[#E2E8F0] rounded-lg text-xs font-semibold hover:bg-[#F8FAFC] shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="flex items-center gap-2 border-b border-[#E2E8F0]">
          {[
            { id: 'tickets', label: `Support Tickets (${tickets.length})` },
            { id: 'announcements', label: `Broadcast Announcements (${announcements.length})` },
            { id: 'tenants', label: `Tenant Diagnostics (${tenants.length})` },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as any)}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
                activeTab === tab.id
                  ? 'border-[#0F172A] text-[#0F172A]'
                  : 'border-transparent text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="p-4 bg-[#FEF2F2] border border-[#FEE2E2] rounded-xl text-xs text-[#991B1B] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#EF4444] flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* TAB 1: SUPPORT TICKETS & CONTACT INQUIRIES */}
        {activeTab === 'tickets' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                {['ALL', 'OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'].map((st) => (
                  <button
                    key={st}
                    onClick={() => setTicketStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      ticketStatusFilter === st
                        ? 'bg-[#0F172A] text-white border-[#0F172A]'
                        : 'bg-white text-[#475569] border-[#E2E8F0] hover:bg-[#F8FAFC]'
                    }`}
                  >
                    {st}
                    {st !== 'ALL' && ticketCounts[st] !== undefined ? ` (${ticketCounts[st]})` : ''}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-[#94A3B8] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Search ticket code, email, or topic..."
                  value={ticketSearch}
                  onChange={(e) => setTicketSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 bg-white border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Ticket Queue */}
              <div className="lg:col-span-5 bg-white rounded-xl border border-[#E2E8F0] shadow-sm overflow-hidden">
                <div className="divide-y divide-[#F3F4F6] max-h-[640px] overflow-y-auto">
                  {tickets.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#64748B]">
                      No support inquiries or tickets match this filter.
                    </div>
                  ) : (
                    tickets.map((t) => {
                      const active = selectedTicket?.id === t.id;
                      return (
                        <button
                          key={t.id}
                          onClick={() => setSelectedTicketId(t.id)}
                          className={`w-full text-left p-4 transition-colors ${
                            active ? 'bg-[#F8FAFC]' : 'hover:bg-[#F8FAFC]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-mono text-[11px] font-bold text-[#0F172A]">
                              {t.ticket_code}
                            </span>
                            <span
                              className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${
                                t.status === 'RESOLVED' || t.status === 'CLOSED'
                                  ? 'bg-[#DCFCE7] text-[#166534]'
                                  : t.status === 'IN_PROGRESS'
                                  ? 'bg-[#DBEAFE] text-[#1E40AF]'
                                  : 'bg-[#FEF3C7] text-[#92400E]'
                              }`}
                            >
                              {t.status}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-[#0F172A] truncate">
                            {t.subject}
                          </div>
                          <div className="text-[11px] text-[#475569] mt-0.5 truncate">
                            {t.name} ({t.email})
                          </div>
                          <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mt-1.5 font-mono">
                            <span>{t.source === 'contact_page' ? '/contact' : '/support'}</span>
                            <span>{t.reply_count || 0} replies</span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Ticket Detail & Email Reply */}
              <div className="lg:col-span-7 bg-white rounded-xl border border-[#E2E8F0] shadow-sm p-5">
                {!selectedTicket ? (
                  <div className="h-full min-h-[240px] flex items-center justify-center text-xs text-[#64748B]">
                    Select a support ticket on the left to inspect or reply via email.
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-4 border-b border-[#E2E8F0]">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#F1F5F9] text-[#0F172A]">
                            {selectedTicket.ticket_code}
                          </span>
                          <span className="text-xs text-[#64748B] capitalize">
                            {String(selectedTicket.inquiry_type || '').replace(/_/g, ' ')}
                          </span>
                          <span className="text-[11px] font-mono text-[#64748B]">
                            · Priority: {selectedTicket.priority}
                          </span>
                        </div>
                        <h2 className="text-base font-bold text-[#0F172A] mt-1.5">
                          {selectedTicket.subject}
                        </h2>
                        <div className="text-xs text-[#475569] mt-1">
                          From <strong>{selectedTicket.name}</strong> ({selectedTicket.email})
                          {selectedTicket.company ? ` · ${selectedTicket.company}` : ''}
                          {selectedTicket.phone ? ` · ${selectedTicket.phone}` : ''}
                        </div>
                      </div>

                      <KvSelect
                        value={selectedTicket.status}
                        onChange={(val) => handleStatusChange(selectedTicket.id, val)}
                        ariaLabel="Ticket status"
                        height={34}
                        minWidth={150}
                        options={[
                          { value: 'OPEN', label: 'OPEN' },
                          { value: 'IN_PROGRESS', label: 'IN_PROGRESS' },
                          { value: 'RESOLVED', label: 'RESOLVED' },
                          { value: 'CLOSED', label: 'CLOSED' },
                        ]}
                      />
                    </div>

                    {/* Email Notification Delivery Proof */}
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2">
                      <span>Admin Inbox Email: <strong>{selectedTicket.admin_email_status}</strong></span>
                      <span>·</span>
                      <span>User Confirmation Email: <strong>{selectedTicket.requester_email_status}</strong></span>
                    </div>

                    {/* Original Query */}
                    <div className="p-4 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0]">
                      <div className="text-[11px] font-semibold text-[#475569] mb-1.5">
                        Initial Inquiry · {selectedTicket.created_at ? new Date(selectedTicket.created_at).toLocaleString() : ''}
                      </div>
                      <p className="text-xs text-[#0F172A] whitespace-pre-wrap leading-relaxed">
                        {selectedTicket.message}
                      </p>
                    </div>

                    {/* Thread Replies */}
                    {(selectedTicket.replies || []).length > 0 && (
                      <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                        {selectedTicket.replies.map((r: any) => (
                          <div
                            key={r.id}
                            className={`p-3 rounded-xl border text-xs ${
                              r.sender_type === 'ADMIN'
                                ? 'bg-[#F0F9FF] border-[#BAE6FD]'
                                : 'bg-white border-[#E2E8F0]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="font-semibold text-[#0F172A]">
                                {r.sender_name} ({r.sender_type})
                              </span>
                              <span className="font-mono text-[10px] text-[#64748B]">
                                Email: {r.email_status} · {r.created_at ? new Date(r.created_at).toLocaleString() : ''}
                              </span>
                            </div>
                            <p className="text-[#334155] whitespace-pre-wrap leading-relaxed">{r.message}</p>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Reply Form */}
                    <form onSubmit={handleReplySubmit} className="space-y-3 pt-2 border-t border-[#E2E8F0]">
                      <textarea
                        rows={3}
                        required
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={`Write reply to ${selectedTicket.email} (dispatched directly via email + saved to ticket)...`}
                        className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A]"
                      />
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="flex items-center gap-2 text-xs text-[#475569]">
                          <span>Update status after reply:</span>
                          <KvSelect
                            value={replyNextStatus}
                            onChange={(val) => setReplyNextStatus(val as any)}
                            ariaLabel="Post-reply status"
                            height={34}
                            minWidth={150}
                            options={[
                              { value: 'IN_PROGRESS', label: 'IN_PROGRESS' },
                              { value: 'RESOLVED', label: 'RESOLVED' },
                              { value: 'OPEN', label: 'OPEN' },
                            ]}
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={sendingReply || !replyText.trim()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F172A] text-white rounded-lg text-xs font-semibold hover:bg-[#1E293B] disabled:opacity-50"
                        >
                          <Send className="w-3.5 h-3.5" />
                          <span>{sendingReply ? 'Sending Reply Email...' : 'Send Email Reply'}</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ANNOUNCEMENTS */}
        {activeTab === 'announcements' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 shadow-sm">
              <div className="flex items-center gap-2 mb-4 pb-3 border-b border-[#E2E8F0]">
                <Megaphone className="w-4 h-4 text-[#0F172A]" />
                <h2 className="text-sm font-bold text-[#0F172A]">Publish Broadcast Notice</h2>
              </div>
              <form onSubmit={handlePublish} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#475569] mb-1">Announcement Title</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g., Scheduled Maintenance or Scanner Upgrade"
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#475569] mb-1">Message</label>
                  <textarea
                    rows={4}
                    required
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs text-[#0F172A]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <KvSelect
                    value={priority}
                    onChange={(val) => setPriority(val as any)}
                    ariaLabel="Announcement priority"
                    height={36}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'INFO', label: 'INFO' },
                      { value: 'WARNING', label: 'WARNING' },
                      { value: 'CRITICAL', label: 'CRITICAL' },
                    ]}
                  />
                  <KvSelect
                    value={audience}
                    onChange={(val) => setAudience(val as any)}
                    ariaLabel="Announcement audience"
                    height={36}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'ALL_TENANTS', label: 'ALL_TENANTS' },
                      { value: 'PRO_USERS', label: 'PRO_USERS' },
                      { value: 'ENTERPRISE', label: 'ENTERPRISE' },
                    ]}
                  />
                </div>
                <button
                  type="submit"
                  disabled={publishing}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F172A] text-white text-xs font-semibold rounded-lg hover:bg-[#1E293B] disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{publishing ? 'Publishing...' : 'Publish Announcement'}</span>
                </button>
              </form>
            </div>

            <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 shadow-sm">
              <div className="flex items-center justify-between mb-4 pb-3 border-b border-[#E2E8F0]">
                <h2 className="text-sm font-bold text-[#0F172A]">Published Notices</h2>
                <span className="text-xs font-mono text-[#94A3B8]">{announcements.length} total</span>
              </div>
              <div className="space-y-3 max-h-[380px] overflow-y-auto">
                {announcements.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No announcements published yet.</p>
                ) : (
                  announcements.map((a) => (
                    <div key={a.id} className="p-3 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-bold text-[#0F172A]">{a.title}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white border border-[#E2E8F0]">
                          {a.priority}
                        </span>
                      </div>
                      <p className="text-xs text-[#475569]">{a.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: TENANT DIAGNOSTICS */}
        {activeTab === 'tenants' && (
          <div className="bg-white rounded-xl border border-[#E2E8F0] p-6 shadow-sm">
            {tenants.length === 0 ? (
              <p className="text-xs text-[#64748B]">No tenants provisioned yet.</p>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {tenants.map((t) => {
                  const isActive = (t.status || '').toUpperCase() === 'ACTIVE';
                  return (
                    <div key={t.id} className="py-3.5 flex items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#0F172A]">{t.name}</span>
                          <span
                            className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded ${
                              isActive ? 'bg-[#DCFCE7] text-[#166534]' : 'bg-[#FEE2E2] text-[#991B1B]'
                            }`}
                          >
                            {isActive ? 'ACTIVE' : 'SUSPENDED'}
                          </span>
                        </div>
                        <div className="text-xs text-[#64748B] font-mono mt-0.5">
                          {t.slug} · {t.repository_count ?? 0} repos
                        </div>
                      </div>
                      <Link
                        href={`/superadmin/tenants/${t.id}`}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-white border border-[#E2E8F0] rounded-lg text-[#0F172A] hover:bg-[#F8FAFC]"
                      >
                        <span>Inspect</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </SuperAdminShell>
  );
}
