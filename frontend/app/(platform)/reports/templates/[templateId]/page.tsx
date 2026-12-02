'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Info } from 'lucide-react';
import { toast } from '@/lib/toast';
import { ReportPaperViewer } from '@/components/reports/ReportPaperViewer';
import { workspaceReportsApi } from '@/lib/api/workspace';
import { getTemplateSpec } from '@/lib/reports/templateRegistry';
import { KvBackButton } from '@/components/redesign/KvBackButton';
import '@/components/redesign/redesign.css';

export default function ReportTemplatePreviewPage() {
  const params = useParams();
  const router = useRouter();
  const templateId = params?.templateId as string;
  const spec = getTemplateSpec(templateId);

  const [liveData, setLiveData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [quickGenerating, setQuickGenerating] = useState(false);

  useEffect(() => {
    workspaceReportsApi
      .getTemplateData(spec.reportId, { templateSlug: spec.slug })
      .then(setLiveData)
      .catch(() => setLiveData(null))
      .finally(() => setLoading(false));
  }, [spec.reportId, spec.slug]);

  const handleQuickGenerate = async () => {
    setQuickGenerating(true);
    try {
      const res = await workspaceReportsApi.generate({
        report_id: spec.reportId,
        template_slug: spec.slug,
        format: 'PDF',
        scope: 'Organization',
        timeframe: '30d',
      });
      toast.success(`${spec.title} generated and saved`);
      router.push(`/reports/${res.report_uuid}`);
    } catch (e: any) {
      toast.error(e.message || 'Failed to generate report');
    } finally {
      setQuickGenerating(false);
    }
  };

  return (
    <div className="kv-page">
      <KvBackButton
        href="/reports?tab=templates"
        label="Back to templates"
        trail={[
          { label: 'Reports', href: '/reports' },
          { label: 'Templates', href: '/reports?tab=templates' },
          { label: spec.title },
        ]}
      />

      <div className="kv-hd">
        <div>
          <h1>{spec.title}</h1>
          <p className="kv-sub">
            <span className="kv-pill mu" style={{ marginRight: 8 }}>
              Template
            </span>
            {spec.subtitle}
          </p>
        </div>
        <div className="kv-btns">
          <Link href={`/reports/create?template=${spec.slug}`} className="kv-out">
            Customize options
          </Link>
          <button
            type="button"
            className="kv-cta"
            disabled={quickGenerating}
            onClick={handleQuickGenerate}
          >
            {quickGenerating ? 'Generating…' : 'Generate report now'}
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 16px',
          background: '#F5F6FA',
          border: '1px solid #E5E7EB',
          borderRadius: 10,
          fontSize: 14,
          color: '#374151',
        }}
      >
        <Info size={16} color="#4F46E5" />
        <span>
          {loading
            ? 'Loading live PostgreSQL scan records for this template…'
            : 'Exact 1:1 preview of what downloads as PDF from your live PostgreSQL records. Click "Generate report now" to create immediately.'}
        </span>
      </div>

      <ReportPaperViewer
        spec={spec}
        data={liveData}
        isTemplatePreview={true}
        quickGenerating={quickGenerating}
        onQuickGenerate={handleQuickGenerate}
        onUseTemplate={() => router.push(`/reports/create?template=${spec.slug}`)}
        onDownload={(fmt, activeSections) =>
          workspaceReportsApi
            .downloadFile(spec.reportId, fmt, '30d', undefined, spec.slug, activeSections)
            .then(() => toast.success(`Downloaded ${fmt} report`))
            .catch((e: any) => toast.error(e.message || 'Download failed'))
        }
      />
    </div>
  );
}

