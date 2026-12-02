import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'Secrets Detection & Key Hygiene',
  description:
    'Catch hardcoded API keys, tokens, and private credentials across commits and pull requests using Gitleaks and automated pre-merge gates.',
  alternates: { canonical: '/secrets-detection' },
};

export default function SecretsDetectionPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/secrets-detection"
      badge="Secrets Scanning & Redaction"
      title="Secrets Detection & Key Hygiene"
      intro="Leaked cloud keys, database URIs, and personal access tokens remain the fastest path to repository and AI-agent compromise. Kavach combines real Gitleaks commit scanning with strict MCP secret redaction."
      summaryDefinition="Kavach Security detects exposed credentials across repository trees and commit histories using Gitleaks while redacting sensitive values in MCP tool telemetry and blocking unredacted commits with OPA policy gates."
      comparison={{
        heading: 'Regex Scripts vs Kavach Secrets Detection',
        alternativeLabel: 'Ad-Hoc Pre-Commit Regexes',
        rows: [
          {
            capability: 'History & Pattern Engine',
            kavach: 'Real Gitleaks signature + entropy rules across working trees, commits, and PR diffs',
            alternative: 'Fragile local regex scripts skipped via --no-verify',
          },
          {
            capability: 'AI & MCP Data Loss Prevention',
            kavach: 'Intercepts secret reads (`SECRET_READ`) and masks secrets before entering LLM context',
            alternative: 'Coding agents freely reading `.env` files into prompts and external logs',
          },
          {
            capability: 'Audit & Rotation Workflow',
            kavach: 'Logs redacted fingerprint metadata and file path without exposing raw secret text in DB',
            alternative: 'Echoes plaintext credentials directly inside CI build logs',
          },
        ],
      }}
      sections={[
        {
          heading: 'Protecting Both Git History and AI Coding Tools',
          body: 'Even if a developer never commits `.env`, an unrestricted AI assistant can read local credentials during debugging. Kavach protects both fronts: scanning repositories with Gitleaks while enforcing DLP redaction across our MCP Security Gateway (/mcp-security).',
          bullets: [
            'Detects AWS IAM keys, GitHub/GitLab PATs, Stripe keys, JWT secrets, RSA/SSH private keys, and DB connection strings',
            'Automatically masks matched secrets to `****` across tool responses and audit payloads',
            'Enforces hard merge blocks via OPA Rego until compromised credentials are revoked and removed from commits',
          ],
        },
        {
          heading: 'Zero Plaintext Leak Storage',
          body: 'Findings record rule ID, commit SHA, file path, line number, and masked fingerprint snippets so security teams can triage exposure without copying raw secrets into downstream logs.',
        },
      ]}
      faqs={[
        {
          question: 'How does Kavach detect leaked secrets in repositories?',
          answer:
            'Kavach runs Gitleaks across files, branches, and git commit diffs to detect high-entropy strings and known provider token signatures for cloud, Git, payment, and database credentials.',
        },
        {
          question: 'Does Kavach protect against AI coding assistants reading .env files?',
          answer:
            'Yes. Through the MCP Security Gateway (/mcp-security), OPA Rego policies restrict direct secret reads and mask sensitive token patterns before payloads reach an LLM.',
        },
      ]}
    />
  );
}

