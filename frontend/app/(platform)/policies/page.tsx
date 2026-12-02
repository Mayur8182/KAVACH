'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  Container,
  Copy,
  Download,
  GitBranch,
  Key,
  Layers,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Server,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  workspacePoliciesApi,
  type PolicySetItem,
  type PolicyTemplateItem,
  type WorkspacePolicy,
} from '@/lib/api/workspace';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

function typeIcon(policyType: string) {
  const t = (policyType || '').toLowerCase();
  if (t.includes('secret')) return <Key size={14} color="#4F46E5" />;
  if (t.includes('dep')) return <Layers size={14} color="#4F46E5" />;
  if (t.includes('cont')) return <Container size={14} color="#4F46E5" />;
  if (t.includes('iac')) return <Server size={14} color="#4F46E5" />;
  if (t.includes('comp')) return <ShieldCheck size={14} color="#4F46E5" />;
  return <Code2 size={14} color="#4F46E5" />;
}

function fmtDate(iso?: string | null) {
  if (!iso) return { day: '—', time: '' };
  const d = new Date(iso);
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  return {
    day: isToday ? 'Today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
    time: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }),
  };
}

function PoliciesHubContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get('tab') || 'policies';
  const normalizedRawTab = ['policies', 'sets', 'templates', 'history'].includes(rawTab) ? rawTab : 'policies';
  const [activeTab, setActiveTab] = useState<string>(normalizedRawTab);

  useEffect(() => {
    setActiveTab(normalizedRawTab);
  }, [normalizedRawTab]);

  const [loading, setLoading] = useState(true);
  const [policies, setPolicies] = useState<WorkspacePolicy[]>([]);
  const [sets, setSets] = useState<PolicySetItem[]>([]);
  const [templates, setTemplates] = useState<PolicyTemplateItem[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [selectedHistory, setSelectedHistory] = useState<any | null>(null);
  const [stats, setStats] = useState<any>({
    total_policies: 0,
    policy_sets: 0,
    templates: 6,
    last_updated: null,
  });

  // Filters
  const [search, setSearch] = useState('');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [tplCategoryFilter, setTplCategoryFilter] = useState('all');
  const [tplFrameworkFilter, setTplFrameworkFilter] = useState('all');
  const [tplPage, setTplPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 7;

  const setTab = (t: string) => {
    setActiveTab(t);
    router.replace(`/policies${t === 'policies' ? '' : `?tab=${t}`}`, { scroll: false });
    setPage(1);
    setMenuOpenId(null);
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [polRes, setsRes, tplRes, histRes] = await Promise.all([
        workspacePoliciesApi.list({ search, scope: scopeFilter, policy_type: typeFilter, status: statusFilter }),
        workspacePoliciesApi.listSets({ search, scope: scopeFilter, status: statusFilter }),
        workspacePoliciesApi.listTemplates({ search }),
        workspacePoliciesApi.history({ search }),
      ]);
      setPolicies(polRes.items || []);
      setStats(polRes.stats || {});
      setSets(setsRes || []);
      setTemplates(tplRes || []);
      setHistory(histRes.items || []);
      if (histRes.items?.length && !selectedHistory) {
        setSelectedHistory(histRes.items[0]);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to load policies');
    } finally {
      setLoading(false);
    }
  }, [search, scopeFilter, typeFilter, statusFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleTogglePolicyStatus = async (pol: WorkspacePolicy) => {
    const next = pol.status === 'ACTIVE' ? 'DRAFT' : 'ACTIVE';
    try {
      await workspacePoliciesApi.update(pol.id, { status: next, change_reason: `Status changed to ${next}` });
      toast.success(`${pol.name} is now ${next === 'ACTIVE' ? 'Active' : 'Draft'}`);
      setMenuOpenId(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const handleDeletePolicy = async (pol: WorkspacePolicy) => {
    if (!window.confirm(`Delete policy "${pol.name}"? This is recorded in Policy history.`)) return;
    try {
      await workspacePoliciesApi.remove(pol.id);
      toast.success(`Deleted ${pol.name}`);
      setMenuOpenId(null);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete policy');
    }
  };

  const handleDeleteSet = async (ps: PolicySetItem) => {
    if (!window.confirm(`Delete policy set "${ps.name}"?`)) return;
    try {
      await workspacePoliciesApi.removeSet(ps.id);
      toast.success(`Deleted ${ps.name}`);
      loadAll();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete policy set');
    }
  };

  const handleUseTemplate = async (tplId: string, activate = false) => {
    try {
      const created = await workspacePoliciesApi.useTemplate(tplId, activate);
      toast.success(activate ? `Policy activated from template` : `Created draft policy from template`);
      router.push(activate ? `/policies/${created.id}` : `/policies/${created.id}/edit`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to use template');
    }
  };

  const handleDuplicateFirstSet = async () => {
    const src = sets[0];
    if (!src) {
      toast.info('Create a policy set first before duplicating.');
      return;
    }
    try {
      const dup = await workspacePoliciesApi.createSet({
        name: `${src.name} (Copy)`,
        description: src.description,
        scope: src.scope,
        status: 'DRAFT',
        target_repos: src.target_repos,
        policy_ids: src.policy_ids,
        conflict_resolution: src.conflict_resolution,
      });
      toast.success(`Duplicated "${src.name}" as Draft`);
      router.push(`/policies/sets/${dup.id}/edit`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to duplicate policy set');
    }
  };

  const handleExportSets = () => {
    const blob = new Blob([JSON.stringify(sets, null, 2)], { type: 'application/json' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kavach-policy-sets-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
    toast.success(`Exported ${sets.length} policy sets`);
  };

  const getInitials = (label?: string) => {
    const s = (label || 'SY').replace(/@.*/, '');
    const parts = s.split(/[.\s_-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return s.slice(0, 2).toUpperCase() || 'KV';
  };

  const paginatedPolicies = policies.slice((page - 1) * pageSize, page * pageSize);
  const totalPages = Math.max(1, Math.ceil(policies.length / pageSize));
  const lastUpd = fmtDate(stats?.last_updated?.updated_at);

  const tplCategories = Array.from(new Set(templates.map((t) => t.category).filter(Boolean)));
  const tplFrameworks = Array.from(new Set(templates.map((t) => t.framework).filter(Boolean)));
  const filteredTemplates = templates.filter((t) => {
    if (tplCategoryFilter !== 'all' && t.category !== tplCategoryFilter) return false;
    if (tplFrameworkFilter !== 'all' && t.framework !== tplFrameworkFilter) return false;
    return true;
  });
  const tplPageSize = 10;
  const tplTotalPages = Math.max(1, Math.ceil(filteredTemplates.length / tplPageSize));
  const paginatedTemplates = filteredTemplates.slice((tplPage - 1) * tplPageSize, tplPage * tplPageSize);

  return (
    <div className="kv-page">
      {/* Header */}
      <div className="kv-hd">
        <div>
          <h1>
            Policies <span className="kv-cnt">{stats.total_policies ?? policies.length}</span>
          </h1>
          <p className="kv-sub">Define and enforce security rules, scan configurations and compliance requirements across your repositories.</p>
        </div>
        <div className="kv-btns">
          <div style={{ position: 'relative', display: 'flex' }}>
            <Link
              href={activeTab === 'sets' ? '/policies/sets/new' : '/policies/new'}
              className="kv-cta"
              style={{ borderRadius: '10px 0 0 10px' }}
            >
              <Plus size={16} /> {activeTab === 'sets' ? 'Create policy set' : 'Create policy'}
            </Link>
            <button
              type="button"
              aria-label="More create options"
              onClick={() => setCreateMenuOpen(!createMenuOpen)}
              style={{
                height: 44,
                width: 40,
                border: 0,
                borderLeft: '1px solid #6D66F0',
                background: '#4F46E5',
                color: '#fff',
                cursor: 'pointer',
                borderRadius: '0 10px 10px 0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ChevronDown size={15} />
            </button>
            {createMenuOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: 48,
                  right: 0,
                  width: 220,
                  background: '#fff',
                  border: '1px solid #E5E7EB',
                  borderRadius: 12,
                  boxShadow: '0 12px 32px rgba(17,24,39,.14)',
                  padding: 6,
                  zIndex: 20,
                }}
              >
                <Link href="/policies/new" className="kv-out" style={{ border: 0, width: '100%', justifyContent: 'flex-start' }}>
                  New policy
                </Link>
                <Link href="/policies/sets/new" className="kv-out" style={{ border: 0, width: '100%', justifyContent: 'flex-start' }}>
                  New policy set
                </Link>
                <button
                  type="button"
                  className="kv-out"
                  style={{ border: 0, width: '100%', justifyContent: 'flex-start' }}
                  onClick={() => {
                    setCreateMenuOpen(false);
                    setTab('templates');
                  }}
                >
                  Start from template
                </button>
              </div>
            )}
          </div>
          <button type="button" className="kv-out" onClick={() => setTab('templates')}>
            Templates
          </button>
          <button type="button" className="kv-out" onClick={() => setTab('history')}>
            History
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="kv-stats">
        <div className="kv-card kv-st">
          <small>Total policies</small>
          <b>{stats.total_policies ?? policies.length}</b>
        </div>
        <div className="kv-card kv-st">
          <small>Policy sets</small>
          <b>{stats.policy_sets ?? sets.length}</b>
        </div>
        <div className="kv-card kv-st">
          <small>Templates</small>
          <b>{stats.templates ?? templates.length}</b>
        </div>
        <div className="kv-card kv-st">
          <small>Last updated</small>
          <b className="sm">{stats.last_updated?.name || 'No policies yet'}</b>
          <span>{stats.last_updated ? `${lastUpd.day}, ${lastUpd.time}` : 'Create your first policy'}</span>
        </div>
      </div>

      {/* Main Card */}
      <section className="kv-card">
        <div className="kv-tabs">
          <button type="button" className={`kv-tab ${activeTab === 'policies' ? 'on' : ''}`} onClick={() => setTab('policies')}>
            Policies <span className="kv-cnt">{policies.length}</span>
          </button>
          <button type="button" className={`kv-tab ${activeTab === 'sets' ? 'on' : ''}`} onClick={() => setTab('sets')}>
            Policy sets <span className="kv-cnt">{sets.length}</span>
          </button>
          <button type="button" className={`kv-tab ${activeTab === 'templates' ? 'on' : ''}`} onClick={() => setTab('templates')}>
            Templates
          </button>
          <button type="button" className={`kv-tab ${activeTab === 'history' ? 'on' : ''}`} onClick={() => setTab('history')}>
            History
          </button>
        </div>

        {/* Tab 1: Policies */}
        {activeTab === 'policies' && (
          <>
            <div className="kv-tool">
              <label className="kv-gs">
                <Search size={16} />
                <input type="search" placeholder="Search policies…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <KvSelect
                value={scopeFilter}
                onChange={setScopeFilter}
                ariaLabel="Scope filter"
                minWidth={170}
                options={[
                  { value: 'all', label: 'Scope: All' },
                  { value: 'All repositories', label: 'All repositories' },
                  { value: 'Organization', label: 'Organization' },
                  { value: 'Selected repositories', label: 'Selected repositories' },
                ]}
              />
              <KvSelect
                value={typeFilter}
                onChange={setTypeFilter}
                ariaLabel="Type filter"
                minWidth={165}
                options={[
                  { value: 'all', label: 'Type: All' },
                  { value: 'Code Security', label: 'Code Security' },
                  { value: 'Secrets', label: 'Secrets' },
                  { value: 'Dependencies', label: 'Dependencies' },
                  { value: 'Container', label: 'Container' },
                  { value: 'IaC', label: 'IaC' },
                  { value: 'Compliance', label: 'Compliance' },
                ]}
              />
              <KvSelect
                value={statusFilter}
                onChange={setStatusFilter}
                ariaLabel="Status filter"
                minWidth={145}
                options={[
                  { value: 'all', label: 'Status: All' },
                  { value: 'ACTIVE', label: 'Active' },
                  { value: 'DRAFT', label: 'Draft' },
                  { value: 'DISABLED', label: 'Disabled' },
                ]}
              />
            </div>

            {loading ? (
              <div style={{ padding: 32, textAlign: 'center', color: '#6B7280' }}>Loading policies…</div>
            ) : policies.length === 0 ? (
              <div style={{ padding: 48, textAlign: 'center' }}>
                <h3 style={{ margin: '0 0 8px' }}>No policies found</h3>
                <p style={{ margin: '0 0 18px', color: '#6B7280', fontSize: 14 }}>
                  Create a policy from scratch or start from a built-in template.
                </p>
                <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                  <Link href="/policies/new" className="kv-cta">
                    + Create policy
                  </Link>
                  <button type="button" className="kv-out" onClick={() => setTab('templates')}>
                    Browse templates
                  </button>
                </div>
              </div>
            ) : (
              <div className="kv-tbl" style={{ overflowX: 'auto' }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '24px minmax(220px,1fr) 150px 150px 100px 130px 140px',
                    gap: 16,
                    alignItems: 'center',
                    padding: '0 20px',
                    height: 44,
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#6B7280',
                    textTransform: 'uppercase',
                    letterSpacing: '.07em',
                    background: '#F9FAFB',
                    borderTop: '1px solid #E5E7EB',
                    borderBottom: '1px solid #E5E7EB',
                    minWidth: 880,
                  }}
                >
                  <input
                    type="checkbox"
                    aria-label="Select all"
                    checked={selectedIds.length > 0 && selectedIds.length === paginatedPolicies.length}
                    onChange={(e) => setSelectedIds(e.target.checked ? paginatedPolicies.map((p) => p.id) : [])}
                    style={{ width: 18, height: 18, accentColor: '#4F46E5' }}
                  />
                  <div>Policy</div>
                  <div>Type</div>
                  <div>Scope</div>
                  <div>Status</div>
                  <div>Updated</div>
                  <div style={{ textAlign: 'right' }}>Action</div>
                </div>

                {paginatedPolicies.map((pol) => {
                  const upd = fmtDate(pol.updated_at);
                  const isActive = pol.status === 'ACTIVE';
                  return (
                    <div
                      key={pol.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '24px minmax(220px,1fr) 150px 150px 100px 130px 140px',
                        gap: 16,
                        alignItems: 'center',
                        padding: '12px 20px',
                        minHeight: 76,
                        borderBottom: '1px solid #F0F1F5',
                        fontSize: 14,
                        minWidth: 880,
                        position: 'relative',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(pol.id)}
                        onChange={() =>
                          setSelectedIds((prev) => (prev.includes(pol.id) ? prev.filter((x) => x !== pol.id) : [...prev, pol.id]))
                        }
                        style={{ width: 18, height: 18, accentColor: '#4F46E5' }}
                      />
                      <div>
                        <Link href={`/policies/${pol.id}`} style={{ fontWeight: 600, color: '#111827', textDecoration: 'none' }}>
                          {pol.name}
                        </Link>
                        <div style={{ color: '#6B7280', fontSize: 13, marginTop: 3 }}>{pol.description}</div>
                      </div>
                      <div>
                        <span className="kv-chip">
                          {typeIcon(pol.policy_type)}
                          {pol.policy_type}
                        </span>
                      </div>
                      <div style={{ color: '#6B7280' }}>{pol.scope}</div>
                      <div>
                        <span className={`kv-pill ${isActive ? 'ok' : 'dr'}`}>{isActive ? 'Active' : 'Draft'}</span>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span>{upd.day}</span>
                        <span style={{ color: '#6B7280', fontSize: 12 }}>{upd.time}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, position: 'relative' }}>
                        <Link href={`/policies/${pol.id}/edit`} className="kv-cta" style={{ height: 40, padding: '0 14px' }}>
                          Edit
                        </Link>
                        <button
                          type="button"
                          className="kv-ib"
                          style={{ width: 40, height: 40 }}
                          aria-label={`More actions for ${pol.name}`}
                          onClick={() => setMenuOpenId(menuOpenId === pol.id ? null : pol.id)}
                        >
                          <MoreHorizontal size={16} />
                        </button>
                        {menuOpenId === pol.id && (
                          <div
                            style={{
                              position: 'absolute',
                              top: 44,
                              right: 0,
                              width: 190,
                              background: '#fff',
                              border: '1px solid #E5E7EB',
                              borderRadius: 12,
                              boxShadow: '0 12px 32px rgba(17,24,39,.14)',
                              padding: 6,
                              zIndex: 20,
                            }}
                          >
                            <Link href={`/policies/${pol.id}`} className="kv-out" style={{ border: 0, width: '100%', justifyContent: 'flex-start', height: 38 }}>
                              View details
                            </Link>
                            <button
                              type="button"
                              className="kv-out"
                              style={{ border: 0, width: '100%', justifyContent: 'flex-start', height: 38 }}
                              onClick={() => handleTogglePolicyStatus(pol)}
                            >
                              {isActive ? 'Move to Draft' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              className="kv-out dng"
                              style={{ border: 0, width: '100%', justifyContent: 'flex-start', height: 38 }}
                              onClick={() => handleDeletePolicy(pol)}
                            >
                              <Trash2 size={14} /> Delete
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px', fontSize: 14, color: '#6B7280' }}>
              <span>
                Showing {policies.length === 0 ? 0 : (page - 1) * pageSize + 1}–{Math.min(page * pageSize, policies.length)} of {policies.length} policies
              </span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="kv-ib" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  ‹
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((n) => (
                  <button
                    key={n}
                    type="button"
                    className="kv-ib"
                    style={n === page ? { background: '#111827', borderColor: '#111827', color: '#fff', fontWeight: 600 } : { fontWeight: 600 }}
                    onClick={() => setPage(n)}
                  >
                    {n}
                  </button>
                ))}
                <button type="button" className="kv-ib" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
                  ›
                </button>
              </div>
            </div>
          </>
        )}

        {/* Tab 2: Policy sets (matching PolicySets.dc.html 2-column grid + About + Common actions) */}
        {activeTab === 'sets' && (
          <div style={{ padding: 20 }}>
            <div className="kv-dgrid">
              <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden', background: '#fff' }}>
                <div className="kv-cardh">
                  <div>
                    <b>Policy sets</b>
                    <p>Group multiple policies into a reusable set and apply them to one or more repositories.</p>
                  </div>
                  <Link href="/policies/sets/new" className="kv-cta">
                    + Create policy set
                  </Link>
                </div>
                {sets.length === 0 ? (
                  <div style={{ padding: 48, textAlign: 'center' }}>
                    <h3 style={{ margin: '0 0 8px' }}>No policy sets yet</h3>
                    <p style={{ margin: '0 0 16px', color: '#6B7280', fontSize: 14 }}>Bundle policies into a reusable set for your repositories.</p>
                    <Link href="/policies/sets/new" className="kv-cta">
                      + Create policy set
                    </Link>
                  </div>
                ) : (
                  sets.map((ps) => {
                    const upd = fmtDate(ps.updated_at);
                    return (
                      <div
                        key={ps.id}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: 'minmax(200px,1fr) 80px 140px 90px 125px 140px',
                          gap: 14,
                          alignItems: 'center',
                          padding: '14px 20px',
                          borderBottom: '1px solid #F0F1F5',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>{ps.name}</div>
                          <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>{ps.description || 'Reusable policy group'}</div>
                        </div>
                        <div>
                          <span className="kv-chip">{ps.policies_count}</span>
                        </div>
                        <div style={{ fontSize: 13, color: '#374151' }}>{ps.scope}</div>
                        <div>
                          <span className={`kv-pill ${ps.status === 'ACTIVE' ? 'ok' : 'dr'}`}>{ps.status === 'ACTIVE' ? 'Active' : 'Draft'}</span>
                        </div>
                        <div style={{ fontSize: 13 }}>
                          <div>{upd.day}</div>
                          <div style={{ color: '#6B7280', fontSize: 12 }}>{upd.time}</div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                          <Link href={`/policies/sets/${ps.id}/edit`} className="kv-cta" style={{ height: 38, padding: '0 14px' }}>
                            Edit
                          </Link>
                          <button type="button" className="kv-ib" style={{ width: 38, height: 38 }} onClick={() => handleDeleteSet(ps)} aria-label="Delete set">
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right Sidebar from PolicySets.dc.html */}
              <div className="kv-stack">
                <section className="kv-card">
                  <div className="kv-cardh">
                    <div>
                      <b>About policy sets</b>
                      <p>A policy set is a collection of related policies that you can apply to multiple repositories at once.</p>
                    </div>
                  </div>
                </section>

                <section className="kv-card">
                  <div className="kv-cardh">
                    <b>Common actions</b>
                  </div>
                  <Link href="/policies/sets/new" className="kv-ca">
                    <span className="kv-ai"><Plus size={16} /></span>
                    <span>
                      <b>Create policy set</b>
                      <em>Group policies and define scope</em>
                    </span>
                  </Link>
                  <Link href={sets[0] ? `/policies/sets/${sets[0].id}/edit` : '/policies/sets/new'} className="kv-ca">
                    <span className="kv-ai"><GitBranch size={16} /></span>
                    <span>
                      <b>Apply to repositories</b>
                      <em>Assign a policy set to one or more repos</em>
                    </span>
                  </Link>
                  <button type="button" className="kv-ca" onClick={handleDuplicateFirstSet}>
                    <span className="kv-ai"><Copy size={16} /></span>
                    <span>
                      <b>Duplicate</b>
                      <em>Create a copy and customize</em>
                    </span>
                  </button>
                  <button type="button" className="kv-ca" onClick={handleExportSets}>
                    <span className="kv-ai"><Download size={16} /></span>
                    <span>
                      <b>Export</b>
                      <em>Export policy sets as JSON</em>
                    </span>
                  </button>
                </section>
              </div>
            </div>
          </div>
        )}

        {/* Tab 3: Templates (matching PolicyTemplates.dc.html) */}
        {activeTab === 'templates' && (
          <div style={{ padding: 20 }}>
            <div className="kv-dgrid">
              <div className="kv-card">
                <div className="kv-cardh" style={{ display: 'block' }}>
                  <b>Policy templates</b>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6B7280' }}>
                    Use pre-built templates to quickly create policies or policy sets based on security best practices.
                  </p>
                </div>

                <div className="kv-tool">
                  <div className="kv-gs">
                    <Search size={16} />
                    <input
                      type="search"
                      placeholder="Search templates…"
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value);
                        setTplPage(1);
                      }}
                    />
                  </div>
                  <KvSelect
                    value={tplCategoryFilter}
                    onChange={(val) => {
                      setTplCategoryFilter(val);
                      setTplPage(1);
                    }}
                    ariaLabel="Template category filter"
                    minWidth={170}
                    options={[
                      { value: 'all', label: 'Category: All' },
                      ...tplCategories.map((c) => ({ value: c, label: c })),
                    ]}
                  />
                  <KvSelect
                    value={tplFrameworkFilter}
                    onChange={(val) => {
                      setTplFrameworkFilter(val);
                      setTplPage(1);
                    }}
                    ariaLabel="Template framework filter"
                    minWidth={175}
                    options={[
                      { value: 'all', label: 'Framework: All' },
                      ...tplFrameworks.map((f) => ({ value: f, label: f })),
                    ]}
                  />
                </div>

                <div className="kv-tbl">
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '24px minmax(200px,1.4fr) 150px 140px 180px',
                      gap: 14,
                      alignItems: 'center',
                      padding: '10px 20px',
                      fontSize: 11,
                      fontWeight: 600,
                      color: '#6B7280',
                      textTransform: 'uppercase',
                      letterSpacing: '.07em',
                      background: '#F9FAFB',
                      borderTop: '1px solid #E5E7EB',
                      borderBottom: '1px solid #E5E7EB',
                      minWidth: 760,
                    }}
                  >
                    <span />
                    <div>Template</div>
                    <div>Category</div>
                    <div>Framework</div>
                    <div style={{ textAlign: 'right' }}>Action</div>
                  </div>

                  {paginatedTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '24px minmax(200px,1.4fr) 150px 140px 180px',
                        gap: 14,
                        alignItems: 'center',
                        padding: '12px 20px',
                        minHeight: 72,
                        borderBottom: '1px solid #F0F1F5',
                        minWidth: 760,
                        position: 'relative',
                      }}
                    >
                      <input type="checkbox" aria-label={`Select ${tpl.name}`} />
                      <div>
                        <Link href={`/policies/templates/${tpl.id}`} style={{ fontWeight: 600, color: '#111827', textDecoration: 'none' }}>
                          {tpl.name}
                        </Link>
                        <div style={{ color: '#6B7280', fontSize: 13, marginTop: 2 }}>{tpl.description}</div>
                      </div>
                      <div>
                        <span className="kv-chip">
                          {typeIcon(tpl.category)}
                          {tpl.category}
                        </span>
                      </div>
                      <div style={{ fontSize: 13, color: '#374151' }}>{tpl.framework}</div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, position: 'relative' }}>
                        <button
                          type="button"
                          className="kv-cta"
                          style={{ height: 38, padding: '0 12px' }}
                          onClick={() => handleUseTemplate(tpl.id, true)}
                        >
                          Activate
                        </button>
                        <button
                          type="button"
                          className="kv-out"
                          style={{ height: 38, padding: '0 12px' }}
                          onClick={() => handleUseTemplate(tpl.id, false)}
                        >
                          Customize
                        </button>
                        <Link
                          href={`/policies/templates/${tpl.id}`}
                          className="kv-ib"
                          style={{ width: 38, height: 38 }}
                          aria-label={`Preview ${tpl.name}`}
                        >
                          <MoreHorizontal size={16} />
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 20px', fontSize: 13, color: '#6B7280', flexWrap: 'wrap', gap: 10 }}>
                  <span>
                    Showing {filteredTemplates.length === 0 ? 0 : (tplPage - 1) * tplPageSize + 1}–{Math.min(tplPage * tplPageSize, filteredTemplates.length)} of{' '}
                    {filteredTemplates.length} templates
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="kv-out"
                      style={{ minWidth: 38, height: 38, padding: '0 10px' }}
                      disabled={tplPage <= 1}
                      onClick={() => setTplPage((p) => Math.max(1, p - 1))}
                    >
                      ‹
                    </button>
                    {Array.from({ length: tplTotalPages }, (_, i) => i + 1).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setTplPage(p)}
                        style={{
                          minWidth: 38,
                          height: 38,
                          borderRadius: 10,
                          border: '1px solid #E5E7EB',
                          background: p === tplPage ? '#111827' : '#fff',
                          color: p === tplPage ? '#fff' : '#111827',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {p}
                      </button>
                    ))}
                    <button
                      type="button"
                      className="kv-out"
                      style={{ minWidth: 38, height: 38, padding: '0 10px' }}
                      disabled={tplPage >= tplTotalPages}
                      onClick={() => setTplPage((p) => Math.min(tplTotalPages, p + 1))}
                    >
                      ›
                    </button>
                  </div>
                </div>
              </div>

              <div className="kv-stack">
                <section className="kv-card">
                  <div className="kv-cardh" style={{ display: 'block' }}>
                    <b>About templates</b>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: '#6B7280', lineHeight: 1.5 }}>
                      Pre-built, production-ready policy configurations that you can use as-is or customize for your organization.
                    </p>
                  </div>
                </section>

                <section className="kv-card">
                  <div className="kv-cardh">
                    <b>Template categories</b>
                  </div>
                  {tplCategories.map((cat) => {
                    const count = templates.filter((t) => t.category === cat).length;
                    const activeCat = tplCategoryFilter === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setTplCategoryFilter(activeCat ? 'all' : cat);
                          setTplPage(1);
                        }}
                        className="kv-ca"
                        style={{
                          width: '100%',
                          textAlign: 'left',
                          background: activeCat ? '#EEF0FF' : '#fff',
                          border: 0,
                          borderBottom: '1px solid #F0F1F5',
                          cursor: 'pointer',
                        }}
                      >
                        <span className="kv-ai">{typeIcon(cat)}</span>
                        <span style={{ flex: 1, fontWeight: activeCat ? 600 : 500 }}>{cat}</span>
                        <span className="kv-cnt">{count}</span>
                      </button>
                    );
                  })}
                </section>
              </div>
            </div>
          </div>
        )}

        {/* Tab 4: History (matching PolicyHistory.dc.html & PolicyHistoryEmpty.dc.html) */}
        {activeTab === 'history' && (
          <div style={{ padding: 20 }}>
            {history.length === 0 ? (
              <div style={{ padding: '48px 24px', textAlign: 'center' }}>
                <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>No activity yet</h2>
                <p style={{ margin: '0 auto', maxWidth: 480, color: '#6B7280', fontSize: 14 }}>
                  Policy creations, updates, activations, and deletions will appear here with full audit details.
                </p>
              </div>
            ) : (
              <div className="kv-dgrid">
                <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden', background: '#fff' }}>
                  {history.map((ev) => {
                    const dt = fmtDate(ev.timestamp);
                    const sel = selectedHistory?.id === ev.id;
                    const actLow = String(ev.action || '').toLowerCase();
                    const isDelete = actLow.includes('delete');
                    const isActivate = actLow.includes('activat') && !actLow.includes('deactivat');
                    const isDeactivate = actLow.includes('deactivat');
                    return (
                      <div
                        key={ev.id}
                        onClick={() => setSelectedHistory(ev)}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '125px minmax(150px,1fr) minmax(130px,1fr) 150px 130px 20px',
                          gap: 12,
                          alignItems: 'center',
                          padding: '14px 16px',
                          borderBottom: '1px solid #F0F1F5',
                          cursor: 'pointer',
                          background: sel ? '#F1F2FF' : '#fff',
                        }}
                      >
                        <div style={{ fontSize: 13 }}>
                          <div>{dt.day}</div>
                          <div style={{ color: '#6B7280', fontSize: 12 }}>{dt.time}</div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, fontSize: 14 }}>
                          <span className={`kv-ai ${isDelete ? 'del' : ''}`}>
                            {isDelete ? <Trash2 size={15} /> : isActivate ? <Play size={15} /> : isDeactivate ? <Pause size={15} /> : actLow.includes('create') ? <Plus size={15} /> : <Pencil size={15} />}
                          </span>
                          <span>{ev.action.replace('POLICY_', '').replace(/_/g, ' ')}</span>
                        </div>
                        <div>
                          <div style={{ fontWeight: 600, fontSize: 14 }}>{ev.resource_name}</div>
                          <span className={`kv-pb ${ev.resource_type === 'Template' ? 't' : ''}`} style={{ marginTop: 4 }}>
                            {ev.resource_type}
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#374151', minWidth: 0 }}>
                          <span className="kv-av2">{getInitials(ev.actor_email)}</span>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{ev.actor_email}</span>
                        </div>
                        <span style={{ fontSize: 12, color: '#6B7280' }}>{ev.summary}</span>
                        <ChevronRight size={16} color="#6B7280" />
                      </div>
                    );
                  })}
                </div>

                {selectedHistory && (
                  <div className="kv-stack">
                    <div className="kv-card">
                      <div className="kv-cardh">
                        <div>
                          <b>{selectedHistory.action.replace('_', ' ')}</b>
                          <p>{selectedHistory.resource_name}</p>
                        </div>
                        <span className="kv-pb">{selectedHistory.resource_type}</span>
                      </div>
                      <div className="kv-kv">
                        <span>Performed by</span>
                        <b>{selectedHistory.actor_email}</b>
                      </div>
                      <div className="kv-kv">
                        <span>Time</span>
                        <b>
                          {fmtDate(selectedHistory.timestamp).day}, {fmtDate(selectedHistory.timestamp).time}
                        </b>
                      </div>
                      <div className="kv-kv">
                        <span>Resource</span>
                        <b>{selectedHistory.resource_name}</b>
                      </div>
                      <div className="kv-kv">
                        <span>Summary</span>
                        <b>{selectedHistory.summary}</b>
                      </div>
                    </div>

                    <div className="kv-card">
                      <div className="kv-cardh">
                        <b>Change history</b>
                      </div>
                      <ul className="kv-tml">
                        <li>
                          <b>{selectedHistory.action.replace('POLICY_', '').replace(/_/g, ' ')}</b>
                          <span>{selectedHistory.summary}</span>
                          <span>
                            {fmtDate(selectedHistory.timestamp).day}, {fmtDate(selectedHistory.timestamp).time}
                          </span>
                        </li>
                        {selectedHistory.details?.scope && (
                          <li>
                            <b>Scope evaluation</b>
                            <span>Target scope: {String(selectedHistory.details.scope)}</span>
                          </li>
                        )}
                      </ul>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export default function PoliciesPage() {
  return (
    <Suspense fallback={<div className="kv-page">Loading policies…</div>}>
      <PoliciesHubContent />
    </Suspense>
  );
}
