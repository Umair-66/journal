'use client';

import { registerSchema } from '@agriome/shared';
import { Alert, Button, Field, Input, Page, Textarea } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

export default function RegisterPage() {
  const action = useAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = formValues(form);
    const roles = ['author', ...(values.reader ? ['reader'] : [])];
    const { reader: _reader, wants_review, wants_alerts, title, expertise, ...rest } = values;
    const body = {
      ...rest,
      roles,
      title: title?.trim() || null,
      expertise: expertise?.trim() || null,
      wants_review: wants_review === 'on',
      wants_alerts: wants_alerts === 'on',
    };
    const ok = await action.run(() => api('/auth/register', { body: action.validate(registerSchema, body) }));
    if (ok) window.location.href = '/account?registered=1';
  }

  const f = action.fieldErrors;
  return (
    <Page title="Register">
      <p className="text-sm text-muted">
        Registration creates an author account. Reviewer and editorial roles are granted by the Journal Manager.
      </p>
      <form onSubmit={onSubmit} className="max-w-md space-y-4">
        {action.error && <Alert>{action.error}</Alert>}
        <div className="grid grid-cols-[6rem_1fr_1fr] gap-4">
          <Field label="Title" error={f.title} hint="Dr, Prof…">
            <Input name="title" maxLength={50} />
          </Field>
          <Field label="Given name" error={f.given_name}>
            <Input name="given_name" required />
          </Field>
          <Field label="Family name" error={f.family_name}>
            <Input name="family_name" required />
          </Field>
        </div>
        <Field label="Email" error={f.email}>
          <Input name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" error={f.password} hint="At least 12 characters.">
          <Input name="password" type="password" autoComplete="new-password" required />
        </Field>
        <Field label="Affiliation" error={f.affiliation}>
          <Input name="affiliation" required />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Country (2-letter code)" error={f.country}>
            <Input name="country" maxLength={2} placeholder="PK" required />
          </Field>
          <Field label="ORCID iD" error={f.orcid} hint="Required for every account.">
            <Input name="orcid" placeholder="0000-0000-0000-0000" required /* preflight-allow: format hint */ />
          </Field>
        </div>
        <Field label="Areas of expertise" error={f.expertise} hint="Editors read this when looking for reviewers.">
          <Textarea name="expertise" rows={3} maxLength={2000} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="wants_review" /> I am willing to review for the journal
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="wants_alerts" /> Email me when a new issue is published
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="reader" value="1" /> Also register as a reader
        </label>
        <Button disabled={action.pending}>Create account</Button>
      </form>
    </Page>
  );
}
