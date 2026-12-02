import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'AI Agent Security & Guardrails',
  description:
    'Govern Claude, Cursor, ChatGPT, and Gemini coding agents with scoped tool execution, OPA Rego decision gates, and PostgreSQL audit proof.',
  alternates: { canonical: '/ai-agent-security' },
};

export default function AiAgentSecurityPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/ai-agent-security"
      badge="AI Agent Security Platform"
      title="AI Agent Security & Runtime Guardrails"
      intro="Engineering organizations are rolling out autonomous coding and operations agents across production repositories and cloud accounts. Kavach Security governs agent permissions deterministically so AI speed never becomes an unmonitored security bypass."
      summaryDefinition="Kavach Security is an AI agent security platform enforcing scoped identity, least-privilege ABAC controls, OPA Rego policy checks, human approval gates, and immutable PostgreSQL audit evidence across autonomous software agents."
      sections={[
        {
          heading: 'Separation of Proposal and Security Authority',
          body: 'Generative models are probabilistic systems designed for synthesis, not hard security boundary enforcement. Kavach guarantees that AI agents can analyze code, surface vulnerability context, and draft candidate patches—while OPA Rego policies and security scanners decide every permit, block, secret access, or deployment.',
          bullets: [
            'Per-agent identities track exact ownership, delegation chain, session state, and token scope',
            'Prohibited permissions prevent agents from reading raw secrets or running arbitrary destructive shell commands',
            'High-risk actions route to explicit human approval queues with full evidence inspection',
          ],
        },
        {
          heading: 'Verified Auto-Fix & Sandbox Re-Scanning',
          body: 'Before an AI agent proposes a pull request fix, Kavach executes real security tools—Semgrep, Gitleaks, Trivy, OSV-Scanner, and Checkov—inside isolated worker sandboxes to verify the issue is cleanly eliminated.',
        },
      ]}
      faqs={[
        {
          question: 'How does Kavach Security protect organizations adopting AI coding agents?',
          answer:
            'Kavach tracks agent identities and sessions, restricts dangerous tool scopes, evaluates every tool request against OPA Rego policies, redacts secrets in outputs, and verifies AI code patches through real security scanners before merge.',
        },
        {
          question: 'What audit evidence does Kavach record for agent behavior?',
          answer:
            'Every tool request stores the agent identity, rule ID, OPA evaluation outcome, redacted parameters, execution status, and timestamp in PostgreSQL for incident forensics and compliance audits.',
        },
      ]}
    />
  );
}

