import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Pricing & Plans',
  description:
    'Transparent cybersecurity pricing from $0 Free to $29 Pro, $99 Team, and Custom Enterprise plans with SAST, CSPM, eBPF runtime, and MCP gating.',
  alternates: {
    canonical: '/pricing',
  },
  openGraph: {
    title: 'Pricing & Plans | Kavach Security',
    description:
      'Scale DevSecOps scanning and verified PR remediation across Free, Pro, Team, and Enterprise tiers.',
    url: 'https://kavachsecurity.me/pricing',
  },
};

export default function PricingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
