import type { Metadata } from 'next';
import { ProductStoryPage } from '@/components/products/ProductStoryPage';

export const metadata: Metadata = {
  title: 'SAST & Codebase Scanning',
  description:
    'Trace source-to-sink code vulnerabilities with Semgrep SAST, propose verified patches, and re-scan every fix before opening pull requests.',
  alternates: { canonical: '/products/codebase-scanning' },
};

export default function Page() {
  return <ProductStoryPage product="codebase-scanning" />;
}
