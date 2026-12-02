import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Threat & CVE Intelligence Engine',
  description:
    'Correlate live OSV, NVD, and KEV advisories against your workspace SBOM to prioritize reachable vulnerabilities over theoretical noise.',
  alternates: { canonical: '/products/intelligence' },
};

export default function IntelligenceProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

