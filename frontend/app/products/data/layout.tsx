import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Data Security Posture & DLP',
  description:
    'Locate sensitive PII, keys, and credentials across repositories, databases, and AI agent tool outputs with automated DLP policy enforcement.',
  alternates: { canonical: '/products/data' },
};

export default function DataProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

