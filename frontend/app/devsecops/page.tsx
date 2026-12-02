import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'DevSecOps Platform — Code to Runtime',
  description:
    'Unified DevSecOps platform combining Semgrep SAST, Gitleaks secrets, Trivy containers, Checkov IaC, CSPM, and verified auto-fix pull requests.',
  alternates: { canonical: '/devsecops' },
};

export default function DevSecOpsPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/devsecops"
      badge="Unified DevSecOps"
      title="DevSecOps Security Platform From Commit to Runtime"
      intro="Modern teams no longer stitch together separate point vendors for code analysis, secret detection, container scanning, Terraform checks, and cloud posture. Kavach Security runs them in one deterministic control plane."
      summaryDefinition="Kavach Security is a unified DevSecOps cybersecurity platform running real open-source and deterministic security engines—Semgrep, Gitleaks, Trivy, OSV-Scanner, Checkov, and Open Policy Agent (OPA)—from GitHub pull request to Linux eBPF runtime."
      comparison={{
        heading: 'Fragmented Security Stack vs Kavach DevSecOps Control Plane',
        alternativeLabel: 'Disconnected Point Tools',
        rows: [
          {
            capability: 'Code & Secret Security',
            kavach: 'Semgrep SAST + Gitleaks secret detection + verified PR auto-fix in one run',
            alternative: 'Separate SAST and secrets bots posting uncoordinated PR comments',
          },
          {
            capability: 'Containers, SCA & IaC',
            kavach: 'Trivy, OSV-Scanner, and Checkov correlate SBOMs directly to Terraform & Dockerfiles',
            alternative: 'Disconnected dependency alerts without cloud deployment blast radius',
          },
          {
            capability: 'Policy Gatekeeper',
            kavach: 'Uniform OPA Rego evaluation across CI/CD pipelines, cloud configs & MCP tools',
            alternative: 'Different proprietary YAML severity thresholds per scanner',
          },
          {
            capability: 'Auditability & Proof',
            kavach: 'Complete PostgreSQL trail tying rule IDs, diffs, and re-scan passes together',
            alternative: 'Ephemeral CI logs lost after artifact expiration',
          },
        ],
      }}
      sections={[
        {
          heading: 'Real Security Scanners — Zero Simulated Results',
          body: 'Kavach directly executes Semgrep, Gitleaks, Trivy, OSV-Scanner, Checkov, and OPA inside isolated worker containers. If a scanner finds zero issues, you see zero findings; if a scanner fails or credentials are disconnected, explicit diagnostic telemetry tells you why.',
          bullets: [
            'Asynchronous background job tracking with QUEUED, RUNNING, COMPLETED, FAILED, and CANCELLED states',
            'Re-scan verification proves remediation diffs actually eliminate vulnerabilities before merge',
            'Transparent pricing starting Free ($0), Pro ($29/mo), Team ($99/mo), and Enterprise Custom',
          ],
        },
      ]}
      faqs={[
        {
          question: 'Which security categories are included in Kavach DevSecOps?',
          answer:
            'Kavach covers SAST code scanning, SCA open-source dependency auditing, secret scanning, container image scanning, Infrastructure as Code (Terraform/K8s), multi-cloud CSPM, DAST API discovery, eBPF runtime protection, and MCP AI agent governance.',
        },
        {
          question: 'How fast can developers start using Kavach on GitHub?',
          answer:
            'Engineers can sign up free, connect a GitHub repository in under two minutes, and receive deterministic scan results plus verified PR remediation suggestions.',
        },
      ]}
    />
  );
}

