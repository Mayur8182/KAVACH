import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Legal, Ethics & Compliance Hub',
  description:
    'Review Kavach Security legal commitments: terms of service, IP ownership guarantees, GDPR and CCPA data processing, and disclosure policies.',
  alternates: { canonical: '/legal' },
};

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

