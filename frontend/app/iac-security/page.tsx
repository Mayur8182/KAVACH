import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'IaC Security for Terraform & K8s',
  description:
    'Detect Terraform, Dockerfile, Helm, and Kubernetes misconfigurations before merge with Checkov rules, OPA policies, and runtime verification.',
  alternates: { canonical: '/iac-security' },
};

export default function IacSecurityPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/iac-security"
      badge="Infrastructure as Code Security"
      title="IaC Security for Terraform & K8s"
      intro="A single wildcard IAM policy or unencrypted storage definition in Terraform or Kubernetes exposes entire production environments. Kavach validates IaC templates deterministically prior to deployment."
      summaryDefinition="Kavach Security scans Terraform, CloudFormation, Kubernetes YAML, Helm charts, and Dockerfiles with Checkov and OPA Rego policies to block privilege escalation, public exposure, and unencrypted storage before merge."
      comparison={{
        heading: 'Manual Cloud Reviews vs Kavach IaC Security',
        alternativeLabel: 'Post-Deploy Cloud Alerting',
        rows: [
          {
            capability: 'Shift-Left Engine',
            kavach: 'Executes Checkov + custom OPA Rego rules directly against repository IaC files',
            alternative: 'Waits until resources deploy into AWS/GCP before raising posture alerts',
          },
          {
            capability: 'Kubernetes & Container Hardening',
            kavach: 'Flags privileged pods, hostPath mounts, missing resource limits, and root users',
            alternative: 'Separate admission scripts with no correlation back to Git commits',
          },
          {
            capability: 'Verified Diff Generation',
            kavach: 'Outputs exact HCL or YAML patch diff plus post-edit Checkov rescan validation',
            alternative: 'Generic documentation links leaving engineers to rewrite modules manually',
          },
        ],
      }}
      sections={[
        {
          heading: 'Preventing Misconfigurations Across Multi-Cloud Templates',
          body: 'Kavach parses HCL modules, variable defaults, Kubernetes Deployment specs, and Dockerfiles to verify encryption at rest, private subnet placement, TLS enforcement, and least-privilege service accounts.',
          bullets: [
            'Executes real Checkov checks combined with organization-specific OPA Rego guardrails',
            'Maps IaC findings directly to cloud posture checks (/cloud-security) and Trust Center controls (/trust-center)',
            'Blocks unapproved public exposure before infrastructure pipelines execute `terraform apply`',
          ],
        },
        {
          heading: 'Reproducible Rescanning After Every Edit',
          body: 'Remediation patches modify only the targeted resource block, preserve module structure, and re-run Checkov to prove the rule ID clears without introducing regressions.',
        },
      ]}
      faqs={[
        {
          question: 'Which Infrastructure-as-Code formats can Kavach scan?',
          answer:
            'Kavach scans Terraform (.tf/.tfvars), AWS CloudFormation, Kubernetes manifests, Helm charts, Dockerfiles, and Docker Compose templates via Checkov and OPA.',
        },
        {
          question: 'Can security teams enforce custom organization policies on Terraform?',
          answer:
            'Yes. Teams author deterministic Open Policy Agent (OPA) Rego policies alongside built-in Checkov checks to enforce naming, tagging, region residency, or encryption constraints.',
        },
      ]}
    />
  );
}

