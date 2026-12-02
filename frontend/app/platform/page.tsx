import React from 'react';
import Link from 'next/link';
import { ArrowRight, Code2, Cloud, Cpu, Lock, ShieldCheck, Terminal } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

const PLATFORM_LAYERS = [
  {
    title: 'Code, SAST & Supply Chain Security',
    href: '/products/codebase-scanning',
    icon: Code2,
    description:
      'Execute Semgrep SAST rules, Gitleaks secret entropy detection, and OSV/Trivy dependency audits on every pull request with verified auto-fix diffs.',
  },
  {
    title: 'Multi-Cloud & IaC Posture (CSPM)',
    href: '/products/cloud',
    icon: Cloud,
    description:
      'Scan Terraform, CloudFormation, Kubernetes manifests, AWS, GCP, and Azure workloads using Checkov and deterministic OPA Rego baselines.',
  },
  {
    title: 'eBPF Runtime Workload Defense',
    href: '/products/protect',
    icon: Terminal,
    description:
      'Monitor container syscalls, egress anomalies, and workload execution drift continuously at the Linux kernel layer without heavyweight sidecars.',
  },
  {
    title: 'Scoped AI Agent & MCP Gateway',
    href: '/products/agent',
    icon: Cpu,
    description:
      'Wrap every Model Context Protocol tool call across Claude, Cursor, ChatGPT, and Gemini behind ABAC identity, OPA policy checks, DLP redaction, and audit logs.',
  },
];

const PLATFORM_FAQS = [
  {
    q: 'What makes Kavach Security different from legacy AppSec tools?',
    a: 'Kavach Security enforces an explicit separation of duties: LLMs propose fixes and investigate findings, while deterministic OPA Rego policy engines and real scanners (Semgrep, Gitleaks, Trivy, OSV, Checkov) make allow/block decisions and store immutable PostgreSQL proof.',
  },
  {
    q: 'How does Kavach protect AI coding assistants using MCP?',
    a: 'Every MCP tool call flows through identity verification, attribute-based access control, OPA risk checks, secret redaction, and approval workflows before reaching production APIs or repositories.',
  },
  {
    q: 'Can Kavach run across GitHub, Docker, Kubernetes, and AWS together?',
    a: 'Yes. Kavach correlates findings across code commits, container layers, Terraform templates, cloud IAM posture, and runtime syscalls in one unified PostgreSQL-backed control plane.',
  },
];

export default function PlatformPage() {
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: PLATFORM_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1160px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Kavach Security Control Plane</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            AI Cybersecurity &amp; DevSecOps Platform Architecture.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-7">
            Kavach Security unifies static code scanning, cloud posture governance, eBPF runtime defense, and Model Context Protocol (MCP) tool controls in one deterministic platform.
          </p>

          <div className="flex flex-wrap items-center gap-3.5">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-950 text-white text-sm font-semibold hover:bg-slate-800 transition-colors no-underline"
            >
              <span>Start Scanning Free</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 text-slate-900 text-sm font-semibold hover:border-slate-900 transition-colors no-underline"
            >
              <span>View Pricing &amp; Plans</span>
            </Link>
          </div>
        </div>

        <section aria-labelledby="architecture-golden-rule" className="mb-12 rounded-2xl border border-slate-200 bg-[#FAF9F6] p-7">
          <h2 id="architecture-golden-rule" className="text-xl font-bold text-slate-950 mb-2">
            Architectural Principle: LLM Proposes. Deterministic Systems Decide.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed m-0">
            Language models are never trusted as final security authorities. Every allow, block, merge-gate, and secret-access decision is computed by Open Policy Agent (OPA Rego) rules and empirical CLI scanners, recorded with cryptographic runtime evidence in PostgreSQL.
          </p>
        </section>

        <section aria-labelledby="platform-modules-heading" className="mb-14">
          <h2 id="platform-modules-heading" className="text-2xl font-bold text-slate-950 tracking-tight mb-6">
            Integrated Security Modules Across Code, Cloud &amp; AI
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {PLATFORM_LAYERS.map((layer) => {
              const Icon = layer.icon;
              return (
                <Link
                  key={layer.title}
                  href={layer.href}
                  className="group rounded-2xl border border-slate-200 bg-white p-6 hover:border-slate-900 transition-colors no-underline"
                >
                  <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-900 flex items-center justify-center mb-4">
                    <Icon size={18} aria-hidden="true" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-950 mb-2 group-hover:underline">
                    {layer.title}
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed m-0">
                    {layer.description}
                  </p>
                </Link>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="platform-faq-heading" className="mb-14">
          <h2 id="platform-faq-heading" className="text-2xl font-bold text-slate-950 tracking-tight mb-5">
            Platform Architecture FAQ
          </h2>
          <div className="space-y-4">
            {PLATFORM_FAQS.map((item) => (
              <div key={item.q} className="rounded-xl border border-slate-200 p-5 bg-white">
                <h3 className="text-base font-bold text-slate-950 mb-1.5">{item.q}</h3>
                <p className="text-sm text-slate-600 leading-relaxed m-0">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Explore Kavach platform resources" className="border-t border-slate-200 pt-8 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/remediation" className="text-slate-900 hover:underline inline-flex items-center gap-1.5">
            <Lock size={14} aria-hidden="true" /> Verified Code Remediation →
          </Link>
          <Link href="/products" className="text-slate-900 hover:underline">
            All Security Products →
          </Link>
          <Link href="/whitepaper" className="text-slate-900 hover:underline">
            Security Whitepaper →
          </Link>
          <Link href="/compare/kavach-vs-snyk" className="text-slate-900 hover:underline">
            Kavach vs Snyk →
          </Link>
          <Link href="/guides/best-sast-tools" className="text-slate-900 hover:underline">
            Best SAST Tools →
          </Link>
          <Link href="/demo" className="text-slate-900 hover:underline">
            Book a Live Demo →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}
