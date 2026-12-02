import React from 'react';
import type { Metadata } from 'next';
import { EditorialSeoPage } from '@/components/seo/EditorialSeoPage';

export const metadata: Metadata = {
  title: 'SCA Scanner & SBOM Provenance',
  description:
    'Inspect open-source dependency vulnerabilities using Trivy and OSV feeds, CycloneDX SBOM generation, and verified lockfile upgrade diffs.',
  alternates: { canonical: '/sca-scanner' },
};

export default function ScaScannerPage() {
  return (
    <EditorialSeoPage
      canonicalPath="/sca-scanner"
      badge="Software Composition Analysis"
      title="SCA Scanner & SBOM Provenance"
      intro="Modern applications inherit over 70% of their runtime surface from third-party npm, PyPI, Go, Maven, and container layers. Kavach pairs real Trivy and OSV vulnerability resolution with structured SBOM telemetry."
      summaryDefinition="Kavach Security performs Software Composition Analysis (SCA) with OSV and Trivy against lockfiles and container images, mapping CVEs, license risk, transitive dependency paths, and CycloneDX SBOM artifacts."
      comparison={{
        heading: 'Basic Lockfile Alerts vs Kavach SCA & SBOM',
        alternativeLabel: 'Basic Dependabot-Style Bots',
        rows: [
          {
            capability: 'Advisory Sources',
            kavach: 'Combined Trivy & OSV advisory queries across packages, OS layers, and containers',
            alternative: 'Single ecosystem package manifest notifications without container layer mapping',
          },
          {
            capability: 'Transitive Context',
            kavach: 'Inspects direct vs transitive dependency graphs before proposing lockfile upgrades',
            alternative: 'Disjointed PR spam across dozens of overlapping package versions',
          },
          {
            capability: 'SBOM & Audit Persistence',
            kavach: 'Structured SBOM metadata and policy gates persisted alongside SLSA-aligned receipts',
            alternative: 'Ephemeral alert logs lacking reproducible policy audit records',
          },
        ],
      }}
      sections={[
        {
          heading: 'Deterministic Dependency & Container Layer Inspection',
          body: 'Kavach parses `package-lock.json`, `pnpm-lock.yaml`, `requirements.txt`, `poetry.lock`, `go.mod`, and OCI container images via OSV and Trivy to pinpoint exact vulnerable version ranges and patched releases.',
          bullets: [
            'Supports Python, Node.js/TypeScript, Go, Rust, Java, and Docker base image packages',
            'Enforces license allowlists and critical CVE thresholds via OPA Rego merge policies',
            'Compare full SAST, DAST, and SCA trade-offs in our engineering guide (/blog/sast-vs-dast-vs-sca)',
          ],
        },
        {
          heading: 'Upgrading Dependencies Safely',
          body: 'Before marking a dependency CVE fixed, Kavach proposes the minimal semver-compatible upgrade diff and validates both build tests and post-patch OSV/Trivy re-scans.',
        },
      ]}
      faqs={[
        {
          question: 'Which package managers and image formats does Kavach SCA support?',
          answer:
            'Using OSV and Trivy, Kavach scans npm/pnpm/yarn lockfiles, Python requirements/Poetry/Pipenv, Go modules, Maven/Gradle, Cargo, and container filesystems.',
        },
        {
          question: 'Why combine OSV and Trivy in one SCA pipeline?',
          answer:
            'OSV delivers precise ecosystem-native package commit/version matching while Trivy covers OS distribution packages inside Docker and OCI layers, eliminating blind spots between app dependencies and runtime base images.',
        },
      ]}
    />
  );
}

