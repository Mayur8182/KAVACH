import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Documentation & API Reference',
  description:
    'Technical documentation for Kavach Security: SAST/SCA scanners, eBPF kernel telemetry, OPA Rego policies, CLI workflows, and MCP gateway setup.',
  alternates: {
    canonical: '/docs',
  },
  openGraph: {
    title: 'Kavach Technical Documentation',
    description:
      'Architecture, API references, CLI integration, and deterministic security guides.',
    url: 'https://kavachsecurity.me/docs',
  },
};

export default function DocsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
