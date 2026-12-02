import type { MetadataRoute } from 'next';

/**
 * Production XML Sitemap for Kavach Security Control Plane (https://kavachsecurity.me)
 * Includes all indexable marketing, product, comparison, guide, company, trust & legal pages.
 */

const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://kavachsecurity.me';

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  const entries: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]['changeFrequency'];
    priority: number;
  }> = [
    // Core Landing & Platform Architecture
    { path: '', changeFrequency: 'daily', priority: 1.0 },
    { path: '/platform', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/mcp-security', changeFrequency: 'weekly', priority: 0.95 },
    { path: '/ai-agent-security', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/code-security', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/cloud-security', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/sast-scanner', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/sca-scanner', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/iac-security', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/secrets-detection', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/devsecops', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/remediation', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/security-architecture', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/ecosystem', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/pricing', changeFrequency: 'weekly', priority: 0.9 },
    { path: '/enterprise', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/demo', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/solutions', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/docs', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/research', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/resources', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/blog', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/blog/sast-vs-dast-vs-sca', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/blog/securing-mcp-servers', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/blog/owasp-ai-agent-security', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/changelog', changeFrequency: 'weekly', priority: 0.75 },
    { path: '/whitepaper', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/blueprints', changeFrequency: 'weekly', priority: 0.75 },
    { path: '/contact', changeFrequency: 'monthly', priority: 0.8 },
    { path: '/poc', changeFrequency: 'weekly', priority: 0.75 },

    // High-Intent Comparison & Buyer Guides (Aikido Playbook)
    { path: '/compare', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/compare/kavach-vs-snyk', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/compare/snyk-alternatives', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/compare/aikido-alternatives', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/guides/best-sast-tools', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/guides/best-cspm-tools', changeFrequency: 'weekly', priority: 0.85 },

    // Product Suite & Modules
    { path: '/products', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/products/code', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/codebase-scanning', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/secret-scanning', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/container-security', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/iac-security', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/cloud', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/api-security', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/attack', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/protect', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/data', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/agent', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/graph', changeFrequency: 'weekly', priority: 0.75 },
    { path: '/products/intelligence', changeFrequency: 'weekly', priority: 0.75 },
    { path: '/products/soc', changeFrequency: 'weekly', priority: 0.75 },
    { path: '/products/supply-chain', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/products/vulnerability-management', changeFrequency: 'weekly', priority: 0.8 },

    // Company, Trust, Architecture & Legal
    { path: '/about', changeFrequency: 'monthly', priority: 0.75 },
    { path: '/company', changeFrequency: 'monthly', priority: 0.75 },
    { path: '/team', changeFrequency: 'monthly', priority: 0.7 },
    { path: '/careers', changeFrequency: 'monthly', priority: 0.65 },
    { path: '/trust', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/trust-center', changeFrequency: 'weekly', priority: 0.85 },
    { path: '/security', changeFrequency: 'weekly', priority: 0.8 },
    { path: '/status', changeFrequency: 'daily', priority: 0.6 },
    { path: '/legal', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/privacy', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/terms', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/cookies', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/dpa', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/subprocessors', changeFrequency: 'monthly', priority: 0.5 },
    { path: '/acceptable-use', changeFrequency: 'monthly', priority: 0.5 },
  ];

  return entries.map((entry) => ({
    url: `${baseUrl}${entry.path}`,
    lastModified,
    changeFrequency: entry.changeFrequency,
    priority: entry.priority,
  }));
}
