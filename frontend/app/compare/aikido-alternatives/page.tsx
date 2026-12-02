import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'Aikido Security Alternatives Comparison',
  description:
    'Compare Aikido Security alternatives: evaluate Kavach Security for deterministic OPA gating, verified PR remediation, and MCP agent security.',
  alternates: { canonical: '/compare/aikido-alternatives' },
};

export default function AikidoAlternativesPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/compare/aikido-alternatives"
      badge="Platform Comparison"
      title="Aikido Security Alternatives"
      intro="If you appreciate developer-first AppSec simplicity but need deterministic OPA Rego enforcement, verified patch re-scanning, and runtime MCP tool governance for AI coding agents, compare Kavach Security."
      summaryDefinition="Kavach Security is a developer-first DevSecOps and AI cybersecurity platform offering SAST, secrets, SCA, CSPM, eBPF runtime defense, OPA policy gates, and a Scoped MCP Gateway for AI agents."
      comparison={{
        heading: 'Kavach Security vs Developer AppSec Platforms',
        alternativeLabel: 'Point Developer AppSec Scanners',
        rows: [
          {
            capability: 'Core Engines',
            kavach: 'Semgrep, Gitleaks, Trivy, OSV-Scanner, Checkov & OPA Rego',
            alternative: 'Unified scanner wrappers focused primarily on developer triage UI',
          },
          {
            capability: 'AI Agent & MCP Security',
            kavach: 'Dedicated Scoped MCP Gateway with ABAC permissions & audit logging',
            alternative: 'No dedicated MCP proxy / agent tool authorization plane',
          },
          {
            capability: 'Remediation Integrity',
            kavach: 'Original code + diff + validation + mandatory rescan pass before closing finding',
            alternative: 'Standard autofix suggestions with varying verification depth',
          },
          {
            capability: 'Self-Serve Entry Tier',
            kavach: 'Free ($0) + Pro ($29/mo) + Team ($99/mo) + Custom Enterprise',
            alternative: 'Free tier with team pricing scaling per seat count',
          },
        ],
      }}
      sections={[
        {
          heading: 'Securing Both Human Commits and Autonomous AI Agents',
          body: 'Modern engineering workflows do not stop at CI/CD pull requests: developers invoke Claude, Cursor, ChatGPT, and custom MCP servers directly against codebases and infrastructure. Kavach applies the same deterministic policy rigor to AI tool calls as it applies to repository scans.',
          bullets: [
            'Never delegates final allow/block security authority to an LLM',
            'Enforces explicit PostgreSQL audit logs linking every rule ID and evidence artifact',
            'Supports full eBPF container runtime inspection alongside pre-merge SAST & IaC',
          ],
        },
      ]}
      faqs={[
        {
          question: 'How does Kavach differ from Aikido Security?',
          answer:
            'Both focus on reducing security noise for developers, while Kavach adds deterministic Open Policy Agent (OPA Rego) decision gates, mandatory scanner re-testing before marking fixes resolved, and a native Scoped MCP Gateway for AI agents.',
        },
        {
          question: 'Does Kavach include cloud posture (CSPM) and secret scanning?',
          answer:
            'Yes. Kavach unifies SAST, Gitleaks secret detection, Trivy container security, Checkov IaC, multi-cloud CSPM, and runtime telemetry in one control plane.',
        },
      ]}
    />
  );
}

