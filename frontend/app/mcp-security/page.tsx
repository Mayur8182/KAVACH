import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'MCP Security Gateway & Tool Governance',
  description:
    'Secure Model Context Protocol servers and tools with OAuth, ABAC permissions, OPA Rego policy enforcement, DLP redaction, and audit trails.',
  alternates: { canonical: '/mcp-security' },
};

export default function McpSecurityPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/mcp-security"
      badge="MCP Security Gateway"
      title="MCP Security Gateway & Tool Governance"
      intro="Model Context Protocol (MCP) connects coding assistants and AI agents directly to repositories, shells, and APIs. Kavach Security places a deterministic security gateway in front of every MCP tool invocation."
      summaryDefinition="Kavach Security provides an enterprise MCP Security Gateway that enforces OAuth 2.1 identity, attribute-based access control (ABAC), Open Policy Agent (OPA Rego) rules, secret DLP redaction, and PostgreSQL audit evidence across MCP clients and servers."
      comparison={{
        heading: 'Direct MCP Access vs Kavach MCP Security Gateway',
        alternativeLabel: 'Unprotected Local / Direct MCP',
        rows: [
          {
            capability: 'Authorization Model',
            kavach: 'Agent -> Tool Request -> Identity -> ABAC -> OPA Policy -> Risk Check -> Approval -> Execute -> Audit',
            alternative: 'Implicit local environment permissions with unrestricted API keys',
          },
          {
            capability: 'Dangerous Tool Blocking',
            kavach: 'Hard blocks destructive operations like EXECUTE_SHELL, SECRET_READ, or DATABASE_DELETE',
            alternative: 'Full shell or database credentials exposed whenever client requests them',
          },
          {
            capability: 'Secret & PII Redaction',
            kavach: 'Automatic credential masking to **** in tool logs and model telemetry',
            alternative: 'Raw tokens and stack traces echoed back into LLM context windows',
          },
          {
            capability: 'Supported Clients',
            kavach: 'Claude Desktop, Claude Code, Cursor, ChatGPT, VS Code, Gemini & Antigravity',
            alternative: 'Per-tool ad-hoc config files with no shared organization policy',
          },
        ],
      }}
      sections={[
        {
          heading: 'Deterministic Gating for Every MCP Tool Call',
          body: 'An AI agent never decides whether its own tool call is safe. Kavach evaluates every request using standard Open Policy Agent (OPA Rego) rules, verifies caller identity and workspace scope, checks risk severity, and records cryptographically traceable audit events in PostgreSQL.',
          bullets: [
            'Supports official MCP protocol transports and machine-readable tool manifests at /api/v1/mcp/manifest',
            'Enforces least-privilege permission scopes per repository, cloud account, and agent session',
            'Maintains complete immutable audit history linking who, what, rule ID, and payload summary',
          ],
        },
        {
          heading: 'Prompt Injection & Indirect Tool Abuse Prevention',
          body: 'When untrusted repository files or web payloads attempt to hijack agent execution via prompt injection, deterministic risk checks intercept high-risk arguments before dangerous side effects occur.',
        },
      ]}
      faqs={[
        {
          question: 'What is an MCP Security Gateway?',
          answer:
            'An MCP Security Gateway sits between AI coding assistants (such as Claude, Cursor, ChatGPT, or VS Code) and external Model Context Protocol tools, enforcing identity authentication, policy rules, secret redaction, and full audit logging before tool execution.',
        },
        {
          question: 'Which MCP clients can connect to Kavach Security?',
          answer:
            'Kavach exposes MCP endpoints compatible with Claude Desktop, Claude Code, Cursor, Codex CLI, Gemini CLI, VS Code, and custom MCP clients using JSON-RPC and Server-Sent Events.',
        },
        {
          question: 'Can an LLM override a blocked Kavach MCP policy?',
          answer:
            'No. Kavach follows a strict deterministic rule: language models investigate and propose actions, while OPA Rego policy engines and human approval workflows hold final authority to allow or block execution.',
        },
      ]}
    />
  );
}

