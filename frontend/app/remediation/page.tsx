import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, GitPullRequest, ShieldCheck, Terminal } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

const REMEDIATION_STEPS = [
  {
    step: '01',
    title: 'Deterministic Finding Confirmation',
    detail:
      'Semgrep SAST, Gitleaks secret detection, Trivy container scans, OSV-Scanner, or Checkov identify the exact vulnerable file, AST node, and line span.',
  },
  {
    step: '02',
    title: 'Scoped AI Patch Synthesis',
    detail:
      'The remediation engine receives repository context, dependency constraints, and your security blueprint to propose a minimal unified diff without widening permissions.',
  },
  {
    step: '03',
    title: 'OPA Rego Policy & Sandbox Re-Scan',
    detail:
      'Every candidate patch is re-scanned inside an isolated sandbox and checked against deterministic OPA Rego rules to confirm the vulnerability is eliminated.',
  },
  {
    step: '04',
    title: 'Evidence-Backed Pull Request',
    detail:
      'Only validated diffs reach engineers cleanly as GitHub pull requests with original code, diff, policy pass evidence, and human approval audit logs.',
  },
];

const REMEDIATION_FAQS = [
  {
    q: 'How does Kavach verify AI-generated security fixes?',
    a: 'Kavach follows a deterministic rule: the LLM proposes a patch, then real scanners (Semgrep, Trivy, Gitleaks, Checkov) and OPA Rego policies re-scan the changed code before any fix is marked resolved or submitted as a PR.',
  },
  {
    q: 'Does Kavach auto-merge code into production without review?',
    a: 'No. Every remediation generates a reviewable pull request containing the original snippet, unified diff, validation result, and evidence trail for human engineering approval.',
  },
  {
    q: 'Which vulnerability classes support verified remediation?',
    a: 'Kavach generates reviewed remediation diffs across SQL injection, SSRF, XSS, insecure deserialization, hardcoded secret containment, vulnerable package upgrades, Terraform IAM wildcards, and Dockerfile hardening.',
  },
];

export default function RemediationPage() {
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: REMEDIATION_FAQS.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.a,
      },
    })),
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(faqSchema) }}
      />
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1120px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-12">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <GitPullRequest size={14} aria-hidden="true" />
            <span>Verified Auto-Fix &amp; PR Remediation</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            Verified AI Code Remediation That Re-Scans Before Merge.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-7">
            Kavach Security pairs AI remediation proposals with deterministic verification: every patch is re-tested with Semgrep, Gitleaks, Trivy, OSV, and Checkov plus OPA Rego policies before opening a GitHub pull request.
          </p>

          <div className="flex flex-wrap items-center gap-3.5">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-950 text-white text-sm font-semibold hover:bg-slate-800 transition-colors no-underline"
            >
              <span>Connect GitHub Free</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              href="/demo"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 text-slate-900 text-sm font-semibold hover:border-slate-900 transition-colors no-underline"
            >
              <span>Book a 15-min Walkthrough</span>
            </Link>
          </div>
        </div>

        <section aria-labelledby="remediation-pipeline-heading" className="mb-14">
          <h2 id="remediation-pipeline-heading" className="text-2xl font-bold text-slate-950 tracking-tight mb-6">
            Four-Stage Remediation Verification Pipeline
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {REMEDIATION_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-slate-200 bg-[#FAF9F6] p-6"
              >
                <div className="font-mono text-xs font-bold text-slate-500 mb-2">
                  STAGE {item.step}
                </div>
                <h3 className="text-lg font-bold text-slate-950 mb-2">{item.title}</h3>
                <p className="text-sm text-slate-600 leading-relaxed m-0">{item.detail}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="remediation-guarantees-heading" className="mb-14 rounded-2xl border border-slate-200 p-7 sm:p-8 bg-white">
          <h2 id="remediation-guarantees-heading" className="text-2xl font-bold text-slate-950 tracking-tight mb-4">
            Deterministic Guarantees for Engineering Teams
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-sm text-slate-700 m-0 p-0 list-none">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Original file, changed file, unified diff, and rescan output attached to every PR.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>LLM never self-certifies security; real CLI scanners and OPA decide pass/fail.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <Terminal size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Full PostgreSQL audit trail logging rule IDs, timestamps, and approver identity.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Never silently catches scanner failures; failed checks halt fix promotion cleanly.</span>
            </li>
          </ul>
        </section>

        <section aria-labelledby="remediation-faq-heading" className="mb-14">
          <h2 id="remediation-faq-heading" className="text-2xl font-bold text-slate-950 tracking-tight mb-5">
            Frequently Asked Questions
          </h2>
          <div className="space-y-4">
            {REMEDIATION_FAQS.map((item) => (
              <div key={item.q} className="rounded-xl border border-slate-200 p-5 bg-white">
                <h3 className="text-base font-bold text-slate-950 mb-1.5">{item.q}</h3>
                <p className="text-sm text-slate-600 leading-relaxed m-0">{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Related security modules" className="border-t border-slate-200 pt-8 flex flex-wrap gap-4 text-sm font-semibold">
          <Link href="/products/codebase-scanning" className="text-slate-900 hover:underline">
            Codebase Scanning (SAST) →
          </Link>
          <Link href="/platform" className="text-slate-900 hover:underline">
            Platform Architecture →
          </Link>
          <Link href="/compare/kavach-vs-snyk" className="text-slate-900 hover:underline">
            Kavach vs Snyk →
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

