import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'Cloud Security & IaC Governance',
  description:
    'Continuous cloud security posture and IaC governance with Checkov policy checks, drift detection, and deterministic OPA Rego enforcement.',
  alternates: { canonical: '/cloud-security' },
};

export default function CloudSecurityPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/cloud-security"
      badge="Cloud & Posture Governance"
      title="Cloud Security & IaC Governance"
      intro="Cloud security failures routinely start in unreviewed IAM bindings, public storage buckets, and Kubernetes manifests. Kavach connects infrastructure-as-code scanning with live cloud account posture verification."
      summaryDefinition="Kavach Security evaluates AWS, GCP, Azure, and Kubernetes posture alongside Terraform and Helm manifests using Checkov and OPA Rego policies, explicitly distinguishing connected accounts from NOT CONNECTED integrations."
      comparison={{
        heading: 'Static Dashboards vs Kavach Cloud Security',
        alternativeLabel: 'Disconnected CSPM Dashboards',
        rows: [
          {
            capability: 'Code-to-Cloud Traceability',
            kavach: 'Correlates live cloud misconfigurations back to Terraform modules and Kubernetes YAML',
            alternative: 'Logs console findings without linking to source pull requests',
          },
          {
            capability: 'Credential Integrity',
            kavach: 'Shows NOT CONNECTED or AUTHENTICATION FAILED explicitly when credentials are absent or invalid',
            alternative: 'Displays synthetic demo clusters mixed with production accounts',
          },
          {
            capability: 'Policy Engine',
            kavach: 'Deterministic OPA Rego enforcement with rule ID, payload, and PostgreSQL audit log',
            alternative: 'Rigid vendor checks difficult to customize for internal blueprints',
          },
        ],
      }}
      sections={[
        {
          heading: 'Pre-Deploy IaC Guardrails and Live Resource Audits',
          body: 'Before Terraform apply or cluster rollout completes, Checkov and OPA Rego policies inspect least-privilege IAM permissions, encryption defaults, network ingress exposure, and container security contexts.',
          bullets: [
            'Covers Terraform, AWS CloudFormation, Kubernetes manifests, Helm charts, and Dockerfiles',
            'Persists cloud audit evidence, policy evaluations, and remediation PR diffs in PostgreSQL',
            'Explore full runtime workflows on our Cloud Security product suite (/products/cloud) and IaC Scanner (/iac-security)',
          ],
        },
        {
          heading: 'Clear Status Reporting for Enterprise Auditors',
          body: 'Auditors and security engineers can trace every cloud control decision directly to scanner rule IDs, timestamps, and input evaluation payloads—reviewed further in our Trust Center (/trust-center).',
        },
      ]}
      faqs={[
        {
          question: 'How does Kavach connect to cloud environments?',
          answer:
            'Teams authorize read-only or scoped audit credentials for AWS, Azure, GCP, or Kubernetes clusters. When credentials are missing or invalid, Kavach clearly reports NOT CONNECTED or AUTHENTICATION FAILED.',
        },
        {
          question: 'Does cloud security integrate with IaC pull request checks?',
          answer:
            'Yes. Misconfigurations detected in Terraform or Kubernetes manifests are evaluated with Checkov and OPA Rego prior to merge so cloud drift is caught before deployment.',
        },
      ]}
    />
  );
}

