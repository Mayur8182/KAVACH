'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { toast } from '@/lib/toast';
import { workspacePoliciesApi, type WorkspacePolicy } from '@/lib/api/workspace';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

export default function PolicyDetailsPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  const [policy, setPolicy] = useState<WorkspacePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [runningDryRun, setRunningDryRun] = useState(false);

  const loadPolicy = useCallback(async () => {
    setLoading(true);
    try {
      const res = await workspacePoliciesApi.get(id);
      setPolicy(res);
    } catch (err: any) {
      toast.error(err.message || 'Failed to load policy');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) loadPolicy();
  }, [id, loadPolicy]);

  const handleToggleStatus = async () => {
    if (!policy) return;
    const next = policy.status === 'ACTIVE' ? 'DRAFT' : 'ACTIVE';
    try {
      await workspacePoliciesApi.update(policy.id, { status: next, change_reason: `Toggled status to ${next}` });
      toast.success(`Policy is now ${next === 'ACTIVE' ? 'Active' : 'Draft'}`);
      loadPolicy();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update status');
    }
  };

  const handleDryRun = async () => {
    if (!policy) return;
    setRunningDryRun(true);
    try {
      const res = await workspacePoliciesApi.dryRun(policy.id, { branch: 'main' });
      toast.success(`Dry run completed: ${res.matched_count} matching findings`);
      loadPolicy();
    } catch (err: any) {
      toast.error(err.message || 'Dry run failed');
    } finally {
      setRunningDryRun(false);
    }
  };

  const handleDelete = async () => {
    if (!policy) return;
    if (!window.confirm(`Delete "${policy.name}"? This will be recorded in Policy history.`)) return;
    try {
      await workspacePoliciesApi.remove(policy.id);
      toast.success('Policy deleted');
      router.push('/policies');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete policy');
    }
  };

  if (loading) return <div className="kv-page">Loading policy…</div>;
  if (!policy) return <div className="kv-page">Policy not found.</div>;

  const isActive = policy.status === 'ACTIVE';

  return (
    <div className="kv-page">
      <KvBackButton
        href="/policies"
        label="Back to policies"
        trail={[{ label: 'Policies', href: '/policies' }, { label: policy.name }]}
      />

      <div className="kv-hd">
        <div>
          <h1>
            {policy.name}{' '}
            <span className={`kv-pill ${isActive ? 'ok' : 'dr'}`} style={{ fontSize: 12 }}>
              {isActive ? 'Active' : 'Draft'}
            </span>
          </h1>
          <p className="kv-sub">{policy.description}</p>
        </div>
        <div className="kv-btns">
          <button type="button" className="kv-out" disabled={runningDryRun} onClick={handleDryRun}>
            {runningDryRun ? 'Running…' : 'Run dry run'}
          </button>
          <button type="button" className="kv-out" onClick={handleToggleStatus}>
            {isActive ? 'Deactivate' : 'Activate'}
          </button>
          <Link href={`/policies/${policy.id}/edit`} className="kv-cta">
            Edit policy
          </Link>
        </div>
      </div>

      <div className="kv-dgrid">
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Overview</b>
            </div>
            <div className="kv-kv">
              <span>Product</span>
              <b>{policy.policy_type}</b>
            </div>
            <div className="kv-kv">
              <span>Status</span>
              <b>
                <span className={`kv-pill ${isActive ? 'ok' : 'dr'}`}>{isActive ? 'Active' : 'Draft'}</span>
              </b>
            </div>
            <div className="kv-kv">
              <span>Enforcement</span>
              <b style={{ textTransform: 'capitalize' }}>{policy.enforcement || 'monitor'}</b>
            </div>
            <div className="kv-kv">
              <span>Last updated</span>
              <b>{policy.updated_at ? new Date(policy.updated_at).toLocaleString() : '—'}</b>
            </div>
            <div className="kv-kv">
              <span>Updated by</span>
              <b>{policy.created_by}</b>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Rules</b>
            </div>
            {(!policy.rules || policy.rules.length === 0) ? (
              <div style={{ padding: 20, color: '#6B7280', fontSize: 13 }}>No rules configured.</div>
            ) : (
              <div className="kavach-table-responsive">
                <table className="kv-rt2">
                <thead>
                  <tr>
                    <th>Rule / Field</th>
                    <th>Severity / Condition</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {policy.rules.map((r, i) => (
                    <tr key={i}>
                      <td>
                        <b>{r.rule || r.field}</b>
                      </td>
                      <td>
                        <span className="kv-chip">{r.severity || r.condition}</span>
                      </td>
                      <td style={{ color: '#6B7280' }}>{r.description || r.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            )}
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Scope</b>
            </div>
            <div className="kv-kv">
              <span>Repositories</span>
              <b>{policy.repositories?.length ? policy.repositories.join(', ') : policy.scope}</b>
            </div>
            <div className="kv-kv">
              <span>Branches</span>
              <b>{policy.branches || 'Default branch only'}</b>
            </div>
            <div className="kv-kv">
              <span>Excluded paths</span>
              <b>{policy.excluded_paths?.length ? policy.excluded_paths.join(', ') : 'None'}</b>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Exceptions and exclusions</b>
            </div>
            <div style={{ padding: 20 }}>
              {policy.excluded_paths?.length ? (
                <div className="kv-tags">
                  {policy.excluded_paths.map((p) => (
                    <span key={p} className="kv-tag">
                      {p}
                    </span>
                  ))}
                </div>
              ) : (
                <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 16, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No exceptions or exclusions. Add one from Edit policy; each needs a reason and an expiry date.
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Change history</b>
            </div>
            <ul className="kv-tml">
              {(policy.versions || []).slice(0, 4).map((v) => (
                <li key={v.id}>
                  <b>v{v.version} · {v.change_reason || 'Updated'}</b>
                  <span>{v.created_by}</span>
                  <span>{v.created_at ? new Date(v.created_at).toLocaleString() : ''}</span>
                </li>
              ))}
            </ul>
            <div style={{ padding: '0 20px 16px' }}>
              <Link href="/policies?tab=history" style={{ color: '#4F46E5', fontWeight: 600, fontSize: 13, textDecoration: 'none' }}>
                View full history
              </Link>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Last dry run</b>
            </div>
            <div style={{ padding: 20 }}>
              {!policy.last_dry_run ? (
                <div style={{ border: '1px dashed #D1D5DB', borderRadius: 12, padding: 14, textAlign: 'center', color: '#6B7280', fontSize: 13 }}>
                  No dry run yet.
                </div>
              ) : (
                <div style={{ fontSize: 13 }}>
                  <b>{policy.last_dry_run.matched_count} findings matched</b>
                  <p style={{ margin: '4px 0 0', color: '#6B7280' }}>
                    Evaluated {policy.last_dry_run.total_evaluated} findings on {policy.last_dry_run.branch}.
                  </p>
                </div>
              )}
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Danger zone</b>
            </div>
            <div style={{ padding: 20 }}>
              <button type="button" className="kv-out dng" style={{ width: '100%' }} onClick={handleDelete}>
                Delete policy
              </button>
              <p style={{ margin: '8px 0 0', fontSize: 12, color: '#6B7280' }}>Needs the Policy admin role. Recorded in Policy history.</p>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

