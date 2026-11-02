'use client';

/* eslint-disable @next/next/no-img-element -- a data: URL QR code, not a remote image */
import { useState } from 'react';
import { totpCodeSchema } from '@jbi/shared';
import { Alert, Button, Field, Input } from '@/components/ui';
import { api, nextPath } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

interface Setup {
  secret: string;
  otpauth_url: string;
  qr_data_url: string;
}

export function MfaForm({ enrolled }: { enrolled: boolean }) {
  const action = useAction();
  const [setup, setSetup] = useState<Setup | null>(null);

  async function start() {
    const result = await action.run(() => api<Setup>('/auth/mfa/setup', { method: 'POST' }));
    if (result) setSetup(result);
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    const path = enrolled ? '/auth/mfa/verify' : '/auth/mfa/enable';
    const ok = await action.run(() => api(path, { body: action.validate(totpCodeSchema, values) }));
    if (ok !== undefined) window.location.href = nextPath();
  }

  const codeForm = (
    <form onSubmit={onSubmit} className="max-w-xs space-y-4">
      <Field label="6-digit code" error={action.fieldErrors.code}>
        <Input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
      </Field>
      <Button disabled={action.pending}>{enrolled ? 'Verify' : 'Turn on two-factor authentication'}</Button>
    </form>
  );

  return (
    <div className="space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      {enrolled && codeForm}
      {!enrolled && !setup && (
        <>
          <p>Your role requires two-factor authentication. Set it up now to continue.</p>
          <Button onClick={start} disabled={action.pending}>
            Set up an authenticator app
          </Button>
        </>
      )}
      {!enrolled && setup && (
        <>
          <p>Scan this code with your authenticator app, then enter the 6-digit code it shows.</p>
          <img src={setup.qr_data_url} alt="QR code for your authenticator app" width={200} height={200} />
          <p className="text-sm">
            Can&apos;t scan? Enter this key manually: <code className="break-all">{setup.secret}</code>
          </p>
          {codeForm}
        </>
      )}
    </div>
  );
}
