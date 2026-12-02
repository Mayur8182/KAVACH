import React, { Suspense } from 'react';
import { CreateProjectWorkflow } from '@/components/projects/CreateProjectWorkflow';

export const dynamic = 'force-dynamic';

export default function CreateProjectPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', backgroundColor: '#FFFFFF' }} />}>
      <CreateProjectWorkflow />
    </Suspense>
  );
}
