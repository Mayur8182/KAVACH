import type { Metadata } from 'next';
import { ProductStoryPage } from '@/components/products/ProductStoryPage';

export const metadata: Metadata = {
  title: 'API Security & Route Discovery',
  description:
    'Discover undocumented API endpoints, verify authentication boundaries, and ship reviewed authorization fixes before DAST risks reach production.',
  alternates: { canonical: '/products/api-security' },
};

export default function Page() {
  return <ProductStoryPage product="api-security" />;
}
