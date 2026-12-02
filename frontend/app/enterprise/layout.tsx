import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Enterprise Security & Trust Blueprint',
  description:
    'Enterprise AI cybersecurity controls: SOC 2 alignment, SLSA Level 3 provenance, SSO/SAML 2.0, dedicated VPC enclaves, and custom OPA rulesets.',
  alternates: {
    canonical: '/enterprise',
  },
  openGraph: {
    title: 'Kavach Enterprise Security Blueprint',
    description:
      'SLSA Level 3 provenance, SSO, and dedicated multi-cloud security architecture for enterprise engineering teams.',
    url: 'https://kavachsecurity.me/enterprise',
  },
};

export default function EnterpriseLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
