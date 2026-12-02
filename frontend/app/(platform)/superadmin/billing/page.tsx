'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  DollarSign,
  Download,
  PlusCircle,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { getAuthToken } from '@/lib/auth/token';
import { SuperAdminShell } from '@/components/superadmin/SuperAdminShell';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { toast } from '@/lib/toast';

export default function SuperAdminBillingPage() {
  const [billing, setBilling] = useState<any>({
    mrr: 0,
    total_revenue: 0,
    active_subscriptions: 0,
    paid_accounts_count: 0,
    gateway_status: 'NOT CONFIGURED',
    gateway: null,
    invoices: [],
    credit_accounts: [],
  });
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Adjust Credits Modal state (replaces window.prompt)
  const [creditModalAcc, setCreditModalAcc] = useState<any>(null);
  const [creditAmount, setCreditAmount] = useState('500');
  const [creditReason, setCreditReason] = useState('SuperAdmin billing credit adjustment');

  // Plan Change Confirm Dialog state (replaces window.confirm)
  const [planConfirm, setPlanConfirm] = useState<{ acc: any; nextTier: string } | null>(null);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.superadmin.getBillingSummary();
      if (res) setBilling(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load billing summary from database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBilling();
  }, [loadBilling]);

  const handleConfirmCreditAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditModalAcc) return;
    const amount = parseInt(creditAmount, 10);
    if (Number.isNaN(amount) || amount === 0) {
      toast.error('Please enter a non-zero integer credit amount.');
      return;
    }
    setBusyId(creditModalAcc.id);
    try {
      await api.superadmin.adjustBillingCredits(creditModalAcc.id, {
        amount,
        reason: creditReason.trim() || 'SuperAdmin billing credit adjustment',
      });
      toast.success(`Adjusted credits by ${amount > 0 ? `+${amount}` : amount} successfully.`);
      setCreditModalAcc(null);
      await loadBilling();
    } catch (err: any) {
      toast.error(err?.message || 'Credit adjustment failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPlanChange = async () => {
    if (!planConfirm) return;
    const { acc, nextTier } = planConfirm;
    setBusyId(acc.id);
    try {
      await api.superadmin.changeAccountPlan(acc.id, {
        plan_tier: nextTier,
        status: nextTier === 'Free' ? 'Trial' : 'Active',
      });
      toast.success(`Switched ${acc.user_email || acc.organization_name} to ${nextTier}.`);
      setPlanConfirm(null);
      await loadBilling();
    } catch (err: any) {
      toast.error(err?.message || 'Plan update failed.');
    } finally {
      setBusyId(null);
    }
  };

  const downloadPdf = async (urlPath: string, fallbackName: string) => {
    try {
      const token = getAuthToken();
      const res = await fetch(urlPath, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const m = res.headers.get('content-disposition')?.match(/filename="?([^"]+)"?/i);
      a.download = m ? m[1] : fallbackName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to download invoice PDF.');
    }
  };

  const q = search.trim().toLowerCase();
  const filteredAccounts = (billing.credit_accounts || []).filter(
    (a: any) =>
      !q ||
      a.user_email?.toLowerCase().includes(q) ||
      a.user_name?.toLowerCase().includes(q) ||
      a.organization_name?.toLowerCase().includes(q) ||
      a.plan_tier?.toLowerCase().includes(q)
  );
  const filteredInvoices = (billing.invoices || []).filter(
    (inv: any) =>
      !q ||
      inv.invoice_number?.toLowerCase().includes(q) ||
      inv.organization_name?.toLowerCase().includes(q) ||
      inv.customer_email?.toLowerCase().includes(q) ||
      inv.tier?.toLowerCase().includes(q)
  );

  const isGatewayConnected = Boolean(billing.gateway?.configured);

  return (
    <SuperAdminShell
      title="Billing, Customer Accounts & Invoices"
      subtitle="Authoritative MRR, customer billing accounts, saved card metadata, credit adjustments, and PDF invoices"
      actions={
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold ${
              isGatewayConnected
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-amber-50 border-amber-200 text-amber-800'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Gateway: {billing.gateway_status}
          </span>
          <button
            type="button"
            onClick={loadBilling}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      }
    >
      <div className="space-y-6 animate-fadeIn">
        {error && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-rose-800 text-xs">{error}</div>
        )}

        {/* Revenue KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 kv-tabular">
          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Monthly Recurring Revenue</span>
              <DollarSign className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              ${Number(billing.mrr || 0).toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Active subscriptions MRR</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Settled Revenue</span>
              <Wallet className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">
              ${Number(billing.total_revenue || 0).toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">Sum of persisted PAID invoices</div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Active Paid Subscriptions</span>
              <CreditCard className="w-4 h-4 text-blue-600" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">{billing.active_subscriptions || 0}</div>
            <div className="text-[11px] text-slate-500 mt-1">
              {billing.paid_accounts_count || 0} non-Free credit accounts
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Persisted Invoices</span>
              <Download className="w-4 h-4 text-slate-500" />
            </div>
            <div className="text-2xl font-bold text-slate-900 mt-1.5">{(billing.invoices || []).length}</div>
            <div className="text-[11px] text-slate-500 mt-1">billing_invoices + tenant_invoices</div>
          </div>
        </div>

        {/* Search Filter */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search accounts, emails, organizations, or invoice #..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 min-h-[36px]"
            />
          </div>
          <div className="text-xs font-mono text-slate-500">
            {filteredAccounts.length} Billing Accounts · {filteredInvoices.length} Invoices
          </div>
        </div>

        {/* Customer Credit & Card Accounts Control Table */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-blue-600" /> Customer Billing &amp; Credit Accounts
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Override customer plans, grant or deduct credits, and verify stored payment method metadata.
            </p>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading credit accounts...</div>
          ) : filteredAccounts.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No billing accounts found in database.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-5 py-3">Customer / Organization</th>
                    <th className="px-4 py-3">Plan &amp; Cycle</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Credits</th>
                    <th className="px-4 py-3">Saved Card</th>
                    <th className="px-4 py-3 text-right">Admin Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 kv-tabular">
                  {filteredAccounts.map((acc: any) => (
                    <tr key={acc.id} className="hover:bg-slate-50/50">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">
                          {acc.user_email || acc.user_name || 'Account'}
                        </div>
                        <div className="text-[11px] text-slate-500 flex items-center gap-1">
                          <Building2 className="w-3 h-3" />
                          {acc.organization_id ? (
                            <Link href={`/superadmin/tenants/${acc.organization_id}?tab=billing`} className="hover:underline">
                              {acc.organization_name}
                            </Link>
                          ) : (
                            <span>{acc.organization_name}</span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <select
                          aria-label="Change customer plan tier"
                          disabled={busyId === acc.id}
                          value={acc.plan_tier}
                          onChange={(e) => {
                            const nextTier = e.target.value;
                            if (nextTier !== acc.plan_tier) {
                              setPlanConfirm({ acc, nextTier });
                            }
                          }}
                          className="text-xs font-semibold border border-slate-200 rounded-md px-2 py-1 bg-white text-slate-800 min-h-[32px]"
                        >
                          <option value="Free">Free</option>
                          <option value="Pro">Pro</option>
                          <option value="Team">Team</option>
                          <option value="Enterprise">Enterprise</option>
                        </select>
                        <span className="ml-2 text-[11px] text-slate-500 font-mono">{acc.billing_cycle}</span>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            acc.status === 'Active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : acc.status === 'Cancelled'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {acc.status}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-900">
                        {acc.remaining_credits} / {acc.total_credits}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-600">
                        {acc.payment_method_last4
                          ? `${acc.payment_method_brand} •••• ${acc.payment_method_last4} (${acc.payment_method_exp})`
                          : 'No card saved'}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setCreditModalAcc(acc);
                            setCreditAmount('500');
                            setCreditReason('SuperAdmin billing credit adjustment');
                          }}
                          disabled={busyId === acc.id}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                        >
                          <PlusCircle className="w-3 h-3" /> Adjust Credits
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Real Invoices Ledger */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="text-sm font-bold text-slate-900">Real Persisted Invoices Ledger</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Actual payment transactions stored in `billing_invoices` and `tenant_invoices`.
            </p>
          </div>

          {loading ? (
            <div className="p-10 text-center text-xs text-slate-400">Loading invoices...</div>
          ) : filteredInvoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">
              No paid invoice records in database yet. Invoices appear automatically when a real checkout completes.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-semibold">
                  <tr>
                    <th className="px-6 py-3">Invoice Number</th>
                    <th className="px-6 py-3">Customer / Org</th>
                    <th className="px-6 py-3">Tier &amp; Details</th>
                    <th className="px-6 py-3">Amount</th>
                    <th className="px-6 py-3">Status</th>
                    <th className="px-6 py-3">Issued</th>
                    <th className="px-6 py-3 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 kv-tabular">
                  {filteredInvoices.map((inv: any) => (
                    <tr key={inv.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4 font-mono font-semibold text-slate-900">{inv.invoice_number}</td>
                      <td className="px-6 py-4">
                        <div className="font-semibold text-slate-900">{inv.organization_name}</div>
                        {inv.customer_email && <div className="text-[11px] text-slate-500">{inv.customer_email}</div>}
                      </td>
                      <td className="px-6 py-4 text-slate-600">
                        <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 font-semibold text-[10px] mr-2">
                          {inv.tier}
                        </span>
                        <span className="text-[11px]">{inv.description}</span>
                      </td>
                      <td className="px-6 py-4 font-bold text-slate-900 font-mono">
                        ${(inv.amount ?? 0).toFixed(2)} {inv.currency || 'USD'}
                      </td>
                      <td className="px-6 py-4">
                        <span className="inline-flex items-center gap-1 text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded text-[10px] font-semibold">
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-slate-500 font-mono">
                        {inv.issued_at ? new Date(inv.issued_at).toLocaleDateString() : '—'}
                      </td>
                      <td className="px-6 py-4 text-right">
                        {inv.pdf_url ? (
                          <button
                            type="button"
                            onClick={() => downloadPdf(inv.pdf_url, `${inv.invoice_number}.pdf`)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                          >
                            <Download className="w-3 h-3" /> PDF
                          </button>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Adjust Credits Modal */}
      {creditModalAcc && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Adjust Credit Balance</h3>
                <p className="text-[11px] text-slate-500 truncate">
                  {creditModalAcc.user_email || creditModalAcc.organization_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreditModalAcc(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmCreditAdjustment} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Credit Delta (positive to grant, negative to deduct)
                </label>
                <input
                  type="number"
                  required
                  value={creditAmount}
                  onChange={(e) => setCreditAmount(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Audit Ledger Reason *</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={creditReason}
                  onChange={(e) => setCreditReason(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreditModalAcc(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg bg-white hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === creditModalAcc.id}
                  className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg disabled:opacity-50"
                >
                  {busyId === creditModalAcc.id ? 'Applying...' : 'Commit Adjustment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Plan Override Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(planConfirm)}
        title="Confirm Subscription Tier Override"
        description={
          planConfirm
            ? `Switch ${planConfirm.acc.user_email || planConfirm.acc.organization_name} from ${planConfirm.acc.plan_tier} to ${planConfirm.nextTier}? This syncs both CreditAccount and OrganizationSubscription.`
            : ''
        }
        severity="warning"
        confirmLabel="Update Plan Tier"
        onConfirm={handleConfirmPlanChange}
        onCancel={() => setPlanConfirm(null)}
      />
    </SuperAdminShell>
  );
}
