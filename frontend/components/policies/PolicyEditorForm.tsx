'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Info, Plus, Trash2, X } from 'lucide-react';
import { toast } from '@/lib/toast';
import {
  workspacePoliciesApi,
  type PolicyTemplateItem,
  type WorkspacePolicy,
  type WorkspacePolicyRule,
} from '@/lib/api/workspace';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import { KvSelect } from '@/components/redesign/KvSelect';
import '@/components/redesign/redesign.css';

interface PolicyEditorFormProps {
  mode: 'create' | 'edit';
  initialPolicy?: WorkspacePolicy | null;
}

const POLICY_TYPES = ['Code Security', 'Secrets', 'Dependencies', 'Container', 'IaC', 'Compliance'];
const FIELDS = ['Severity', 'File path', 'Category', 'Scanner', 'License', 'Config', 'Control'];
const CONDITIONS = ['is at least', 'equals', 'does not match', 'matches', 'contains'];
const SEVERITIES = ['Critical', 'High', 'Medium', 'Low'];

export function PolicyEditorForm({ mode, initialPolicy }: PolicyEditorFormProps) {
  const router = useRouter();
  const [templates, setTemplates] = useState<PolicyTemplateItem[]>([]);
  const [name, setName] = useState(initialPolicy?.name || '');
  const [policyType, setPolicyType] = useState(initialPolicy?.policy_type || 'Code Security');
  const [selectedTemplate, setSelectedTemplate] = useState('none');
  const [description, setDescription] = useState(initialPolicy?.description || '');
  const [matchLogic, setMatchLogic] = useState<'all' | 'any'>((initialPolicy?.match_logic as 'all' | 'any') || 'all');
  const [rules, setRules] = useState<WorkspacePolicyRule[]>(
    initialPolicy?.rules?.length
      ? initialPolicy.rules
      : [
          { field: 'Severity', condition: 'is at least', value: 'High' },
          { field: 'File path', condition: 'does not match', value: 'tests/**' },
        ]
  );
  const [enforcement, setEnforcement] = useState<'monitor' | 'warn' | 'block'>(
    (initialPolicy?.enforcement as 'monitor' | 'warn' | 'block') || 'monitor'
  );
  const [minSeverity, setMinSeverity] = useState(initialPolicy?.min_severity || 'High');
  const [appliesTo, setAppliesTo] = useState(initialPolicy?.applies_to || 'Pull requests and scheduled scans');
  const [scope, setScope] = useState(initialPolicy?.scope || 'All repositories');
  const [repositories, setRepositories] = useState<string[]>(initialPolicy?.repositories || []);
  const [repoInput, setRepoInput] = useState('');
  const [branches, setBranches] = useState(initialPolicy?.branches || 'Default branch only');
  const [pathsScope, setPathsScope] = useState(initialPolicy?.paths_scope || 'All paths');
  const [excludedPaths, setExcludedPaths] = useState<string[]>(initialPolicy?.excluded_paths || ['tests/**', '**/*.md']);
  const [excludedInput, setExcludedInput] = useState('');
  const [exceptions, setExceptions] = useState<Array<{ target: string; scope: string; reason: string; expires_at: string }>>([]);
  const [newExcTarget, setNewExcTarget] = useState('');
  const [newExcReason, setNewExcReason] = useState('');
  const [newExcExpires, setNewExcExpires] = useState('');
  const [showExcForm, setShowExcForm] = useState(false);

  const [isActive, setIsActive] = useState(initialPolicy?.status === 'ACTIVE');
  const [saving, setSaving] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [conflicts, setConflicts] = useState<Array<{ policy_id: string; policy_name: string; message: string }>>([]);
  const [conflictChecked, setConflictChecked] = useState(false);
  const [dryRunRepo, setDryRunRepo] = useState('All repositories');
  const [dryRunBranch, setDryRunBranch] = useState('main');
  const [repoOptions, setRepoOptions] = useState<string[]>(['All repositories']);
  const [dryRunResult, setDryRunResult] = useState<any>(initialPolicy?.last_dry_run || null);
  const [runningDryRun, setRunningDryRun] = useState(false);

  useEffect(() => {
    workspacePoliciesApi.listTemplates().then(setTemplates).catch(() => {});
    workspacePoliciesApi
      .listRepositoryOptions()
      .then((repos) => {
        const clean = Array.from(new Set(['All repositories', ...(repos || []).filter(Boolean)]));
        setRepoOptions(clean);
      })
      .catch(() => {});
  }, []);

  const handleApplyTemplate = (tplId: string) => {
    setSelectedTemplate(tplId);
    const tpl = templates.find((t) => t.id === tplId);
    if (!tpl) return;
    if (!name.trim()) setName(tpl.name);
    setPolicyType(tpl.category);
    setDescription(tpl.description);
    setEnforcement((tpl.enforcement as 'monitor' | 'warn' | 'block') || 'monitor');
    setScope(tpl.default_scope || 'All repositories');
    if (tpl.rules?.length) setRules(tpl.rules);
    toast.success(`Loaded rules from ${tpl.name}`);
  };

  const handleCheckConflicts = async () => {
    try {
      const res = await workspacePoliciesApi.checkConflicts({
        policy_id: initialPolicy?.id,
        scope,
        repositories,
        enforcement,
      });
      setConflicts(res.conflicts || []);
      setConflictChecked(true);
    } catch (err: any) {
      toast.error(err.message || 'Conflict check failed');
    }
  };

  const handleSave = async (targetStatus: 'DRAFT' | 'ACTIVE') => {
    setNameTouched(true);
    if (!name.trim()) {
      toast.error('Policy name is required.');
      return;
    }
    setSaving(true);
    try {
      await handleCheckConflicts();
      const payload = {
        name: name.trim(),
        description: description.trim() || `Define rules for ${policyType}.`,
        policy_type: policyType,
        scope,
        status: targetStatus,
        enforcement,
        min_severity: minSeverity,
        applies_to: appliesTo,
        match_logic: matchLogic,
        repositories,
        branches,
        paths_scope: pathsScope,
        excluded_paths: excludedPaths,
        rules,
        exceptions,
      };
      if (mode === 'edit' && initialPolicy?.id) {
        await workspacePoliciesApi.update(initialPolicy.id, payload);
        toast.success(`Policy updated (${targetStatus === 'ACTIVE' ? 'Active' : 'Draft'})`);
        router.push(`/policies/${initialPolicy.id}`);
      } else {
        const created = await workspacePoliciesApi.create(payload);
        toast.success(`Policy created (${targetStatus === 'ACTIVE' ? 'Active' : 'Draft'})`);
        router.push(`/policies/${created.id}`);
      }
    } catch (err: any) {
      toast.error(err.message || 'Failed to save policy');
    } finally {
      setSaving(false);
    }
  };

  const handleRunDryRun = async () => {
    setRunningDryRun(true);
    try {
      const res = initialPolicy?.id
        ? await workspacePoliciesApi.dryRun(initialPolicy.id, {
            repository: dryRunRepo,
            branch: dryRunBranch,
          })
        : await workspacePoliciesApi.dryRunPreview({
            name: name.trim() || 'Draft policy preview',
            policy_type: policyType,
            min_severity: minSeverity,
            scope,
            repositories,
            branches,
            rules,
            repository: dryRunRepo,
            branch: dryRunBranch,
          });
      setDryRunResult(res);
      toast.success(`Dry run completed against PostgreSQL: ${res.matched_count} matching finding(s) evaluated.`);
    } catch (err: any) {
      toast.error(err.message || 'Dry run failed');
    } finally {
      setRunningDryRun(false);
    }
  };

  const nameInvalid = nameTouched && !name.trim();

  return (
    <div className="kv-page">
      <KvBackButton
        href={mode === 'edit' && initialPolicy ? `/policies/${initialPolicy.id}` : '/policies'}
        label={mode === 'edit' ? 'Back to policy' : 'Back to policies'}
        trail={[
          { label: 'Policies', href: '/policies' },
          { label: mode === 'edit' ? initialPolicy?.name || 'Edit policy' : 'Create policy' },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>
            {mode === 'edit' ? 'Edit policy' : 'Create policy'}{' '}
            <span className={`kv-pill ${isActive ? 'ok' : 'dr'}`} style={{ fontSize: 12 }}>
              {isActive ? 'Active' : 'Draft'}
            </span>
          </h1>
          <p className="kv-sub">Define the rules, enforcement and scope. Test with a dry run before you activate.</p>
        </div>
        <div className="kv-btns">
          <Link href={mode === 'edit' && initialPolicy ? `/policies/${initialPolicy.id}` : '/policies'} className="kv-out">
            Cancel
          </Link>
          <button type="button" className="kv-out" disabled={saving} onClick={() => handleSave('DRAFT')}>
            Save draft
          </button>
          <button
            type="button"
            className="kv-cta"
            disabled={saving || !name.trim()}
            onClick={() => handleSave('ACTIVE')}
            title={!name.trim() ? 'Enter a policy name to activate' : 'Activate policy'}
          >
            {saving ? 'Saving…' : 'Activate policy'}
          </button>
        </div>
      </div>

      <div className="kv-dgrid">
        <div className="kv-stack">
          {/* Basics */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Basics</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                <span>
                  Policy name <i style={{ color: '#B91C1C', fontStyle: 'normal' }}>*</i>
                </span>
                <input
                  className="kv-in"
                  style={nameInvalid ? { borderColor: '#B91C1C', background: '#FEF2F2' } : undefined}
                  placeholder="e.g. SAST Security Policy"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onBlur={() => setNameTouched(true)}
                />
                {nameInvalid && (
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#B91C1C', fontSize: 13, fontWeight: 500 }}>
                    <AlertTriangle size={14} /> Policy name is required.
                  </span>
                )}
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                  <span>
                    Type <i style={{ color: '#B91C1C', fontStyle: 'normal' }}>*</i>
                  </span>
                  <KvSelect
                    value={policyType}
                    onChange={setPolicyType}
                    ariaLabel="Policy type"
                    style={{ width: '100%' }}
                    options={POLICY_TYPES.map((t) => ({ value: t, label: t }))}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                  <span>Start from template</span>
                  <KvSelect
                    value={selectedTemplate}
                    onChange={handleApplyTemplate}
                    ariaLabel="Start from template"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'none', label: 'None · browse templates' },
                      ...templates.map((t) => ({ value: t.id, label: `${t.name} (${t.framework})` })),
                    ]}
                  />
                </div>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                <span>Description</span>
                <textarea
                  className="kv-in"
                  placeholder="What does this policy enforce, and why?"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
            </div>
          </section>

          {/* Rules */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Rules</b>
            </div>
            <div style={{ padding: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                <span style={{ fontSize: 13, color: '#6B7280' }}>A finding matches this policy when</span>
                <div style={{ display: 'inline-flex', border: '1px solid #D1D5DB', borderRadius: 10, overflow: 'hidden' }}>
                  <button
                    type="button"
                    onClick={() => setMatchLogic('all')}
                    style={{
                      height: 36,
                      padding: '0 14px',
                      border: 0,
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: 13,
                      background: matchLogic === 'all' ? '#111827' : '#fff',
                      color: matchLogic === 'all' ? '#fff' : '#374151',
                    }}
                  >
                    All rules match
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatchLogic('any')}
                    style={{
                      height: 36,
                      padding: '0 14px',
                      border: 0,
                      cursor: 'pointer',
                      fontWeight: 600,
                      fontSize: 13,
                      background: matchLogic === 'any' ? '#111827' : '#fff',
                      color: matchLogic === 'any' ? '#fff' : '#374151',
                    }}
                  >
                    Any rule matches
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {rules.map((r, idx) => (
                  <div
                    key={idx}
                    className="kavach-stack-md"
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 1fr) 44px',
                      gap: 10,
                      alignItems: 'end',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#374151' }}>
                      <span>Field</span>
                      <KvSelect
                        value={r.field}
                        onChange={(val) => {
                          const next = [...rules];
                          next[idx] = { ...r, field: val };
                          setRules(next);
                        }}
                        ariaLabel="Rule field"
                        height={38}
                        style={{ width: '100%' }}
                        options={FIELDS.map((f) => ({ value: f, label: f }))}
                      />
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#374151' }}>
                      <span>Condition</span>
                      <KvSelect
                        value={r.condition}
                        onChange={(val) => {
                          const next = [...rules];
                          next[idx] = { ...r, condition: val };
                          setRules(next);
                        }}
                        ariaLabel="Rule condition"
                        height={38}
                        style={{ width: '100%' }}
                        options={CONDITIONS.map((c) => ({ value: c, label: c }))}
                      />
                    </div>
                    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600, color: '#374151' }}>
                      Value
                      <input
                        className="kv-in"
                        value={r.value}
                        onChange={(e) => {
                          const next = [...rules];
                          next[idx] = { ...r, value: e.target.value };
                          setRules(next);
                        }}
                      />
                    </label>
                    <button
                      type="button"
                      className="kv-ib"
                      aria-label="Remove rule"
                      onClick={() => setRules(rules.filter((_, i) => i !== idx))}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 12 }}>
                <button
                  type="button"
                  className="kv-out"
                  onClick={() => setRules([...rules, { field: 'Severity', condition: 'is at least', value: 'High' }])}
                >
                  <Plus size={15} /> Add rule
                </button>
              </div>
            </div>
          </section>

          {/* Enforcement */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Enforcement</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                {[
                  { id: 'monitor', title: 'Monitor', desc: 'Record findings only. No alerts, no blocking.' },
                  { id: 'warn', title: 'Warn', desc: 'Notify and comment on pull requests. Merges allowed.' },
                  { id: 'block', title: 'Block', desc: 'Fail checks and block merges that match.' },
                ].map((opt) => {
                  const selected = enforcement === opt.id;
                  return (
                    <label
                      key={opt.id}
                      style={{
                        display: 'flex',
                        gap: 10,
                        alignItems: 'flex-start',
                        padding: 14,
                        border: `1px solid ${selected ? '#4F46E5' : '#E5E7EB'}`,
                        background: selected ? '#F5F5FF' : '#fff',
                        boxShadow: selected ? '0 0 0 3px #E0E4FF' : 'none',
                        borderRadius: 12,
                        cursor: 'pointer',
                        fontSize: 13,
                        color: '#6B7280',
                      }}
                    >
                      <input
                        type="radio"
                        name="enforcement"
                        checked={selected}
                        onChange={() => setEnforcement(opt.id as 'monitor' | 'warn' | 'block')}
                        style={{ marginTop: 2, accentColor: '#4F46E5' }}
                      />
                      <span>
                        <b style={{ display: 'block', color: '#111827', fontSize: 14, marginBottom: 2 }}>{opt.title}</b>
                        {opt.desc}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                  <span>Minimum severity to act on</span>
                  <KvSelect
                    value={minSeverity}
                    onChange={setMinSeverity}
                    ariaLabel="Minimum severity to act on"
                    style={{ width: '100%' }}
                    options={SEVERITIES.map((s) => ({ value: s, label: s }))}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                  <span>Applies to</span>
                  <KvSelect
                    value={appliesTo}
                    onChange={setAppliesTo}
                    ariaLabel="Applies to"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'Pull requests and scheduled scans', label: 'Pull requests and scheduled scans' },
                      { value: 'Pull requests only', label: 'Pull requests only' },
                      { value: 'Scheduled scans only', label: 'Scheduled scans only' },
                    ]}
                  />
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: '#F5F6FA',
                  border: '1px solid #E5E7EB',
                  fontSize: 13,
                  color: '#374151',
                }}
              >
                <Info size={16} color="#4F46E5" />
                <span>New policies start in Monitor. Moving to Block requires the Policy admin role and is recorded in Policy history.</span>
              </div>
            </div>
          </section>

          {/* Scope */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Scope</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                {[
                  { id: 'Organization', desc: 'Every repository in the workspace.' },
                  { id: 'All repositories', desc: 'Current and future repositories.' },
                  { id: 'Selected repositories', desc: 'Choose repositories or patterns.' },
                ].map((opt) => {
                  const selected = scope === opt.id;
                  return (
                    <label
                      key={opt.id}
                      style={{
                        display: 'flex',
                        gap: 10,
                        alignItems: 'flex-start',
                        padding: 14,
                        border: `1px solid ${selected ? '#4F46E5' : '#E5E7EB'}`,
                        background: selected ? '#F5F5FF' : '#fff',
                        borderRadius: 12,
                        cursor: 'pointer',
                        fontSize: 13,
                        color: '#6B7280',
                      }}
                    >
                      <input
                        type="radio"
                        name="scope"
                        checked={selected}
                        onChange={() => setScope(opt.id)}
                        style={{ marginTop: 2, accentColor: '#4F46E5' }}
                      />
                      <span>
                        <b style={{ display: 'block', color: '#111827', fontSize: 14, marginBottom: 2 }}>{opt.id}</b>
                        {opt.desc}
                      </span>
                    </label>
                  );
                })}
              </div>

              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 8 }}>Repositories and patterns</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                  {repositories.map((repo) => (
                    <span key={repo} className="kv-chip">
                      {repo}
                      <button
                        type="button"
                        onClick={() => setRepositories(repositories.filter((r) => r !== repo))}
                        style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 0, display: 'flex' }}
                        aria-label={`Remove ${repo}`}
                      >
                        <X size={14} />
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, maxWidth: 460 }}>
                  <input
                    className="kv-in"
                    placeholder="Add a repository or pattern, e.g. org/repo"
                    value={repoInput}
                    onChange={(e) => setRepoInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && repoInput.trim()) {
                        e.preventDefault();
                        if (!repositories.includes(repoInput.trim())) {
                          setRepositories([...repositories, repoInput.trim()]);
                        }
                        setRepoInput('');
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="kv-out"
                    onClick={() => {
                      if (repoInput.trim() && !repositories.includes(repoInput.trim())) {
                        setRepositories([...repositories, repoInput.trim()]);
                        setRepoInput('');
                      }
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                  <span>Branches</span>
                  <KvSelect
                    value={branches}
                    onChange={setBranches}
                    ariaLabel="Branches"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'Default branch only', label: 'Default branch only' },
                      { value: 'All branches', label: 'All branches' },
                      { value: 'Protected branches', label: 'Protected branches' },
                    ]}
                  />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, color: '#374151' }}>
                  <span>Applies to</span>
                  <KvSelect
                    value={pathsScope}
                    onChange={setPathsScope}
                    ariaLabel="Paths scope"
                    style={{ width: '100%' }}
                    options={[
                      { value: 'All paths', label: 'All paths' },
                      { value: 'Production services only', label: 'Production services only' },
                    ]}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Exceptions and exclusions */}
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Exceptions and exclusions</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 8 }}>Excluded paths</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                  {excludedPaths.map((p) => (
                    <span key={p} className="kv-chip">
                      {p}
                      <button
                        type="button"
                        onClick={() => setExcludedPaths(excludedPaths.filter((x) => x !== p))}
                        style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: 0, display: 'flex' }}
                      >
                        <X size={14} />
                      </button>
                    </span>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8, maxWidth: 420 }}>
                  <input
                    className="kv-in"
                    placeholder="Add excluded glob, e.g. docs/**"
                    value={excludedInput}
                    onChange={(e) => setExcludedInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="kv-out"
                    onClick={() => {
                      if (excludedInput.trim() && !excludedPaths.includes(excludedInput.trim())) {
                        setExcludedPaths([...excludedPaths, excludedInput.trim()]);
                        setExcludedInput('');
                      }
                    }}
                  >
                    Add
                  </button>
                </div>
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <b style={{ fontSize: 13, color: '#374151' }}>Exceptions</b>
                  <button type="button" className="kv-out" style={{ height: 36 }} onClick={() => setShowExcForm(!showExcForm)}>
                    + Add exception
                  </button>
                </div>

                {showExcForm && (
                  <div className="kavach-stack-md" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 140px auto', gap: 8, marginBottom: 12 }}>
                    <input className="kv-in" placeholder="Rule or finding ID" value={newExcTarget} onChange={(e) => setNewExcTarget(e.target.value)} />
                    <input className="kv-in" placeholder="Reason (required)" value={newExcReason} onChange={(e) => setNewExcReason(e.target.value)} />
                    <input className="kv-in" type="date" value={newExcExpires} onChange={(e) => setNewExcExpires(e.target.value)} />
                    <button
                      type="button"
                      className="kv-cta"
                      onClick={() => {
                        if (!newExcTarget.trim() || !newExcReason.trim()) {
                          toast.error('Rule/finding and reason are required');
                          return;
                        }
                        setExceptions([...exceptions, { target: newExcTarget.trim(), scope, reason: newExcReason.trim(), expires_at: newExcExpires }]);
                        setNewExcTarget('');
                        setNewExcReason('');
                        setNewExcExpires('');
                        setShowExcForm(false);
                      }}
                    >
                      Add
                    </button>
                  </div>
                )}

                {exceptions.length === 0 ? (
                  <div
                    style={{
                      border: '1px dashed #D1D5DB',
                      borderRadius: 12,
                      padding: 16,
                      textAlign: 'center',
                      color: '#6B7280',
                      fontSize: 13,
                    }}
                  >
                    No exceptions yet. Each exception needs a reason and an expiry date, and is recorded in Policy history.
                  </div>
                ) : (
                  <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, overflow: 'hidden' }}>
                    {exceptions.map((ex, i) => (
                      <div key={i} className="kv-kv">
                        <span>
                          <b>{ex.target}</b> · {ex.reason}
                        </span>
                        <span style={{ fontSize: 12 }}>{ex.expires_at || 'No expiry'}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Right Column */}
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Activation</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}>
                <span>
                  <b style={{ display: 'block', fontSize: 14 }}>Activate policy</b>
                  <span style={{ fontSize: 12, color: '#6B7280' }}>{isActive ? 'Policy is active.' : 'Off while this is a draft.'}</span>
                </span>
                <input
                  type="checkbox"
                  checked={isActive}
                  disabled={!name.trim()}
                  onChange={(e) => setIsActive(e.target.checked)}
                  style={{ width: 20, height: 20, accentColor: '#4F46E5' }}
                />
              </label>
              <div style={{ padding: 12, borderRadius: 10, background: '#F5F6FA', border: '1px solid #E5E7EB', fontSize: 12, color: '#374151' }}>
                Activating and editing enforcement need the Policy admin role. Every change is saved to Policy history.
              </div>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Conflict check</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: '#6B7280' }}>
                Runs when you save. It compares this policy with active policies that share scope and rules.
              </p>
              <button type="button" className="kv-out" style={{ width: '100%' }} onClick={handleCheckConflicts}>
                Run conflict check
              </button>
              {!conflictChecked ? (
                <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 14, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No check run yet.
                </div>
              ) : conflicts.length === 0 ? (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: 12, borderRadius: 10, background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534', fontSize: 13 }}>
                  <CheckCircle2 size={16} /> No conflicts detected with active policies.
                </div>
              ) : (
                conflicts.map((c) => (
                  <div key={c.policy_id} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', padding: 12, borderRadius: 10, background: '#FEF3C7', border: '1px solid #FDE68A', color: '#92400E', fontSize: 13 }}>
                    <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                    <span>{c.message}</span>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Dry run</b>
            </div>
            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13, color: '#6B7280' }}>See which findings this policy would flag. Nothing is enforced.</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                <span>Repository</span>
                <KvSelect
                  value={dryRunRepo}
                  onChange={setDryRunRepo}
                  ariaLabel="Dry run repository"
                  height={38}
                  style={{ width: '100%' }}
                  options={repoOptions.map((r) => ({ value: r, label: r }))}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, fontWeight: 600 }}>
                <span>Branch</span>
                <KvSelect
                  value={dryRunBranch}
                  onChange={setDryRunBranch}
                  ariaLabel="Dry run branch"
                  height={38}
                  style={{ width: '100%' }}
                  options={[
                    { value: 'main', label: 'main' },
                    { value: 'develop', label: 'develop' },
                  ]}
                />
              </div>
              <button type="button" className="kv-out" style={{ width: '100%' }} disabled={runningDryRun} onClick={handleRunDryRun}>
                {runningDryRun ? 'Running…' : 'Run dry run'}
              </button>
              {!dryRunResult ? (
                <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 14, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No dry run yet. Results appear here once it finishes.
                </div>
              ) : (
                <div style={{ border: '1px solid #E5E7EB', borderRadius: 12, padding: 14, fontSize: 13 }}>
                  <b>{dryRunResult.matched_count} matching findings</b>
                  <p style={{ margin: '4px 0 0', color: '#6B7280', fontSize: 12 }}>
                    Evaluated {dryRunResult.total_evaluated} findings on {dryRunResult.branch}.
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

