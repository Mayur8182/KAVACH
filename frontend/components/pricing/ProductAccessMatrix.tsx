'use client';

import React from 'react';

export type AccessStatus = 'Included' | 'Limited' | 'Add-on' | 'Enterprise' | 'Unavailable';

export interface ProductModuleItem {
  id: string;
  name: string;
  engine: string;
  plans: Record<
    'free' | 'pro' | 'team' | 'enterprise',
    {
      status: AccessStatus;
      note: string;
      addon_id?: string;
    }
  >;
}

export interface ProductAccessGroup {
  category: string;
  product_key: string;
  items: ProductModuleItem[];
}

export interface AddonItem {
  id: string;
  name: string;
  description: string;
  monthly_usd: number;
  annual_monthly_usd: number;
}

export interface ProductAccessMatrixProps {
  groups: ProductAccessGroup[];
  selectedPlan: 'free' | 'pro' | 'team' | 'enterprise';
  billingCycle: 'monthly' | 'annual';
  selectedAddons: string[];
  addonsById: Record<string, AddonItem>;
  diffOnly: boolean;
  onToggleDiffOnly: (next: boolean) => void;
  onToggleAddon?: (addonId: string) => void;
}

function getStatusClasses(status: AccessStatus): string {
  switch (status) {
    case 'Included':
      return 'bg-[#ECFDF5] text-[#065F46] border-[#A7F3D0]';
    case 'Limited':
      return 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]';
    case 'Add-on':
      return 'bg-[#F6F5F0] text-[#111111] border-[#D6D3CB]';
    case 'Enterprise':
      return 'bg-[#F3F4F6] text-[#374151] border-[#E5E7EB]';
    case 'Unavailable':
    default:
      return 'bg-[#F9FAFB] text-[#6B7280] border-[#E5E7EB]';
  }
}

export const ProductAccessMatrix: React.FC<ProductAccessMatrixProps> = ({
  groups,
  selectedPlan,
  billingCycle,
  selectedAddons,
  addonsById,
  diffOnly,
  onToggleDiffOnly,
  onToggleAddon,
}) => {
  const visibleGroups = groups
    .map((group) => {
      const items = diffOnly
        ? group.items.filter((item) => {
            const p = item.plans;
            // Show modules whose paid availability or current plan state differs across plans
            const paidDiff =
              p.pro.status !== p.team.status || p.team.status !== p.enterprise.status;
            const notIncludedHere = p[selectedPlan].status !== 'Included';
            return paidDiff || notIncludedHere;
          })
        : group.items;
      return { ...group, items };
    })
    .filter((g) => g.items.length > 0);

  return (
    <section
      aria-label="Kavach Product Access Matrix"
      data-testid="pricing-product-matrix"
      className="bg-white border border-[#E6E4DD] rounded-2xl p-5 sm:p-6 shadow-[0_4px_16px_-10px_rgba(13,13,18,0.06)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#ECEAE3]">
        <div>
          <h2 className="text-[18px] font-bold text-[#111111] tracking-[-0.015em] m-0">
            Product Access Matrix
          </h2>
          <p className="text-[13px] text-[#6B6B76] mt-0.5 mb-0">
            Entitlements mapped for the selected plan ({selectedPlan.toUpperCase()})
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={diffOnly}
          data-testid="pricing-diff-toggle"
          onClick={() => onToggleDiffOnly(!diffOnly)}
          className="inline-flex items-center gap-2.5 bg-transparent border-0 p-1 cursor-pointer"
        >
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 shrink-0 rounded-full transition-colors duration-150 ${
              diffOnly ? 'bg-[#111111]' : 'bg-[#D6D3CB]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transform transition-transform duration-150 mt-0.5 ${
                diffOnly ? 'translate-x-4.5 ml-0.5' : 'translate-x-0.5'
              }`}
            />
          </span>
          <span className="text-[13px] font-medium text-[#111111]">
            Show differences only
          </span>
        </button>
      </div>

      {visibleGroups.length === 0 ? (
        <div className="py-8 text-center text-[13.5px] text-[#6B6B76]">
          All modules are included in the Enterprise plan. Turn off the difference filter to view every module.
        </div>
      ) : (
        <div className="divide-y divide-[#ECEAE3]">
          {visibleGroups.map((group) => (
            <div key={group.category} className="py-4 first:pt-4 last:pb-1">
              <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-[#6B6B76] mb-3">
                {group.category}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {group.items.map((mod) => {
                  const spec = mod.plans[selectedPlan];
                  const linkedAddon = spec.addon_id ? addonsById[spec.addon_id] : undefined;
                  const addonSelected =
                    Boolean(spec.addon_id && selectedAddons.includes(spec.addon_id));
                  const effectiveStatus: AccessStatus =
                    spec.status === 'Add-on' && addonSelected ? 'Included' : spec.status;
                  const effectivePrice = linkedAddon
                    ? billingCycle === 'annual'
                      ? linkedAddon.annual_monthly_usd
                      : linkedAddon.monthly_usd
                    : null;

                  return (
                    <div
                      key={mod.id}
                      data-testid={`matrix-module-${mod.id}`}
                      data-status={effectiveStatus}
                      className={`rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                        effectiveStatus === 'Included'
                          ? 'bg-white border-[#D6D3CB]'
                          : 'bg-[#FAF9F5] border-[#ECEAE3]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold text-[#111111] truncate">
                          {mod.name}
                        </div>
                        <div className="text-[11.5px] text-[#6B6B76] truncate">
                          {effectiveStatus === 'Included' && spec.status === 'Add-on'
                            ? 'Enabled via add-on'
                            : linkedAddon && effectivePrice !== null
                            ? `${linkedAddon.name} (+$${Number.isInteger(effectivePrice) ? effectivePrice : effectivePrice.toFixed(2)}/mo)`
                            : spec.note}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {spec.status === 'Add-on' && spec.addon_id && onToggleAddon && (
                          <button
                            type="button"
                            onClick={() => onToggleAddon(spec.addon_id!)}
                            className="text-[11px] font-semibold text-[#111111] underline bg-transparent border-0 p-0 cursor-pointer"
                          >
                            {addonSelected ? 'Remove' : 'Add'}
                          </button>
                        )}
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border ${getStatusClasses(
                            effectiveStatus
                          )}`}
                        >
                          {effectiveStatus}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

