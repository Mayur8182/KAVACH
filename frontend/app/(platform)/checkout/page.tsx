'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, CreditCard, Lock } from 'lucide-react';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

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

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPlan = (searchParams.get('plan') || 'pro').toLowerCase() === 'team' ? 'team' : 'pro';
  const initialCycle = (searchParams.get('cycle') || 'monthly').toLowerCase() === 'annual' ? 'annual' : 'monthly';
  const initialAddons = (searchParams.get('addons') || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  const [selectedPlan, setSelectedPlan] = useState<'pro' | 'team'>(initialPlan);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>(initialCycle);
  const [selectedAddons] = useState<string[]>(initialAddons);
  const [serverQuote, setServerQuote] = useState<any>(null);
  const [useSavedCard, setUseSavedCard] = useState(false);

  const [overview, setOverview] = useState<any>(null);
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [cardName, setCardName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');
  const [billingCompany, setBillingCompany] = useState('');
  const [billingAddress, setBillingAddress] = useState('');
  const [taxId, setTaxId] = useState('');
  const [gateway, setGateway] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const isTeam = selectedPlan === 'team';
  const planName = serverQuote?.plan_tier ? `${serverQuote.plan_tier} plan` : isTeam ? 'Team plan' : 'Pro plan';
  const fallbackDue = isTeam
    ? (billingCycle === 'annual' ? 948 : 99)
    : (billingCycle === 'annual' ? 276 : 29);
  const amountDue: number =
    typeof serverQuote?.due_today_usd === 'number' ? serverQuote.due_today_usd : fallbackDue;
  const planPrice = `$${amountDue.toFixed(2)}`;
  const planCredits = serverQuote?.credits_label || (isTeam ? '10,000 / month' : '2,000 / month');
  const quoteLineItems: Array<{ id: string; label: string; monthly_usd: number | null }> =
    Array.isArray(serverQuote?.line_items) ? serverQuote.line_items : [];
  const hasSavedCard = Boolean(overview?.has_payment_method && overview?.payment_method);

  useEffect(() => {
    let active = true;
    api
      .request<any>('/api/v1/billing/quote', {
        method: 'POST',
        body: JSON.stringify({
          plan_tier: selectedPlan,
          billing_cycle: billingCycle,
          addon_ids: selectedAddons,
        }),
        skipAuth: true,
      })
      .then((res: any) => {
        if (!active) return;
        const q = res?.data ?? res;
        if (q && typeof q.due_today_usd === 'number') {
          setServerQuote(q);
        }
      })
      .catch(() => {
        // Fallback summary values shown cleanly while real checkout re-validates on backend
      });
    return () => {
      active = false;
    };
  }, [selectedPlan, billingCycle, selectedAddons]);

  useEffect(() => {
    api.get('/api/v1/billing/gateway-status').then(setGateway).catch(() => {});
    api.get('/api/v1/billing/overview')
      .then((ov: any) => {
        setOverview(ov);
        if (ov?.billing_name) setCardName((p) => p || ov.billing_name);
        if (ov?.billing_email) setBillingEmail((p) => p || ov.billing_email);
        if (ov?.billing_company) setBillingCompany((p) => p || ov.billing_company);
        if (ov?.billing_address) setBillingAddress((p) => p || ov.billing_address);
        if (ov?.tax_id) setTaxId((p) => p || ov.tax_id);
        if (ov?.has_payment_method && ov?.payment_method?.gateway_tokenized) {
          setUseSavedCard(true);
        }
      })
      .catch(() => {});
    api.auth
      .me()
      .then((u: any) => {
        if (u?.name) setCardName((prev) => prev || u.name);
        if (u?.email) setBillingEmail((prev) => prev || u.email);
      })
      .catch(() => {});
  }, []);

  const brand = detectBrand(cardNumber);

  const handleSaveCardOnly = async () => {
    setErrorMsg(null);
    if (!luhnValid(cardNumber)) {
      setErrorMsg('Please enter a valid card number (failed Luhn check).');
      return;
    }
    setIsProcessing(true);
    try {
      await api.post('/api/v1/billing/payment-method', {
        card_name: cardName,
        billing_email: billingEmail,
        card_number: cardNumber,
        exp: expiry,
        cvc,
        billing_company: billingCompany.trim() || null,
        billing_address: billingAddress.trim() || null,
        tax_id: taxId.trim() || null,
      });
      toast.success('Card validated and saved to billing profile.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      router.push('/settings/billing');
    } catch (err: any) {
      const msg = err?.message || err?.response?.data?.detail || 'Card validation failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!useSavedCard && !luhnValid(cardNumber)) {
      setErrorMsg('Invalid card number (failed Luhn check).');
      return;
    }
    setIsProcessing(true);
    try {
      const appliedAddonIds: string[] = Array.isArray(serverQuote?.selected_addons)
        ? serverQuote.selected_addons.map((a: any) => a.id)
        : selectedAddons;
      const res: any = await api.post('/api/v1/billing/checkout', {
        plan_tier: isTeam ? 'Team' : 'Pro',
        billing_cycle: billingCycle,
        addon_ids: appliedAddonIds,
        use_saved_card: useSavedCard,
        card_name: cardName,
        billing_email: billingEmail,
        card_number: useSavedCard ? '' : cardNumber,
        exp: useSavedCard ? '' : expiry,
        cvc: useSavedCard ? '' : cvc,
        billing_company: billingCompany.trim() || null,
        billing_address: billingAddress.trim() || null,
        tax_id: taxId.trim() || null,
      });
      toast.success(res?.message || `Upgraded to ${isTeam ? 'Team' : 'Pro'} plan.`);
      window.dispatchEvent(new Event('kavach:billing-updated'));
      router.push('/settings/billing');
    } catch (err: any) {
      const msg = err?.message || err?.response?.data?.detail || 'Payment failed';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="kv-page">
      <KvBackButton
        href="/settings/billing"
        label="Back to billing"
        trail={[
          { label: 'Settings', href: '/settings' },
          { label: 'Billing', href: '/settings/billing' },
          { label: 'Checkout' },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>Secure checkout</h1>
          <p className="kv-sub">
            Luhn-verified payment method and live processor billing for {planName}.
          </p>
        </div>
        {gateway && (
          <span className={`kv-pill ${gateway.configured ? 'ok' : 'wa'}`}>
            {gateway.configured
              ? `${String(gateway.provider || 'Gateway').toUpperCase()} · ${gateway.mode}`
              : 'Gateway: NOT CONFIGURED'}
          </span>
        )}
      </div>

      {gateway && !gateway.configured && (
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
          <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <div>
            <b>Payment processor NOT CONFIGURED:</b> {gateway.message} You can still Luhn-validate and save your billing card, while live paid charges require Stripe or Razorpay API keys.
          </div>
        </div>
      )}

      {errorMsg && (
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 10,
            padding: '12px 16px',
            borderRadius: 12,
            background: '#FEF2F2',
            border: '1px solid #FECACA',
            color: '#991B1B',
            fontSize: 13,
          }}
        >
          <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="kv-dgrid">
        <section className="kv-card">
          <div className="kv-cardh">
            <b>Plan &amp; payment details</b>
            <span className="kv-chip">
              <CreditCard size={13} /> {useSavedCard && hasSavedCard ? overview.payment_method.brand : brand}
            </span>
          </div>

          <form onSubmit={handlePay} style={{ padding: 22, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Plan tier</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  {(['pro', 'team'] as const).map((tier) => (
                    <button
                      key={tier}
                      type="button"
                      onClick={() => setSelectedPlan(tier)}
                      className={selectedPlan === tier ? 'kv-cta' : 'kv-out'}
                      style={{ flex: 1, justifyContent: 'center', height: 38 }}
                    >
                      {tier === 'pro' ? 'Pro ($29/mo)' : 'Team ($99/mo)'}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>Billing cycle</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('monthly')}
                    className={billingCycle === 'monthly' ? 'kv-cta' : 'kv-out'}
                    style={{ flex: 1, justifyContent: 'center', height: 38 }}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycle('annual')}
                    className={billingCycle === 'annual' ? 'kv-cta' : 'kv-out'}
                    style={{ flex: 1, justifyContent: 'center', height: 38 }}
                  >
                    Annual (-20%)
                  </button>
                </div>
              </div>
            </div>

            {hasSavedCard && (
              <div style={{ padding: 12, borderRadius: 10, border: '1px solid #E5E7EB', background: '#F9FAFB', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="radio"
                    checked={useSavedCard}
                    onChange={() => setUseSavedCard(true)}
                  />
                  <span>
                    Use saved card: {overview.payment_method.brand} ···· {overview.payment_method.last4} (exp {overview.payment_method.exp})
                  </span>
                </label>
                {useSavedCard && !overview.payment_method.gateway_tokenized && (
                  <div style={{ fontSize: 12, color: '#92400E', paddingLeft: 22 }}>
                    Note: This card was saved as Luhn metadata without a Stripe PaymentMethod token; enter full card details below to charge a live gateway.
                  </div>
                )}
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
                  <input
                    type="radio"
                    checked={!useSavedCard}
                    onChange={() => setUseSavedCard(false)}
                  />
                  <span>Enter a new credit / debit card</span>
                </label>
              </div>
            )}

            {!useSavedCard && (
              <>
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                    Card number
                  </label>
                  <div
                    style={{
                      height: 44,
                      border: '1px solid #D1D5DB',
                      borderRadius: 10,
                      padding: '0 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      background: '#fff',
                    }}
                  >
                    <input
                      type="text"
                      required
                      placeholder="1234 5678 9012 3456"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                      style={{
                        fontFamily: 'monospace',
                        fontSize: 14,
                        border: 'none',
                        outline: 'none',
                        width: '82%',
                      }}
                    />
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#4B5563' }}>{brand}</span>
                  </div>
                </div>

                <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                      Expiry (MM/YY)
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="MM/YY"
                      maxLength={5}
                      className="kv-in"
                      value={expiry}
                      onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                      style={{ fontFamily: 'monospace' }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                      CVC
                    </label>
                    <input
                      type="password"
                      required
                      placeholder={brand === 'AMEX' ? '4 digits' : '3 digits'}
                      maxLength={4}
                      className="kv-in"
                      value={cvc}
                      onChange={(e) => setCvc(e.target.value.replace(/\D/g, ''))}
                      style={{ fontFamily: 'monospace' }}
                    />
                  </div>
                </div>
              </>
            )}

            <div className="kavach-grid-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Cardholder name
                </label>
                <input
                  type="text"
                  required
                  className="kv-in"
                  value={cardName}
                  onChange={(e) => setCardName(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Billing email
                </label>
                <input
                  type="email"
                  required
                  className="kv-in"
                  value={billingEmail}
                  onChange={(e) => setBillingEmail(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Company (optional)
                </label>
                <input
                  type="text"
                  className="kv-in"
                  value={billingCompany}
                  onChange={(e) => setBillingCompany(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                  Tax ID / GST (optional)
                </label>
                <input
                  type="text"
                  className="kv-in"
                  value={taxId}
                  onChange={(e) => setTaxId(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
                Billing address (optional)
              </label>
              <input
                type="text"
                className="kv-in"
                placeholder="Street, City, Country"
                value={billingAddress}
                onChange={(e) => setBillingAddress(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
              <button
                type="submit"
                disabled={isProcessing}
                className="kv-cta"
                style={{ flex: 1, justifyContent: 'center' }}
              >
                <Lock size={14} />
                {isProcessing ? 'Processing…' : `Pay ${planPrice} & upgrade`}
              </button>
              {!useSavedCard && (
                <button
                  type="button"
                  disabled={isProcessing}
                  className="kv-out"
                  onClick={handleSaveCardOnly}
                >
                  Validate &amp; save card
                </button>
              )}
            </div>
          </form>
        </section>

        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Order summary</b>
            </div>
            {quoteLineItems.length > 0 ? (
              quoteLineItems.map((item) => (
                <div key={item.id} className="kv-kv">
                  <span>{item.label}</span>
                  <b>{item.monthly_usd === null ? 'Custom' : `$${Number(item.monthly_usd).toFixed(2)}/mo`}</b>
                </div>
              ))
            ) : (
              <div className="kv-kv">
                <span>{planName}</span>
                <b>{billingCycle === 'annual' ? `${planPrice}/yr` : `${planPrice}/mo`}</b>
              </div>
            )}
            <div className="kv-kv">
              <span>Credit allocation</span>
              <b>{planCredits}</b>
            </div>
            <div className="kv-kv">
              <span>Billing cycle</span>
              <b style={{ textTransform: 'capitalize' }}>{billingCycle}</b>
            </div>
            <div className="kv-kv">
              <span>Total due today</span>
              <b data-testid="checkout-total-due" style={{ fontSize: 18 }}>{planPrice}</b>
            </div>
            <div style={{ padding: '12px 20px', fontSize: 12.5, color: '#6B7280', lineHeight: 1.5 }}>
              <CheckCircle2 size={13} color="#16A34A" style={{ display: 'inline', marginRight: 6, verticalAlign: 'text-bottom' }} />
              Card numbers are Luhn-checked before gateway submission; raw card PANs and CVCs are never stored in our database.
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense fallback={<div className="kv-page">Loading checkout…</div>}>
      <CheckoutContent />
    </Suspense>
  );
}
