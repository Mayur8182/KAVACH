import React from 'react';
import Link from 'next/link';
import { ShieldCheck, ArrowRight } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';
import { PocWorkspaceClient } from '@/components/poc/PocWorkspaceClient';

export default function PocPage() {
  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 w-full">
        {/* Server-Side Rendered Enterprise POC Evaluation Overview */}
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-[1380px] mx-auto px-6 py-10 sm:py-12">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-3">
                <ShieldCheck size={14} aria-hidden="true" />
                <span>30-Day Production Proof-of-Concept</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-950 mb-3">
                Enterprise Security Proof-of-Concept &amp; Evaluation Guide.
              </h1>
              <p className="text-base text-slate-600 leading-relaxed mb-5">
                Evaluate Kavach Security inside a dedicated sandbox or private VPC enclave. Connect test GitHub repositories, validate Semgrep, Gitleaks, Trivy, OSV-Scanner, and Checkov detections, benchmark verified auto-fix pull requests, and enforce OPA Rego gates across AI agents.
              </p>
              <div className="flex flex-wrap gap-5 text-sm font-semibold">
                <Link href="/platform" className="text-slate-900 hover:underline inline-flex items-center gap-1">
                  <span>Platform Architecture</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </Link>
                <Link href="/enterprise" className="text-slate-900 hover:underline">
                  Enterprise Controls →
                </Link>
                <Link href="/pricing" className="text-slate-900 hover:underline">
                  Pricing &amp; Plans →
                </Link>
                <Link href="/demo" className="text-slate-900 hover:underline">
                  Book Live Walkthrough →
                </Link>
              </div>
            </div>
          </div>
        </section>

        <div className="pt-8">
          <PocWorkspaceClient />
        </div>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

