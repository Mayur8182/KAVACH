import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Security Graph & Attack Paths',
  description:
    'Visualize connected blast-radius paths linking vulnerable packages, leaked secrets, IAM roles, and public workloads in one security graph.',
  alternates: { canonical: '/products/graph' },
};

export default function GraphProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

