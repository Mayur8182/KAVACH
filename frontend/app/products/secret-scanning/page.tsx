import type { Metadata } from 'next';
import { ProductStoryPage } from '@/components/products/ProductStoryPage';

export const metadata: Metadata = {
  title: 'Secret Scanning & Key Detection',
  description:
    'Detect leaked API keys, tokens, and credentials across git commits using Gitleaks with redacted evidence and safe rotation workflows.',
  alternates: { canonical: '/products/secret-scanning' },
};

export default function Page() {
  return <ProductStoryPage product="secret-scanning" />;
}
