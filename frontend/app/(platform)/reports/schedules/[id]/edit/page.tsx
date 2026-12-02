'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { ScheduleEditorForm } from '@/components/reports/ScheduleEditorForm';
import { workspaceReportsApi, type ReportScheduleRow } from '@/lib/api/workspace';

export default function EditReportSchedulePage() {
  const params = useParams();
  const id = params?.id as string;
  const [schedule, setSchedule] = useState<ReportScheduleRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    workspaceReportsApi
      .getSchedule(id)
      .then(setSchedule)
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="kv-page">Loading schedule…</div>;
  if (!schedule) return <div className="kv-page">Schedule not found.</div>;
  return <ScheduleEditorForm mode="edit" initialSchedule={schedule} />;
}

