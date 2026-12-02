import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'System Status & Scanner Telemetry',
  description:
    'Live operational status for Kavach Security scanners, MCP gateway endpoints, Open Policy Agent engines, and immutable PostgreSQL audit logs.',
  alternates: { canonical: '/status' },
};

export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

