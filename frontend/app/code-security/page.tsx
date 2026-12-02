import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'Code Security & AI Remediation',
  description:
    'Deterministic code security combining Semgrep SAST, Gitleaks secrets scanning, OSV SCA, and verified pull request remediation with rescan proof.',
  alternates: { canonical: '/code-security' },
};

export default function CodeSecurityPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/code-security"
      badge="Code Security Platform"
      title="Code Security & AI Remediation"
      intro="Modern engineering teams need code security that goes beyond noisy static alerts without trusting unverified AI rewrites. Kavach Security pairs real SAST, secrets, and dependency scanners with deterministic remediation verification."
      summaryDefinition="Kavach Security scans connected repositories with Semgrep, Gitleaks, Trivy, and OSV in isolated worker processes, proposes context-aware diffs, validates patches in sandbox checks, and marks vulnerabilities fixed only after re-scanning passes."
      comparison={{
        heading: 'Alert-Only Scanners vs Kavach Code Security',
        alternativeLabel: 'Standalone Alert Scanners',
        rows: [
          {
            capability: 'Multi-Engine Coverage',
            kavach: 'Semgrep SAST, Gitleaks secrets, OSV & Trivy SCA, and Checkov IaC in one pipeline',
            alternative: 'Disconnected single-purpose tools with fragmented alert queues',
          },
          {
            capability: 'Fix Verification Gate',
            kavach: 'Original diff + validation test + deterministic rescan required before closing findings',
            alternative: 'Manual triage or unverified LLM suggestions pasted into pull requests',
          },
          {
            capability: 'Policy Authority',
            kavach: 'OPA Rego merge policies decide block or allow based on rule ID and severity',
            alternative: 'Advisory severities easily bypassed without auditable receipts',
          },
          {
            capability: 'Failure Transparency',
            kavach: 'Reports SCAN FAILED or NOT CONNECTED explicitly with real remediation diagnostics',
            alternative: 'Silent timeouts or empty dashboards mistaken for clean builds',
          },
        ],
      }}
      sections={[
        {
          heading: 'Context-Rich Scanning Across Every Pull Request',
          body: 'When a repository is connected via GitHub App or workspace import, Kavach executes real CLI security engines against the branch tree and persists normalized findings, CWE/CVE identifiers, file paths, and evidence metadata in PostgreSQL.',
          bullets: [
            'Supports Semgrep AST rules, Gitleaks entropy & commit regexes, OSV/Trivy advisories, and Checkov IaC policies',
            'Feeds full architecture blueprints and file context into patch proposals rather than blind single-line snippets',
            'Interactive workflows live alongside API scanning (/products/api-security) and codebase scanning (/products/codebase-scanning)',
          ],
        },
        {
          heading: 'Live Scanner Execution vs. Product Walkthroughs',
          body: 'Public walkthrough screens illustrate the multi-step remediation lifecycle with representative sample repositories, while active workspaces run real local/container analyzers and require zero unverified auto-merges.',
        },
      ]}
      faqs={[
        {
          question: 'Which code security engines does Kavach run?',
          answer:
            'Kavach integrates deterministic security engines including Semgrep for SAST, Gitleaks for secret detection, OSV and Trivy for open-source dependencies, Checkov for IaC, and Open Policy Agent (OPA) Rego rules.',
        },
        {
          question: 'When is a code finding marked remediated in Kavach?',
          answer:
            'A finding is marked remediated only after generating the proposed diff, applying validation checks, and confirming the target vulnerability disappears on deterministic rescanning.',
        },
        {
          question: 'Where can I inspect API-specific code security workflows?',
          answer:
            'You can review API endpoint discovery, schema validation, and runtime contract testing on the dedicated API Security workflow page (/products/api-security).',
        },
      ]}
    />
  );
}

