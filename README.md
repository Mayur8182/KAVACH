# Kavach Security (`kavachsecurity.me`)

**Kavach Security** is an enterprise AI cybersecurity, DevSecOps control plane, and Model Context Protocol (MCP) Security Gateway platform.

> **Architectural Rule:** *"LLM proposes. Deterministic security systems decide. Runtime evidence proves."*

Language models investigate findings and draft remediation patches, while deterministic policy engines (Open Policy Agent / Rego) and real security analyzers make final allow, block, and verification decisions with audit evidence persisted in PostgreSQL.

- **Official Website:** https://kavachsecurity.me
- **Trust Center:** https://kavachsecurity.me/trust-center
- **Engineering Blog:** https://kavachsecurity.me/blog
- **GitHub Repository:** https://github.com/Mayur8182/KAVACH
- **Contact:** `security@kavachsecurity.me`

---

## Key Security Capabilities

- **SAST & Code Security** (`/sast-scanner`, `/code-security`): Static application security testing powered by **Semgrep** with context-aware patch generation and deterministic rescanning before closing findings.
- **Secrets Detection & Key Hygiene** (`/secrets-detection`): Repository and commit-diff secret detection powered by **Gitleaks**, paired with gateway credential masking.
- **SCA & SBOM Provenance** (`/sca-scanner`): Open-source dependency and container vulnerability inspection via **OSV** and **Trivy**, including CycloneDX SBOM metadata.
- **IaC & Cloud Security** (`/iac-security`, `/cloud-security`): Terraform, CloudFormation, Kubernetes, and Dockerfile misconfiguration detection powered by **Checkov** and **OPA Rego** policies.
- **MCP Security Gateway & AI Agent Defense** (`/mcp-security`, `/ai-agent-security`): Wraps MCP tools behind identity verification, attribute-based access control (ABAC), OPA Rego policy evaluation, secret redaction, and auditable execution logs.

---

## Architecture & Repository Layout

```text
.
├── frontend/          # Next.js 15 App Router, React 19, TypeScript, Tailwind CSS (port 3002)
├── backend/           # FastAPI backend, PostgreSQL persistence & verification APIs (port 8000)
├── policies/          # Open Policy Agent (OPA Rego) policy bundles
├── scanners/          # Deterministic security analyzer integrations
├── mcp/               # Model Context Protocol (MCP) manifests & gateway adapters
├── runtime/           # Runtime enforcement & sandbox helpers
├── cli/               # CLI utilities
├── ide-extensions/    # Editor integration packages
└── scripts/           # Operational & IndexNow submission scripts
```

---

## Local Development Quickstart

### Prerequisites
- **Node.js** (Next.js 15 frontend in `frontend/`)
- **Python 3.11+** & **PostgreSQL** (`backend/`)

### 1. Start the Backend API (port `8000`)
Inspect `run_all.ps1` / `start.sh` or launch FastAPI directly from `backend/` using your configured `.env` PostgreSQL connection:

```bash
cd backend
uvicorn app.main:app --reload --port 8000
```

### 2. Start the Next.js Frontend (port `3002`)
```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:3002** in your browser.

---

## Compliance & Transparency

- **SOC 2 Type II** & **ISO/IEC 27001:2022**: Currently **In Progress (Audit Readiness)** — technical controls and PostgreSQL audit logs are active while third-party attestation reports are pending.
- **SLSA Level 3 Provenance**: Architecture aligned with tamper-evident execution logs and isolated scan workers.
- Full status, scope, and evidence matrix: https://kavachsecurity.me/trust-center

---

## Contributing & License

- Licensed under the **Apache License, Version 2.0** (see [`LICENSE`](LICENSE)).
- Security disclosures should be sent privately to `security@kavachsecurity.me` rather than opening public GitHub issues.
