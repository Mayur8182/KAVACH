import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';
import { DemoPageClient } from '@/components/booking/DemoPageClient';

const WALKTHROUGH_TOPICS = [
  'Codebase scanning (Semgrep SAST, Gitleaks secret detection, and OSV/Trivy SCA) on live repositories',
  'Verified AI remediation: how candidate patches are re-scanned before opening a GitHub pull request',
  'Multi-cloud CSPM & Infrastructure as Code checks across AWS, GCP, Azure, Terraform, and Kubernetes',
  'Scoped Model Context Protocol (MCP) Gateway enforcing OPA Rego policies across AI coding agents',
];

export default function DemoPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1040px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-2xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>Live Engineering Walkthrough</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            Schedule a Live Kavach Security Demo.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-6">
            Book a focused 15-minute session with Kavach Security engineering. Review live SAST/CSPM scanning, OPA policy enforcement, verified auto-fix PRs, and MCP governance on real codebases.
          </p>

          <DemoPageClient />
        </div>

        <section aria-labelledby="demo-agenda-heading" className="mt-6 rounded-2xl border border-slate-200 bg-[#FAF9F6] p-7">
          <h2 id="demo-agenda-heading" className="text-xl font-bold text-slate-950 mb-4">
            What We Cover in Your 15-Minute Walkthrough
          </h2>
          <ul className="space-y-3 text-sm sm:text-base text-slate-700 m-0 p-0 list-none">
            {WALKTHROUGH_TOPICS.map((topic) => (
              <li key={topic} className="flex items-start gap-2.5">
                <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{topic}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-label="Related resources" className="mt-10 pt-8 border-t border-slate-200 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/platform" className="text-slate-900 hover:underline inline-flex items-center gap-1.5">
            <span>Platform Architecture</span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link href="/remediation" className="text-slate-900 hover:underline">
            Verified Auto-Fix Remediation →
          </Link>
          <Link href="/products" className="text-slate-900 hover:underline">
            All Security Modules →
          </Link>
          <Link href="/pricing" className="text-slate-900 hover:underline">
            Pricing &amp; Plans →
          </Link>
          <Link href="/contact" className="text-slate-900 hover:underline">
            Contact Engineering →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}
