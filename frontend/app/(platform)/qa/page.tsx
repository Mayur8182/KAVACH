'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function QARedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/attack/pentests');
  }, [router]);
  return null;
}
