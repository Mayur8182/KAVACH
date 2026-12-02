import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Enterprise Proof-of-Concept Guide',
  description:
    'Run a structured Kavach Security proof-of-concept: connect repositories, evaluate Semgrep/Trivy/Checkov findings, and verify OPA policy gates.',
  alternates: {
    canonical: '/poc',
  },
  openGraph: {
    title: 'Kavach Proof-of-Concept Deployment',
    description:
      'Evaluate Kavach inside your VPC or cloud account with measurable security benchmarks.',
    url: 'https://kavachsecurity.me/poc',
  },
};

export default function PocLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
