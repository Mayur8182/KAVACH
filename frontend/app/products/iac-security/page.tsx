import type { Metadata } from 'next';
import { ProductStoryPage } from '@/components/products/ProductStoryPage';

export const metadata: Metadata = {
  title: 'Infrastructure as Code Security',
  description:
    'Trace Checkov and OPA Rego policy violations across Terraform and Kubernetes manifests before cloud misconfigurations ever deploy.',
  alternates: { canonical: '/products/iac-security' },
};

export default function Page() {
  return <ProductStoryPage product="iac-security" />;
}
