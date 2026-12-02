import React from 'react';
import type { Metadata } from 'next';
import { BlogArticlePage } from '@/components/seo/BlogArticlePage';
import { getBlogPost } from '@/lib/seo/blogCatalog';

const meta = getBlogPost('sast-vs-dast-vs-sca');

export const metadata: Metadata = {
  title: meta.title,
  description: meta.description,
  alternates: { canonical: `/blog/${meta.slug}` },
};

export default function SastVsDastVsScaPage() {
  return (
    <BlogArticlePage
      meta={meta}
      summary="No single analyzer eliminates software risk on its own. Static analysis reads custom application code, composition analysis inspects third-party dependency graphs, and dynamic analysis tests live HTTP behavior. Combining real CLI analyzers under one policy layer eliminates blind spots."
      sections={[
        {
          heading: '1. Static Application Security Testing (SAST)',
          paragraphs: [
            'SAST parses source syntax trees before code executes, flagging injection sinks, broken access checks, insecure cryptography, and untrusted subprocess patterns directly inside pull requests.',
            'Because SAST inspects developer-authored logic (Python, TypeScript, Go, Java), tools like Semgrep return line-exact findings and CWE references without waiting for staging environments.',
          ],
          bullets: [
            'Strength: Pinpoints exact file path, line number, and data-flow sink early in CI.',
            'Limitation: Blind to vulnerable third-party transitive dependencies or live reverse-proxy headers.',
          ],
        },
        {
          heading: '2. Software Composition Analysis (SCA)',
          paragraphs: [
            'Over two-thirds of a shipped application binary or container originates from open-source packages (`npm`, `PyPI`, `Go modules`, Debian/Alpine layers). SCA tools like OSV and Trivy cross-check exact lockfile versions against curated CVE advisories.',
            'Pairing application lockfile analysis with container base-image scanning exposes OS-level OpenSSL or glibc CVEs that repository SAST rules cannot see.',
          ],
          bullets: [
            'Strength: Tracks known CVEs, transitive dependency trees, license risk, and SBOM lineage.',
            'Limitation: Does not inspect custom business-logic flaws written by your engineering team.',
          ],
        },
        {
          heading: '3. Dynamic Application Security Testing (DAST) & Runtime Contract Verification',
          paragraphs: [
            'DAST probes running HTTP/API endpoints externally—verifying authentication bypass protections, CORS headers, rate limiting, and injection payloads against assembled infrastructure.',
          ],
          bullets: [
            'Strength: Validates assembled deployment state, gateway auth, and headers at runtime.',
            'Limitation: Executes later in CI/CD and needs representative test routes and auth credentials.',
          ],
        },
        {
          heading: '4. Coordinating Scanners Under Deterministic Policy Gates',
          paragraphs: [
            'In Kavach Security, real analyzers (Semgrep for SAST, Gitleaks for secrets, OSV and Trivy for SCA, Checkov for IaC) execute independently and normalize into PostgreSQL findings evaluated by OPA Rego merge gates. Note: public product walkthroughs illustrate these stages with sample payloads, whereas connected workspaces run live analyzers.',
          ],
          codeSnippet: {
            label: 'Illustrative OPA Rego Merge Gate Policy (Example)',
            content: `package kavach.ci.gate

default allow = false

blocking_finding(f) {
  f.engine == "semgrep"
  f.severity == "CRITICAL"
}

blocking_finding(f) {
  f.engine == "gitleaks"
}

allow {
  count([f | some f in input.findings; blocking_finding(f)]) == 0
  input.scanner_status == "COMPLETED"
}`,
          },
        },
      ]}
      faqs={[
        {
          question: 'Should engineering teams deploy SAST, SCA, or DAST first?',
          answer:
            'Deploy SAST (Semgrep) and Secrets Scanning alongside SCA (OSV/Trivy) on every pull request first because they catch critical flaws and vulnerable dependencies before builds deploy, then add DAST/API contract testing against staging services.',
        },
        {
          question: 'Can an AI code reviewer replace SAST and SCA?',
          answer:
            'No. Language models can assist with contextual remediation diffs, but deterministic AST rules and CVE databases provide repeatable coverage, exact rule IDs, and zero silent hallucinations.',
        },
      ]}
    />
  );
}

