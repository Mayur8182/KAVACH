import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export const metadata: Metadata = {
  title: 'Security Research & Threat Advisories',
  description:
    'Security engineering research, MCP threat patterns, SAST/CSPM evaluation guides, and deterministic DevSecOps architectures from Kavach Security.',
  alternates: { canonical: '/research' },
};

const RESEARCH_BRIEFS = [
  {
    href: '/mcp-security',
    tag: 'MCP Architecture',
    title: 'Governing Model Context Protocol (MCP) Tools in Production',
    summary:
      'Why coding agents require deterministic OPA Rego authorization, secret redaction, and human approval gates before invoking filesystem or cloud tools.',
  },
  {
    href: '/remediation',
    tag: 'Verification',
    title: 'Re-Scanning AI Security Patches Before Pull Requests Open',
    summary:
      'Eliminating hallucinatory fixes by validating candidate diffs with Semgrep, Trivy, Gitleaks, and unit test sandboxes.',
  },
  {
    href: '/guides/best-sast-tools',
    tag: 'Buyer Guide',
    title: 'Evaluating Static Application Security Testing (SAST) Precision',
    summary:
      'Criteria for data-flow taint analysis, secret containment, and developer-ready pull request evidence.',
  },
  {
    href: '/guides/best-cspm-tools',
    tag: 'Cloud Posture',
    title: 'Connecting CSPM Cloud Posture to Infrastructure as Code',
    summary:
      'Bridging Checkov Terraform checks, Kubernetes policies, and runtime kernel telemetry across AWS, GCP, and Azure.',
  },
];

export default function ResearchPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1040px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <BookOpen size={14} aria-hidden="true" />
            <span>Security Research &amp; Briefs</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            Security Research &amp; Threat Architecture.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed m-0">
            Technical guides, threat models, and deterministic control plane architectures published by Kavach Security engineering.
          </p>
        </div>

        <section aria-labelledby="research-library-heading" className="mb-12">
          <h2 id="research-library-heading" className="text-2xl font-bold text-slate-950 mb-5">
            Featured Engineering Briefs &amp; Advisories
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {RESEARCH_BRIEFS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="group rounded-2xl border border-slate-200 bg-[#FAF9F6] p-6 hover:border-slate-950 transition-colors no-underline"
              >
                <div className="font-mono text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  {item.tag}
                </div>
                <h3 className="text-lg font-bold text-slate-950 mb-2 group-hover:underline">
                  {item.title}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-4">{item.summary}</p>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <span>Read guide</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section className="border-t border-slate-200 pt-8 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/whitepaper" className="text-slate-900 hover:underline">
            Architectural Whitepaper →
          </Link>
          <Link href="/resources" className="text-slate-900 hover:underline">
            All Resources →
          </Link>
          <Link href="/compare" className="text-slate-900 hover:underline">
            Platform Comparisons →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

