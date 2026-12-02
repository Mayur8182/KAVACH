import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Autonomous SOC & Incident Triage',
  description:
    'Automate security alert correlation, forensic timeline reconstruction, and policy-approved incident response with PostgreSQL evidence trails.',
  alternates: { canonical: '/products/soc' },
};

export default function SocProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

