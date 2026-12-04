'use client';

import React from 'react';

export interface ComparisonRow {
  feature: string;
  free: string;
  pro: string;
  team: string;
  enterprise: string;
}

export interface ComparisonGroup {
  group: string;
  rows: ComparisonRow[];
}

export interface PlanComparisonTableProps {
  groups: ComparisonGroup[];
  selectedPlan: 'free' | 'pro' | 'team' | 'enterprise';
}

export const PlanComparisonTable: React.FC<PlanComparisonTableProps> = ({
  groups,
  selectedPlan,
}) => {
  const columns: Array<{ key: 'free' | 'pro' | 'team' | 'enterprise'; label: string }> = [
    { key: 'free', label: 'Free' },
    { key: 'pro', label: 'Pro' },
    { key: 'team', label: 'Team' },
    { key: 'enterprise', label: 'Enterprise' },
  ];

  return (
    <section
      aria-label="Full Plan Comparison"
      data-testid="pricing-comparison-table"
      className="bg-white border border-[#E6E4DD] rounded-2xl shadow-[0_4px_16px_-10px_rgba(13,13,18,0.06)] overflow-x-auto lg:overflow-visible"
    >
      <div className="px-5 sm:px-6 py-4 border-b border-[#ECEAE3]">
        <h2 className="text-[18px] font-bold text-[#111111] tracking-[-0.015em] m-0">
          Plan Comparison
        </h2>
        <p className="text-[13px] text-[#6B6B76] mt-0.5 mb-0">
          Complete module coverage, quotas, and support guarantees across tiers.
        </p>
      </div>

      <div className="kavach-table-responsive">
        <table className="w-full min-w-[700px] border-collapse text-left">
        <thead className="sticky top-0 z-10 bg-white border-b border-[#E6E4DD] shadow-[0_1px_0_#E6E4DD]">
          <tr>
            <th className="py-3.5 px-5 sm:px-6 text-[12px] font-bold uppercase tracking-[0.06em] text-[#6B6B76] w-[32%]">
              Feature
            </th>
            {columns.map((col) => {
              const active = selectedPlan === col.key;
              return (
                <th
                  key={col.key}
                  className={`py-3.5 px-4 text-[13px] font-bold tracking-[-0.01em] w-[17%] ${
                    active ? 'bg-[#FAF9F5] text-[#111111]' : 'text-[#111111]'
                  }`}
                >
                  {col.label}
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody>
          {groups.map((grp) => (
            <React.Fragment key={grp.group}>
              <tr className="bg-[#F6F5F0] border-y border-[#ECEAE3]">
                <th
                  colSpan={5}
                  className="py-2.5 px-5 sm:px-6 text-[11px] font-bold uppercase tracking-[0.08em] text-[#4B5563]"
                >
                  {grp.group}
                </th>
              </tr>

              {grp.rows.map((row) => (
                <tr key={row.feature} className="border-b border-[#F1EFE9] last:border-b-0">
                  <td className="py-3 px-5 sm:px-6 text-[13px] font-medium text-[#111111]">
                    {row.feature}
                  </td>
                  {columns.map((col) => {
                    const val = row[col.key];
                    const active = selectedPlan === col.key;
                    const isMuted =
                      val === 'Unavailable' || val === 'Enterprise';
                    return (
                      <td
                        key={col.key}
                        className={`py-3 px-4 text-[13px] ${
                          active ? 'bg-[#FAF9F5] font-semibold' : ''
                        } ${isMuted ? 'text-[#6B7280]' : 'text-[#111111]'}`}
                      >
                        {val}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </React.Fragment>
          ))}
        </tbody>
      </table>
      </div>
    </section>
  );
};
