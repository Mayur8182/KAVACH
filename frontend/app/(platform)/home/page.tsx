'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Box,
  CheckSquare,
  Code2,
  Link2,
  Play,
  RefreshCw,
  ShieldCheck,
  Boxes,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { useScope } from '@/context/ScopeContext';
import type {
  AttentionListResponse,
  HomeCoverageResponse,
  HomeOverviewResponse,
  SecurityStateResponse,
} from '@/types/api/home';

export default function HomePage() {
  const { organizationId, projectId, environmentId, repositories } = useScope();
  const scopeHeaders = useMemo(
    () => ({
      organizationId: organizationId || undefined,
      projectId: projectId || undefined,
      environmentId: environmentId || undefined,
    }),
    [organizationId, projectId, environmentId]
  );

  const [overview, setOverview] = useState<HomeOverviewResponse | null>(null);
  const [secState, setSecState] = useState<SecurityStateResponse | null>(null);
  const [attention, setAttention] = useState<AttentionListResponse | null>(null);
  const [coverage, setCoverage] = useState<HomeCoverageResponse | null>(null);
  const [activityItems, setActivityItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ovRes, stRes, attRes, covRes, actRes] = await Promise.all([
        api.home.overview(scopeHeaders).catch(() => null),
        api.home.securityState(scopeHeaders).catch(() => null),
        api.home.attention({ ...scopeHeaders, limit: 6 }).catch(() => null),
        api.home.coverage(scopeHeaders).catch(() => null),
        api.home.activity({ ...scopeHeaders, limit: 5 }).catch(() => null),
      ]);
      if (ovRes) setOverview(ovRes);
      if (stRes) setSecState(stRes);
      if (attRes) setAttention(attRes);
      if (covRes) setCoverage(covRes);
      setActivityItems(actRes?.items || []);
    } catch (err: any) {
      setError(err?.message || 'Unable to load workspace security overview.');
    } finally {
      setLoading(false);
    }
  }, [scopeHeaders]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const criticalOpen = overview?.attention?.critical ?? 0;
  const highOpen = overview?.attention?.high ?? 0;
  const openAttentionTotal = criticalOpen + highOpen;
  const coveredRepos = coverage?.code?.covered ?? overview?.coverage?.code?.covered ?? 0;
  const totalRepos = Math.max(
    repositories.length,
    coverage?.code?.total ?? overview?.coverage?.code?.total ?? 0
  );

  const posture = secState?.state || 'UNKNOWN';
  const posturePill =
    posture === 'CRITICAL'
      ? { label: 'Critical attention', bg: '#FDE8E8', fg: '#B42318' }
      : posture === 'ATTENTION'
      ? { label: 'Needs attention', bg: '#FFEFDC', fg: '#9A4A06' }
      : posture === 'HEALTHY'
      ? { label: 'Healthy', bg: '#E3F6EA', fg: '#146C3A' }
      : { label: 'Not scanned yet', bg: '#F0F1F6', fg: '#3A4054' };

  const routeForProduct = (product?: string) => {
    const p = (product || '').toLowerCase();
    if (p.includes('supply')) return '/code/supply-chain';
    if (p.includes('container')) return '/container-security';
    if (p.includes('secret')) return '/code/secrets';
    if (p.includes('dep')) return '/code/dependencies';
    if (p.includes('iac')) return '/iac';
    if (p.includes('cloud')) return '/cloud';
    if (p.includes('api')) return '/api-security';
    return '/code';
  };

  return (
    <div style={{ minHeight: '100%', background: '#F6F7FB', color: '#0F1222', fontFamily: "'Inter', system-ui, sans-serif", width: '100%' }}>
      <div style={{ maxWidth: '1240px', margin: '0 auto', padding: '22px 24px 36px', display: 'flex', flexDirection: 'column', gap: '16px', boxSizing: 'border-box' }}>
        {/* Header Strip */}
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700, letterSpacing: '-0.02em', color: '#0F1222' }}>
                Security Overview
              </h1>
              <span style={{ fontSize: '12px', fontWeight: 600, padding: '3px 10px', borderRadius: '999px', background: posturePill.bg, color: posturePill.fg }}>
                {posturePill.label}
              </span>
            </div>
            <p style={{ margin: 0, fontSize: '13px', color: '#5B6175' }}>
              Live repository coverage, active findings, and verification state across your connected workspace.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              onClick={loadOverview}
              disabled={loading}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', height: '36px', padding: '0 13px', border: '1px solid #D9DCE6', background: '#FFFFFF', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#0F1222', cursor: 'pointer' }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              Refresh
            </button>
            <Link
              href={totalRepos > 0 ? '/code/supply-chain' : '/integrations'}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', height: '36px', padding: '0 16px', border: 0, background: '#2A2CF0', borderRadius: '9px', fontSize: '13px', fontWeight: 600, color: '#FFFFFF', textDecoration: 'none' }}
            >
              <Play size={12} fill="#FFFFFF" />
              {totalRepos > 0 ? 'Scan repository' : 'Connect GitHub'}
            </Link>
          </div>
        </div>

        {error && (
          <div style={{ padding: '12px 16px', borderRadius: '10px', background: '#FDE8E8', border: '1px solid #F7B7B5', color: '#B42318', fontSize: '13px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
            <span>{error}</span>
            <button type="button" onClick={loadOverview} style={{ padding: '5px 12px', borderRadius: '7px', border: '1px solid #B42318', background: '#FFFFFF', color: '#B42318', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}>
              Retry
            </button>
          </div>
        )}

        {/* Minimal 4-Tile Metric Strip */}
        <section aria-label="Workspace metrics" style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '12px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', overflow: 'hidden' }}>
          <div style={{ padding: '14px 18px', borderRight: '1px solid #EEF0F5', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '12px', color: '#5B6175' }}>Open critical &amp; high</span>
            <span style={{ fontSize: '22px', fontWeight: 700, color: openAttentionTotal > 0 ? '#B42318' : '#0F1222', fontVariantNumeric: 'tabular-nums' }}>
              {loading && !overview ? '—' : openAttentionTotal}
            </span>
            <span style={{ fontSize: '12px', color: '#6B7185' }}>
              {criticalOpen} critical · {highOpen} high
            </span>
          </div>

          <div style={{ padding: '14px 18px', borderRight: '1px solid #EEF0F5', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '12px', color: '#5B6175' }}>Connected repositories</span>
            <span style={{ fontSize: '22px', fontWeight: 700, color: '#0F1222', fontVariantNumeric: 'tabular-nums' }}>
              {loading && !overview ? '—' : totalRepos}
            </span>
            <span style={{ fontSize: '12px', color: '#6B7185' }}>
              {coveredRepos} scanned in workspace
            </span>
          </div>

          <div style={{ padding: '14px 18px', borderRight: '1px solid #EEF0F5', display: 'flex', flexDirection: 'column', gap: '4px' }}>
            <span style={{ fontSize: '12px', color: '#5B6175' }}>Recent security events</span>
            <span style={{ fontSize: '22px', fontWeight: 700, color: '#0F1222', fontVariantNumeric: 'tabular-nums' }}>
              {loading ? '—' : activityItems.length}
            </span>
            <span style={{ fontSize: '12px', color: '#6B7185' }}>
              {activityItems[0]?.title ? activityItems[0].title.slice(0, 32) : 'Workspace activity synced'}
            </span>
          </div>

          <Link href="/policies" style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: '4px', textDecoration: 'none', color: 'inherit' }}>
            <span style={{ fontSize: '12px', color: '#5B6175' }}>Governance &amp; Policies</span>
            <span style={{ fontSize: '16px', fontWeight: 600, color: '#0F1222', marginTop: '4px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              Deterministic rules <ArrowRight size={14} color="#2A2CF0" />
            </span>
            <span style={{ fontSize: '12px', color: '#6B7185' }}>
              OPA enforcement &amp; compliance
            </span>
          </Link>
        </section>

        {/* Minimal 2-Column Main Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Top Findings */}
          <section className="lg:col-span-7" style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '14px', overflow: 'hidden' }}>
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #EEF0F5', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '14.5px', fontWeight: 600, color: '#0F1222' }}>Priority findings</h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#6B7185' }}>Highest-severity issues across connected repositories</p>
              </div>
              <Link href="/code" style={{ fontSize: '12.5px', fontWeight: 600, color: '#2A2CF0', textDecoration: 'none' }}>
                View code findings →
              </Link>
            </div>

            {loading && !attention ? (
              <div style={{ padding: '32px 18px', textAlign: 'center', fontSize: '13px', color: '#6B7185' }}>
                Loading findings…
              </div>
            ) : (attention?.items || []).length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                <ShieldCheck size={28} color="#1F9D55" />
                <div style={{ fontSize: '14px', fontWeight: 600, color: '#0F1222' }}>No critical or high findings open</div>
                <p style={{ margin: 0, fontSize: '12.5px', color: '#6B7185', maxWidth: '380px' }}>
                  {totalRepos > 0
                    ? 'Trigger a scan in Code Security, Container, or Supply Chain to evaluate your repositories.'
                    : 'Connect a repository in Integrations to begin scanning dependencies, workflows, containers, and source code.'}
                </p>
              </div>
            ) : (
              <div>
                {(attention?.items || []).map((item) => {
                  const sev = (item.severity || 'medium').toLowerCase();
                  const pill =
                    sev === 'critical'
                      ? { bg: '#FDE8E8', fg: '#B42318' }
                      : sev === 'high'
                      ? { bg: '#FFEFDC', fg: '#9A4A06' }
                      : { bg: '#F0F1F6', fg: '#3A4054' };
                  return (
                    <Link
                      key={item.id}
                      href={routeForProduct(item.product)}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '12px 18px', borderBottom: '1px solid #EEF0F5', textDecoration: 'none', color: 'inherit' }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          <span style={{ fontSize: '11px', fontWeight: 600, padding: '2px 7px', borderRadius: '999px', background: pill.bg, color: pill.fg, textTransform: 'uppercase', flexShrink: 0 }}>
                            {item.severity}
                          </span>
                          <span style={{ fontSize: '13.5px', fontWeight: 600, color: '#0F1222', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.title}
                          </span>
                        </div>
                        <div style={{ fontSize: '12px', fontFamily: "'JetBrains Mono', monospace", color: '#6B7185', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.product} · {item.resource}
                        </div>
                      </div>
                      <ArrowRight size={14} color="#8A90A5" style={{ flexShrink: 0 }} />
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Clean Core Modules & Integrations */}
          <section className="lg:col-span-5" style={{ background: '#FFFFFF', border: '1px solid #E6E8EF', borderRadius: '14px', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <h2 style={{ margin: 0, fontSize: '14.5px', fontWeight: 600, color: '#0F1222' }}>Core security workflows</h2>
                <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#6B7185' }}>Direct entry to scanners, rules, and integrations</p>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[
                { label: 'Code Security', desc: 'AST SAST analysis & AI pull requests', href: '/code', icon: Code2 },
                { label: 'Supply Chain', desc: 'Malicious packages, lockfiles, CI provenance & SBOM', href: '/code/supply-chain', icon: Link2 },
                { label: 'Container', desc: 'Image CVEs, Dockerfiles & Kubernetes manifests', href: '/container-security', icon: Box },
                { label: 'Policies', desc: 'Deterministic OPA enforcement rules', href: '/policies', icon: CheckSquare },
                { label: 'Integrations', desc: totalRepos > 0 ? `${totalRepos} GitHub repos connected` : 'Connect GitHub & cloud sources', href: '/integrations', icon: Boxes },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <Link
                    key={m.href}
                    href={m.href}
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', padding: '10px 12px', border: '1px solid #EEF0F5', borderRadius: '10px', textDecoration: 'none', color: 'inherit' }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <div style={{ width: '32px', height: '32px', borderRadius: '8px', background: '#F6F7FB', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Icon size={15} color="#2A2CF0" />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#0F1222' }}>{m.label}</div>
                        <div style={{ fontSize: '12px', color: '#6B7185', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m.desc}</div>
                      </div>
                    </div>
                    <ArrowRight size={14} color="#8A90A5" style={{ flexShrink: 0 }} />
                  </Link>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
