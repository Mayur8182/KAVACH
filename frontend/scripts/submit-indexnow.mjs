/**
 * IndexNow Bulk URL Submission Utility for Kavach Security (https://kavachsecurity.me)
 * Run after deploying updated public pages to notify Bing, Yandex, and IndexNow partners:
 *   node scripts/submit-indexnow.mjs
 */

const HOST = process.env.NEXT_PUBLIC_APP_DOMAIN || 'kavachsecurity.me';
const ORIGIN = `https://${HOST}`;
const KEY = '7c4e9b2a8f104d3e9a5c1b7e8d2f4a60';
const KEY_LOCATION = `${ORIGIN}/${KEY}.txt`;

const PUBLIC_PATHS = [
  '',
  '/platform',
  '/mcp-security',
  '/ai-agent-security',
  '/code-security',
  '/cloud-security',
  '/sast-scanner',
  '/sca-scanner',
  '/iac-security',
  '/secrets-detection',
  '/devsecops',
  '/remediation',
  '/security-architecture',
  '/trust-center',
  '/blog',
  '/blog/sast-vs-dast-vs-sca',
  '/blog/securing-mcp-servers',
  '/blog/owasp-ai-agent-security',
  '/ecosystem',
  '/pricing',
  '/enterprise',
  '/demo',
  '/solutions',
  '/docs',
  '/research',
  '/resources',
  '/changelog',
  '/whitepaper',
  '/blueprints',
  '/contact',
  '/company',
  '/compare',
  '/compare/kavach-vs-snyk',
  '/compare/snyk-alternatives',
  '/compare/aikido-alternatives',
  '/guides/best-sast-tools',
  '/guides/best-cspm-tools',
  '/products',
  '/products/code',
  '/products/codebase-scanning',
  '/products/secret-scanning',
  '/products/container-security',
  '/products/iac-security',
  '/products/cloud',
  '/products/api-security',
  '/products/attack',
  '/products/protect',
  '/products/data',
  '/products/agent',
  '/products/graph',
  '/products/intelligence',
  '/products/soc',
  '/products/supply-chain',
  '/products/vulnerability-management',
  '/about',
  '/team',
  '/careers',
  '/trust',
  '/security',
  '/status',
];

async function submitIndexNow() {
  const urlList = PUBLIC_PATHS.map((p) => `${ORIGIN}${p}`);
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host: HOST,
      key: KEY,
      keyLocation: KEY_LOCATION,
      urlList,
    }),
  });

  const text = await res.text();
  if (!res.ok) {
    console.error(`IndexNow submission failed (${res.status}): ${text}`);
    process.exit(1);
  }
  console.log(`IndexNow accepted ${urlList.length} URLs (HTTP ${res.status}).`);
}

submitIndexNow().catch((err) => {
  console.error('IndexNow error:', err);
  process.exit(1);
});

