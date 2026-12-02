import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'Deterministic SAST Scanner',
  description:
    'Run Semgrep-powered SAST across Python, TypeScript, Go, and polyglot codebases with contextual triage and verified remediation rescanning.',
  alternates: { canonical: '/sast-scanner' },
};

export default function SastScannerPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/sast-scanner"
      badge="Static Application Security Testing"
      title="Deterministic SAST Scanner"
      intro="Static Application Security Testing (SAST) fails developers when slow, noisy rulesets bury real injection and authorization flaws. Kavach executes real Semgrep AST rules with contextual blueprint filtering and rescan verification."
      summaryDefinition="Kavach’s SAST scanner executes real Semgrep static analysis across source trees to detect injection, broken auth, XSS, SSRF, and insecure cryptography—surfacing exact rule IDs, line ranges, and deterministic rescan proof."
      comparison={{
        heading: 'Legacy SAST vs Kavach Deterministic SAST',
        alternativeLabel: 'Legacy Enterprise SAST',
        rows: [
          {
            capability: 'Rule Transparency',
            kavach: 'Real Semgrep rule IDs, CWE tags, and matched AST lines stored in PostgreSQL',
            alternative: 'Opaque proprietary severity scores with limited rule inspection',
          },
          {
            capability: 'Error & Failure Handling',
            kavach: 'Exposes real scanner CLI failures (SCAN FAILED) instead of reporting 0 vulnerabilities',
            alternative: 'Silent partial parses reporting artificially clean runs',
          },
          {
            capability: 'Remediation Loop',
            kavach: 'Proposes context-aware fix diff, runs tests, and rescans via Semgrep before closing',
            alternative: 'Static PDF/SARIF dump left for manual developer investigation',
          },
        ],
      }}
      sections={[
        {
          heading: 'AST-Level Detection Backed by Application Context',
          body: 'Rather than asking an LLM to guess whether source files contain vulnerabilities, Kavach invokes real Semgrep analyzers first. Language models then receive repository context, blueprint constraints, and exact findings to draft minimal targeted fixes.',
          bullets: [
            'Covers Python, TypeScript, JavaScript, Go, Java, and backend API frameworks',
            'Detects SQL injection, unsafe subprocess execution, SSRF, JWT flaws, and insecure deserialization',
            'Integrates seamlessly with Secret Detection (/secrets-detection) and SCA (/sca-scanner) pipelines',
          ],
        },
        {
          heading: 'Example Pipeline Gate Behavior',
          body: 'In connected workspaces, failed SAST checks block release approval automatically via OPA Rego rules (`rule.severity == "ERROR"`) while logging complete execution timestamps and stdout/stderr diagnostics.',
        },
      ]}
      faqs={[
        {
          question: 'Does Kavach actually execute Semgrep instead of simulating SAST output?',
          answer:
            'Yes. Connected repositories execute real Semgrep static analysis jobs in isolated workers. If the scanner encounters an error or missing target, Kavach reports SCAN FAILED with diagnostics rather than inventing zero findings.',
        },
        {
          question: 'How does Kavach reduce SAST false-positive noise?',
          answer:
            'Kavach pairs deterministic Semgrep AST pattern matching with project blueprint context—accounting for framework sanitizers, auth middleware, and reachability—while never suppressing critical policy gates.',
        },
      ]}
    />
  );
}

