'use client';

import Link from 'next/link';
import { loginSchema, type MeResponse } from '@jbi/shared';
import { Alert, Button, Field, Input, Page } from '@/components/ui';
import { api, nextPath } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

export default function LoginPage() {
  const action = useAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const me = await action.run(() =>
      api<MeResponse>('/auth/login', { body: action.validate(loginSchema, values) }),
    );
    // Phase 9: ?next= (a new journal's owner lands in /admin).
    const next = nextPath();
    if (me) window.location.href = me.mfa_required ? `/mfa${next === '/' ? '' : `?next=${encodeURIComponent(next)}`}` : next;
  }

  return (
    <Page title="Sign in">
      <form onSubmit={onSubmit} className="max-w-sm space-y-4">
        {action.error && <Alert>{action.error}</Alert>}
        <Field label="Email" error={action.fieldErrors.email}>
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" error={action.fieldErrors.password}>
          <Input name="password" type="password" autoComplete="current-password" required />
        </Field>
        <Button disabled={action.pending}>Sign in</Button>
        <p className="text-sm">
          <Link href="/forgot-password">Forgotten your password?</Link> · <Link href="/register">Register</Link>
        </p>
      </form>
    </Page>
  );
}
