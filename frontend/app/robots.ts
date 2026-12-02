import type { MetadataRoute } from 'next';

/**
 * Production Robots Configuration for Kavach Security
 * Explicit allow directives for Search & AI Answer Engine bots (GPTBot, OAI-SearchBot, PerplexityBot, ClaudeBot, Google-Extended)
 */

const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://kavachsecurity.me';

const DISALLOWED_PRIVATE_ROUTES = [
  '/api/',
  '/(platform)/',
  '/assistant',
  '/assistant/',
  '/dashboard',
  '/dashboard/',
  '/code',
  '/code/',
  '/cloud',
  '/cloud/',
  '/attack',
  '/attack/',
  '/protect',
  '/protect/',
  '/qa',
  '/qa/',
  '/superadmin',
  '/superadmin/',
  '/settings',
  '/settings/',
  '/onboarding',
  '/onboarding/',
  '/overview',
  '/overview/',
  '/projects',
  '/projects/',
  '/repositories',
  '/repositories/',
  '/findings',
  '/findings/',
  '/scans',
  '/scans/',
  '/policies',
  '/policies/',
  '/audit-logs',
  '/audit-logs/',
  '/login',
  '/signup',
  '/logout',
  '/session-expired',
  '/unauthorized',
  '/account-locked',
  '/account-recovery',
  '/reset-password',
  '/forgot-password',
  '/auth/',
  '/vip',
  '/access/',
  '/health',
  '/healthz',
];

const AI_AND_SEARCH_BOTS = [
  'Googlebot',
  'Bingbot',
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'Claude-SearchBot',
  'ClaudeBot',
  'Claude-User',
  'PerplexityBot',
  'Anthropic-AI',
  'Google-Extended',
  'Applebot-Extended',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: DISALLOWED_PRIVATE_ROUTES,
      },
      ...AI_AND_SEARCH_BOTS.map((bot) => ({
        userAgent: bot,
        allow: ['/', '/llms.txt', '/llms-full.txt', '/products/', '/compare/', '/guides/', '/docs'],
        disallow: DISALLOWED_PRIVATE_ROUTES,
      })),
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
    host: baseUrl,
  };
}
