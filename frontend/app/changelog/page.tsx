import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { GitCommitHorizontal } from 'lucide-react';
import { SecuLayerHeader } from '@/components/navigation/SecuLayerHeader';
import { EnterpriseFooter } from '@/components/ui/EnterpriseFooter';

export const metadata: Metadata = {
  title: 'Platform Changelog & Releases',
  description:
    'Versioned engineering changelog for Kavach Security covering SAST, CSPM, Scoped MCP Gateway, OPA Rego policy gates, and verified auto-fix PRs.',
  alternates: { canonical: '/changelog' },
};

const RELEASES = [
  {
    version: 'v2.4 — Unified Plan Builder & Live Booking Flows',
    changes: [
      'Introduced real server-validated subscription quote engine (GET /api/v1/billing/plans and POST /api/v1/billing/quote) with Free, Pro, Team, Enterprise plans and configurable add-ons.',
      'Added in-page split checkout modal and full-viewport Cal.com live walkthrough booking modal with mutual availability toggle.',
      'Published dedicated AI discovery and comparison architecture guides across /mcp-security, /ai-agent-security, /devsecops, and /remediation.',
    ],
  },
  {
    version: 'v2.3 — Scoped MCP Security Gateway & Policy Sandbox',
    changes: [
      'Deployed Model Context Protocol (MCP) JSON-RPC and SSE transport gateway compatible with Claude, Cursor, ChatGPT, Gemini, and VS Code.',
      'Added interactive OPA Rego policy preview sandbox on the homepage showing real allow vs block audit traces.',
      'Enforced mandatory secret redaction to **** across MCPAuditor logs before PostgreSQL persistence.',
    ],
  },
  {
    version: 'v2.2 — Verified Auto-Fix PR Pipeline',
    changes: [
      'Connected AI patch proposals cleanly to deterministic scanner re-verification before opening GitHub pull requests.',
      'Recorded complete remediation evidence bundles: original file, modified file, diff, validation test, and rescan output.',
    ],
  },
  {
    version: 'v2.1 — Multi-Scanner DevSecOps Engine',
    changes: [
      'Unified real Semgrep SAST, Gitleaks secret detection, Trivy container/CVE auditing, OSV-Scanner SCA, and Checkov IaC execution in isolated sandboxes.',
      'Persisted dynamic Security Blueprints, findings, scans, and audit events in PostgreSQL.',
    ],
  },
];

export default function ChangelogPage() {
  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900 font-sans antialiased">
      <SecuLayerHeader />

      <main id="main-content" className="flex-1 max-w-[960px] w-full mx-auto px-5 sm:px-8 py-12 sm:py-16">
        <div className="max-w-3xl mb-10">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-800 text-xs font-semibold uppercase tracking-wider mb-4">
            <GitCommitHorizontal size={14} aria-hidden="true" />
            <span>Versioned Release History</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-950 leading-[1.08] mb-4">
            Kavach Security Changelog.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 leading-relaxed m-0">
            Track engineering releases across deterministic scanners, OPA Rego policy controls, MCP gateway capabilities, and platform workflows.
          </p>
        </div>

        <div className="space-y-8 mb-14">
          {RELEASES.map((rel) => (
            <section key={rel.version} className="rounded-2xl border border-slate-200 bg-[#FAF9F6] p-6 sm:p-7">
              <h2 className="text-xl font-bold text-slate-950 mb-3">{rel.version}</h2>
              <ul className="space-y-2 text-sm sm:text-base text-slate-700 m-0 pl-5">
                {rel.changes.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <section className="border-t border-slate-200 pt-8 flex flex-wrap gap-5 text-sm font-semibold">
          <Link href="/status" className="text-slate-900 hover:underline">
            Live System Status →
          </Link>
          <Link href="/platform" className="text-slate-900 hover:underline">
            Platform Architecture →
          </Link>
          <Link href="/docs" className="text-slate-900 hover:underline">
            Documentation →
          </Link>
        </section>
      </main>

      <EnterpriseFooter />
    </div>
  );
}

