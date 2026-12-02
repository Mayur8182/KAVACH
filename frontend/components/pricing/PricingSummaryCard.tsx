'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

export interface QuoteLineItem {
  id: string;
  label: string;
  monthly_usd: number | null;
  is_custom: boolean;
}

export interface ServerQuoteData {
  plan_tier: string;
  plan_key: 'free' | 'pro' | 'team' | 'enterprise';
  billing_cycle: 'monthly' | 'annual';
  is_custom: boolean;
  base_monthly_usd: number | null;
  addons_monthly_usd: number;
  total_monthly_usd: number | null;
  due_today_usd: number | null;
  selected_addons: Array<{ id: string; name: string; monthly_usd: number }>;
  line_items: QuoteLineItem[];
  total_credits: number | null;
  credits_label: string;
  project_limit: string;
  seat_limit: string;
  support_level: string;
  cta_label: string;
  product_access_summary: Record<string, number>;
}

export interface PricingSummaryCardProps {
  quote: ServerQuoteData;
  currentActivePlan: string;
  loadingQuote: boolean;
  downgrading: boolean;
  onDowngrade: () => void;
  onOpenCheckout: () => void;
  onOpenBooking: () => void;
  onResetPicks?: () => void;
}

function formatUsd(val: number | null): string {
  if (val === null || val === undefined) return 'Custom';
  return Number.isInteger(val) ? `$${val}` : `$${val.toFixed(2)}`;
}

/**
 * Smoothly animates price transitions via requestAnimationFrame cubic-ease-out
 * whenever plan tier, billing cycle, or add-on switches update the server quote.
 */
function useRollingPrice(target: number | null, isCustom: boolean): number | null {
  const [displayed, setDisplayed] = useState<number | null>(isCustom ? null : target);
  const currentRef = useRef<number>(target ?? 0);

  useEffect(() => {
    if (isCustom || target === null) {
      return;
    }
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const from = currentRef.current;
    if (reduced || from === target) {
      currentRef.current = target;
      setDisplayed(target);
      return;
    }

    const start = performance.now();
    const duration = 340;
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const nextVal = from + (target - from) * eased;
      const rounded = elapsed < 1 ? Math.round(nextVal * 100) / 100 : target;
      currentRef.current = rounded;
      setDisplayed(rounded);
      if (elapsed < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, isCustom]);

  return isCustom ? null : (displayed ?? target);
}

export const PricingSummaryCard: React.FC<PricingSummaryCardProps> = ({
  quote,
  currentActivePlan,
  loadingQuote,
  downgrading,
  onDowngrade,
  onOpenCheckout,
  onOpenBooking,
  onResetPicks,
}) => {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const rollingTotal = useRollingPrice(quote.total_monthly_usd, quote.is_custom);

  const isCurrentFree =
    quote.plan_key === 'free' &&
    currentActivePlan.trim().toLowerCase() === 'free';

  // Segmented credit bar proportional to tier scale (up to 12,000+ monthly baseline -> 8 segments)
  const filledSegments =
    quote.is_custom || quote.total_credits === null
      ? 8
      : Math.max(1, Math.min(8, Math.ceil((quote.total_credits / 12000) * 8)));

  const renderPrimaryCta = (compact = false) => {
    const baseCls = compact
      ? 'px-4 h-10 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center whitespace-nowrap transition-opacity cursor-pointer border-0'
      : 'w-full h-12 rounded-xl text-[14.5px] font-bold inline-flex items-center justify-center transition-opacity cursor-pointer border-0';

    if (quote.plan_key === 'free') {
      return (
        <button
          type="button"
          disabled={isCurrentFree || downgrading}
          onClick={onDowngrade}
          data-testid={compact ? 'pricing-mobile-cta' : 'pricing-sidebar-cta'}
          className={`${baseCls} ${
            isCurrentFree
              ? 'bg-[#F6F5F0] text-[#6B6B76] border border-[#E6E4DD] cursor-default'
              : 'bg-[#111111] text-white hover:opacity-90'
          }`}
        >
          {isCurrentFree
            ? 'Current plan'
            : downgrading
            ? 'Updating…'
            : 'Start using Free'}
        </button>
      );
    }

    if (quote.plan_key === 'enterprise') {
      return (
        <button
          type="button"
          onClick={onOpenBooking}
          data-testid={compact ? 'pricing-mobile-cta' : 'pricing-sidebar-cta'}
          className={`${baseCls} bg-[#111111] text-white hover:opacity-90`}
        >
          Contact Sales
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={onOpenCheckout}
        data-testid={compact ? 'pricing-mobile-cta' : 'pricing-sidebar-cta'}
        className={`${baseCls} bg-[#111111] text-white hover:opacity-90`}
      >
        {quote.cta_label}
      </button>
    );
  };

  return (
    <>
      {/* Desktop Sticky Ticket Summary Card (Clean Monochrome Ticket Styling) */}
      <aside
        aria-label="Selected plan summary"
        data-testid="pricing-summary-sidebar"
        className="hidden lg:block sticky top-6 drop-shadow-[0_18px_40px_rgba(13,13,18,0.12)]"
      >
        <div className="relative bg-white rounded-t-[24px] px-6 pt-6 pb-7">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[22px] font-extrabold text-[#111111] tracking-[-0.02em] m-0">
              Your {quote.plan_tier} plan
            </h2>
            <span className="text-[11px] font-mono uppercase tracking-[0.08em] text-[#6B6B76]">
              {quote.billing_cycle}
            </span>
          </div>

          {/* Line Items */}
          <div className="mt-4 pt-3 border-t border-[#E8E6DF] space-y-2 min-h-[40px]">
            {quote.line_items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-3 font-mono text-[12.5px]"
              >
                <span className="text-[#111111]">{item.label}</span>
                <span className="text-[#111111] whitespace-nowrap">
                  {item.is_custom
                    ? 'Custom'
                    : item.id.startsWith('plan_')
                    ? formatUsd(item.monthly_usd)
                    : `+${formatUsd(item.monthly_usd)}`}
                </span>
              </div>
            ))}
          </div>

          {/* Dotted Receipt Separator */}
          <div className="border-t-2 border-dotted border-[#CFCBC2] my-4" />

          {/* Total Price */}
          <div className="flex items-end justify-between gap-3">
            <span className="font-mono text-[10.5px] uppercase tracking-[0.1em] text-[#6B6B76] pb-2">
              TOTAL
            </span>
            <div
              data-testid="pricing-sidebar-total"
              className={`text-right leading-none font-extrabold tracking-[-0.05em] text-[#111111] tabular-nums transition-opacity ${
                loadingQuote ? 'opacity-60' : 'opacity-100'
              }`}
            >
              {quote.is_custom ? (
                <span className="text-[48px] tracking-[-0.03em]">Custom</span>
              ) : (
                <>
                  <span className="text-[58px] inline-block transition-transform duration-200">
                    {formatUsd(rollingTotal ?? quote.total_monthly_usd)}
                  </span>
                  <span className="text-[16px] font-semibold tracking-normal text-[#6B6B76] ml-0.5">
                    /mo
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="text-right text-[12px] text-[#6B6B76] mt-1.5 min-h-[18px]">
            {quote.is_custom
              ? 'Priced to your deployment & team size'
              : quote.total_monthly_usd === 0
              ? 'No credit card needed'
              : quote.billing_cycle === 'annual' && quote.due_today_usd !== null
              ? `Billed ${formatUsd(quote.due_today_usd)} yearly · 20% annual discount applied`
              : 'Billed monthly · switch to annual to save 20%'}
          </div>

          {/* 3 Compact Stat Boxes */}
          <div className="grid grid-cols-3 gap-2.5 my-5">
            <div className="bg-[#F6F5F0] rounded-xl px-3 py-2.5">
              <span className="block font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#6B6B76]">
                PROJECTS
              </span>
              <b className="text-[14.5px] font-bold text-[#111111]">
                {quote.project_limit}
              </b>
            </div>
            <div className="bg-[#F6F5F0] rounded-xl px-3 py-2.5">
              <span className="block font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#6B6B76]">
                SEATS
              </span>
              <b data-testid="pricing-sidebar-seats" className="text-[14.5px] font-bold text-[#111111]">
                {quote.seat_limit.replace(' seats', '').replace(' seat', '')}
              </b>
            </div>
            <div className="bg-[#F6F5F0] rounded-xl px-3 py-2.5">
              <span className="block font-mono text-[9.5px] uppercase tracking-[0.08em] text-[#6B6B76]">
                SUPPORT
              </span>
              <b className="text-[14px] font-bold text-[#111111] truncate block">
                {quote.support_level.replace(' manager', '')}
              </b>
            </div>
          </div>

          {/* Segmented Credits Bar */}
          <div>
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.08em] text-[#6B6B76] mb-1.5">
              <span>CREDITS</span>
              <span data-testid="pricing-sidebar-credits" className="text-[#111111] font-medium">
                {quote.credits_label}
              </span>
            </div>
            <div className="flex gap-1" aria-hidden="true">
              {Array.from({ length: 8 }, (_, idx) => (
                <i
                  key={idx}
                  className={`flex-1 h-[7px] rounded-full transition-colors duration-200 ${
                    idx < filledSegments ? 'bg-[#111111]' : 'bg-[#E6E4DC]'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Primary In-Page Checkout CTA & Book a Call Modal Trigger */}
          <div className="flex flex-col gap-2.5 mt-6">
            {renderPrimaryCta(false)}
            <button
              type="button"
              onClick={onOpenBooking}
              data-testid="pricing-book-call-btn"
              className="w-full h-11 rounded-xl bg-white text-[#111111] border border-[#D9D7CF] hover:border-[#111111] text-[14px] font-semibold cursor-pointer transition-colors"
            >
              Book a call
            </button>
            {onResetPicks && (
              <button
                type="button"
                onClick={onResetPicks}
                data-testid="pricing-reset-btn"
                className="bg-transparent border-0 text-[13px] font-medium text-[#6B6B76] hover:text-[#111111] underline underline-offset-4 py-1 cursor-pointer self-center transition-colors"
              >
                Reset my picks
              </button>
            )}
          </div>

          {/* Clean Serrated Ticket Bottom Edge */}
          <div
            aria-hidden="true"
            style={{
              backgroundImage:
                'linear-gradient(135deg, #ffffff 25%, transparent 25%), linear-gradient(225deg, #ffffff 25%, transparent 25%)',
              backgroundPosition: '-6px 0, -6px 0',
              backgroundSize: '12px 12px',
              backgroundRepeat: 'repeat-x',
            }}
            className="absolute left-0 right-0 -bottom-[11px] h-[12px]"
          />
        </div>
      </aside>

      {/* Mobile Sticky Bottom Summary + Expandable Drawer */}
      <div
        data-testid="pricing-mobile-summary-bar"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-[#E6E4DD] shadow-[0_-8px_28px_rgba(13,13,18,0.12)]"
      >
        {mobileExpanded && (
          <div
            data-testid="pricing-mobile-expanded-panel"
            className="px-4 pt-4 pb-3 border-b border-[#ECEAE3] bg-[#FAF9F5] space-y-2.5 text-[13px]"
          >
            <div className="space-y-1.5 pb-2 border-b border-[#E6E4DD]">
              {quote.line_items.map((item) => (
                <div key={item.id} className="flex justify-between gap-2 font-mono text-[12px]">
                  <span className="text-[#4B5563]">{item.label}</span>
                  <span className="font-medium text-[#111111]">
                    {item.is_custom ? 'Custom' : `${formatUsd(item.monthly_usd)}/mo`}
                  </span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-2 text-[12px]">
              <div>
                <span className="text-[#6B6B76] block">Credits</span>
                <strong className="text-[#111111]">{quote.credits_label}</strong>
              </div>
              <div>
                <span className="text-[#6B6B76] block">Projects</span>
                <strong className="text-[#111111]">{quote.project_limit}</strong>
              </div>
              <div>
                <span className="text-[#6B6B76] block">Seats</span>
                <strong className="text-[#111111]">{quote.seat_limit}</strong>
              </div>
            </div>
          </div>
        )}

        <div className="px-4 py-3 flex items-center justify-between gap-3">
          <button
            type="button"
            aria-expanded={mobileExpanded}
            data-testid="pricing-mobile-expand-btn"
            onClick={() => setMobileExpanded((prev) => !prev)}
            className="flex items-center gap-2 text-left bg-transparent border-0 p-0 cursor-pointer"
          >
            <div>
              <div className="text-[12px] text-[#6B6B76] font-medium">
                {quote.plan_tier} · {quote.billing_cycle}
              </div>
              <div className="text-[18px] font-extrabold text-[#111111] tabular-nums leading-tight">
                {quote.is_custom ? 'Custom' : `${formatUsd(rollingTotal ?? quote.total_monthly_usd)}/mo`}
              </div>
            </div>
            {mobileExpanded ? (
              <ChevronDown className="w-4 h-4 text-[#6B6B76]" />
            ) : (
              <ChevronUp className="w-4 h-4 text-[#6B6B76]" />
            )}
          </button>

          {renderPrimaryCta(true)}
        </div>
      </div>
    </>
  );
};
