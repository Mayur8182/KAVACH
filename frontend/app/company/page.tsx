import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { Building2, ExternalLink, ShieldCheck } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export const metadata: Metadata = {
  title: 'Company Overview & Identity',
  description:
    'Official company profile for Kavach Security (kavachsecurity.me) — enterprise AI cybersecurity and DevSecOps software, founded by Mayur Bharvad.',
  alternates: { canonical: '/company' },
};

const OFFICIAL_PROFILES = [
  { label: 'Official Website', url: 'https://kavachsecurity.me' },
  { label: 'LinkedIn Company Page', url: 'https://www.linkedin.com/company/kavach-security/' },
  { label: 'Founder Profile (Mayur Bharvad)', url: 'https://www.linkedin.com/in/mayurbharvad/' },
  { label: 'GitHub Repository', url: 'https://github.com/Mayur8182/KAVACH' },
  { label: 'X (Twitter)', url: 'https://x.com/Kavach_Secure' },
  { label: 'YouTube', url: 'https://www.youtube.com/@kavachsecurity/' },
];

export default function CompanyPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1040px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <Building2 size={14} aria-hidden="true" />
            <span>Company Information</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            Kavach Security — AI Cybersecurity &amp; DevSecOps Software.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-6">
            Kavach Security (operated at <strong>kavachsecurity.me</strong> and founded by Mayur Bharvad) builds deterministic software cybersecurity, code/cloud scanning, verified pull request remediation, and MCP AI agent governance for engineering organizations.
          </p>
        </div>

        <section aria-labelledby="entity-clarity-heading" className="rounded-2xl border border-slate-200 bg-[#FAF9F6] p-6 mb-10">
          <h2 id="entity-clarity-heading" className="text-lg font-bold text-slate-950 mb-2 flex items-center gap-2">
            <ShieldCheck size={18} aria-hidden="true" />
            <span>Official Brand &amp; Category Identification</span>
          </h2>
          <p className="text-sm text-slate-700 leading-relaxed m-0">
            Kavach Security is an enterprise software cybersecurity and DevSecOps platform (SAST, secret detection, SCA, CSPM, eBPF runtime defense, and MCP gateway controls). It is distinct from railway safety systems or physical security guard agencies that share the word &ldquo;Kavach&rdquo;.
          </p>
        </section>

        <section aria-labelledby="official-channels-heading" className="mb-12">
          <h2 id="official-channels-heading" className="text-2xl font-bold text-slate-950 mb-4">
            Verified Official Profiles &amp; Contact
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {OFFICIAL_PROFILES.map((p) => (
              <a
                key={p.url}
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-xl border border-slate-200 p-4 hover:border-slate-900 transition-colors no-underline text-slate-900"
              >
                <span className="text-sm font-semibold">{p.label}</span>
                <ExternalLink size={14} className="text-slate-500 shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
          <p className="text-sm text-slate-600 mt-4">
            Security &amp; Enterprise Contact:{' '}
            <a href="mailto:security@kavachsecurity.me" className="font-semibold text-slate-950 underline">
              security@kavachsecurity.me
            </a>
          </p>
        </section>

        <section className="border-t border-slate-200 pt-8 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/about" className="text-slate-900 hover:underline">
            About Architecture →
          </Link>
          <Link href="/team" className="text-slate-900 hover:underline">
            Engineering Team →
          </Link>
          <Link href="/trust" className="text-slate-900 hover:underline">
            Trust Center →
          </Link>
          <Link href="/contact" className="text-slate-900 hover:underline">
            Contact &amp; Book Demo →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

