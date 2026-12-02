import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight, BookOpen } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';
import { BLOG_POSTS } from '@/lib/seo/blogCatalog';

const BASE_URL = 'https://kavachsecurity.me';

export const metadata: Metadata = {
  title: 'Security Engineering Blog',
  description:
    'Engineering articles on deterministic AppSec, SAST vs SCA pipelines, MCP gateway security, OPA Rego policies, and AI agent defense.',
  alternates: { canonical: `${BASE_URL}/blog` },
};

export default function BlogIndexPage() {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Blog',
        name: 'Kavach Security Engineering Blog',
        description: metadata.description,
        url: `${BASE_URL}/blog`,
        publisher: {
          '@type': 'Organization',
          name: 'Kavach Security',
          url: BASE_URL,
        },
        blogPost: BLOG_POSTS.map((post) => ({
          '@type': 'TechArticle',
          headline: post.headline,
          url: `${BASE_URL}/blog/${post.slug}`,
          datePublished: post.datePublished,
          dateModified: post.dateModified,
        })),
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Home', item: BASE_URL },
          { '@type': 'ListItem', position: 2, name: 'Blog', item: `${BASE_URL}/blog` },
        ],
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

      <main style={{ flex: 1, maxWidth: '980px', width: '100%', margin: '0 auto', padding: '126px 24px 88px' }}>
        <div style={{ borderBottom: '1px solid #E2E8F0', paddingBottom: '26px', marginBottom: '36px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '4px 12px', borderRadius: '999px', backgroundColor: '#F1F5F9', fontSize: '12px', fontWeight: 600, color: '#0F172A', marginBottom: '14px' }}>
            <BookOpen size={14} />
            <span>Kavach Security Engineering</span>
          </div>
          <h1 style={{ margin: '0 0 12px', fontSize: 'clamp(1.9rem, 3.6vw, 2.5rem)', fontWeight: 800, letterSpacing: '-0.025em', color: '#0F172A' }}>
            Security Engineering &amp; MCP Research Blog
          </h1>
          <p style={{ margin: 0, fontSize: '15.5px', color: '#475569', maxWidth: '760px', lineHeight: 1.65 }}>
            Architecture notes, deterministic scanner breakdowns, and Model Context Protocol gateway patterns written by Kavach Security engineers.
          </p>
        </div>

        <section style={{ display: 'grid', gap: '20px', marginBottom: '48px' }}>
          {BLOG_POSTS.map((post) => (
            <article
              key={post.slug}
              style={{
                padding: '24px',
                borderRadius: '12px',
                border: '1px solid #E2E8F0',
                backgroundColor: '#FFFFFF',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '12.5px', color: '#475569' }}>
                <span style={{ padding: '2px 10px', borderRadius: '999px', backgroundColor: '#F8FAFC', border: '1px solid #E2E8F0', fontWeight: 600, color: '#0F172A' }}>
                  {post.category}
                </span>
                <span>Updated {post.dateModified}</span>
                <span>&bull;</span>
                <span>{post.readingTime}</span>
              </div>

              <h2 style={{ margin: 0, fontSize: '21px', fontWeight: 800, color: '#0F172A' }}>
                <Link href={`/blog/${post.slug}`} style={{ color: '#0F172A', textDecoration: 'none' }}>
                  {post.headline}
                </Link>
              </h2>

              <p style={{ margin: 0, fontSize: '14.5px', color: '#475569', lineHeight: 1.6 }}>
                {post.description}
              </p>

              <div style={{ paddingTop: '6px' }}>
                <Link
                  href={`/blog/${post.slug}`}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13.5px', fontWeight: 700, color: '#0F172A', textDecoration: 'none' }}
                >
                  <span>Read technical guide</span>
                  <ArrowRight size={14} />
                </Link>
              </div>
            </article>
          ))}
        </section>

        <section style={{ padding: '22px 24px', borderRadius: '12px', border: '1px solid #E2E8F0', backgroundColor: '#F8FAFC' }}>
          <h2 style={{ margin: '0 0 10px', fontSize: '18px', fontWeight: 800, color: '#0F172A' }}>
            Explore Core Platform Capabilities
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
            {[
              { label: 'MCP Security Gateway', href: '/mcp-security' },
              { label: 'Code Security', href: '/code-security' },
              { label: 'Cloud Security', href: '/cloud-security' },
              { label: 'SAST Scanner', href: '/sast-scanner' },
              { label: 'SCA Scanner', href: '/sca-scanner' },
              { label: 'IaC Security', href: '/iac-security' },
              { label: 'Trust Center', href: '/trust-center' },
            ].map((item) => (
              <Link
                key={item.href}
                href={item.href}
                style={{
                  padding: '7px 13px',
                  borderRadius: '8px',
                  border: '1px solid #CBD5E1',
                  backgroundColor: '#FFFFFF',
                  color: '#0F172A',
                  fontSize: '13px',
                  fontWeight: 600,
                  textDecoration: 'none',
                }}
              >
                {item.label}
              </Link>
            ))}
          </div>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

