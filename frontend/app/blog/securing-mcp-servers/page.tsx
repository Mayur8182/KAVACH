import React from 'react';
import type { Metadata } from 'next';
import { BlogArticlePage } from '@/components/seo/BlogArticlePage';
import { getBlogPost } from '@/lib/seo/blogCatalog';

const meta = getBlogPost('securing-mcp-servers');

export const metadata: Metadata = {
  title: meta.title,
  description: meta.description,
  alternates: { canonical: `/blog/${meta.slug}` },
};

export default function SecuringMcpServersPage() {
  return (
    <BlogArticlePage
      meta={meta}
      summary="Model Context Protocol (MCP) standardizes how AI assistants query databases, inspect repositories, and invoke developer tools. Without an intervening gateway, connecting an MCP server hands probabilistic agents direct API credentials and unrestricted side effects."
      sections={[
        {
          heading: '1. Why Direct Local MCP Configs Break Least Privilege',
          paragraphs: [
            'Most developer workflows start by launching stdio or HTTP MCP servers with static environment variables (`GITHUB_TOKEN`, `DATABASE_URL`, `AWS_SECRET_ACCESS_KEY`). Every prompt inside the host client effectively inherits full authority over those tokens.',
            'An indirect prompt injection embedded inside a GitHub issue, README, or log file can persuade the coding model to read `.env` secrets or trigger destructive tool calls unless an authorization boundary inspects the payload first.',
          ],
        },
        {
          heading: '2. Required Controls Inside an MCP Security Gateway',
          paragraphs: [
            'Production teams treat MCP identically to zero-trust API infrastructure rather than an unauthenticated developer script:',
          ],
          bullets: [
            'Authenticated Caller Identity: Bind every MCP session to a user/agent token via OAuth 2.1 or scoped workspace JWTs.',
            'Deterministic OPA Policy Evaluation: Evaluate tool name, repository scope, and risk tier via Rego rules rather than prompting the LLM to judge safety.',
            'Secret & PII Redaction (DLP): Automatically mask API keys, private RSA blocks, and connection URIs before tool output returns to model context.',
            'Human Approval Gates & Audit Logs: Require explicit approval for destructive scopes (`EXECUTE_SHELL`, `DATABASE_DELETE`) and persist full request/decision trails in PostgreSQL.',
          ],
          codeSnippet: {
            label: 'Deterministic MCP Tool Authorization Flow',
            content: `Agent / IDE Client
  -> MCP Tool Request (tool_name, args, workspace_id)
  -> Identity Verification (OAuth / Scoped Token)
  -> ABAC + OPA Rego Policy Evaluation (Rule ID + Risk Score)
  -> Human Approval Gate (if high-risk write/exec)
  -> Isolated Tool Execution + Secret DLP Masking
  -> Immutable PostgreSQL Audit Log`,
          },
        },
        {
          heading: '3. Protocol Compliance vs. Security Theatre',
          paragraphs: [
            'An MCP gateway must preserve official protocol compatibility (JSON-RPC schemas, SSE/HTTP streaming manifests) so Claude, Cursor, VS Code, and ChatGPT clients work seamlessly while untrusted operations fail deterministically.',
          ],
        },
      ]}
      faqs={[
        {
          question: 'What happens when a coding agent triggers a blocked MCP tool in Kavach?',
          answer:
            'The OPA Rego policy layer denies execution immediately before the underlying shell, git, or secret integration runs, returning a structured policy denial with the matching rule ID and logging the blocked attempt in PostgreSQL.',
        },
        {
          question: 'Does MCP gateway enforcement require changing IDE assistants?',
          answer:
            'No. Compliant MCP clients connect through standard MCP endpoints and tool manifests while authentication, DLP redaction, and audit governance remain enforced server-side.',
        },
      ]}
    />
  );
}

