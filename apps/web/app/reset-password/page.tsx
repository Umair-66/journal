'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { passwordResetSchema } from '@jbi/shared';
import { Alert, Button, Field, Input, Page } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

function ResetForm() {
  const token = useSearchParams().get('token') ?? '';
  const action = useAction();
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const ok = await action.run(() =>
      api('/auth/password-reset', { body: action.validate(passwordResetSchema, { ...values, token }) }),
    );
    if (ok !== undefined) setDone(true);
  }

  if (done)
    return (
      <Alert kind="success">
        Password changed. Every existing session has been signed out.{' '}
        <Link href={`/login${typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('next') ? `?next=${encodeURIComponent(new URLSearchParams(window.location.search).get('next')!)}` : ''}`}>Sign in</Link>
      </Alert>
    );

  return (
    <form onSubmit={onSubmit} className="max-w-sm space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      <Field label="New password" error={action.fieldErrors.password} hint="At least 12 characters.">
        <Input name="password" type="password" autoComplete="new-password" required />
      </Field>
      <Button disabled={action.pending}>Set password</Button>
    </form>
  );
}

export default function ResetPasswordPage() {
  return (
    <Page title="Choose a new password">
      <Suspense>
        <ResetForm />
      </Suspense>
    </Page>
  );
}
