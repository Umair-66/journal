import type { Metadata } from 'next';
import Link from 'next/link';
import type { PlatformDashboard } from '@jbi/shared';
import { Card, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Platform dashboard' };

const money = (cents: number) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'USD' }).format(cents / 100);

export default async function PlatformDashboardPage() {
  const d = await load<PlatformDashboard>('/platform/dashboard');
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Platform</h1>
      <p className="font-sans text-sm text-muted">
        Billing: {d.billing_mode === 'stripe' ? 'Stripe — status follows each subscription' : 'manual — set each journal’s status by hand'}.
      </p>
      <dl className="grid gap-4 font-sans sm:grid-cols-5">
        {(['trial', 'active', 'suspended', 'cancelled'] as const).map((s) => (
          <div key={s} className="rounded border border-stone bg-sheet p-3">
            <dt className="text-sm text-muted">{label(s)}</dt>
            <dd className="text-2xl font-semibold" data-testid={`count-${s}`}>
              <Link href={`/platform/journals?status=${s}`}>{d.by_status[s]}</Link>
            </dd>
          </div>
        ))}
        <div className="rounded border border-stone bg-sheet p-3">
          <dt className="text-sm text-muted">Monthly recurring revenue</dt>
          <dd className="text-2xl font-semibold" data-testid="mrr">{money(d.mrr_cents)}</dd>
        </div>
      </dl>
      <Card title="Trials ending this week">
        {d.trials_ending_this_week.length === 0 ? (
          <p className="text-sm text-muted">None.</p>
        ) : (
          <ul className="font-sans text-sm">
            {d.trials_ending_this_week.map((t) => (
              <li key={t.slug}>
                <Link href={`/platform/journals/${t.slug}`}>{t.name}</Link> — {formatDate(t.trial_ends_at)}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Suspended for non-payment">
        {d.suspended_for_non_payment.length === 0 ? (
          <p className="text-sm text-muted">None.</p>
        ) : (
          <ul className="font-sans text-sm">
            {d.suspended_for_non_payment.map((t) => (
              <li key={t.slug}>
                <Link href={`/platform/journals/${t.slug}`}>{t.name}</Link> — since {formatDate(t.suspended_at)}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  );
}
