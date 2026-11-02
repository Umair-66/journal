import type { Metadata } from 'next';
import type { DomainView, InvoiceView, PlanView } from '@jbi/shared';
import { AdminAction } from '@/components/admin-action';
import { Alert, Badge, Card, formatDate, label, Table } from '@/components/ui';
import { load } from '@/lib/server-api';
import { PlanChooser } from './plan-chooser';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Plan and domains' };

interface Billing {
  status: 'trial' | 'active' | 'suspended' | 'cancelled';
  plan: string | null;
  billing_interval: 'monthly' | 'yearly' | null;
  trial_ends_at: string | null;
  suspended_reason: string | null;
  payment_failed_at: string | null;
  subscribed: boolean;
  billing_mode: 'stripe' | 'manual';
  plans: PlanView[];
  invoices: InvoiceView[];
}

type Domain = DomainView & { dns: { type: 'A'; name: string; value: string[]; note: string } };

const money = (cents: number, currency = 'usd') =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);

// The journal owner's self-service (Phase 9): the plan, the invoices and the
// journal's domains. Open while the journal is suspended, to settle it.
export default async function BillingPage() {
  const [b, domains] = await Promise.all([load<Billing>('/admin/billing'), load<Domain[]>('/admin/domains')]);
  const plan = b.plans.find((p) => p.code === b.plan);
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">Plan and domains</h1>

      {b.status === 'suspended' && (
        <Alert>
          The journal is suspended{b.suspended_reason ? ` (${label(b.suspended_reason)})` : ''}. Readers see a notice instead of the journal, and no
          work can be done until this is settled. Nothing has been deleted.
        </Alert>
      )}
      {b.payment_failed_at && b.status === 'active' && (
        <Alert>A payment failed on {formatDate(b.payment_failed_at)}. The journal stays open for seven days while it is retried.</Alert>
      )}

      <Card title="Plan">
        <p className="font-sans text-sm">
          <Badge>{label(b.status)}</Badge> {plan ? `${plan.name}${b.billing_interval ? `, ${b.billing_interval}` : ''}` : 'No plan'}
          {b.status === 'trial' && b.trial_ends_at && <> · the free trial ends {formatDate(b.trial_ends_at)}</>}
        </p>
        {b.billing_mode === 'manual' && (
          <p className="text-sm text-muted">Billing is arranged with the platform administrator. A change of plan takes effect at once.</p>
        )}
        <PlanChooser plans={b.plans} current={b.plan} interval={b.billing_interval ?? 'monthly'} mode={b.billing_mode} subscribed={b.subscribed} />
      </Card>

      <Card title="Invoices">
        {b.invoices.length === 0 ? (
          <p className="text-sm text-muted">No invoices yet.</p>
        ) : (
          <Table head={['Date', 'Period', 'Amount', 'Status', '']}>
            {b.invoices.map((i) => (
              <tr key={i.id} className="border-b border-stone">
                <td className="py-1 pr-4">{formatDate(i.created_at)}</td>
                <td className="py-1 pr-4">{i.period_start ? `${formatDate(i.period_start)} – ${formatDate(i.period_end)}` : '—'}</td>
                <td className="py-1 pr-4">{money(i.amount_cents, i.currency)}</td>
                <td className="py-1 pr-4">{label(i.status)}</td>
                <td className="py-1">{i.hosted_invoice_url && <a href={i.hosted_invoice_url}>View</a>}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Domains">
        <p className="text-sm">
          The journal answers at each of these addresses; links, DOIs and harvesters use the primary one. To use your own domain, add it,
          create the DNS record shown, then verify it. The certificate for HTTPS is issued automatically on the first visit.
        </p>
        <ul className="space-y-3">
          {domains.map((d) => (
            <li key={d.domain} className="rounded border border-stone p-3 font-sans text-sm" data-testid="domain">
              <p>
                <strong>{d.domain}</strong> {d.primary && <Badge>primary</Badge>}{' '}
                {d.check ? <Badge>{d.check.ok ? 'verified' : 'not pointing here yet'}</Badge> : <Badge>not checked</Badge>}
              </p>
              <p className="text-muted">
                DNS: {d.dns.type} record for {d.dns.name} → {d.dns.value.join(', ') || '—'}. {d.dns.note}
              </p>
              {d.check && !d.check.ok && <p className="text-muted">It resolves to {d.check.resolved.join(', ') || 'nothing'}.</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <AdminAction label="Verify" path={`/admin/domains/${d.domain}/verify`} justification={false} />
                {!d.primary && d.check?.ok && <AdminAction label="Make primary" path={`/admin/domains/${d.domain}/primary`} justification={false} />}
                {!d.primary && (
                  <AdminAction label="Remove" method="DELETE" variant="danger" path={`/admin/domains/${d.domain}`} justification={false} confirm="Remove this domain." />
                )}
              </div>
            </li>
          ))}
        </ul>
        <AdminAction
          label="Add a domain"
          path="/admin/domains"
          justification={false}
          fields={[{ name: 'domain', label: 'Domain', type: 'text', hint: 'For example journal.example.org', required: true }]}
        />
      </Card>
    </section>
  );
}
