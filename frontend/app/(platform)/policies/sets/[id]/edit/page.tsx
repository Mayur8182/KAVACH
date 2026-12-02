'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { PolicySetEditorForm } from '@/components/policies/PolicySetEditorForm';
import { workspacePoliciesApi, type PolicySetItem } from '@/lib/api/workspace';

export default function EditPolicySetPage() {
  const params = useParams();
  const id = params?.id as string;
  const [policySet, setPolicySet] = useState<PolicySetItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    workspacePoliciesApi
      .getSet(id)
      .then(setPolicySet)
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="kv-page">Loading policy set…</div>;
  if (!policySet) return <div className="kv-page">Policy set not found.</div>;
  return <PolicySetEditorForm mode="edit" initialSet={policySet} />;
}

