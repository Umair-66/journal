'use client';

import { useState } from 'react';
import { CONTACT_TOPICS, contactSchema } from '@agriome/shared';
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';

// The contact form: kept for the admins' inbox and sent on to the editorial
// office. `website` is a honeypot, hidden from people.
export function ContactForm() {
  const action = useAction();
  const [sent, setSent] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const ok = await action.run(() => api('/public/contact', { body: action.validate(contactSchema, formValues(form)) }));
    if (ok !== undefined) {
      setSent(true);
      form.reset();
    }
  }

  const f = action.fieldErrors;
  return (
    <form onSubmit={onSubmit} className="max-w-xl space-y-3">
      {action.error && <Alert>{action.error}</Alert>}
      {sent && <Alert kind="success">Thank you. Your message has reached the editorial office.</Alert>}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your name" error={f.name}>
          <Input name="name" required maxLength={120} autoComplete="name" />
        </Field>
        <Field label="Your email" error={f.email}>
          <Input name="email" type="email" required autoComplete="email" />
        </Field>
      </div>
      <Field label="Topic" error={f.topic}>
        <Select name="topic" defaultValue={CONTACT_TOPICS[0]}>
          {CONTACT_TOPICS.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Message" error={f.message}>
        <Textarea name="message" rows={6} required minLength={5} maxLength={5000} />
      </Field>
      <div aria-hidden="true" className="hidden">
        <label>
          Leave this empty <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      <Button disabled={action.pending}>Send</Button>
    </form>
  );
}
