import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'Deterministic Security Architecture',
  description:
    'How Kavach Security enforces separation of duties: AI proposes patches, OPA Rego policies and real CLI scanners decide, and PostgreSQL proves.',
  alternates: { canonical: '/security-architecture' },
};

export default function SecurityArchitecturePage() {
  return (
    <EditorialSeoPage
      canonicalPath="/security-architecture"
      badge="Control Plane Architecture"
      title="Kavach Deterministic Security Architecture"
      intro="Most AI-era security startups embed opaque LLM prompts into authorization paths. Kavach Security is architected on a strict invariant: AI investigates and proposes, while deterministic engines hold sole decision authority."
      summaryDefinition="Kavach Security implements a five-layer architecture uniting Identity & ABAC enforcement, Open Policy Agent (OPA Rego) policy gates, sandboxed CLI scanner execution, eBPF kernel telemetry, and immutable PostgreSQL audit evidence."
      sections={[
        {
          heading: '1. Authorization Pipeline for Every Tool & Deployment Action',
          body: 'No agent or API client receives unrestricted execution access. Every privileged tool request traverses a strict pipeline: Agent -> Tool Request -> Identity -> Authorization -> OPA Policy -> Risk Check -> Approval -> Execution -> Audit.',
          bullets: [
            'Fail-closed policy checks prevent unauthenticated or over-scoped tool execution',
            'Credentials and secrets in tool inputs/outputs are redacted before storage',
            'Dynamic Security Blueprints derive repository-specific security controls automatically',
          ],
        },
        {
          heading: '2. Ephemeral Scanner Sandboxes & PostgreSQL Evidence Ledger',
          body: 'Source repositories scanned via Semgrep, Gitleaks, Trivy, OSV-Scanner, and Checkov execute inside isolated worker sandboxes with wiped temporary workspaces, while rule IDs, policy inputs, diffs, and approval timestamps persist immutably in PostgreSQL.',
        },
      ]}
      faqs={[
        {
          question: 'Why does Kavach pair AI with OPA Rego instead of relying purely on LLM checks?',
          answer:
            'Because LLMs are probabilistic and susceptible to prompt injection or inconsistency. Deterministic OPA Rego policies guarantee identical, auditable allow/block outcomes across CI/CD and runtime MCP calls.',
        },
        {
          question: 'Does Kavach train AI models on customer repositories?',
          answer:
            'No. Customer source code, private secrets, and findings are never used to train foundation models.',
        },
      ]}
    />
  );
}

