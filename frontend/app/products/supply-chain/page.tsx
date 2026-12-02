import type { Metadata } from 'next';
import { ProductStoryPage } from '@/components/products/ProductStoryPage';

export const metadata: Metadata = {
  title: 'Supply Chain & SBOM Security',
  description:
    'Audit direct and transitive open-source dependencies using OSV-Scanner and Trivy SBOM graphs with safe package upgrade verification.',
  alternates: { canonical: '/products/supply-chain' },
};

export default function Page() {
  return <ProductStoryPage product="supply-chain" />;
}
