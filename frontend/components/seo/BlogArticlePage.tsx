import React from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';
import type { BlogPostMeta } from '@/lib/seo/blogCatalog';

const BASE_URL = 'https://kavachsecurity.me';

export interface ArticleSection {
  heading: string;
  paragraphs: string[];
  bullets?: string[];
  codeSnippet?: { label: string; content: string };
}

export interface ArticleFaq {
  question: string;
  answer: string;
}

export interface BlogArticlePageProps {
  meta: BlogPostMeta;
  summary: string;
  sections: ArticleSection[];
  faqs: ArticleFaq[];
}

export function BlogArticlePage({ meta, summary, sections, faqs }: BlogArticlePageProps) {
  const articleUrl = `${BASE_URL}/blog/${meta.slug}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'TechArticle',
        headline: meta.headline,
        description: meta.description,
        url: articleUrl,
        datePublished: meta.datePublished,
        dateModified: meta.dateModified,
        author: {
          '@type': 'Organization',
          name: 'Kavach Security Engineering',
          url: BASE_URL,
        },
        publisher: {
          '@type': 'Organization',
          name: 'Kavach Security',
          url: BASE_URL,
          logo: {
            '@type': 'ImageObject',
            url: `${BASE_URL}/logo.png`,
          },
        },
        mainEntityOfPage: articleUrl,
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASE_URL}/blog` },
          { '@type': 'ListItem', position: 3, name: meta.title, item: articleUrl },
        ],
      },
      {
        '@type': 'FAQPage',
        mainEntity: faqs.map((faq) => ({
          '@type': 'Question',
          name: faq.question,
          acceptedAnswer: { '@type': 'Answer', text: faq.answer },
        })),
      },
    ],
  };

  return (
    <div style={{ minHeight: '100vh', backgroundColor: '#FFFFFF', color: '#0F172A', display: 'flex', flexDirection: 'column' }}>
      <SecuLayerHeader />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <main style={{ flex: 1, maxWidth: '860px', width: '100%', margin: '0 auto', padding: '124px 24px 88px' }}>
        <div style={{ marginBottom: '20px' }}>
          <Link
            href="/blog"
            style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13.5px', fontWeight: 600, color: '#475569', textDecoration: 'none' }}
          >
            <ArrowLeft size={14} />
            <span>Back to Security Engineering Blog</span>
          </Link>
        </div>

        <header style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '24px', marginBottom: '32px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px', marginBottom: '14px', fontSize: '12.5px', color: '#475569' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '3px 10px', borderRadius: '999px', backgroundColor: '#F1F5F9', color: '#0F172A', fontWeight: 600 }}>
              <BookOpen size={13} />
              <span>{meta.category}</span>
            </span>
            <span>Updated {meta.dateModified}</span>
            <span>&bull;</span>
            <span>{meta.readingTime}</span>
            <span>&bull;</span>
            <span>Kavach Security Engineering</span>
          </div>

          <h1 style={{ margin: '0 0 14px', fontSize: 'clamp(1.85rem, 3.6vw, 2.5rem)', lineHeight: 1.18, fontWeight: 800, letterSpacing: '-0.025em', color: '#0F172A' }}>
            {meta.headline}
          </h1>

          <p style={{ margin: 0, fontSize: '16px', lineHeight: 1.65, color: '#334155' }}>
            {summary}
          </p>
        </header>

        <article style={{ display: 'flex', flexDirection: 'column', gap: '34px' }}>
          {sections.map((section) => (
            <section key={section.heading}>
              <h2 style={{ margin: '0 0 12px', fontSize: '21px', fontWeight: 800, letterSpacing: '-0.015em', color: '#0F172A' }}>
                {section.heading}
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {section.paragraphs.map((text, idx) => (
                  <p key={idx} style={{ margin: 0, fontSize: '15.5px', lineHeight: 1.72, color: '#334155' }}>
                    {text}
                  </p>
                ))}
              </div>

              {section.bullets && section.bullets.length > 0 && (
                <ul style={{ margin: '14px 0 0', paddingLeft: '20px', display: 'flex', flexDirection: 'column', gap: '8px', color: '#334155', fontSize: '15px', lineHeight: 1.65 }}>
                  {section.bullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              )}

              {section.codeSnippet && (
                <div style={{ marginTop: '16px', borderRadius: '10px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC', overflow: 'hidden' }}>
                  <div style={{ padding: '8px 14px', borderBottom: '1px solid #E2E8F0', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    {section.codeSnippet.label}
                  </div>
                  <pre style={{ margin: 0, padding: '14px 16px', overflowX: 'auto', fontSize: '13px', lineHeight: 1.55, color: '#0F172A', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                    <code>{section.codeSnippet.content}</code>
                  </pre>
                </div>
              )}
            </section>
          ))}
        </article>

        {/* FAQs */}
        <section style={{ marginTop: '44px', paddingTop: '28px', borderTop: '1px solid #E2E8F0' }}>
          <h2 style={{ margin: '0 0 16px', fontSize: '20px', fontWeight: 800, color: '#0F172A' }}>
            Technical Questions &amp; Takeaways
          </h2>
          <div style={{ display: 'grid', gap: '12px' }}>
            {faqs.map((faq) => (
              <div key={faq.question} style={{ padding: '16px 18px', borderRadius: '10px', border: '1px solid #E2E8F0', backgroundColor: '#FFFFFF' }}>
                <h3 style={{ margin: '0 0 6px', fontSize: '15px', fontWeight: 700, color: '#0F172A' }}>
                  {faq.question}
                </h3>
                <p style={{ margin: 0, fontSize: '14px', lineHeight: 1.6, color: '#475569' }}>
                  {faq.answer}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Related Platform Capabilities */}
        <section style={{ marginTop: '36px', padding: '22px', borderRadius: '12px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
          <h2 style={{ margin: '0 0 12px', fontSize: '17px', fontWeight: 700, color: '#0F172A' }}>
            Related Kavach Architecture Pages
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {meta.relatedPaths.map((rel) => (
              <Link
                key={rel.href}
                href={rel.href}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '13.5px',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                <span>{rel.label}</span>
                <ArrowRight size={14} />
              </Link>
            ))}
          </div>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

