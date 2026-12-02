import React from 'react';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'AI Agent Security & MCP Gateway',
  description:
    'Enforce identity, least-privilege ABAC scopes, OPA Rego guardrails, and cryptographic audit logs across autonomous AI agents and MCP tools.',
  alternates: { canonical: '/products/agent' },
};

export default function AgentProductLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

