import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'eBPF Runtime Workload Defense',
  description:
    'Monitor container syscalls, detect unexpected process executions, and enforce runtime workload guardrails with low-overhead eBPF probes.',
  alternates: { canonical: '/products/protect' },
};

export default function ProtectProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

