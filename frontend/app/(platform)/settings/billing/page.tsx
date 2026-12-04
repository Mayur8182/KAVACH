'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { getAuthToken } from '@/lib/auth/token';
import { toast } from '@/lib/toast';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

const API_BASE = typeof window !== 'undefined' ? '' : (process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:8000');

function detectBrand(cardNum: string): string {
  const d = cardNum.replace(/[\s-]/g, '');
  if (!d) return 'CARD';
  if (d.startsWith('4')) return 'VISA';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(d)) return 'MASTERCARD';
  if (/^(34|37)/.test(d)) return 'AMEX';
  if (/^(6011|65|64[4-9])/.test(d)) return 'DISCOVER';
  return 'CARD';
}

function formatCardNumber(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 19);
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiry(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}/${digits.slice(2)}`;
}

function luhnValid(raw: string): boolean {
  const d = raw.replace(/[\s-]/g, '');
  if (!/^\d{13,19}$/.test(d) || new Set(d).size === 1) return false;
  let sum = 0;
  for (let i = d.length - 1, alt = false; i >= 0; i--, alt = !alt) {
    let n = parseInt(d[i], 10);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export default function SettingsBillingPage() {
  const [overview, setOverview] = useState<any | null>(null);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Billing profile state
  const [billingName, setBillingName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [billingCompany, setBillingCompany] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [taxId, setTaxId] = useState('');
  const [autoRenew, setAutoRenew] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);

  // Card modal state
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [cardNumber, setCardNumber] = useState('');
  const [cardExp, setCardExp] = useState('');
  const [cardCvc, setCardCvc] = useState('');
  const [cardHolderName, setCardHolderName] = useState('');
  const [cardBillingEmail, setCardBillingEmail] = useState('');
  const [savingCard, setSavingCard] = useState(false);
  const [actionBusy, setActionBusy] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, inv, tx] = await Promise.all([
        api.get('/api/v1/billing/overview'),
        api.get('/api/v1/billing/invoices'),
        api.get('/api/v1/billing/transactions?limit=15'),
      ]);
      setOverview(ov);
      setInvoices(Array.isArray(inv) ? inv : []);
      setTransactions(Array.isArray(tx) ? tx : []);
      if (ov) {
        setBillingName(ov.billing_name || '');
        setBillingEmail(ov.billing_email || '');
        setBillingCompany(ov.billing_company || '');
        setBillingAddress(ov.billing_address || '');
        setTaxId(ov.tax_id || '');
        setAutoRenew(ov.auto_renew ?? true);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load billing records.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const downloadInvoiceFile = async (urlPath: string, fallbackName: string) => {
    try {
      const token = getAuthToken();
      const res = await fetch(`${API_BASE}${urlPath}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j?.detail || `Download failed (${res.status})`);
      }
      const blob = await res.blob();
      const cd = res.headers.get('Content-Disposition') || '';
      const m = cd.match(/filename="?([^"]+)"?/);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = m ? m[1] : fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err: any) {
      toast.error(err?.message || 'Download failed');
    }
  };

  const handleSaveCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!luhnValid(cardNumber)) {
      toast.error('Invalid card number (failed Luhn checksum check).');
      return;
    }
    setSavingCard(true);
    try {
      await api.post('/api/v1/billing/payment-method', {
        card_number: cardNumber,
        exp: cardExp,
        cvc: cardCvc,
        card_name: cardHolderName.trim() || billingName,
        billing_email: cardBillingEmail.trim() || billingEmail,
        billing_company: billingCompany.trim() || null,
        billing_address: billingAddress.trim() || null,
        tax_id: taxId.trim() || null,
      });
      toast.success('Payment card verified and saved.');
      setCardModalOpen(false);
      setCardNumber('');
      setCardExp('');
      setCardCvc('');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save payment card.');
    } finally {
      setSavingCard(false);
    }
  };

  const handleRemoveCard = async () => {
    if (!window.confirm('Remove the saved payment card from your billing account?')) return;
    setActionBusy('remove_card');
    try {
      await api.delete('/api/v1/billing/payment-method');
      toast.success('Saved payment card removed.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Could not remove card.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await api.patch('/api/v1/billing/profile', {
        billing_name: billingName.trim() || null,
        billing_email: billingEmail.trim() || null,
        billing_company: billingCompany.trim() || null,
        billing_address: billingAddress.trim() || null,
        tax_id: taxId.trim() || null,
        auto_renew: autoRenew,
      });
      toast.success('Billing details saved.');
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update billing profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSubscriptionAction = async (action: 'cancel' | 'resume' | 'downgrade') => {
    const confirmText =
      action === 'cancel'
        ? 'Cancel your paid subscription renewal? Remaining credits stay active until cycle end.'
        : action === 'downgrade'
          ? 'Downgrade to the Free tier (100 credits)?'
          : 'Resume automatic renewal for your current subscription?';
    if (!window.confirm(confirmText)) return;

    setActionBusy(action);
    try {
      const endpoint =
        action === 'cancel'
          ? '/api/v1/billing/cancel'
          : action === 'resume'
            ? '/api/v1/billing/resume'
            : '/api/v1/billing/downgrade';
      const res: any = await api.post(endpoint, {});
      toast.success(res?.message || 'Subscription updated.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      loadData();
    } catch (err: any) {
      toast.error(err?.message || 'Subscription update failed.');
    } finally {
      setActionBusy(null);
    }
  };

  const hasCard = Boolean(overview?.has_payment_method && overview?.payment_method);
  const pctUsed = Math.min(100, Math.max(0, overview?.usage_percent || 0));

  return (
    <div className="kv-page">
      <KvBackButton
        href="/settings?tab=billing"
        label="Back to settings"
        trail={[
          { label: 'Settings', href: '/settings' },
          { label: 'Billing & Cards' },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>Billing, Cards &amp; Invoices</h1>
          <p className="kv-sub">Manage your plan, Luhn-verified card metadata, billing address, credits, and PDF statements.</p>
        </div>
        <div className="kv-btns">
          <button type="button" className="kv-out" onClick={loadData}>
            <RefreshCw size={14} /> Refresh
          </button>
          <Link href="/pricing" className="kv-out">
            Compare plans
          </Link>
          <Link href="/checkout?plan=pro" className="kv-cta">
            Upgrade / Checkout
          </Link>
        </div>
      </div>

      {overview?.payment_gateway && !overview.payment_gateway.configured && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '12px 16px',
            borderRadius: 12,
            background: '#FFFBEB',
            border: '1px solid #FDE68A',
            color: '#92400E',
            fontSize: 13,
          }}
        >
          <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <b>Payment processor NOT CONFIGURED:</b> {overview.payment_gateway.message} You can still Luhn-verify and store card metadata &amp; billing details, while live paid charges require Stripe or Razorpay credentials.
          </div>
        </div>
      )}

      {error && (
        <div style={{ padding: '12px 16px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 12, color: '#991B1B', fontSize: 13 }}>
          {error}
        </div>
      )}

      <div className="kv-dgrid">
        {/* Subscription & Credits */}
        <section className="kv-card">
          <div className="kv-cardh">
            <b>Current subscription</b>
            <span className={`kv-pill ${overview?.status === 'Active' ? 'ok' : overview?.status === 'Cancelled' ? 'er' : 'mu'}`}>
              {overview?.status || (loading ? 'Loading' : 'Trial')}
            </span>
          </div>
          <div className="kv-kv">
            <span>Plan &amp; cycle</span>
            <b>{overview ? `${overview.plan_tier} · ${(overview.billing_cycle || 'monthly').toUpperCase()}` : '—'}</b>
          </div>
          <div className="kv-kv">
            <span>Credits balance</span>
            <b>{overview ? `${overview.remaining_credits} / ${overview.total_credits} remaining` : '—'}</b>
          </div>
          <div style={{ padding: '10px 20px', borderBottom: '1px solid #F3F4F6' }}>
            <div style={{ height: 7, background: '#E5E7EB', borderRadius: 999, overflow: 'hidden' }}>
              <div style={{ width: `${pctUsed}%`, height: '100%', background: pctUsed > 85 ? '#DC2626' : '#4F46E5' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, fontSize: 12, color: '#6B7280' }}>
              <span>{overview?.consumed_credits ?? 0} credits used ({pctUsed}%)</span>
              <span>Resets in {overview?.days_until_reset ?? '—'} days</span>
            </div>
          </div>
          <div className="kv-kv">
            <span>Payment processor</span>
            <b>{overview?.payment_gateway?.configured ? `${overview.payment_gateway.provider} (${overview.payment_gateway.mode})` : 'NOT CONFIGURED'}</b>
          </div>
          <div className="kv-kv">
            <span>Auto-renewal</span>
            <b>{overview?.auto_renew ? 'Enabled' : 'Disabled'}</b>
          </div>
          <div style={{ padding: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href={`/checkout?plan=${overview?.plan_tier === 'Team' ? 'team' : 'pro'}`} className="kv-cta">
              Upgrade / Change plan
            </Link>
            {overview?.status === 'Cancelled' && (
              <button
                type="button"
                className="kv-out"
                disabled={actionBusy !== null}
                onClick={() => handleSubscriptionAction('resume')}
              >
                <RotateCcw size={13} /> {actionBusy === 'resume' ? 'Resuming…' : 'Resume renewal'}
              </button>
            )}
            {overview?.plan_tier && overview.plan_tier !== 'Free' && overview.status !== 'Cancelled' && (
              <button
                type="button"
                className="kv-out dng"
                disabled={actionBusy !== null}
                onClick={() => handleSubscriptionAction('cancel')}
              >
                {actionBusy === 'cancel' ? 'Cancelling…' : 'Cancel subscription'}
              </button>
            )}
            {overview?.plan_tier && overview.plan_tier !== 'Free' && (
              <button
                type="button"
                className="kv-out"
                disabled={actionBusy !== null}
                onClick={() => handleSubscriptionAction('downgrade')}
              >
                {actionBusy === 'downgrade' ? 'Switching…' : 'Downgrade to Free'}
              </button>
            )}
          </div>
        </section>

        {/* Payment Method / Card */}
        <section className="kv-card">
          <div className="kv-cardh">
            <b>Payment card</b>
            <button
              type="button"
              className="kv-out"
              style={{ height: 34, padding: '0 12px' }}
              onClick={() => {
                setCardHolderName(overview?.billing_name || billingName || '');
                setCardBillingEmail(overview?.billing_email || billingEmail || '');
                setCardModalOpen(true);
              }}
            >
              <CreditCard size={13} /> {hasCard ? 'Replace card' : 'Add card'}
            </button>
          </div>
          {hasCard ? (
            <>
              <div className="kv-kv">
                <span>Stored card</span>
                <b>{overview.payment_method.brand} ···· {overview.payment_method.last4}</b>
              </div>
              <div className="kv-kv">
                <span>Expiry</span>
                <b>{overview.payment_method.exp}</b>
              </div>
              <div className="kv-kv">
                <span>Cardholder</span>
                <b>{overview.billing_name || '—'}</b>
              </div>
              <div className="kv-kv">
                <span>Gateway tokenization</span>
                <b>
                  {overview.payment_method.gateway_tokenized ? (
                    <span className="kv-pill ok"><CheckCircle2 size={12} /> Ready for instant charge</span>
                  ) : (
                    <span className="kv-pill mu">Luhn metadata stored</span>
                  )}
                </b>
              </div>
              <div style={{ padding: 16, display: 'flex', gap: 10 }}>
                <button
                  type="button"
                  className="kv-out dng"
                  disabled={actionBusy === 'remove_card'}
                  onClick={handleRemoveCard}
                >
                  <Trash2 size={13} /> {actionBusy === 'remove_card' ? 'Removing…' : 'Remove card'}
                </button>
              </div>
            </>
          ) : (
            <div style={{ padding: 28, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
              <CreditCard size={24} color="#9CA3AF" style={{ margin: '0 auto 8px' }} />
              No payment card saved yet. Click <b>Add card</b> to Luhn-verify and attach your card.
            </div>
          )}
        </section>
      </div>

      {/* Billing Contact & Address */}
      <section className="kv-card">
        <div className="kv-cardh">
          <b style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Building2 size={15} /> Billing Contact, Company &amp; Tax Details
          </b>
        </div>
        <form onSubmit={handleSaveProfile} className="kavach-grid-2" style={{ padding: 20, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Billing contact name</label>
            <input type="text" className="kv-in" value={billingName} onChange={(e) => setBillingName(e.target.value)} placeholder="e.g. Mayur Bharvad" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Billing email</label>
            <input type="email" className="kv-in" value={billingEmail} onChange={(e) => setBillingEmail(e.target.value)} placeholder="billing@company.com" />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Company / Organization</label>
            <input type="text" className="kv-in" value={billingCompany} onChange={(e) => setBillingCompany(e.target.value)} placeholder="Acme Security Pvt. Ltd." />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Tax ID / GST / VAT (optional)</label>
            <input type="text" className="kv-in" value={taxId} onChange={(e) => setTaxId(e.target.value)} placeholder="e.g. 27AABCU9603R1ZM" />
          </div>
          <div style={{ gridColumn: '1 / -1' }}>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 5 }}>Billing address</label>
            <input type="text" className="kv-in" value={billingAddress} onChange={(e) => setBillingAddress(e.target.value)} placeholder="Street, City, State, Postal Code, Country" />
          </div>
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingTop: 4 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
              <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} />
              <span>Enable automatic subscription renewal</span>
            </label>
            <button type="submit" disabled={savingProfile} className="kv-cta">
              {savingProfile ? 'Saving…' : 'Save billing profile'}
            </button>
          </div>
        </form>
      </section>

      <div className="kv-dgrid">
        {/* Invoices */}
        <section className="kv-card">
          <div className="kv-cardh">
            <b>Invoices &amp; statements</b>
            {invoices.length > 0 && (
              <button
                type="button"
                className="kv-out"
                style={{ height: 34, padding: '0 10px' }}
                onClick={() => downloadInvoiceFile('/api/v1/billing/invoices/download-all', 'kavach_invoices.zip')}
              >
                <Download size={13} /> Download ZIP
              </button>
            )}
          </div>
          {loading ? (
            <div style={{ padding: 24, color: '#6B7280', fontSize: 13 }}>Loading invoices…</div>
          ) : invoices.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
              <ShieldCheck size={24} color="#9CA3AF" style={{ margin: '0 auto 8px' }} />
              No paid invoices generated yet.
            </div>
          ) : (
            invoices.map((inv) => (
              <div key={inv.id} className="kv-kv">
                <div>
                  <b>{inv.invoice_number}</b>
                  <div style={{ fontSize: 12, color: '#6B7280' }}>{inv.description} · {inv.date}</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <b>{inv.amount}</b>
                  <button
                    type="button"
                    className="kv-out"
                    style={{ height: 32, padding: '0 10px' }}
                    onClick={() => downloadInvoiceFile(inv.pdf_url, `${inv.invoice_number}.pdf`)}
                  >
                    <Download size={12} /> PDF
                  </button>
                </div>
              </div>
            ))
          )}
        </section>

        {/* Credit Transactions */}
        <section className="kv-card">
          <div className="kv-cardh">
            <b>Recent credit ledger</b>
            <Link href="/settings?tab=usage" className="kv-out" style={{ height: 32, padding: '0 10px', fontSize: 12 }}>
              Full ledger
            </Link>
          </div>
          {loading ? (
            <div style={{ padding: 24, color: '#6B7280', fontSize: 13 }}>Loading transactions…</div>
          ) : transactions.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
              No credit events recorded yet.
            </div>
          ) : (
            transactions.map((tx) => (
              <div key={tx.id} className="kv-kv">
                <div>
                  <b>{tx.activity}</b>
                  <div style={{ fontSize: 12, color: '#6B7280' }}>{tx.date} · {tx.activity_type}</div>
                </div>
                <b style={{ color: tx.amount >= 0 ? '#16A34A' : '#111827' }}>
                  {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                </b>
              </div>
            ))
          )}
        </section>
      </div>

      {/* Add/Replace Card Modal */}
      {cardModalOpen && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(17,24,39,.45)', zIndex: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
          <div className="kv-card" style={{ width: '100%', maxWidth: 460, padding: 22 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <b style={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 8 }}>
                <CreditCard size={16} /> Save payment card ({detectBrand(cardNumber)})
              </b>
              <button type="button" className="kv-ib" onClick={() => setCardModalOpen(false)}><X size={15} /></button>
            </div>
            <form onSubmit={handleSaveCard} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Card number</label>
                <input
                  type="text"
                  required
                  className="kv-in"
                  style={{ fontFamily: 'monospace' }}
                  placeholder="1234 5678 9012 3456"
                  value={cardNumber}
                  onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                />
              </div>
              <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Expiry (MM/YY)</label>
                  <input
                    type="text"
                    required
                    maxLength={5}
                    className="kv-in"
                    style={{ fontFamily: 'monospace' }}
                    placeholder="MM/YY"
                    value={cardExp}
                    onChange={(e) => setCardExp(formatExpiry(e.target.value))}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>CVC</label>
                  <input
                    type="password"
                    required
                    maxLength={4}
                    className="kv-in"
                    style={{ fontFamily: 'monospace' }}
                    placeholder={detectBrand(cardNumber) === 'AMEX' ? '4 digits' : '3 digits'}
                    value={cardCvc}
                    onChange={(e) => setCardCvc(e.target.value.replace(/\D/g, ''))}
                  />
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Cardholder name</label>
                <input type="text" required className="kv-in" value={cardHolderName} onChange={(e) => setCardHolderName(e.target.value)} />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Billing email</label>
                <input type="email" required className="kv-in" value={cardBillingEmail} onChange={(e) => setCardBillingEmail(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
                <button type="button" className="kv-out" onClick={() => setCardModalOpen(false)}>Cancel</button>
                <button type="submit" disabled={savingCard} className="kv-cta">{savingCard ? 'Validating…' : 'Verify & save card'}</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
