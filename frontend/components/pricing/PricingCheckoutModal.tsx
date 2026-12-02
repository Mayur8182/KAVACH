'use client';

/**
 * PricingCheckoutModal.tsx — In-Page Split-Screen Checkout Modal
 *
 * Opens directly on /pricing (matching Book Demo / Feedback split dialog — zero sidebar navigation):
 * - Left white panel: KavachLogo, plan summary & honest gateway status (NOT CONFIGURED if keys unset)
 * - Right #F7F5F0 panel (pure #FFFFFF + CelebrationOverlay on completion):
 *   - Server-calculated quote line items & due-today total
 *   - Real Luhn-checked card form / saved card support
 *   - Real POST /api/v1/billing/checkout and /api/v1/billing/payment-method (zero fake success)
 */

import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { AlertCircle, CheckCircle2, CreditCard, Loader2, Lock, X } from 'lucide-react';
import { api } from '@/lib/api/client';
import { getAuthToken } from '@/lib/auth/token';
import { toast } from '@/lib/toast';
import { KavachLogo } from '@/components/common/KavachLogo';
import { CelebrationOverlay, FloatingSuccessPopup } from '@/components/common/CelebrationOverlay';
import type { ServerQuoteData } from './PricingSummaryCard';

export interface PricingCheckoutModalProps {
  isOpen: boolean;
  quote: ServerQuoteData | null;
  selectedAddonIds: string[];
  onClose: () => void;
  onSuccess?: () => void;
}

function detectBrand(cardNum: string): string {
  const d = cardNum.replace(/[\s-]/g, '');
  if (!d) return 'Card';
  if (d.startsWith('4')) return 'Visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)/.test(d)) return 'Mastercard';
  if (/^(34|37)/.test(d)) return 'Amex';
  if (/^(6011|65|64[4-9])/.test(d)) return 'Discover';
  return 'Card';
}

function formatCardNumber(raw: string): string {
  return raw
    .replace(/\D/g, '')
    .slice(0, 19)
    .replace(/(\d{4})(?=\d)/g, '$1 ');
}

function formatExpiry(raw: string): string {
  const d = raw.replace(/\D/g, '').slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}/${d.slice(2)}`;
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

function formatUsd(val: number | null): string {
  if (val === null || val === undefined) return 'Custom';
  return Number.isInteger(val) ? `$${val}` : `$${val.toFixed(2)}`;
}

export const PricingCheckoutModal: React.FC<PricingCheckoutModalProps> = ({
  isOpen,
  quote,
  selectedAddonIds,
  onClose,
  onSuccess,
}) => {
  const [mounted, setMounted] = useState(false);
  const [hasToken, setHasToken] = useState(false);
  const [gateway, setGateway] = useState<any>(null);
  const [overview, setOverview] = useState<any>(null);

  const [useSavedCard, setUseSavedCard] = useState(false);
  const [cardNumber, setCardNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [cvc, setCvc] = useState('');
  const [cardName, setCardName] = useState('');
  const [billingEmail, setBillingEmail] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completed, setCompleted] = useState<{
    plan_tier: string;
    invoice_number?: string;
    total_credits?: number;
  } | null>(null);
  const [showPopup, setShowPopup] = useState(true);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setCompleted(null);
    setShowPopup(true);

    const tok = getAuthToken();
    setHasToken(Boolean(tok));

    api
      .request<any>('/api/v1/billing/gateway-status', { method: 'GET', skipAuth: true })
      .then((res: any) => setGateway(res?.data ?? res))
      .catch(() => setGateway(null));

    if (tok) {
      api
        .request<any>('/api/v1/billing/overview', {
          method: 'GET',
          skipAuthRedirect: true,
        })
        .then((res: any) => {
          const ov = res?.data ?? res;
          setOverview(ov);
          if (ov?.billing_name) setCardName((p) => p || ov.billing_name);
          if (ov?.billing_email) setBillingEmail((p) => p || ov.billing_email);
          if (ov?.has_payment_method && ov?.payment_method?.gateway_tokenized) {
            setUseSavedCard(true);
          }
        })
        .catch(() => {});
    }
  }, [isOpen]);

  const handleClose = useCallback(() => {
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, handleClose]);

  if (!mounted || !isOpen || !quote) return null;

  const hasSavedCard = Boolean(overview?.has_payment_method && overview?.payment_method);
  const dueDisplay = formatUsd(quote.due_today_usd);
  const brand = detectBrand(cardNumber);

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!hasToken) {
      setErrorMsg('Please sign in to your Kavach account to apply a subscription upgrade.');
      return;
    }
    if (!useSavedCard && !luhnValid(cardNumber)) {
      setErrorMsg('Invalid card number (failed Luhn check).');
      return;
    }
    if (!useSavedCard && (!expiry.trim() || !cvc.trim() || !cardName.trim() || !billingEmail.trim())) {
      setErrorMsg('Enter cardholder name, billing email, expiry, and CVC.');
      return;
    }

    setSubmitting(true);
    try {
      const res: any = await api.request<any>('/api/v1/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({
          plan_tier: quote.plan_tier,
          billing_cycle: quote.billing_cycle,
          addon_ids: selectedAddonIds,
          use_saved_card: useSavedCard,
          card_name: cardName.trim(),
          billing_email: billingEmail.trim(),
          card_number: useSavedCard ? '' : cardNumber,
          exp: useSavedCard ? '' : expiry,
          cvc: useSavedCard ? '' : cvc,
        }),
        skipAuthRedirect: true,
      });
      const payload = res?.data ?? res;
      setCompleted({
        plan_tier: payload?.plan_tier || quote.plan_tier,
        invoice_number: payload?.invoice_number,
        total_credits: payload?.total_credits ?? quote.total_credits ?? undefined,
      });
      setShowPopup(true);
      toast.success(payload?.message || `Upgraded to ${quote.plan_tier} plan.`);
      window.dispatchEvent(new Event('kavach:billing-updated'));
      onSuccess?.();
    } catch (err: any) {
      const msg = err?.message || 'Payment could not be completed.';
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveCard = async () => {
    setErrorMsg(null);
    if (!hasToken) {
      setErrorMsg('Please sign in to save a payment method to your billing profile.');
      return;
    }
    if (!luhnValid(cardNumber)) {
      setErrorMsg('Invalid card number (failed Luhn check).');
      return;
    }
    setSubmitting(true);
    try {
      await api.request('/api/v1/billing/payment-method', {
        method: 'POST',
        body: JSON.stringify({
          card_name: cardName.trim(),
          billing_email: billingEmail.trim(),
          card_number: cardNumber,
          exp: expiry,
          cvc,
        }),
        skipAuthRedirect: true,
      });
      toast.success('Card Luhn-verified and saved to billing profile.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      handleClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to save payment method.');
    } finally {
      setSubmitting(false);
    }
  };

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirm subscription upgrade"
      data-testid="pricing-checkout-modal"
      className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-[4px] overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="relative w-full max-w-[1040px] rounded-[24px] bg-white border border-[#E6E4DD] shadow-[0_32px_70px_-15px_rgba(0,0,0,0.28)] overflow-hidden grid grid-cols-1 lg:grid-cols-12 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="pricing-checkout-close"
          aria-label="Close checkout"
          onClick={handleClose}
          className="inline-flex absolute top-4 right-4 sm:top-5 sm:right-5 z-40 w-10 h-10 rounded-full border border-[#D4D4D4] bg-white items-center justify-center text-[#111111] hover:border-[#111111] hover:bg-[#F4F4F5] shadow-[0_4px_14px_rgba(17,17,17,0.08)] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Left White Panel */}
        <aside className="lg:col-span-5 bg-white border-b lg:border-b-0 lg:border-r border-[#EAEAEA] px-6 py-7 sm:px-9 sm:py-9 flex flex-col justify-between">
          <div className="pr-10 lg:pr-0">
            <KavachLogo size={24} />
          </div>

          <div className="my-auto py-6 space-y-4">
            <h2 className="text-[26px] font-extrabold text-[#111111] tracking-[-0.025em] leading-tight m-0">
              Confirm upgrade
            </h2>
            <p className="text-[14px] text-[#6B6B76] leading-relaxed m-0">
              Review your server-calculated {quote.plan_tier} subscription and payment details below.
            </p>

            {/* Server Line Items */}
            <div className="rounded-xl border border-[#E6E4DD] bg-[#FAF9F5] p-4 space-y-2 text-[13px]">
              {quote.line_items.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-2">
                  <span className="text-[#4B5563]">{item.label}</span>
                  <span className="font-mono font-medium text-[#111111]">
                    {item.monthly_usd === null ? 'Custom' : `${formatUsd(item.monthly_usd)}/mo`}
                  </span>
                </div>
              ))}
              <div className="border-t border-dotted border-[#CFCBC2] pt-2.5 mt-2 flex items-baseline justify-between">
                <span className="font-semibold text-[#111111]">
                  Due today ({quote.billing_cycle})
                </span>
                <strong data-testid="checkout-total-due" className="text-[20px] font-extrabold text-[#111111] tabular-nums">
                  {dueDisplay}
                </strong>
              </div>
              <div className="text-[12px] text-[#6B6B76]">
                Credits: {quote.credits_label} · Seats: {quote.seat_limit}
              </div>
            </div>

            {gateway && !gateway.configured && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[12px] text-amber-900">
                <strong>Gateway NOT CONFIGURED:</strong> {gateway.message} You can still Luhn-verify and save a card.
              </div>
            )}
          </div>

          <div className="pt-4 border-t border-[#F0EEE9] text-[12px] text-[#6B6B76]">
            Cancel or switch plans anytime · Unused credits do not roll over
          </div>
        </aside>

        {/* Right Form / Confirmation Panel */}
        <div
          style={{ backgroundColor: completed ? '#FFFFFF' : '#F6F5F0' }}
          className="lg:col-span-7 px-5 pt-16 pb-7 sm:px-10 sm:pt-14 sm:pb-9 flex flex-col justify-center"
        >
          {completed ? (
            <div data-testid="checkout-confirmation-view" className="py-6">
              <CelebrationOverlay active={true} testId="checkout-celebration-confetti" />
              <FloatingSuccessPopup
                open={showPopup}
                testId="checkout-success-popup"
                title={`Upgraded to ${completed.plan_tier}`}
                description={
                  completed.invoice_number
                    ? `Invoice ${completed.invoice_number} recorded.`
                    : 'Subscription activated.'
                }
                onDismiss={() => setShowPopup(false)}
              />

              <div className="w-12 h-12 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center mb-4">
                <CheckCircle2 className="w-6 h-6 text-emerald-600" />
              </div>
              <h3 className="text-[24px] font-bold text-[#111111] m-0">
                You are on {completed.plan_tier}
              </h3>
              <p className="text-[14px] text-[#6B6B76] mt-2 mb-6">
                {completed.total_credits
                  ? `${completed.total_credits.toLocaleString('en-US')} credits are active on your workspace.`
                  : 'Your workspace plan has been updated.'}
              </p>

              <div className="flex flex-wrap gap-3">
                <Link
                  href="/home"
                  className="px-5 py-2.5 rounded-xl bg-[#111111] text-white text-[14px] font-semibold no-underline"
                >
                  Go to Dashboard
                </Link>
                <button
                  type="button"
                  onClick={handleClose}
                  className="px-5 py-2.5 rounded-xl bg-white border border-[#D4D4D4] text-[#111111] text-[14px] font-semibold cursor-pointer"
                >
                  Stay on Pricing
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#E6E4DD] p-5 sm:p-7 shadow-[0_2px_10px_rgba(13,13,18,0.04)]">
              <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#EFEFEF]">
                <span className="text-[14px] font-bold text-[#111111]">
                  {quote.plan_tier} · {quote.billing_cycle === 'annual' ? 'Annual billing' : 'Monthly billing'}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[12px] font-mono text-[#6B6B76]">
                  <CreditCard className="w-3.5 h-3.5" />
                  {useSavedCard && hasSavedCard ? overview.payment_method.brand : brand}
                </span>
              </div>

              {!hasToken && (
                <div
                  data-testid="checkout-auth-notice"
                  className="mb-4 p-3.5 rounded-xl bg-[#FAF9F5] border border-[#E6E4DD] flex flex-wrap items-center justify-between gap-2 text-[13px]"
                >
                  <span className="text-[#111111]">
                    Sign in to apply this upgrade to your workspace.
                  </span>
                  <Link
                    href={`/login?redirect=${encodeURIComponent('/pricing')}`}
                    className="font-semibold text-[#111111] underline"
                  >
                    Sign in →
                  </Link>
                </div>
              )}

              {errorMsg && (
                <div
                  role="alert"
                  data-testid="checkout-modal-error"
                  className="mb-4 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[13px] flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handlePay} className="space-y-4">
                {hasSavedCard && (
                  <label className="flex items-center gap-2.5 text-[13px] font-medium text-[#111111] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={useSavedCard}
                      onChange={(e) => setUseSavedCard(e.target.checked)}
                    />
                    <span>
                      Use saved {overview.payment_method.brand} ending in {overview.payment_method.last4}
                    </span>
                  </label>
                )}

                {(!useSavedCard || !hasSavedCard) && (
                  <>
                    <div>
                      <label className="block text-[12.5px] font-semibold text-[#111111] mb-1">
                        Card number
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        placeholder="4242 4242 4242 4242"
                        value={cardNumber}
                        onChange={(e) => setCardNumber(formatCardNumber(e.target.value))}
                        className="w-full rounded-xl border border-[#D6D3CB] px-3.5 py-2.5 text-[14px] text-[#111111] outline-none focus:border-[#111111]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[12.5px] font-semibold text-[#111111] mb-1">
                          Expiry (MM/YY)
                        </label>
                        <input
                          type="text"
                          placeholder="12/28"
                          value={expiry}
                          onChange={(e) => setExpiry(formatExpiry(e.target.value))}
                          className="w-full rounded-xl border border-[#D6D3CB] px-3.5 py-2.5 text-[14px] text-[#111111] outline-none focus:border-[#111111]"
                        />
                      </div>
                      <div>
                        <label className="block text-[12.5px] font-semibold text-[#111111] mb-1">
                          CVC
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={4}
                          placeholder="123"
                          value={cvc}
                          onChange={(e) => setCvc(e.target.value.replace(/\D/g, '').slice(0, 4))}
                          className="w-full rounded-xl border border-[#D6D3CB] px-3.5 py-2.5 text-[14px] text-[#111111] outline-none focus:border-[#111111]"
                        />
                      </div>
                    </div>
                  </>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12.5px] font-semibold text-[#111111] mb-1">
                      Cardholder name
                    </label>
                    <input
                      type="text"
                      placeholder="Jane Doe"
                      value={cardName}
                      onChange={(e) => setCardName(e.target.value)}
                      className="w-full rounded-xl border border-[#D6D3CB] px-3.5 py-2.5 text-[14px] text-[#111111] outline-none focus:border-[#111111]"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-semibold text-[#111111] mb-1">
                      Billing email
                    </label>
                    <input
                      type="email"
                      placeholder="you@company.com"
                      value={billingEmail}
                      onChange={(e) => setBillingEmail(e.target.value)}
                      className="w-full rounded-xl border border-[#D6D3CB] px-3.5 py-2.5 text-[14px] text-[#111111] outline-none focus:border-[#111111]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={handleClose}
                    disabled={submitting}
                    className="px-4 py-2.5 rounded-xl bg-white border border-[#D4D4D4] text-[#111111] text-[13.5px] font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                  {!useSavedCard && hasToken && (
                    <button
                      type="button"
                      onClick={() => void handleSaveCard()}
                      disabled={submitting}
                      className="px-4 py-2.5 rounded-xl bg-white border border-[#D4D4D4] text-[#111111] text-[13.5px] font-semibold cursor-pointer"
                    >
                      Save card
                    </button>
                  )}
                  <button
                    type="submit"
                    data-testid="pricing-checkout-pay-btn"
                    disabled={submitting}
                    className="flex-1 inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#111111] hover:opacity-90 text-white border border-[#111111] text-[14px] font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Processing…</span>
                      </>
                    ) : (
                      <>
                        <Lock className="w-3.5 h-3.5" />
                        <span>Pay {dueDisplay} &amp; upgrade</span>
                      </>
                    )}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
};

