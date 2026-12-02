import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Platform Architecture & DevSecOps',
  description:
    'Explore the Kavach Security control plane: deterministic OPA gates, real CLI scanners (Semgrep, Trivy, Gitleaks), and eBPF runtime defense.',
  alternates: { canonical: '/platform' },
};

export default function PlatformLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

