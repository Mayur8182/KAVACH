export interface BlogPostMeta {
  slug: string;
  title: string;
  headline: string;
  description: string;
  category: string;
  datePublished: string;
  dateModified: string;
  readingTime: string;
  relatedPaths: { label: string; href: string }[];
}

export const BLOG_POSTS: BlogPostMeta[] = [
  {
    slug: 'sast-vs-dast-vs-sca',
    title: 'SAST vs DAST vs SCA Explained',
    headline: 'SAST vs DAST vs SCA: How Modern DevSecOps Teams Combine All Three',
    description:
      'Technical engineering breakdown comparing SAST, DAST, and SCA scanners—how Semgrep, Trivy, OSV, and OPA policies work together.',
    category: 'AppSec Architecture',
    datePublished: '2026-11-18',
    dateModified: '2026-12-01',
    readingTime: '7 min read',
    relatedPaths: [
      { label: 'Deterministic SAST Scanner', href: '/sast-scanner' },
      { label: 'SCA & SBOM Scanner', href: '/sca-scanner' },
      { label: 'IaC Security Scanner', href: '/iac-security' },
    ],
  },
  {
    slug: 'securing-mcp-servers',
    title: 'Securing MCP Servers in Production',
    headline: 'Securing Model Context Protocol (MCP) Servers with Deterministic Gateways',
    description:
      'Architectural guide to hardening Model Context Protocol gateways with OAuth 2.1, ABAC authorization, OPA Rego policies, and DLP.',
    category: 'MCP & Agent Security',
    datePublished: '2026-11-24',
    dateModified: '2026-12-01',
    readingTime: '8 min read',
    relatedPaths: [
      { label: 'MCP Security Gateway', href: '/mcp-security' },
      { label: 'Secrets Detection & DLP', href: '/secrets-detection' },
      { label: 'Security Architecture', href: '/security-architecture' },
    ],
  },
  {
    slug: 'owasp-ai-agent-security',
    title: 'OWASP AI Agent Security Blueprint',
    headline: 'Preventing Excessive Agency and Tool Poisoning in AI Coding Agents',
    description:
      'Mitigating prompt injection, excessive agent agency, and tool poisoning using deterministic policy gates and PostgreSQL audit logs.',
    category: 'AI Defense Engineering',
    datePublished: '2026-11-29',
    dateModified: '2026-12-01',
    readingTime: '8 min read',
    relatedPaths: [
      { label: 'AI Agent Security', href: '/ai-agent-security' },
      { label: 'Trust Center & Controls', href: '/trust-center' },
      { label: 'Code Security Platform', href: '/code-security' },
    ],
  },
];

export function getBlogPost(slug: string): BlogPostMeta {
  const found = BLOG_POSTS.find((item) => item.slug === slug);
  if (!found) {
    throw new Error(`Unknown blog post slug: ${slug}`);
  }
  return found;
}

