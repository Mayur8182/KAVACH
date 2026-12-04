'use client';

/**
 * Kavach Enterprise — Plan Builder & Relevant Comparison Table (/pricing)
 *
 * - Warm off-white background (#F6F5F0), pure #FFFFFF content surfaces, neutral #E6E4DD borders, crisp black typography
 * - Zero purple/violet accents, zero fake quote IDs/expiry, zero reset button, zero mascot clutter on page body
 * - Checkout & Book-a-call open strictly IN-PAGE via PricingCheckoutModal & BookingFullscreen (no leaving /pricing)
 * - Backed strictly by real server endpoints:
 *   - GET /api/v1/billing/plans
 *   - POST /api/v1/billing/quote
 *   - POST /api/v1/billing/checkout
 *   - POST /api/v1/billing/downgrade
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  KeyRound,
  LayoutGrid,
  LifeBuoy,
  RefreshCw,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import { KavachLogo } from '@/components/common/KavachLogo';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';
import { MascotProvider } from '@/components/mascot/MascotController';
import {
  PricingSummaryCard,
  type ServerQuoteData,
} from '@/components/pricing/PricingSummaryCard';
import {
  PlanComparisonTable,
  type ComparisonGroup,
} from '@/components/pricing/PlanComparisonTable';

const BookingFullscreen = dynamic(
  () => import('@/components/booking').then((m) => m.BookingFullscreen),
  { ssr: false }
);
const PricingCheckoutModal = dynamic(
  () => import('@/components/pricing/PricingCheckoutModal').then((m) => m.PricingCheckoutModal),
  { ssr: false }
);

interface BackendPlanItem {
  key: 'free' | 'pro' | 'team' | 'enterprise';
  tier: string;
  tagline: string;
  monthly_usd: number;
  annual_monthly_usd: number;
  annual_total_usd: number;
  credits_label: string;
  project_limit_label: string;
  seat_limit_label: string;
  support_level: string;
  cta_label: string;
  is_custom: boolean;
  included_addons: string[];
}

interface BackendAddonItem {
  id: string;
  name: string;
  description: string;
  monthly_usd: number;
  annual_monthly_usd: number;
  eligible_plans: string[];
  included_in: string[];
  upgrade_requirement: string;
}

interface PricingCatalogPayload {
  plans: BackendPlanItem[];
  addons: BackendAddonItem[];
  comparison_groups: ComparisonGroup[];
  active_subscription?: {
    plan_tier: string;
    billing_cycle: 'monthly' | 'annual';
    authenticated: boolean;
  };
}

function formatMoney(amount: number): string {
  return Number.isInteger(amount) ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function getPlanSecurityScope(planKey: string): string {
  switch (planKey) {
    case 'free':
      return 'Includes SAST code scan, Gitleaks secret checks & OSV dependency audit (1 repo)';
    case 'pro':
      return 'Includes unlimited repos, SAST, Secrets, Trivy containers, Checkov IaC & verified auto-fix PRs';
    case 'team':
      return 'Includes full Pro scanner suite + shared dashboards, RBAC roles & priority SLA queue';
    case 'enterprise':
      return 'Includes custom credits, SAML SSO, immutable audit trail, OPA custom rules, MCP & eBPF runtime';
    default:
      return '';
  }
}

function getAddonIcon(addonId: string) {
  switch (addonId) {
    case 'credits':
      return Zap;
    case 'seats':
      return Users;
    case 'dashboards':
      return LayoutGrid;
    case 'priority':
      return LifeBuoy;
    default:
      return KeyRound;
  }
}

export default function PricingPage() {
  const [catalog, setCatalog] = useState<PricingCatalogPayload | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);

  const [selectedPlan, setSelectedPlan] = useState<'free' | 'pro' | 'team' | 'enterprise'>('pro');
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('monthly');
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);

  const [quote, setQuote] = useState<ServerQuoteData | null>(null);
  const [loadingQuote, setLoadingQuote] = useState<boolean>(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [downgrading, setDowngrading] = useState<boolean>(false);

  const [checkoutOpen, setCheckoutOpen] = useState<boolean>(false);
  const [bookingOpen, setBookingOpen] = useState<boolean>(false);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const res = await api.request<PricingCatalogPayload>('/api/v1/billing/plans', {
        method: 'GET',
        skipAuthRedirect: true,
        bypassCache: true,
      });
      const payload = res?.data;
      if (!payload || !Array.isArray(payload.plans)) {
        throw new Error('Pricing catalog response was incomplete.');
      }
      setCatalog(payload);
      if (payload.active_subscription?.billing_cycle === 'annual') {
        setBillingCycle('annual');
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to load subscription plans and entitlements from backend.';
      setCatalogError(msg);
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  const refreshServerQuote = useCallback(
    async (
      planKey: 'free' | 'pro' | 'team' | 'enterprise',
      cycle: 'monthly' | 'annual',
      addonIds: string[]
    ) => {
      if (!catalog) return;
      const addonsMap = new Map(catalog.addons.map((a) => [a.id, a]));
      const cleanAddons =
        planKey === 'free' || planKey === 'enterprise'
          ? []
          : addonIds.filter((aid) => {
              const ad = addonsMap.get(aid);
              return ad && ad.eligible_plans.includes(planKey) && !ad.included_in.includes(planKey);
            });

      setLoadingQuote(true);
      setQuoteError(null);
      try {
        const res = await api.request<ServerQuoteData>('/api/v1/billing/quote', {
          method: 'POST',
          body: JSON.stringify({
            plan_tier: planKey,
            billing_cycle: cycle,
            addon_ids: cleanAddons,
          }),
          skipAuth: true,
        });
        const q = res?.data;
        if (!q || !q.plan_key) {
          throw new Error('Server quote calculation did not return a valid summary.');
        }
        setQuote(q);
      } catch (err: unknown) {
        const msg =
          err instanceof Error ? err.message : 'Unable to verify pricing summary with server.';
        setQuoteError(msg);
      } finally {
        setLoadingQuote(false);
      }
    },
    [catalog]
  );

  useEffect(() => {
    if (!catalog) return;
    void refreshServerQuote(selectedPlan, billingCycle, selectedAddons);
  }, [catalog, selectedPlan, billingCycle, selectedAddons, refreshServerQuote]);

  const handlePlanChange = (nextPlan: 'free' | 'pro' | 'team' | 'enterprise') => {
    setSelectedPlan(nextPlan);
    if (nextPlan === 'free' || nextPlan === 'enterprise') {
      setSelectedAddons([]);
    } else if (catalog) {
      const addonsMap = new Map(catalog.addons.map((a) => [a.id, a]));
      setSelectedAddons((prev) =>
        prev.filter((aid) => {
          const ad = addonsMap.get(aid);
          return ad && ad.eligible_plans.includes(nextPlan) && !ad.included_in.includes(nextPlan);
        })
      );
    }
  };

  const handleToggleAddon = (addonId: string) => {
    if (!catalog) return;
    const ad = catalog.addons.find((a) => a.id === addonId);
    if (!ad) return;
    if (ad.included_in.includes(selectedPlan) || !ad.eligible_plans.includes(selectedPlan)) {
      return;
    }
    setSelectedAddons((prev) =>
      prev.includes(addonId) ? prev.filter((id) => id !== addonId) : [...prev, addonId]
    );
  };

  const handleDowngrade = async () => {
    if (!window.confirm('Switch your workspace subscription to the Free tier (100 credits)?')) return;
    setDowngrading(true);
    try {
      const res = (await api.post('/api/v1/billing/downgrade', {})) as { message?: string };
      toast.success(res?.message || 'Switched to Free plan.');
      window.dispatchEvent(new Event('kavach:billing-updated'));
      void loadCatalog();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to downgrade plan.';
      toast.error(msg);
    } finally {
      setDowngrading(false);
    }
  };

  const handleResetPicks = () => {
    setSelectedPlan('pro');
    setBillingCycle('monthly');
    setSelectedAddons([]);
    toast.success('Reset to Pro plan.');
  };

  const activePlanObj = useMemo(
    () => catalog?.plans.find((p) => p.key === selectedPlan) || null,
    [catalog, selectedPlan]
  );

  // Keep one concise, relevant comparison table derived directly from server groups
  const conciseComparisonGroups = useMemo<ComparisonGroup[]>(() => {
    if (!catalog?.comparison_groups) return [];
    return catalog.comparison_groups
      .map((g) => ({
        group: g.group,
        rows: g.rows.slice(0, 2),
      }))
      .filter((g) => g.rows.length > 0);
  }, [catalog]);

  const activeUserPlan = catalog?.active_subscription?.plan_tier || 'Free';

  return (
    <div className="min-h-screen bg-[#F6F5F0] text-[#0D0D12] flex flex-col font-sans antialiased">
      {/* Minimal Header */}
      <header className="w-full border-b border-[#E6E4DD] bg-[#F6F5F0]">
        <div className="max-w-[1060px] mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" aria-label="Kavach Security Home" className="no-underline text-[#0D0D12] shrink-0">
            <KavachLogo size={24} />
          </Link>

          <nav className="flex items-center gap-3 sm:gap-7 text-[12.5px] sm:text-[13.5px] font-semibold">
            <Link
              href="/home"
              data-testid="pricing-nav-back"
              className="inline-flex items-center gap-1.5 text-[#111111] hover:underline no-underline min-h-[40px]"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Dashboard</span>
            </Link>
            <Link
              href="/settings/billing"
              data-testid="pricing-nav-billing"
              className="inline-flex items-center gap-1.5 text-[#111111] hover:underline no-underline min-h-[40px]"
            >
              <span>Manage Billing</span>
              <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1 max-w-[1060px] w-full mx-auto px-4 sm:px-6 pt-8 pb-28 lg:pb-16 min-w-0">
        {/* Heading */}
        <div className="mb-7">
          <h1 className="text-[32px] sm:text-[42px] font-extrabold tracking-[-0.03em] leading-[1.08] text-[#0D0D12] m-0">
            Choose your plan.
          </h1>
          <p className="text-[15px] text-[#6B6B76] mt-2 mb-0">
            Scale your scans. Switch or cancel anytime.
          </p>
        </div>

        {/* Reserved Minimum Height Wrapper Prevents CLS When Async State Switches */}
        <div className="min-h-[540px]">
          {/* Loading State */}
          {loadingCatalog && (
            <div
              data-testid="pricing-loading-state"
              className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.25fr)_370px] gap-8"
            >
              <div className="space-y-3">
                <div className="h-12 rounded-2xl bg-white border border-[#E6E4DD] animate-pulse" />
                <div className="h-24 rounded-2xl bg-white border border-[#E6E4DD] animate-pulse" />
                <div className="h-64 rounded-2xl bg-white border border-[#E6E4DD] animate-pulse" />
              </div>
              <div className="h-[460px] rounded-2xl bg-white border border-[#E6E4DD] animate-pulse" />
            </div>
          )}

          {/* Error State */}
          {!loadingCatalog && catalogError && (
            <div
              role="alert"
              data-testid="pricing-error-state"
              className="bg-white border border-red-200 rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4 min-h-[160px]"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-[16px] font-bold text-[#111111] m-0">
                    Failed to load plans &amp; entitlements
                  </h2>
                  <p className="text-[13.5px] text-[#6B6B76] mt-1 mb-0">{catalogError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void loadCatalog()}
                className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-lg bg-[#111111] text-white text-[13px] font-semibold border-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry</span>
              </button>
            </div>
          )}

        {/* Compact Two-Column Plan Builder + Single Comparison Table */}
        {!loadingCatalog && !catalogError && catalog && (
          <div data-testid="pricing-page-shell" className="space-y-12">
            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.22fr)_370px] gap-8 items-start">
              {/* LEFT COLUMN: Plan Selector, Billing Toggle, Base Plan, 5 Add-ons */}
              <div className="space-y-5 min-w-0">
                {/* Plan & Billing Controls */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    role="group"
                    aria-label="Select subscription plan"
                    className="inline-flex flex-wrap gap-1 bg-[#EFECE5] border border-[#E6E4DD] rounded-xl p-1"
                  >
                    {catalog.plans.map((p) => {
                      const active = selectedPlan === p.key;
                      const displayedMonthly =
                        billingCycle === 'annual' ? p.annual_monthly_usd : p.monthly_usd;
                      const shortPrice = p.is_custom ? 'Custom' : `${formatMoney(displayedMonthly)}`;
                      return (
                        <button
                          key={p.key}
                          type="button"
                          aria-pressed={active}
                          data-testid={`pricing-plan-${p.key}`}
                          onClick={() => handlePlanChange(p.key)}
                          className={`px-3.5 py-2 min-h-[38px] rounded-lg text-[13.5px] font-semibold border-0 cursor-pointer transition-all ${
                            active
                              ? 'bg-white text-[#111111] shadow-[0_1px_3px_rgba(13,13,18,0.12)]'
                              : 'bg-transparent text-[#4B4B55] hover:text-[#111111]'
                          }`}
                        >
                          <span>{p.tier}</span>
                          <span className="ml-1.5 text-[12px] font-mono">
                            {p.key === 'free' ? '$0' : p.is_custom ? 'Custom' : `${shortPrice}/mo`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="group"
                    aria-label="Billing cycle"
                    className="inline-flex gap-1 bg-[#EFECE5] border border-[#E6E4DD] rounded-xl p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={billingCycle === 'monthly'}
                      data-testid="pricing-cycle-monthly"
                      onClick={() => setBillingCycle('monthly')}
                      className={`px-3.5 py-2 min-h-[38px] rounded-lg text-[13px] font-semibold border-0 cursor-pointer transition-all ${
                        billingCycle === 'monthly'
                          ? 'bg-white text-[#111111] shadow-[0_1px_3px_rgba(13,13,18,0.12)]'
                          : 'bg-transparent text-[#4B4B55] hover:text-[#111111]'
                      }`}
                    >
                      Monthly
                    </button>
                    <button
                      type="button"
                      aria-pressed={billingCycle === 'annual'}
                      data-testid="pricing-cycle-annual"
                      onClick={() => setBillingCycle('annual')}
                      className={`px-3.5 py-2 min-h-[38px] rounded-lg text-[13px] font-semibold border-0 cursor-pointer transition-all inline-flex items-center gap-1.5 ${
                        billingCycle === 'annual'
                          ? 'bg-white text-[#111111] shadow-[0_1px_3px_rgba(13,13,18,0.12)]'
                          : 'bg-transparent text-[#4B4B55] hover:text-[#111111]'
                      }`}
                    >
                      <span>Annual</span>
                      <span className="text-[11px] font-bold text-[#065F46]">Save 20%</span>
                    </button>
                  </div>
                </div>

                {/* Base Plan Card + 5 Add-ons */}
                <section aria-label="Plan configuration and add-ons" className="space-y-2.5">
                  {activePlanObj && (
                    <div
                      data-testid="pricing-selected-plan-card"
                      className="bg-white border border-[#111111] rounded-2xl p-4 sm:p-5 flex items-center justify-between gap-4 shadow-[0_8px_24px_-10px_rgba(13,13,18,0.12)]"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-11 h-11 rounded-xl bg-[#111111] text-white flex items-center justify-center shrink-0">
                          <ShieldCheck className="w-5 h-5" aria-hidden="true" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[16px] font-bold text-[#111111]">
                              {activePlanObj.tier} plan
                            </span>
                            {activeUserPlan.toLowerCase() === activePlanObj.key && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#F6F5F0] border border-[#E6E4DD] text-[#111111]">
                                Active plan
                              </span>
                            )}
                          </div>
                          <div className="text-[13px] text-[#111111] font-medium mt-1">
                            {getPlanSecurityScope(activePlanObj.key)}
                          </div>
                          <div className="text-[12px] text-[#6B6B76] mt-0.5">
                            {activePlanObj.tagline} · {activePlanObj.credits_label} ·{' '}
                            {activePlanObj.project_limit_label} projects
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <div
                          data-testid={`pricing-price-${activePlanObj.key}`}
                          className="font-mono text-[15px] font-bold text-[#111111]"
                        >
                          {activePlanObj.is_custom
                            ? 'Custom'
                            : `${formatMoney(
                                billingCycle === 'annual'
                                  ? activePlanObj.annual_monthly_usd
                                  : activePlanObj.monthly_usd
                              )}/mo`}
                        </div>
                        <div className="text-[10.5px] font-mono uppercase tracking-[0.06em] text-[#6B6B76]">
                          Base
                        </div>
                      </div>
                    </div>
                  )}

                  {catalog.addons.map((addon) => {
                    const included = addon.included_in.includes(selectedPlan);
                    const locked = !included && !addon.eligible_plans.includes(selectedPlan);
                    const active = included || (!locked && selectedAddons.includes(addon.id));
                    const unitPrice =
                      billingCycle === 'annual' ? addon.annual_monthly_usd : addon.monthly_usd;
                    const AddonIcon = getAddonIcon(addon.id);

                    return (
                      <div
                        key={addon.id}
                        data-testid={`pricing-addon-row-${addon.id}`}
                        className={`border border-[#E6E4DD] rounded-2xl px-4 py-3.5 flex items-center justify-between gap-4 transition-all ${
                          locked
                            ? 'opacity-55 bg-[#FAF9F5]'
                            : active
                            ? 'bg-white border-[#111111]/25 shadow-xs'
                            : 'bg-white/75 hover:bg-white'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                              active ? 'bg-[#111111] text-white' : 'bg-[#EBEAE3] text-[#111111]'
                            }`}
                          >
                            <AddonIcon className="w-[18px] h-[18px]" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[14.5px] font-semibold text-[#111111]">
                              {addon.name}
                            </div>
                            <div className="text-[12.5px] text-[#6B6B76] truncate">
                              {addon.description}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-3.5 shrink-0">
                          {included ? (
                            <span className="text-[11.5px] font-semibold px-2.5 py-0.5 rounded-full bg-[#ECFDF5] text-[#065F46] border border-[#A7F3D0]">
                              Included
                            </span>
                          ) : locked ? (
                            <span className="text-[11.5px] font-medium px-2.5 py-0.5 rounded-full bg-[#F6F5F0] text-[#6B6B76] border border-[#E6E4DD]">
                              {addon.upgrade_requirement}
                            </span>
                          ) : (
                            <span
                              data-testid={`pricing-addon-price-${addon.id}`}
                              className="font-mono text-[13px] font-medium text-[#111111] whitespace-nowrap"
                            >
                              +{formatMoney(unitPrice)}/mo
                            </span>
                          )}

                          <button
                            type="button"
                            role="switch"
                            aria-checked={active}
                            aria-label={addon.name}
                            data-testid={`pricing-addon-switch-${addon.id}`}
                            disabled={included || locked}
                            onClick={() => handleToggleAddon(addon.id)}
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-0 transition-colors p-0.5 ${
                              active ? 'bg-[#111111]' : 'bg-[#D6D3CB]'
                            } ${included || locked ? 'cursor-not-allowed' : 'cursor-pointer'}`}
                          >
                            <span
                              className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transform transition-transform ${
                                active ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      </div>
                    );
                  })}

                  <p className="text-[11.5px] text-[#6B6B76] m-0 pt-1">
                    Prices in USD · Unused credits do not roll over
                  </p>
                </section>
              </div>

              {/* RIGHT COLUMN: Sticky Ticket Summary Card */}
              <div>
                {quoteError && (
                  <div
                    role="alert"
                    className="mb-3 p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-[12.5px] flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{quoteError}</span>
                  </div>
                )}

                {quote && (
                  <PricingSummaryCard
                    quote={quote}
                    currentActivePlan={activeUserPlan}
                    loadingQuote={loadingQuote}
                    downgrading={downgrading}
                    onDowngrade={() => void handleDowngrade()}
                    onOpenCheckout={() => setCheckoutOpen(true)}
                    onOpenBooking={() => setBookingOpen(true)}
                    onResetPicks={handleResetPicks}
                  />
                )}
              </div>
            </div>

            {/* ONE Concise Relevant Comparison Table Below */}
            <PlanComparisonTable
              groups={conciseComparisonGroups}
              selectedPlan={selectedPlan}
            />
          </div>
        )}
        </div>
      </main>

      <EnterpriseFooter />

      {/* In-Page Split Checkout Modal */}
      <PricingCheckoutModal
        isOpen={checkoutOpen}
        quote={quote}
        selectedAddonIds={selectedAddons}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={() => {
          void loadCatalog();
        }}
      />

      {/* In-Page Book-a-Call Fullscreen Modal (Mascot lives only inside the modal) */}
      <MascotProvider initialMessage="Let's find a time that works for you.">
        <BookingFullscreen
          isOpen={bookingOpen}
          onClose={() => setBookingOpen(false)}
          productName="Kavach Enterprise Demo"
        />
      </MascotProvider>
    </div>
  );
}
