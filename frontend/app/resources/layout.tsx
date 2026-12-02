import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Security Research & Engineering Guides',
  description:
    'Deep dives, threat advisories, and technical guides on cloud posture vulnerabilities, eBPF kernel telemetry, and MCP prompt injection defense.',
  alternates: {
    canonical: '/resources',
  },
  openGraph: {
    title: 'Kavach Security Engineering Resources',
    description:
      'Research papers, compliance checklists, and technical blueprints for modern security engineering teams.',
    url: 'https://kavachsecurity.me/resources',
  },
};

export default function ResourcesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
