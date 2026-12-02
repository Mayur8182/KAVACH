'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ReportPaperViewer } from '@/components/reports/ReportPaperViewer';
import { toast } from '@/lib/toast';
import { workspaceReportsApi, type GeneratedReportRow } from '@/lib/api/workspace';
import { getTemplateSpec } from '@/lib/reports/templateRegistry';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

export default function GeneratedReportPreviewPage() {
  const params = useParams();
  const id = params?.id as string;
  const [report, setReport] = useState<GeneratedReportRow | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    workspaceReportsApi
      .get(id)
      .then(setReport)
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) return <div className="kv-page">Loading report…</div>;
  if (!report) return <div className="kv-page">Report not found.</div>;

  const spec = getTemplateSpec(report.report_id);

  return (
    <div className="kv-page">
      <KvBackButton
        href="/reports"
        label="Back to reports"
        trail={[{ label: 'Reports', href: '/reports' }, { label: report.title }]}
      />

      <div className="kv-hd">
        <div>
          <h1>{report.title}</h1>
          <p className="kv-sub">
            <span className="kv-pill ok" style={{ marginRight: 8 }}>
              {report.status}
            </span>
            {spec.subtitle}
          </p>
        </div>
        <div className="kv-btns">
          <Link href="/reports/schedules/new" className="kv-out">
            Schedule
          </Link>
          <button
            type="button"
            className="kv-cta"
            onClick={() =>
              workspaceReportsApi
                .downloadGenerated(report.id, 'PDF', report.sections)
                .then(() => toast.success('Downloaded PDF report'))
                .catch((e: any) => toast.error(e.message || 'Download failed'))
            }
          >
            Download PDF
          </button>
        </div>
      </div>

      <ReportPaperViewer
        spec={spec}
        data={report.payload}
        onDownload={(fmt, activeSections) =>
          workspaceReportsApi
            .downloadGenerated(report.id, fmt, activeSections)
            .then(() => toast.success(`Downloaded ${fmt} report`))
            .catch((e: any) => toast.error(e.message || 'Download failed'))
        }
      />
    </div>
  );
}

