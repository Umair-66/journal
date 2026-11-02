'use client';

import { useState } from 'react';
import { startJournalSchema, suggestShortCode, type PlanView } from '@jbi/shared';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

const money = (cents: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'USD' }).format(cents / 100);

export function StartForm({ plans }: { plans: PlanView[] }) {
  const action = useAction();
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ slug: string; primary_domain: string } | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = formValues(event.currentTarget);
    if (!values.short_code) delete values.short_code;
    const result = await action.run(() =>
      api<{ slug: string; primary_domain: string }>('/platform/start', { body: action.validate(startJournalSchema, values) }),
    );
    if (result) setCreated(result);
  }

  if (created) {
    return (
      <Alert kind="success">
        Your journal is created. Check your email for the link to choose a password; it takes you to the journal’s administration pages,
        with a checklist of what to set up. The journal’s address is {created.primary_domain}.
      </Alert>
    );
  }

  return (
    <form onSubmit={onSubmit} className="max-w-xl space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      <Field label="Journal name" error={action.fieldErrors.name}>
        <Input name="name" required minLength={3} value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <Field label="Address" hint="Lower-case letters, digits and hyphens, e.g. plant-pathology" error={action.fieldErrors.slug}>
        <Input name="slug" required pattern="[a-z][a-z0-9-]{1,40}" />
      </Field>
      <Field label="Short code (optional)" hint={`Starts every manuscript reference; we suggest ${name.length >= 3 ? suggestShortCode(name) : 'one from the name'}`} error={action.fieldErrors.short_code}>
        <Input name="short_code" />
      </Field>
      <Field label="Your email" error={action.fieldErrors.email}>
        <Input name="email" type="email" autoComplete="email" required />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Given name" error={action.fieldErrors.given_name}>
          <Input name="given_name" autoComplete="given-name" required />
        </Field>
        <Field label="Family name" error={action.fieldErrors.family_name}>
          <Input name="family_name" autoComplete="family-name" required />
        </Field>
      </div>
      <Field label="Plan after the trial" error={action.fieldErrors.plan}>
        <Select name="plan" defaultValue={plans[0]?.code}>
          {plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name} — {money(p.monthly_price)} a month
              {p.max_articles_per_year ? `, up to ${p.max_articles_per_year} articles a year` : ''}
            </option>
          ))}
        </Select>
      </Field>
      <Button disabled={action.pending}>Create the journal</Button>
    </form>
  );
}
