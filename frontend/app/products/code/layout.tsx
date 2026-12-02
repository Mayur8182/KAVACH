import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Code Security, SAST & Secrets',
  description:
    'Unify Semgrep SAST, Gitleaks secret detection, OSV-Scanner SCA, and verified AI auto-fix PRs across every GitHub repository you ship.',
  alternates: { canonical: '/products/code' },
};

export default function CodeProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

