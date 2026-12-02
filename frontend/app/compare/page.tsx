import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export const metadata: Metadata = {
  title: 'Platform Comparisons & Buying Guides',
  description:
    'Compare Kavach Security against legacy AppSec tools, evaluate Snyk and Aikido alternatives, and review SAST and CSPM tool selection criteria.',
  alternates: { canonical: '/compare' },
};

const COMPARE_CARDS = [
  {
    href: '/compare/kavach-vs-snyk',
    title: 'Kavach vs Snyk',
    desc: 'Architecture, scanner verification before PRs, OPA Rego policy gates, and self-serve pricing comparison.',
  },
  {
    href: '/compare/snyk-alternatives',
    title: 'Best Snyk Alternatives',
    desc: 'Why modern engineering teams evaluate unified DevSecOps platforms combining SAST, CSPM, eBPF runtime, and MCP governance.',
  },
  {
    href: '/compare/aikido-alternatives',
    title: 'Aikido Security Alternatives',
    desc: 'Comparing developer-first vulnerability scanning with deterministic OPA gating and Scoped MCP gateway enforcement.',
  },
  {
    href: '/guides/best-sast-tools',
    title: 'Best SAST Tools for Engineering Teams',
    desc: 'Buyer checklist for evaluating static analysis accuracy, secret redaction, verified auto-fix PRs, and CI latency.',
  },
  {
    href: '/guides/best-cspm-tools',
    title: 'Best CSPM & Cloud Security Platforms',
    desc: 'How to unify AWS, GCP, Azure, Terraform IaC scanning, and runtime Kubernetes workload protection.',
  },
];

export default function CompareIndexPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1040px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Comparisons &amp; Buyer Guides</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            DevSecOps Platform Comparisons &amp; Buying Guides.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed m-0">
            Evaluate how Kavach Security combines open-source scanners, verified PR remediation, cloud posture monitoring, and AI agent MCP governance compared to point AppSec solutions.
          </p>
        </div>

        <section aria-labelledby="compare-directory-heading" className="mb-12">
          <h2 id="compare-directory-heading" className="text-2xl font-bold text-slate-950 mb-5">
            Side-by-Side Architecture Comparisons &amp; Technical Guides
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {COMPARE_CARDS.map((card) => (
              <Link
                key={card.href}
                href={card.href}
                className="group rounded-2xl border border-slate-200 bg-white p-6 hover:border-slate-950 transition-colors no-underline"
              >
                <h3 className="text-lg font-bold text-slate-950 mb-2 group-hover:underline">
                  {card.title}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed mb-4">{card.desc}</p>
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-900">
                  <span>Read comparison</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </span>
              </Link>
            ))}
          </div>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

