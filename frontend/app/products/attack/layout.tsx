import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'DAST & Attack Surface Testing',
  description:
    'Discover exposed APIs, validate exploitability with controlled breach simulation, and eliminate attack paths continuously with Kavach Security.',
  alternates: { canonical: '/products/attack' },
};

export default function AttackProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

