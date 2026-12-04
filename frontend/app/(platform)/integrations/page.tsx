'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Bell,
  Cloud,
  Code2,
  Container,
  ExternalLink,
  GitBranch,
  MoreHorizontal,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Unplug,
  X,
} from 'lucide-react';
import { api } from '@/lib/api/client';
import { toast } from '@/lib/toast';
import type { ProviderCatalogItem } from '@/types/api/integrations';
import { ProviderLogo } from '@/components/integrations/ProviderLogo';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

const CATEGORY_ORDER = [
  'Source control',
  'CI/CD',
  'Cloud & infrastructure',
  'Container registries',
  'Notifications & collaboration',
  'Security & monitoring',
  'CRM & Customer Lifecycle',
];

function categoryIcon(cat: string) {
  const c = cat.toLowerCase();
  if (c.includes('source')) return <Code2 size={15} color="#4F46E5" />;
  if (c.includes('ci/cd')) return <GitBranch size={15} color="#4F46E5" />;
  if (c.includes('cloud')) return <Cloud size={15} color="#4F46E5" />;
  if (c.includes('container')) return <Container size={15} color="#4F46E5" />;
  if (c.includes('notification')) return <Bell size={15} color="#4F46E5" />;
  return <Shield size={15} color="#4F46E5" />;
}

export default function IntegrationsPage() {
  const [providers, setProviders] = useState<ProviderCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'all' | 'connected' | 'available'>('all');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [openMenuProvider, setOpenMenuProvider] = useState<string | null>(null);
  const [busyProvider, setBusyProvider] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<ProviderCatalogItem | null>(null);
  const [disconnectConfirmText, setDisconnectConfirmText] = useState('');
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const items = await api.integrations.listProviders();
      setProviders(items || []);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load integrations');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  useEffect(() => {
    if (!openMenuProvider) return;
    const onDocDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuProvider(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuProvider(null);
    };
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenuProvider]);

  const isConn = (s?: string) => (s || '').toLowerCase() === 'connected';
  const connectedCount = providers.filter((p) => isConn(p.status)).length;
  const availableCount = providers.filter((p) => !isConn(p.status)).length;

  const getGroupLabel = (p: ProviderCatalogItem) => p.category_label || p.category || 'Other';

  const handleCardTestHealth = async (item: ProviderCatalogItem) => {
    setOpenMenuProvider(null);
    setBusyProvider(item.provider);
    try {
      const res = await api.integrations.checkHealth(item.connection_id || item.provider);
      toast[res.healthy ? 'success' : 'error'](
        `${item.name}: ${res.message} (${res.latency_ms}ms)`
      );
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || `Health check failed for ${item.name}`);
    } finally {
      setBusyProvider(null);
    }
  };

  const handleCardSync = async (item: ProviderCatalogItem) => {
    setOpenMenuProvider(null);
    setBusyProvider(item.provider);
    try {
      const res = await api.integrations.syncProvider(item.provider);
      toast.success(res?.message || `Synced ${item.name}`);
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || `Sync failed for ${item.name}`);
    } finally {
      setBusyProvider(null);
    }
  };

  const handleConfirmDisconnect = async () => {
    if (!disconnectTarget) return;
    setBusyProvider(disconnectTarget.provider);
    try {
      await api.integrations.disconnectCentral(disconnectTarget.connection_id || disconnectTarget.provider);
      toast.success(`${disconnectTarget.name} disconnected`);
      setDisconnectTarget(null);
      setDisconnectConfirmText('');
      await loadCatalog();
    } catch (err: any) {
      toast.error(err?.message || `Failed to disconnect ${disconnectTarget.name}`);
    } finally {
      setBusyProvider(null);
    }
  };

  const filtered = providers.filter((p) => {
    if (tab === 'connected' && !isConn(p.status)) return false;
    if (tab === 'available' && isConn(p.status)) return false;
    const grp = getGroupLabel(p);
    if (categoryFilter !== 'all' && grp !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.provider.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  const categories = Array.from(new Set(filtered.map(getGroupLabel))).sort((a, b) => {
    const ia = CATEGORY_ORDER.indexOf(a);
    const ib = CATEGORY_ORDER.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const categoryOptions = [
    { value: 'all', label: 'All categories' },
    ...CATEGORY_ORDER.filter((c) => providers.some((p) => getGroupLabel(p) === c)).map((c) => ({
      value: c,
      label: c,
    })),
  ];

  return (
    <div className="kv-page">
      <div className="kv-hd">
        <div>
          <h1>Integrations</h1>
          <p className="kv-sub">
            Connect development, cloud, CI/CD, and security tools with live credential verification.
          </p>
        </div>
        <div className="kv-btns">
          <button type="button" className="kv-out" style={{ height: 34, fontSize: 13 }} onClick={loadCatalog}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* Single Compact Filter & Tabs Row */}
      <section
        className="kv-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 8,
          padding: '2px 12px 2px 16px',
          minHeight: 46,
        }}
      >
        <div className="kv-tabs" style={{ borderBottom: 0, padding: 0, gap: 20 }}>
          <button type="button" className={`kv-tab ${tab === 'all' ? 'on' : ''}`} style={{ height: 42 }} onClick={() => setTab('all')}>
            All <span className="kv-cnt">{providers.length}</span>
          </button>
          <button
            type="button"
            className={`kv-tab ${tab === 'connected' ? 'on' : ''}`}
            style={{ height: 42 }}
            onClick={() => setTab('connected')}
          >
            Connected <span className="kv-cnt">{connectedCount}</span>
          </button>
          <button
            type="button"
            className={`kv-tab ${tab === 'available' ? 'on' : ''}`}
            style={{ height: 42 }}
            onClick={() => setTab('available')}
          >
            Available <span className="kv-cnt">{availableCount}</span>
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, padding: '4px 0', flexWrap: 'nowrap', alignItems: 'center' }}>
          <label className="kv-gs" style={{ height: 34, width: 220, borderRadius: 8 }}>
            <Search size={14} />
            <input
              type="search"
              placeholder="Search integrations…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ fontSize: 13 }}
            />
          </label>
          <KvSelect
            ariaLabel="Filter by integration category"
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={categoryOptions}
            minWidth={190}
            height={34}
          />
        </div>
      </section>

      {loading ? (
        <div className="kv-card" style={{ padding: 32, textAlign: 'center', color: '#6B7280', fontSize: 13.5 }}>
          Loading integrations catalog…
        </div>
      ) : filtered.length === 0 ? (
        <div className="kv-card" style={{ padding: 36, textAlign: 'center', color: '#6B7280', fontSize: 13.5 }}>
          No integrations match your current filter.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {categories.map((cat) => {
            const items = filtered.filter((p) => getGroupLabel(p) === cat);
            return (
              <section key={cat} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <h2
                  style={{
                    margin: 0,
                    fontSize: 14,
                    fontWeight: 700,
                    color: '#111827',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    lineHeight: 1.3,
                  }}
                >
                  {categoryIcon(cat)}
                  {cat} <span style={{ color: '#6B7280', fontWeight: 500, fontSize: 13 }}>({items.length})</span>
                </h2>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 310px), 1fr))', gap: 10 }}>
                  {items.map((item) => {
                    const isConnected = isConn(item.status);
                    const isError = (item.status || '').toLowerCase() === 'error' || item.health === 'DEGRADED';
                    const menuOpen = openMenuProvider === item.provider;
                    const busy = busyProvider === item.provider;

                    return (
                      <article
                        key={item.provider}
                        className="kv-card"
                        style={{
                          padding: '10px 14px',
                          borderRadius: 11,
                          display: 'grid',
                          gridTemplateColumns: '38px minmax(0, 1fr) auto',
                          gap: 11,
                          alignItems: 'center',
                          overflow: 'visible',
                        }}
                      >
                        <Link
                          href={`/integrations/${item.provider}`}
                          style={{
                            width: 38,
                            height: 38,
                            borderRadius: 9,
                            border: '1px solid #E5E7EB',
                            background: '#fff',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                          aria-label={`Open ${item.name} details`}
                        >
                          <ProviderLogo provider={item.provider} size={20} />
                        </Link>

                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Link
                              href={`/integrations/${item.provider}`}
                              style={{ fontSize: 13.5, fontWeight: 700, color: '#111827', textDecoration: 'none', lineHeight: 1.25 }}
                            >
                              {item.name}
                            </Link>
                            {isConnected && (
                              <span className="kv-pill ok" style={{ padding: '2px 7px', fontSize: 11 }}>
                                Connected
                              </span>
                            )}
                            {isError && (
                              <span className="kv-pill er" style={{ padding: '2px 7px', fontSize: 11 }}>
                                Needs attention
                              </span>
                            )}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: '#6B7280',
                              marginTop: 2,
                              lineHeight: 1.32,
                              display: '-webkit-box',
                              WebkitLineClamp: 2,
                              WebkitBoxOrient: 'vertical',
                              overflow: 'hidden',
                            }}
                          >
                            {isConnected && item.account_name ? (
                              <>
                                <span className="kv-mono" style={{ marginRight: 6, fontSize: 11, padding: '1px 6px' }}>
                                  {item.account_name}
                                </span>
                                {item.description}
                              </>
                            ) : (
                              item.description
                            )}
                          </div>
                        </div>

                        {isConnected ? (
                          <div
                            ref={menuOpen ? menuContainerRef : null}
                            style={{ position: 'relative' }}
                          >
                            <button
                              type="button"
                              className="kv-ib"
                              style={{ height: 32, width: 32, borderRadius: 8 }}
                              aria-label={`More actions for ${item.name}`}
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              disabled={busy}
                              onClick={() =>
                                setOpenMenuProvider((prev) => (prev === item.provider ? null : item.provider))
                              }
                            >
                              {busy ? <RefreshCw size={14} className="animate-spin" /> : <MoreHorizontal size={15} />}
                            </button>

                            {menuOpen && (
                              <div className="kv-menu" role="menu">
                                <Link
                                  href={`/integrations/${item.provider}`}
                                  role="menuitem"
                                  onClick={() => setOpenMenuProvider(null)}
                                >
                                  <Settings size={14} /> Configure &amp; settings
                                </Link>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleCardTestHealth(item)}
                                >
                                  <Activity size={14} /> Test live connection
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => handleCardSync(item)}
                                >
                                  <RefreshCw size={14} /> Sync resources now
                                </button>
                                <Link
                                  href={`/integrations/${item.provider}#logs`}
                                  role="menuitem"
                                  onClick={() => setOpenMenuProvider(null)}
                                >
                                  <ExternalLink size={14} /> View activity logs
                                </Link>
                                <div style={{ height: 1, background: '#F0F1F5', margin: '4px 0' }} />
                                <button
                                  type="button"
                                  className="dng"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuProvider(null);
                                    setDisconnectTarget(item);
                                    setDisconnectConfirmText('');
                                  }}
                                >
                                  <Unplug size={14} /> Disconnect…
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          <Link
                            href={`/integrations/${item.provider}?connect=1`}
                            className="kv-out"
                            style={{ height: 32, padding: '0 11px', fontSize: 12.5, borderRadius: 8 }}
                            aria-label={`Connect ${item.name}`}
                            title={item.oauth_configured ? `Authorize ${item.name} via OAuth` : `Configure ${item.name}`}
                          >
                            Connect
                          </Link>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Disconnect Confirmation Modal (matching IntegrationStates.dc.html) */}
      {disconnectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(17, 24, 39, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            zIndex: 80,
          }}
          onClick={() => setDisconnectTarget(null)}
        >
          <div
            className="kv-card"
            style={{
              width: '100%',
              maxWidth: 460,
              padding: 22,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxShadow: '0 18px 48px rgba(17, 24, 39, 0.22)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#111827' }}>
                Disconnect {disconnectTarget.name}?
              </h3>
              <button
                type="button"
                className="kv-ib"
                style={{ width: 34, height: 34 }}
                aria-label="Close modal"
                onClick={() => setDisconnectTarget(null)}
              >
                <X size={15} />
              </button>
            </div>
            <p style={{ margin: 0, fontSize: 13.5, color: '#4B5563', lineHeight: 1.55 }}>
              Kavach stops syncing and revokes stored credentials immediately. Audit logs remain preserved.
            </p>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
              <span>Type <code>{disconnectTarget.name}</code> to confirm</span>
              <input
                className="kv-in"
                placeholder={disconnectTarget.name}
                value={disconnectConfirmText}
                onChange={(e) => setDisconnectConfirmText(e.target.value)}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="kv-out"
                onClick={() => setDisconnectTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="kv-out dng"
                disabled={
                  busyProvider === disconnectTarget.provider ||
                  disconnectConfirmText.trim().toLowerCase() !== disconnectTarget.name.trim().toLowerCase()
                }
                onClick={handleConfirmDisconnect}
              >
                <Unplug size={15} /> {busyProvider === disconnectTarget.provider ? 'Disconnecting…' : 'Disconnect'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
