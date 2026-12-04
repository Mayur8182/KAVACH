'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Info, Search, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  workspacePoliciesApi,
  type PolicySetItem,
  type WorkspacePolicy,
} from '@/lib/api/workspace';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

interface PolicySetEditorFormProps {
  mode: 'create' | 'edit';
  initialSet?: PolicySetItem | null;
}

export function PolicySetEditorForm({ mode, initialSet }: PolicySetEditorFormProps) {
  const router = useRouter();
  const [allPolicies, setAllPolicies] = useState<WorkspacePolicy[]>([]);
  const [name, setName] = useState(initialSet?.name || '');
  const [description, setDescription] = useState(initialSet?.description || '');
  const [selectedIds, setSelectedIds] = useState<string[]>(initialSet?.policy_ids || []);
  const [policySearch, setPolicySearch] = useState('');
  const [scope, setScope] = useState(initialSet?.scope || 'Repositories');
  const [targetRepos, setTargetRepos] = useState<string[]>(initialSet?.target_repos || []);
  const [repoInput, setRepoInput] = useState('');
  const [overrides, setOverrides] = useState<Record<string, string>>(initialSet?.enforcement_overrides || {});
  const [conflictResolution, setConflictResolution] = useState(initialSet?.conflict_resolution || 'stricter');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    workspacePoliciesApi
      .list()
      .then((res) => setAllPolicies(res.items || []))
      .catch(() => {});
  }, []);

  const togglePolicy = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedPolicies = allPolicies.filter((p) => selectedIds.includes(p.id));
  const filteredPolicies = allPolicies.filter(
    (p) => !policySearch.trim() || p.name.toLowerCase().includes(policySearch.toLowerCase())
  );

  const handleSave = async (status: 'DRAFT' | 'ACTIVE') => {
    if (!name.trim()) {
      toast.error('Policy set name is required.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        description: description.trim(),
        scope,
        status,
        target_repos: targetRepos,
        policy_ids: selectedIds,
        enforcement_overrides: overrides,
        conflict_resolution: conflictResolution,
      };
      if (mode === 'edit' && initialSet?.id) {
        await workspacePoliciesApi.updateSet(initialSet.id, payload);
        toast.success('Policy set updated');
      } else {
        await workspacePoliciesApi.createSet(payload);
        toast.success('Policy set created');
      }
      router.push('/policies?tab=sets');
    } catch (err: any) {
      toast.error(err.message || 'Failed to save policy set');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!initialSet?.id) return;
    if (!window.confirm(`Delete policy set "${initialSet.name}"?`)) return;
    try {
      await workspacePoliciesApi.removeSet(initialSet.id);
      toast.success('Policy set deleted');
      router.push('/policies?tab=sets');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete policy set');
    }
  };

  return (
    <div className="kv-page">
      <KvBackButton
        href="/policies?tab=sets"
        label="Back to policy sets"
        trail={[
          { label: 'Policies', href: '/policies' },
          { label: 'Policy sets', href: '/policies?tab=sets' },
          { label: mode === 'edit' ? initialSet?.name || 'Edit policy set' : 'Create policy set' },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>
            {mode === 'edit' ? 'Edit policy set' : 'Create policy set'}{' '}
            <span className={`kv-pill ${initialSet?.status === 'ACTIVE' ? 'ok' : 'dr'}`} style={{ fontSize: 12 }}>
              {initialSet?.status === 'ACTIVE' ? 'Active' : 'Draft'}
            </span>
          </h1>
          <p className="kv-sub">Group policies, choose where they apply, and review conflicts before activating.</p>
        </div>
        {mode === 'edit' && initialSet && (
          <div className="kv-btns">
            <button type="button" className="kv-out" onClick={() => handleSave(initialSet.status === 'ACTIVE' ? 'DRAFT' : 'ACTIVE')}>
              {initialSet.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
            </button>
            <button type="button" className="kv-out dng" onClick={handleDelete}>
              Delete
            </button>
          </div>
        )}
      </div>

      {/* 4-step bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 12, flexWrap: 'wrap' }}>
        {['1 Policies', '2 Assignment', '3 Enforcement', '4 Review & activate'].map((step, i) => (
          <React.Fragment key={step}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: i === 0 ? '#111827' : '#6B7280' }}>
              <span style={{ width: 24, height: 24, borderRadius: '50%', background: i === 0 ? '#4F46E5' : '#EEF0FF', color: i === 0 ? '#fff' : '#3F35C9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>
                {i + 1}
              </span>
              {step.slice(2)}
            </span>
            {i < 3 && <span style={{ flex: 1, height: 1, background: '#E5E7EB', minWidth: 20 }} />}
          </React.Fragment>
        ))}
      </div>

      <div className="kv-dgrid">
        <div className="kv-stack">
          {/* Name */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Name</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <span>
                  Policy set name <i style={{ color: '#B91C1C', fontStyle: 'normal' }}>*</i>
                </span>
                <input className="kv-in" placeholder="e.g. Default Security Set" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600 }}>
                <span>Description</span>
                <textarea className="kv-in" placeholder="What is this set for?" value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
            </div>
          </section>

          {/* 1 · Select policies */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>1 · Select policies</b>
            </div>
            <div style={{ padding: '14px 20px' }}>
              <label className="kv-gs" style={{ width: '100%' }}>
                <Search size={16} />
                <input type="search" placeholder="Search policies…" value={policySearch} onChange={(e) => setPolicySearch(e.target.value)} />
              </label>
            </div>
            {filteredPolicies.length === 0 ? (
              <div style={{ padding: '0 20px 20px', color: '#6B7280', fontSize: 13 }}>No policies found. Create a policy first.</div>
            ) : (
              filteredPolicies.map((p) => (
                <label
                  key={p.id}
                  className="kavach-stack-sm"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '24px 1fr 140px 90px',
                    gap: 12,
                    alignItems: 'center',
                    padding: '12px 20px',
                    borderTop: '1px solid #F0F1F5',
                    cursor: 'pointer',
                  }}
                >
                  <input type="checkbox" checked={selectedIds.includes(p.id)} onChange={() => togglePolicy(p.id)} style={{ width: 18, height: 18, accentColor: '#4F46E5' }} />
                  <span style={{ fontWeight: 600, fontSize: 14 }}>{p.name}</span>
                  <span>
                    <span className="kv-chip">{p.policy_type}</span>
                  </span>
                  <span>
                    <span className={`kv-pill ${p.status === 'ACTIVE' ? 'ok' : 'dr'}`}>{p.status === 'ACTIVE' ? 'Active' : 'Draft'}</span>
                  </span>
                </label>
              ))
            )}
            <div style={{ padding: '12px 20px', borderTop: '1px solid #F0F1F5', fontSize: 13, color: '#6B7280' }}>{selectedIds.length} selected</div>
          </section>

          {/* 2 · Assignment */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>2 · Assignment</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                {[
                  { id: 'Organization', desc: 'All repositories in the workspace.' },
                  { id: 'Teams', desc: 'Repositories owned by teams.' },
                  { id: 'Repositories', desc: 'Choose repositories or patterns.' },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      padding: 14,
                      border: `1px solid ${scope === opt.id ? '#4F46E5' : '#E5E7EB'}`,
                      background: scope === opt.id ? '#F5F5FF' : '#fff',
                      borderRadius: 12,
                      cursor: 'pointer',
                      fontSize: 13,
                      color: '#6B7280',
                    }}
                  >
                    <input type="radio" name="set-scope" checked={scope === opt.id} onChange={() => setScope(opt.id)} style={{ accentColor: '#4F46E5' }} />
                    <span>
                      <b style={{ display: 'block', color: '#111827', fontSize: 14 }}>{opt.id}</b>
                      {opt.desc}
                    </span>
                  </label>
                ))}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {targetRepos.map((r) => (
                  <span key={r} className="kv-chip">
                    {r}
                    <button type="button" onClick={() => setTargetRepos(targetRepos.filter((x) => x !== r))} style={{ border: 0, background: 'transparent', cursor: 'pointer', display: 'flex' }}>
                      <X size={14} />
                    </button>
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, maxWidth: 440 }}>
                <input className="kv-in" placeholder="Add a repository or pattern" value={repoInput} onChange={(e) => setRepoInput(e.target.value)} />
                <button
                  type="button"
                  className="kv-out"
                  onClick={() => {
                    if (repoInput.trim() && !targetRepos.includes(repoInput.trim())) {
                      setTargetRepos([...targetRepos, repoInput.trim()]);
                      setRepoInput('');
                    }
                  }}
                >
                  Add
                </button>
              </div>
              <div style={{ display: 'flex', gap: 10, padding: '12px 14px', borderRadius: 10, background: '#F5F6FA', border: '1px solid #E5E7EB', fontSize: 13, color: '#374151' }}>
                <Info size={16} color="#4F46E5" />
                <span>Teams load from your identity provider. Connect one under Integrations to assign by team.</span>
              </div>
            </div>
          </section>

          {/* 3 · Enforcement per policy */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>3 · Enforcement per policy</b>
            </div>
            {selectedPolicies.length === 0 ? (
              <div style={{ padding: 20, color: '#6B7280', fontSize: 13 }}>Select policies above to configure enforcement overrides.</div>
            ) : (
              selectedPolicies.map((p) => (
                <div key={p.id} className="kavach-stack-lg" style={{ display: 'grid', gridTemplateColumns: '1fr 180px 200px', gap: 12, alignItems: 'center', padding: '12px 20px', borderBottom: '1px solid #F0F1F5' }}>
                  <b>{p.name}</b>
                  <span style={{ fontSize: 13, color: '#6B7280' }}>
                    Policy default: <strong style={{ color: '#111827' }}>{p.enforcement || 'monitor'}</strong>
                  </span>
                  <KvSelect
                    value={overrides[p.id] || 'default'}
                    onChange={(val) => setOverrides({ ...overrides, [p.id]: val })}
                    ariaLabel={`Enforcement override for ${p.name}`}
                    style={{ width: '100%' }}
                    height={38}
                    options={[
                      { value: 'default', label: 'Use policy default' },
                      { value: 'monitor', label: 'Monitor' },
                      { value: 'warn', label: 'Warn' },
                      { value: 'block', label: 'Block' },
                    ]}
                  />
                </div>
              ))
            )}
          </section>

          {/* 4 · Conflicts */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>4 · Conflicts</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: '#6B7280' }}>Checked across selected policies and policies already active on the same scope.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  { id: 'stricter', title: 'Use the stricter mode', desc: 'Apply Block wherever both policies match.' },
                  { id: 'keep_own', title: "Keep each policy's own mode", desc: 'The set records the overlap as acknowledged.' },
                  { id: 'remove', title: 'Remove overlapping policy from this set', desc: 'Only the primary policy applies.' },
                ].map((opt) => (
                  <label
                    key={opt.id}
                    style={{
                      display: 'flex',
                      gap: 10,
                      padding: 12,
                      border: `1px solid ${conflictResolution === opt.id ? '#4F46E5' : '#E5E7EB'}`,
                      background: conflictResolution === opt.id ? '#F5F5FF' : '#fff',
                      borderRadius: 10,
                      cursor: 'pointer',
                      fontSize: 13,
                      color: '#6B7280',
                    }}
                  >
                    <input type="radio" name="conflict-res" checked={conflictResolution === opt.id} onChange={() => setConflictResolution(opt.id)} style={{ accentColor: '#4F46E5' }} />
                    <span>
                      <b style={{ display: 'block', color: '#111827' }}>{opt.title}</b>
                      {opt.desc}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* Right Review Card */}
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Review</b>
            </div>
            <div className="kv-kv">
              <span>Policies</span>
              <b>{selectedIds.length} selected</b>
            </div>
            <div className="kv-kv">
              <span>Assigned to</span>
              <b>{scope}</b>
            </div>
            <div className="kv-kv">
              <span>Resolution</span>
              <b>{conflictResolution === 'stricter' ? 'Stricter mode' : conflictResolution === 'keep_own' ? 'Keep own' : 'Remove overlap'}</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button type="button" className="kv-cta" style={{ width: '100%', justifyContent: 'center' }} disabled={saving || !name.trim()} onClick={() => handleSave('ACTIVE')}>
                {saving ? 'Saving…' : 'Activate policy set'}
              </button>
              <button type="button" className="kv-out" style={{ width: '100%' }} disabled={saving || !name.trim()} onClick={() => handleSave('DRAFT')}>
                Save draft
              </button>
              <p style={{ margin: 0, fontSize: 12, color: '#6B7280' }}>Activation needs the Policy admin role and a name.</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

