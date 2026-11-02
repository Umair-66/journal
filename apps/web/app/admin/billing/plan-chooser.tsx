'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { PlanView } from '@jbi/shared';
import { Alert, Button, Field, Select } from '@/components/ui';
import { api } from '@/lib/client-api';
import { useAction } from '@/lib/use-action';

const money = (cents: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'USD' }).format(cents / 100);

// Choose a plan: Stripe Checkout in Stripe mode (or a change on the existing
// subscription), an immediate change in manual mode.
export function PlanChooser({
  plans,
  current,
  interval,
  mode,
  subscribed,
}: {
  plans: PlanView[];
  current: string | null;
  interval: 'monthly' | 'yearly';
  mode: 'stripe' | 'manual';
  subscribed: boolean;
}) {
  const action = useAction();
  const router = useRouter();
  const [done, setDone] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const result = await action.run(() =>
      api<{ url: string | null; changed: boolean }>('/admin/billing/plan', { body: { plan: data.get('plan'), interval: data.get('interval') } }),
    );
    if (result?.url) window.location.href = result.url;
    else if (result) {
      setDone(true);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {action.error && <Alert>{action.error}</Alert>}
      {done && <Alert kind="success">The plan is changed.</Alert>}
      <ul className="grid gap-3 sm:grid-cols-3">
        {plans.map((p) => (
          <li key={p.code} className="rounded border border-stone p-3 font-sans text-sm">
            <p className="font-semibold">{p.name}</p>
            <p>
              {money(p.monthly_price)} a month, or {money(p.yearly_price)} a year
            </p>
            <p className="text-muted">
              {p.max_articles_per_year ? `Up to ${p.max_articles_per_year} articles a year` : 'No limit on articles'};{' '}
              {p.max_users ? `up to ${p.max_users} people` : 'no limit on people'}
            </p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Plan">
          <Select name="plan" defaultValue={current ?? plans[0]?.code}>
            {plans.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Billed">
          <Select name="interval" defaultValue={interval}>
            <option value="monthly">Monthly</option>
            <option value="yearly">Yearly</option>
          </Select>
        </Field>
        <Button disabled={action.pending}>{mode === 'stripe' && !subscribed ? 'Subscribe' : 'Change plan'}</Button>
      </div>
    </form>
  );
}
