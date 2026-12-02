import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'CSPM & Multi-Cloud Security',
  description:
    'Continuously audit AWS, GCP, Azure, and Kubernetes posture. Detect IAM over-privilege, public storage buckets, and Terraform drift early.',
  alternates: { canonical: '/products/cloud' },
};

export default function CloudProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

