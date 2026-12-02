import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Interactive Security Demo & Sandbox',
  description:
    'Book a live Kavach Security walkthrough or inspect real SAST/SCA triage, verified auto-fix diffs, eBPF probes, and MCP agent governance.',
  alternates: {
    canonical: '/demo',
  },
  openGraph: {
    title: 'Kavach Interactive Security Demo',
    description:
      'Experience live finding triage, automated remediation diffs, and eBPF guardrails with Kavach Security.',
    url: 'https://kavachsecurity.me/demo',
  },
};

export default function DemoLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
