import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Industry DevSecOps Solutions',
  description:
    'DevSecOps and AI security architectures for FinTech, healthcare, SaaS engineering teams, and enterprises enforcing strict OPA compliance.',
  alternates: {
    canonical: '/solutions',
  },
  openGraph: {
    title: 'Kavach Security Solutions',
    description:
      'Security architectures for high-growth startups, regulated finance, and multi-cloud enterprises.',
    url: 'https://kavachsecurity.me/solutions',
  },
};

export default function SolutionsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
