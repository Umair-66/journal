'use client';

import { useState } from 'react';
import { passwordResetRequestSchema } from '@agriome/shared';
import { Alert, Button, Field, Input, Page } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

export default function ForgotPasswordPage() {
  const action = useAction();
  const [sent, setSent] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const ok = await action.run(() =>
      api('/auth/password-reset/request', { body: action.validate(passwordResetRequestSchema, values) }),
    );
    if (ok !== undefined) setSent(true);
  }

  return (
    <Page title="Reset your password">
      {sent ? (
        <Alert kind="success">If an account exists for that address, a reset link is on its way.</Alert>
      ) : (
        <form onSubmit={onSubmit} className="max-w-sm space-y-4">
          {action.error && <Alert>{action.error}</Alert>}
          <Field label="Email" error={action.fieldErrors.email}>
            <Input name="email" type="email" required />
          </Field>
          <Button disabled={action.pending}>Send reset link</Button>
        </form>
      )}
    </Page>
  );
}
