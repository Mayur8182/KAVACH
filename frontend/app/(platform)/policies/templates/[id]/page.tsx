'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Check } from 'lucide-react';
import { toast } from '@/lib/toast';
import { workspacePoliciesApi, type PolicyTemplateItem } from '@/lib/api/workspace';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

export default function PolicyTemplatePreviewPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;
  const [tpl, setTpl] = useState<PolicyTemplateItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [using, setUsing] = useState(false);

  useEffect(() => {
    if (!id) return;
    workspacePoliciesApi
      .getTemplate(id)
      .then(setTpl)
      .finally(() => setLoading(false));
  }, [id]);

  const handleUseTemplate = async (activate = false) => {
    if (!tpl) return;
    setUsing(true);
    try {
      const created = await workspacePoliciesApi.useTemplate(tpl.id, activate);
      toast.success(activate ? `Created and activated policy "${tpl.name}"` : `Created draft policy from ${tpl.name}`);
      router.push(activate ? `/policies/${created.id}` : `/policies/${created.id}/edit`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to use template');
      setUsing(false);
    }
  };

  if (loading) return <div className="kv-page">Loading template…</div>;
  if (!tpl) return <div className="kv-page">Template not found.</div>;

  return (
    <div className="kv-page">
      <KvBackButton
        href="/policies?tab=templates"
        label="Back to templates"
        trail={[
          { label: 'Policies', href: '/policies' },
          { label: 'Templates', href: '/policies?tab=templates' },
          { label: tpl.name },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>{tpl.name}</h1>
          <p className="kv-sub">{tpl.description}</p>
        </div>
        <div className="kv-btns">
          <button type="button" className="kv-out" disabled={using} onClick={() => handleUseTemplate(false)}>
            Customize draft
          </button>
          <button type="button" className="kv-cta" disabled={using} onClick={() => handleUseTemplate(true)}>
            {using ? 'Creating…' : 'Create & activate'}
          </button>
        </div>
      </div>

      {/* 3-step bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px', background: '#fff', border: '1px solid #E5E7EB', borderRadius: 12 }}>
        {['1 Preview', '2 Customize', '3 Save as policy'].map((step, i) => (
          <React.Fragment key={step}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: i === 0 ? '#111827' : '#6B7280' }}>
              <span style={{ width: 24, height: 24, borderRadius: '50%', background: i === 0 ? '#4F46E5' : '#EEF0FF', color: i === 0 ? '#fff' : '#3F35C9', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 12 }}>
                {i + 1}
              </span>
              {step.slice(2)}
            </span>
            {i < 2 && <span style={{ flex: 1, height: 1, background: '#E5E7EB' }} />}
          </React.Fragment>
        ))}
      </div>

      <div className="kv-dgrid">
        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Rule details</b>
              <span className="kv-pill mu">Template rules</span>
            </div>
            <div className="kavach-table-responsive">
              <table className="kv-rt2">
              <thead>
                <tr>
                  <th>Rule</th>
                  <th>Severity</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                {tpl.rules.map((r, i) => (
                  <tr key={i}>
                    <td>
                      <b>{r.rule || r.field}</b>
                    </td>
                    <td>
                      <span className="kv-chip">{r.severity || r.value}</span>
                    </td>
                    <td style={{ color: '#6B7280' }}>{r.description || `${r.field} ${r.condition} ${r.value}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>What happens next</b>
            </div>
            <div style={{ padding: 20, fontSize: 14, color: '#6B7280', lineHeight: 1.6 }}>
              <b style={{ color: '#111827' }}>Use template</b> opens the policy editor with these rules filled in. Change rules, severity,
              enforcement and scope, then <b style={{ color: '#111827' }}>Save as policy</b> as a draft or activate it. The original template is not changed.
            </div>
          </section>
        </div>

        <div className="kv-stack">
          <section className="kv-card">
            <div className="kv-cardh">
              <b>Template info</b>
            </div>
            <div className="kv-kv">
              <span>Category</span>
              <b>{tpl.category}</b>
            </div>
            <div className="kv-kv">
              <span>Framework</span>
              <b>{tpl.framework}</b>
            </div>
            <div className="kv-kv">
              <span>Default scope</span>
              <b>{tpl.default_scope}</b>
            </div>
            <div className="kv-kv">
              <span>Version</span>
              <b>{tpl.version}</b>
            </div>
          </section>

          <section className="kv-card">
            <div className="kv-cardh">
              <b>Required permissions</b>
            </div>
            <div style={{ padding: '8px 20px' }}>
              {tpl.permissions.map((perm, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, padding: '10px 0', borderBottom: i < tpl.permissions.length - 1 ? '1px solid #F0F1F5' : 'none' }}>
                  <Check size={16} color="#16A34A" style={{ flexShrink: 0, marginTop: 2 }} />
                  <div>
                    <b style={{ display: 'block', fontSize: 13 }}>{perm.name}</b>
                    <span style={{ fontSize: 12, color: '#6B7280' }}>{perm.detail}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

