'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Alert, Page } from '@/components/ui';
import { api } from '@/lib/client-api';

function Verify() {
  const token = useSearchParams().get('token') ?? '';
  const [state, setState] = useState<'working' | 'done' | string>('working');

  useEffect(() => {
    api('/auth/verify-email', { body: { token } })
      .then(() => setState('done'))
      .catch((e: Error) => setState(e.message));
  }, [token]);

  if (state === 'working') return <p>Confirming…</p>;
  if (state === 'done')
    return (
      <Alert kind="success">
        Your email address is confirmed. <Link href="/">Continue</Link>
      </Alert>
    );
  return <Alert>{state}</Alert>;
}

export default function VerifyEmailPage() {
  return (
    <Page title="Confirm email">
      <Suspense>
        <Verify />
      </Suspense>
    </Page>
  );
}
