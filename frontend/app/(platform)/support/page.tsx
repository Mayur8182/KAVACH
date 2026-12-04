'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  LifeBuoy,
  MessageSquare,
  RefreshCw,
  Send,
  Settings,
  Shield,
  Ticket,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

function SupportCenterContent() {
  const searchParams = useSearchParams();
  const ticketQueryParam = searchParams.get('ticket');
  const [me, setMe] = useState<any>(null);
  const [tickets, setTickets] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);

  // New Ticket Form
  const [inquiryType, setInquiryType] = useState('technical_support');
  const [priority, setPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Reply composer
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const [userRes, tickRes] = await Promise.all([
        api.auth.me().catch(() => null),
        api.get('/api/v1/support/tickets').catch(() => ({ tickets: [] })),
      ]);
      if (userRes) setMe(userRes);
      const list = Array.isArray(tickRes?.tickets) ? tickRes.tickets : [];
      setTickets(list);
      if (list.length > 0) {
        const matched = ticketQueryParam
          ? list.find((t: any) => t.id === ticketQueryParam || t.ticket_code === ticketQueryParam)
          : null;
        if (matched) {
          setSelectedTicketId(matched.id);
        } else if (!selectedTicketId) {
          setSelectedTicketId(list[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTicketId, ticketQueryParam]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) || tickets[0] || null;

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (subject.trim().length < 3 || message.trim().length < 5) {
      toast.error('Please enter a subject and detailed description.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.support.createTicket({
        inquiry_type: inquiryType,
        priority,
        subject: subject.trim(),
        message: message.trim(),
      });
      toast.success(`Support ticket ${res?.ticket_code || ''} submitted.`);
      setSubject('');
      setMessage('');
      if (res?.ticket?.id) setSelectedTicketId(res.ticket.id);
      window.dispatchEvent(new CustomEvent('kavach:notifications-updated'));
      await loadTickets();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setReplying(true);
    try {
      await api.support.replyTicket(selectedTicket.id, replyText.trim());
      setReplyText('');
      toast.success('Follow-up sent to support team.');
      window.dispatchEvent(new CustomEvent('kavach:notifications-updated'));
      await loadTickets();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to post reply.');
    } finally {
      setReplying(false);
    }
  };

  return (
    <div className="kv-page">
      <div className="kv-hd">
        <div>
          <h1>Help &amp; Support Center</h1>
          <p className="kv-sub">
            Submit technical, security, or billing inquiries and track every reply live under your account.
            {me?.email ? ` Viewing tickets for ${me.email}.` : ''}
          </p>
        </div>
        <div className="kv-btns">
          {me?.is_superuser && (
            <Link href="/superadmin/support" className="kv-cta">
              <Shield size={15} /> Founder Reply Inbox
            </Link>
          )}
          <Link href="/settings?tab=profile" className="kv-out">
            <Settings size={15} /> Notification settings
          </Link>
          <button type="button" className="kv-out" onClick={loadTickets}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      <div className="kavach-stack-lg" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 420px) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
        {/* Left: Open New Support Request */}
        <section className="kv-card">
          <div className="kv-cardh">
            <div>
              <b>Open new support request</b>
              <p>Saved to your ticket history on the right and routed to the Kavach support team.</p>
            </div>
          </div>
          <form onSubmit={handleSubmitTicket} style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Topic</label>
              <KvSelect
                value={inquiryType}
                onChange={setInquiryType}
                ariaLabel="Support topic"
                style={{ width: '100%' }}
                options={[
                  { value: 'technical_support', label: 'Technical Support' },
                  { value: 'security_advisory', label: 'Security Advisory' },
                  { value: 'bug_report', label: 'Bug Report' },
                  { value: 'billing_plan', label: 'Billing & Plan' },
                  { value: 'mcp_integration', label: 'MCP Integration' },
                  { value: 'github_integration', label: 'GitHub Integration' },
                ]}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Priority</label>
              <KvSelect
                value={priority}
                onChange={(val) => setPriority(val as any)}
                ariaLabel="Priority"
                style={{ width: '100%' }}
                options={[
                  { value: 'LOW', label: 'LOW' },
                  { value: 'MEDIUM', label: 'MEDIUM' },
                  { value: 'HIGH', label: 'HIGH' },
                  { value: 'URGENT', label: 'URGENT' },
                ]}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Subject</label>
              <input
                type="text"
                required
                className="kv-in"
                placeholder="Brief summary of your question or issue"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Details</label>
              <textarea
                required
                rows={5}
                className="kv-in"
                style={{ height: 'auto', padding: '10px 12px', resize: 'vertical' }}
                placeholder="Share steps, repository, scan ID, or what you need help with..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>

            <button type="submit" disabled={submitting} className="kv-cta" style={{ width: '100%', justifyContent: 'center' }}>
              <Send size={14} /> {submitting ? 'Submitting…' : 'Submit support query'}
            </button>
          </form>
        </section>

        {/* Right: Your Support Tickets + Conversation Thread */}
        <section className="kv-card" style={{ overflow: 'hidden' }}>
          <div className="kv-cardh">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Ticket size={16} color="#4F46E5" />
              <b>Your support tickets ({tickets.length})</b>
            </div>
            <button type="button" className="kv-out" style={{ height: 34, fontSize: 12.5 }} onClick={loadTickets}>
              <RefreshCw size={13} /> Sync replies
            </button>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>Loading support tickets…</div>
          ) : tickets.length === 0 ? (
            <div style={{ padding: 48, textAlign: 'center', color: '#6B7280' }}>
              <LifeBuoy size={32} color="#9CA3AF" style={{ margin: '0 auto 10px' }} />
              <div style={{ fontSize: 14, fontWeight: 600, color: '#111827' }}>No support tickets yet</div>
              <p style={{ margin: '6px 0 0', fontSize: 13 }}>Submit a query on the left and track admin replies here in real time.</p>
            </div>
          ) : (
            <div className="kavach-stack-md" style={{ display: 'grid', gridTemplateColumns: 'minmax(220px, 280px) minmax(0, 1fr)', minHeight: 420 }}>
              {/* Ticket List */}
              <div style={{ borderRight: '1px solid #E5E7EB', maxHeight: 540, overflowY: 'auto' }}>
                {tickets.map((t) => {
                  const isSel = selectedTicket?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTicketId(t.id)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '12px 16px',
                        border: 0,
                        borderBottom: '1px solid #F0F1F5',
                        background: isSel ? '#F5F5FF' : '#fff',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span className="kv-mono" style={{ fontSize: 11, fontWeight: 700, color: '#4F46E5' }}>
                          {t.ticket_code}
                        </span>
                        <span
                          className={`kv-pill ${
                            t.status === 'RESOLVED' || t.status === 'CLOSED'
                              ? 'ok'
                              : t.status === 'IN_PROGRESS'
                              ? 'mu'
                              : 'wa'
                          }`}
                          style={{ fontSize: 10.5 }}
                        >
                          {t.status}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600, color: '#111827', marginTop: 4 }}>{t.subject}</div>
                      <div style={{ fontSize: 11.5, color: '#6B7280', marginTop: 2 }}>
                        {(t.replies || []).length} {(t.replies || []).length === 1 ? 'reply' : 'replies'} · {t.priority}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Conversation Thread */}
              {selectedTicket && (
                <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, paddingBottom: 12, borderBottom: '1px solid #E5E7EB' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span className="kv-chip">{selectedTicket.ticket_code}</span>
                        <span className="kv-chip">{selectedTicket.priority}</span>
                        <span className={`kv-pill ${selectedTicket.status === 'RESOLVED' ? 'ok' : 'wa'}`}>{selectedTicket.status}</span>
                      </div>
                      <h2 style={{ margin: '8px 0 0', fontSize: 16, fontWeight: 700 }}>{selectedTicket.subject}</h2>
                    </div>
                  </div>

                  <div style={{ padding: 14, background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: 10 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: '#6B7280', marginBottom: 4 }}>
                      You · {selectedTicket.created_at ? new Date(selectedTicket.created_at).toLocaleString() : ''}
                    </div>
                    <div style={{ fontSize: 13.5, color: '#111827', whiteSpace: 'pre-wrap' }}>{selectedTicket.message}</div>
                  </div>

                  {(selectedTicket.replies || []).length === 0 ? (
                    <div style={{ padding: 14, border: '1px dashed #D1D5DB', borderRadius: 10, fontSize: 12.5, color: '#6B7280', textAlign: 'center' }}>
                      <MessageSquare size={14} style={{ display: 'inline', marginRight: 6 }} />
                      Awaiting response from the Kavach support &amp; founder team.
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {selectedTicket.replies.map((r: any) => {
                        const isAdmin = String(r.sender_type || '').toUpperCase() === 'ADMIN';
                        return (
                          <div
                            key={r.id}
                            style={{
                              padding: 14,
                              borderRadius: 10,
                              border: `1px solid ${isAdmin ? '#C7D2FE' : '#E5E7EB'}`,
                              background: isAdmin ? '#EEF2FF' : '#FFFFFF',
                            }}
                          >
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                              <b style={{ fontSize: 12.5, color: isAdmin ? '#3730A3' : '#111827' }}>
                                {r.sender_name} {isAdmin ? '(Kavach Support)' : '(You)'}
                              </b>
                              <span style={{ fontSize: 11, color: '#6B7280' }}>
                                {r.created_at ? new Date(r.created_at).toLocaleString() : ''}
                              </span>
                            </div>
                            <div style={{ fontSize: 13.5, color: '#111827', whiteSpace: 'pre-wrap' }}>{r.message}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <form onSubmit={handleSendFollowUp} style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 'auto', paddingTop: 10, borderTop: '1px solid #E5E7EB' }}>
                    <textarea
                      rows={3}
                      className="kv-in"
                      style={{ height: 'auto', padding: '10px 12px', resize: 'vertical' }}
                      placeholder="Write a follow-up reply..."
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="submit" disabled={replying || !replyText.trim()} className="kv-cta">
                        <Send size={13} /> {replying ? 'Sending…' : 'Send reply'}
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function SupportPage() {
  return (
    <Suspense fallback={<div className="kv-page" style={{ minHeight: '60vh' }} />}>
      <SupportCenterContent />
    </Suspense>
  );
}
