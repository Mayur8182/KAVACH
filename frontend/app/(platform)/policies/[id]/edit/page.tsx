'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { PolicyEditorForm } from '@/components/policies/PolicyEditorForm';
import { workspacePoliciesApi, type WorkspacePolicy } from '@/lib/api/workspace';

export default function EditPolicyPage() {
  const params = useParams();
  const id = params?.id as string;
  const [policy, setPolicy] = useState<WorkspacePolicy | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    workspacePoliciesApi
      .get(id)
      .then(setPolicy)
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="kv-page">Loading policy…</div>;
  if (!policy) return <div className="kv-page">Policy not found.</div>;
  return <PolicyEditorForm mode="edit" initialPolicy={policy} />;
}

