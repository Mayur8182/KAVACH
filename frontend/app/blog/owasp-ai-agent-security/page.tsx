import React from 'react';
import type { Metadata } from 'next';
import { BlogArticlePage } from '@/components/seo/BlogArticlePage';
import { getBlogPost } from '@/lib/seo/blogCatalog';

const meta = getBlogPost('owasp-ai-agent-security');

export const metadata: Metadata = {
  title: meta.title,
  description: meta.description,
  alternates: { canonical: `/blog/${meta.slug}` },
};

export default function OwaspAiAgentSecurityPage() {
  return (
    <BlogArticlePage
      meta={meta}
      summary="Enterprise adoption of coding and DevSecOps agents introduces classes of risk mapped across OWASP Top 10 for LLM & Agentic Applications: prompt injection, sensitive information disclosure, excessive agency, and unsafe code/plugin execution."
      sections={[
        {
          heading: '1. Separating LLM Proposals from Security Authority',
          paragraphs: [
            'Language models are statistical token predictors—highly effective at explaining tracebacks, mapping architecture blueprints, and drafting candidate patches, but unreliable as authorization authorities.',
            'Kavach Security enforces an invariant separation: LLMs propose fixes or diagnostic plans, while OPA Rego policies, Semgrep/Gitleaks/Trivy/Checkov scanners, and verification tests make final allow, block, or pass decisions.',
          ],
        },
        {
          heading: '2. Mapping Key OWASP Agentic Risks to Deterministic Defenses',
          paragraphs: [
            'Effective mitigation depends on structural controls rather than system-prompt warnings:',
          ],
          bullets: [
            'Excessive Agency (LLM06): Enforce narrow per-tool RBAC/ABAC capability scopes and fail closed on write/shell escalation.',
            'Sensitive Information Disclosure (LLM02): Scan code with Gitleaks and scrub credentials before external inference payloads leave the gateway.',
            'Prompt Injection & Tool Misuse (LLM01): Validate structured JSON tool arguments against strict schemas and block dangerous file paths or URLs deterministically.',
            'Supply Chain & AI-Generated Bugs (LLM03/LLM05): Run SAST, SCA, and IaC checks again after AI edits before marking findings remediated.',
          ],
        },
        {
          heading: '3. Auditable Evidence for Regulated Engineering Teams',
          paragraphs: [
            'Every approved or denied action generates an auditable record containing caller identity, input parameters, rule ID, scanner exit status, and timestamp—documented transparently in our Trust Center (/trust-center).',
          ],
        },
      ]}
      faqs={[
        {
          question: 'Why cannot system prompts alone prevent excessive agent agency?',
          answer:
            'System prompts remain probabilistic instructions vulnerable to context overrides and indirect prompt injection. Only deterministic server-side authorization and policy evaluation before tool execution enforce strict least privilege.',
        },
        {
          question: 'How should AI-generated security patches be verified before merge?',
          answer:
            'Generate an explicit file diff, execute test validation, and re-run deterministic security analyzers (such as Semgrep or Checkov) to confirm the finding is resolved without new vulnerabilities.',
        },
      ]}
    />
  );
}

