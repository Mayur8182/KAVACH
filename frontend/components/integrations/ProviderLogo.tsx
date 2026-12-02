'use client';

import React from 'react';
import { Layers } from 'lucide-react';
import { DESIGN_PROVIDER_SVGS } from './designLogos';

const ALIAS_MAP: Record<string, string> = {
  github_app: 'github',
  amazon_ecr: 'aws_ecr',
  ecr: 'aws_ecr',
  google_cloud: 'gcp',
  microsoft_azure: 'azure',
  microsoft_teams: 'teams',
  generic_webhooks: 'webhook',
  webhooks: 'webhook',
  jira_software: 'jira',
  github_container_registry: 'ghcr',
  azure_container_registry: 'acr',
};

export function ProviderLogo({ provider, size = 26 }: { provider: string; size?: number }) {
  const norm = (provider || '').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const key = DESIGN_PROVIDER_SVGS[norm] ? norm : ALIAS_MAP[norm] || norm;
  const svgMarkup = DESIGN_PROVIDER_SVGS[key];

  if (svgMarkup) {
    return (
      <span
        style={{
          width: size,
          height: size,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        dangerouslySetInnerHTML={{
          __html: svgMarkup.replace(/<svg /, `<svg width="${size}" height="${size}" `),
        }}
      />
    );
  }

  return <Layers size={size} color="#4F46E5" />;
}
