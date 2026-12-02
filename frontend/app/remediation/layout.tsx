import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Automated Code Remediation & Auto-Fix',
  description:
    'Deterministic auto-fix PRs backed by Semgrep SAST, Gitleaks, Trivy, Checkov, and OPA Rego gates. Every AI patch is re-scanned before merge.',
  alternates: { canonical: '/remediation' },
  openGraph: {
    title: 'Verified Code Remediation & Auto-Fix | Kavach Security',
    description:
      'Stop merging unverified AI code suggestions. Kavach validates every remediation diff through real security scanners and test suites.',
    url: 'https://kavachsecurity.me/remediation',
  },
};

export default function RemediationLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

