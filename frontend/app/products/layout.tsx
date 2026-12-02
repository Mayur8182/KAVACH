import React from 'react';
import type { Metadata } from 'next';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export const metadata: Metadata = {
  title: 'Products & Security Suite Overview',
  description:
    'Explore Kavach Security products: SAST code scanning, secret detection, CSPM cloud posture, eBPF runtime defense, and MCP AI agent governance.',
  alternates: {
    canonical: '/products',
  },
  openGraph: {
    title: 'Kavach Security Products Suite Overview',
    description:
      'Unified DevSecOps control plane across code repositories, cloud infrastructure, runtime workloads, and AI agents.',
    url: 'https://kavachsecurity.me/products',
  },
};

export default function ProductsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}
      <EnterpriseFooter />
    </>
  );
}
