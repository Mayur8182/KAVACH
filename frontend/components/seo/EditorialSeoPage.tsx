import React from 'react';
import Link from 'next/link';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export interface ComparisonRow {
  capability: string;
  kavach: string;
  alternative: string;
}

export interface EditorialSection {
  heading: string;
  body: string;
  bullets?: string[];
}

export interface EditorialFaq {
  question: string;
  answer: string;
}

export interface EditorialSeoPageProps {
  canonicalPath: string;
  badge: string;
  title: string;
  summaryDefinition: string;
  intro: string;
  comparison?: {
    heading: string;
    alternativeLabel: string;
    rows: ComparisonRow[];
  };
  sections: EditorialSection[];
  faqs: EditorialFaq[];
}

export function EditorialSeoPage({
  canonicalPath,
  badge,
  title,
  summaryDefinition,
  intro,
  comparison,
  sections,
  faqs,
}: EditorialSeoPageProps) {
  const baseUrl = 'https://kavachsecurity.me';
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((f) => ({
          '@type': 'Question',
          name: f.question,
          acceptedAnswer: { '@type': 'Answer', text: f.answer },
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
          { '@type': 'ListItem', position: 2, name: title, item: `${baseUrl}${canonicalPath}` },
        ],
      },
    ],
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[1040px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>{badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            {title}
          </h1>

          <p className="text-base sm:text-lg text-slate-600 leading-relaxed mb-6">{intro}</p>

          {/* Direct machine-extractable entity definition for Search & AI Answer Engines */}
          <div className="rounded-xl border border-slate-200 bg-[#FAF9F6] p-5 mb-7">
            <p className="text-sm sm:text-base font-medium text-slate-900 leading-relaxed m-0">
              {summaryDefinition}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3.5">
            <Link
              href="/signup"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-950 text-white text-sm font-semibold hover:bg-slate-800 transition-colors no-underline"
            >
              <span>Scan Your Repo Free</span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link
              href="/pricing"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 text-slate-900 text-sm font-semibold hover:border-slate-900 transition-colors no-underline"
            >
              <span>Compare Plans &amp; Pricing</span>
            </Link>
          </div>
        </div>

        {comparison && (
          <section aria-labelledby="comparison-table-heading" className="mb-12">
            <h2 id="comparison-table-heading" className="text-2xl font-bold text-slate-950 mb-4">
              {comparison.heading}
            </h2>
            <div className="overflow-x-auto rounded-2xl border border-slate-200">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="bg-[#FAF9F6] border-b border-slate-200">
                    <th className="py-3.5 px-5 font-bold text-slate-700 w-[34%]">Capability</th>
                    <th className="py-3.5 px-5 font-bold text-slate-950 w-[33%]">Kavach Security</th>
                    <th className="py-3.5 px-5 font-bold text-slate-700 w-[33%]">{comparison.alternativeLabel}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {comparison.rows.map((row) => (
                    <tr key={row.capability}>
                      <td className="py-3.5 px-5 font-semibold text-slate-900">{row.capability}</td>
                      <td className="py-3.5 px-5 text-slate-800">{row.kavach}</td>
                      <td className="py-3.5 px-5 text-slate-600">{row.alternative}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <div className="space-y-10 mb-14">
          {sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-2xl font-bold text-slate-950 mb-3">{section.heading}</h2>
              <p className="text-base text-slate-600 leading-relaxed mb-4">{section.body}</p>
              {section.bullets && section.bullets.length > 0 && (
                <ul className="space-y-2.5 text-sm sm:text-base text-slate-700 m-0 p-0 list-none">
                  {section.bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2.5">
                      <CheckCircle2 size={17} className="text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <section aria-labelledby="editorial-faq-heading" className="mb-12">
          <h2 id="editorial-faq-heading" className="text-2xl font-bold text-slate-950 mb-5">
            Frequently Asked Questions
          </h2>
          <div className="space-y-4">
            {faqs.map((item) => (
              <div key={item.question} className="rounded-xl border border-slate-200 p-5 bg-white">
                <h3 className="text-base font-bold text-slate-950 mb-1.5">{item.question}</h3>
                <p className="text-sm text-slate-600 leading-relaxed m-0">{item.answer}</p>
              </div>
            ))}
          </div>
        </section>

        <section aria-label="Related Kavach security pages" className="border-t border-slate-200 pt-8 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/platform" className="text-slate-900 hover:underline">
            Platform Architecture →
          </Link>
          <Link href="/remediation" className="text-slate-900 hover:underline">
            Verified Auto-Fix →
          </Link>
          <Link href="/compare" className="text-slate-900 hover:underline">
            All Comparisons →
          </Link>
          <Link href="/guides/best-sast-tools" className="text-slate-900 hover:underline">
            Best SAST Tools →
          </Link>
          <Link href="/guides/best-cspm-tools" className="text-slate-900 hover:underline">
            Best CSPM Tools →
          </Link>
          <Link href="/demo" className="text-slate-900 hover:underline">
            Book a Demo →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

