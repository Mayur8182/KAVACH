import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, Layers } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export const metadata: Metadata = {
  title: 'Security Scanners & Integrations',
  description:
    'Integrate Kavach Security with GitHub, AWS, GCP, Azure, Docker, Kubernetes, Terraform, Semgrep, Gitleaks, Trivy, OSV-Scanner, Checkov, and OPA.',
  alternates: { canonical: '/ecosystem' },
};

const INTEGRATION_GROUPS = [
  {
    group: 'Source Control & CI/CD',
    items: [
      { name: 'GitHub', detail: 'OAuth & GitHub App repository scans, pull request diff comments, and verified Auto-Fix PRs' },
      { name: 'GitLab & Bitbucket', detail: 'CLI and API pipeline hooks for pre-merge security gating' },
    ],
  },
  {
    group: 'Deterministic Security Scanners',
    items: [
      { name: 'Semgrep (SAST)', detail: 'AST data-flow analysis across TypeScript, Python, Go, Java, and web frameworks' },
      { name: 'Gitleaks (Secrets)', detail: 'Commit history entropy and cryptographic key detection with automatic redaction' },
      { name: 'Trivy & OSV-Scanner', detail: 'Container OS packages, transitive npm/PyPI dependencies, and CycloneDX SBOM generation' },
      { name: 'Checkov & OPA Rego', detail: 'Terraform, CloudFormation, Kubernetes manifests, and policy gate authorization' },
    ],
  },
  {
    group: 'Cloud, Container & Runtime Platforms',
    items: [
      { name: 'AWS, GCP & Azure', detail: 'Cloud Security Posture Management (CSPM), IAM least privilege, and public resource audits' },
      { name: 'Docker & Kubernetes', detail: 'Container image layer scanning, KSPM cluster policies, and Linux eBPF runtime telemetry' },
    ],
  },
  {
    group: 'AI Coding Assistants & MCP Clients',
    items: [
      { name: 'Claude Desktop & Claude Code', detail: 'Scoped MCP Gateway integration with identity, ABAC, and OPA Rego enforcement' },
      { name: 'Cursor, ChatGPT, VS Code & Gemini', detail: 'JSON-RPC and SSE transport endpoints over TLS with redacted PostgreSQL audit logs' },
    ],
  },
];

export default function IntegrationsPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1040px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <Layers size={14} aria-hidden="true" />
            <span>Platform Ecosystem</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            Integrations Across Code, Cloud, Scanners &amp; MCP Clients.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed m-0">
            Kavach Security connects natively to your repositories, cloud providers, open-source CLI security tools, and Model Context Protocol (MCP) coding agents. If an external provider is disconnected, Kavach surfaces explicit connection status rather than simulated data.
          </p>
        </div>

        <div className="space-y-10 mb-14">
          {INTEGRATION_GROUPS.map((section) => (
            <section key={section.group}>
              <h2 className="text-xl font-bold text-slate-950 mb-4">{section.group}</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {section.items.map((item) => (
                  <div key={item.name} className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-5">
                    <h3 className="text-base font-bold text-slate-950 mb-1.5 flex items-center gap-2">
                      <CheckCircle2 size={16} className="text-emerald-600 shrink-0" aria-hidden="true" />
                      <span>{item.name}</span>
                    </h3>
                    <p className="text-sm text-slate-600 leading-relaxed m-0">{item.detail}</p>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        <section className="border-t border-slate-200 pt-8 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/mcp-security" className="text-slate-900 hover:underline inline-flex items-center gap-1.5">
            <span>MCP Security Gateway</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link href="/devsecops" className="text-slate-900 hover:underline">
            DevSecOps Platform →
          </Link>
          <Link href="/docs" className="text-slate-900 hover:underline">
            Integration Documentation →
          </Link>
          <Link href="/pricing" className="text-slate-900 hover:underline">
            Pricing &amp; Plans →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

