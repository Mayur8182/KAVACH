import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'About Us — AI Cybersecurity & DevSecOps',
  description:
    'Learn how Kavach Security pairs SAST, CSPM, and eBPF scanners with deterministic OPA policy gates to protect modern code, cloud, and AI agents.',
  alternates: { canonical: '/about' },
};

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

