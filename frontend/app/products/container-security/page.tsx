import type { Metadata } from 'next';
import { ProductStoryPage } from '@/components/products/ProductStoryPage';

export const metadata: Metadata = {
  title: 'Container Image Security',
  description:
    'Inspect Docker and OCI container image layers with Trivy, isolate OS package CVEs, and review base-image upgrade diffs before release.',
  alternates: { canonical: '/products/container-security' },
};

export default function Page() {
  return <ProductStoryPage product="container-security" />;
}
