import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldCheck, Lock, Server, FileCheck2, Scale } from 'lucide-react';
import { SecuLayerHeader } from '../../components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '../../components/ui/EnterpriseFooter';
import {
  COMPLIANCE_CONTROLS,
  COMPLIANCE_LAST_REVIEWED,
  RUNTIME_VERIFICATION_DISTINCTION,
} from '../../lib/trust/complianceCatalog';

const BASE_URL = 'https://kavachsecurity.me';

export const metadata: Metadata = {
  title: 'Trust Center & Compliance Status',
  description:
    'Live compliance status, security controls, OPA policy enforcement, and transparent audit readiness evidence for Kavach Security.',
  alternates: { canonical: `${BASE_URL}/trust-center` },
  openGraph: {
    title: 'Trust Center & Compliance Status | Kavach Security',
    description:
      'Transparent compliance readiness, deterministic control evidence, and data protection architecture for Kavach Security.',
    url: `${BASE_URL}/trust-center`,
    siteName: 'Kavach Security',
    type: 'website',
  },
};

const TRUST_FAQS = [
  {
    question: 'What is Kavach Security’s current SOC 2 Type II and ISO 27001 status?',
    answer:
      'Both SOC 2 Type II and ISO/IEC 27001:2022 are currently In Progress (Audit Readiness). Platform controls—PostgreSQL audit trails, isolated scan execution, RBAC, and OPA Rego gates—are implemented while formal third-party attestation reports are pending.',
  },
  {
    question: 'Does Kavach Security train AI models on customer repositories?',
    answer:
      'No. Source code, secrets scan telemetry, dependency graphs, and infrastructure templates are never used to train foundation models and are wiped when ephemeral scan jobs finish.',
  },
  {
    question: 'How does Kavach distinguish live scan evidence from product walkthroughs?',
    answer:
      'Connected repositories execute real Semgrep, Gitleaks, Trivy, OSV, Checkov, and OPA Rego checks with persisted PostgreSQL findings. Unconfigured integrations explicitly display NOT CONNECTED.',
  },
];

function statusStyle(tone: 'amber' | 'emerald' | 'neutral') {
  if (tone === 'amber') {
    return { backgroundColor: '#FEF3C7', color: '#92400E', border: '1px solid #FDE68A' };
  }
  if (tone === 'emerald') {
    return { backgroundColor: '#ECFDF5', color: '#047857', border: '1px solid #A7F3D0' };
  }
  return { backgroundColor: '#F4F4F5', color: '#3F3F46', border: '1px solid #E4E4E7' };
}

export default function TrustCenterPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        name: 'Kavach Security Trust Center & Compliance Status',
        url: `${BASE_URL}/trust-center`,
        dateModified: '2026-12-01',
        publisher: {
          '@type': 'Organization',
          name: 'Kavach Security',
          url: BASE_URL,
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
          { '@type': 'ListItem', position: 2, name: 'Trust Center', item: `${BASE_URL}/trust-center` },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: TRUST_FAQS.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: {
            '@type': 'Answer',
            text: faq.answer,
          },
        })),
      },
    ],
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#FFFFFF', color: '#09090B', display: 'flex', flexDirection: 'column' }}>
      <SecuLayerHeader />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <main style={{ flex: 1, maxWidth: '1040px', width: '100%', margin: '0 auto', padding: '128px 24px 88px' }}>
        <div style={{ borderBottom: '1px solid #E4E4E7', paddingBottom: '28px', marginBottom: '36px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 12px', backgroundColor: '#F4F4F5', border: '1px solid #E4E4E7', borderRadius: '999px', fontSize: '12px', fontWeight: 600, color: '#09090B', marginBottom: '14px' }}>
            <ShieldCheck size={14} color="#09090B" />
            <span>Trust Center &bull; Reviewed {COMPLIANCE_LAST_REVIEWED}</span>
          </div>
          <h1 style={{ fontSize: 'clamp(1.9rem, 3.6vw, 2.5rem)', fontWeight: 800, margin: '0 0 12px', letterSpacing: '-0.025em', color: '#0F172A' }}>
            Kavach Security Trust Center
          </h1>
          <p style={{ margin: 0, fontSize: '15.5px', color: '#475569', maxWidth: '820px', lineHeight: 1.65 }}>
            Verified control inventory, transparent compliance readiness status, and deterministic security architecture.
            Every standard below states its exact verification scope, supporting evidence, and last review date without overstated claims.
          </p>
        </div>

        {/* Core Architecture Principles */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px', marginBottom: '40px' }}>
          {[
            {
              icon: Lock,
              title: 'Zero Model Training',
              desc: 'Customer repositories, scan telemetry, and secrets findings are never used to train AI models.',
            },
            {
              icon: Server,
              title: 'Ephemeral Sandboxes',
              desc: 'Scanner containers (Semgrep, Trivy, Gitleaks, Checkov) isolate execution and clean workspace clones.',
            },
            {
              icon: Scale,
              title: 'OPA Policy Authority',
              desc: 'Allow and block gates evaluate via deterministic OPA Rego rules backed by PostgreSQL audit rows.',
            },
            {
              icon: FileCheck2,
              title: 'Factual Status Reporting',
              desc: 'Integrations and compliance audits distinguish active runtime controls from in-progress attestations.',
            },
          ].map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div key={pillar.title} style={{ padding: '20px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FFFFFF' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                  <Icon size={17} color="#09090B" />
                  <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#09090B' }}>{pillar.title}</h2>
                </div>
                <p style={{ margin: 0, fontSize: '13.5px', color: '#52525B', lineHeight: 1.55 }}>{pillar.desc}</p>
              </div>
            );
          })}
        </div>

        {/* Compliance Ledger Table */}
        <section style={{ marginBottom: '44px' }}>
          <h2 style={{ fontSize: '21px', fontWeight: 800, margin: '0 0 14px', color: '#0F172A' }}>
            Compliance &amp; Security Controls Ledger
          </h2>
          <div style={{ border: '1px solid #E4E4E7', borderRadius: '10px', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px', minWidth: '680px' }}>
              <thead>
                <tr style={{ backgroundColor: '#F4F4F5', textAlign: 'left', color: '#09090B' }}>
                  <th style={{ padding: '12px 16px', borderBottom: '1px solid #E4E4E7' }}>Framework / Control</th>
                  <th style={{ padding: '12px 16px', borderBottom: '1px solid #E4E4E7' }}>Status</th>
                  <th style={{ padding: '12px 16px', borderBottom: '1px solid #E4E4E7' }}>Scope</th>
                  <th style={{ padding: '12px 16px', borderBottom: '1px solid #E4E4E7' }}>Evidence &amp; Verification</th>
                  <th style={{ padding: '12px 16px', borderBottom: '1px solid #E4E4E7' }}>Updated</th>
                </tr>
              </thead>
              <tbody>
                {COMPLIANCE_CONTROLS.map((entry) => (
                  <tr key={entry.id} style={{ borderBottom: '1px solid #F1F5F9', verticalAlign: 'top' }}>
                    <td style={{ padding: '14px 16px', fontWeight: 700, color: '#09090B', whiteSpace: 'nowrap' }}>
                      {entry.framework}
                    </td>
                    <td style={{ padding: '14px 16px', whiteSpace: 'nowrap' }}>
                      <span style={{ ...statusStyle(entry.tone), display: 'inline-block', padding: '3px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 600 }}>
                        {entry.status}
                      </span>
                    </td>
                    <td style={{ padding: '14px 16px', color: '#334155', lineHeight: 1.5 }}>{entry.scope}</td>
                    <td style={{ padding: '14px 16px', color: '#52525B', lineHeight: 1.5 }}>{entry.evidence}</td>
                    <td style={{ padding: '14px 16px', color: '#64748B', whiteSpace: 'nowrap', fontSize: '12.5px' }}>
                      {entry.lastUpdated}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Runtime Execution vs Walkthrough Transparency */}
        <section style={{ padding: '22px 24px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FAFAFA', marginBottom: '44px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 800, margin: '0 0 12px', color: '#0F172A' }}>
            Runtime Verification vs. Walkthrough Transparency
          </h2>
          <p style={{ margin: '0 0 10px', fontSize: '14px', color: '#334155', lineHeight: 1.6 }}>
            <strong>Live Workspace Execution:</strong> {RUNTIME_VERIFICATION_DISTINCTION.realExecution}
          </p>
          <p style={{ margin: 0, fontSize: '14px', color: '#334155', lineHeight: 1.6 }}>
            <strong>Public Demonstrations:</strong> {RUNTIME_VERIFICATION_DISTINCTION.illustrativeWorkflows}
          </p>
        </section>

        {/* Frequently Asked Questions */}
        <section style={{ marginBottom: '44px' }}>
          <h2 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 14px', color: '#0F172A' }}>
            Security &amp; Audit Frequently Asked Questions
          </h2>
          <div style={{ display: 'grid', gap: '12px' }}>
            {TRUST_FAQS.map((faq) => (
              <div key={faq.question} style={{ padding: '16px 20px', borderRadius: '10px', border: '1px solid #E4E4E7', backgroundColor: '#FFFFFF' }}>
                <h3 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#09090B' }}>{faq.question}</h3>
                <p style={{ margin: 0, fontSize: '14px', color: '#475569', lineHeight: 1.6 }}>{faq.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Governance Links */}
        <section style={{ borderTop: '1px solid #E4E4E7', paddingTop: '28px' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 700, margin: '0 0 14px', color: '#0F172A' }}>
            Governance Documentation &amp; Legal Policies
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            {[
              { label: 'Trust Overview', href: '/trust' },
              { label: 'Security Architecture', href: '/security-architecture' },
              { label: 'Security Overview', href: '/security' },
              { label: 'Data Processing Agreement', href: '/dpa' },
              { label: 'Subprocessors Registry', href: '/subprocessors' },
              { label: 'Privacy Policy', href: '/privacy' },
              { label: 'Platform Status', href: '/status' },
              { label: 'Security Whitepaper', href: '/whitepaper' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                style={{
                  padding: '12px 16px',
                  borderRadius: '8px',
                  border: '1px solid #E4E4E7',
                  backgroundColor: '#FAFAFA',
                  color: '#09090B',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  textDecoration: 'none',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span>{item.label}</span>
                <span style={{ color: '#71717A' }}>&rarr;</span>
              </Link>
            ))}
          </div>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

