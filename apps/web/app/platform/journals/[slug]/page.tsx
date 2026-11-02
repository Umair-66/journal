import type { Metadata } from 'next';
import type { DomainView, InvoiceView, PlanView, PlatformJournal } from '@jbi/shared';
import { AdminAction } from '@/components/admin-action';
import { Badge, Card, formatDate, label, Table } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Journal' };

type Params = Promise<{ slug: string }>;
type Detail = PlatformJournal & { invoices: InvoiceView[]; domains: DomainView[] };
type Domain = DomainView & { dns: { type: 'A'; name: string; value: string[]; note: string } };

const money = (cents: number, currency = 'usd') =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100);
const reason = [{ name: 'reason', label: 'Reason (recorded in the audit log)', type: 'textarea' as const, required: true }];

export default async function PlatformJournalPage({ params }: { params: Params }) {
  const { slug } = await params;
  const base = `/platform/journals/${encodeURIComponent(slug)}`;
  const [j, domains, plans, audit, dashboard] = await Promise.all([
    load<Detail>(base),
    load<Domain[]>(`${base}/domains`),
    load<PlanView[]>('/platform/plans'),
    load<{ id: string; occurred_at: string; action: string; actor: string; payload: Record<string, unknown> }[]>(`/platform/audit?journal=${encodeURIComponent(slug)}`),
    load<{ billing_mode: 'stripe' | 'manual' }>('/platform/dashboard'),
  ]);
  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-semibold">
        {j.name} <span className="text-muted">({j.short_code})</span>
      </h1>
      <Card title="Status">
        <p className="font-sans text-sm" data-testid="journal-status">
          <Badge>{label(j.status)}</Badge> Plan {j.plan ?? '—'}
          {j.billing_interval ? `, ${j.billing_interval}` : ''} · {j.subscribed ? 'subscribed' : 'no subscription'}
          {j.status === 'trial' && j.trial_ends_at && <> · trial ends {formatDate(j.trial_ends_at)}</>}
          {j.suspended_reason && <> · suspended ({label(j.suspended_reason)}) {formatDate(j.suspended_at)}</>}
          {j.payment_failed_at && <> · payment failed {formatDate(j.payment_failed_at)}</>}
        </p>
        <p className="font-sans text-sm">Owner: {j.owner ? `${j.owner.name} <${j.owner.email}>` : '—'}</p>
        <div className="flex flex-wrap gap-2">
          <AdminAction
            label="Edit"
            method="PATCH"
            path={base}
            justification={false}
            fields={[
              { name: 'name', label: 'Name', type: 'text', defaultValue: j.name },
              { name: 'short_code', label: 'Short code', type: 'text', defaultValue: j.short_code },
              { name: 'plan', label: 'Plan', type: 'select', defaultValue: j.plan ?? undefined, options: plans.map((p) => ({ value: p.code, label: p.name })) },
            ]}
          />
          {j.status !== 'suspended' && j.status !== 'cancelled' && (
            <AdminAction label="Suspend" variant="danger" path={`${base}/suspend`} justification={false} fields={reason} confirm="Readers will see a suspended page; the data is kept." />
          )}
          {(j.status === 'suspended' || j.status === 'cancelled') && <AdminAction label="Reactivate" path={`${base}/reactivate`} justification={false} fields={reason} />}
          {j.status !== 'cancelled' && (
            <AdminAction label="Cancel" variant="danger" path={`${base}/cancel`} justification={false} fields={reason} confirm="The journal closes; the data is kept." />
          )}
          {dashboard.billing_mode === 'manual' && (
            <AdminAction
              label="Set status (manual billing)"
              method="PUT"
              path={`${base}/status`}
              justification={false}
              fields={[
                { name: 'status', label: 'Status', type: 'select', defaultValue: j.status, options: ['trial', 'active', 'suspended', 'cancelled'].map((s) => ({ value: s, label: label(s) })) },
                ...reason,
              ]}
            />
          )}
        </div>
      </Card>

      <Card title="Domains">
        <ul className="space-y-3">
          {domains.map((d) => (
            <li key={d.domain} className="rounded border border-stone p-3 font-sans text-sm">
              <p>
                <strong>{d.domain}</strong> {d.primary && <Badge>primary</Badge>}{' '}
                {d.check ? <Badge>{d.check.ok ? 'verified' : `resolves to ${d.check.resolved.join(', ') || 'nothing'}`}</Badge> : <Badge>not checked</Badge>}
              </p>
              <p className="text-muted">
                {d.dns.type} {d.dns.name} → {d.dns.value.join(', ') || '—'}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <AdminAction label="Verify" path={`${base}/domains/${d.domain}/verify`} justification={false} />
                {!d.primary && d.check?.ok && <AdminAction label="Make primary" path={`${base}/domains/${d.domain}/primary`} justification={false} />}
                {!d.primary && <AdminAction label="Remove" method="DELETE" variant="danger" path={`${base}/domains/${d.domain}`} justification={false} confirm="Remove this domain." />}
              </div>
            </li>
          ))}
        </ul>
        <AdminAction label="Add a domain" path={`${base}/domains`} justification={false} fields={[{ name: 'domain', label: 'Domain', type: 'text', required: true }]} />
      </Card>

      <Card title="Invoices">
        {j.invoices.length === 0 ? (
          <p className="text-sm text-muted">No invoices.</p>
        ) : (
          <Table head={['Date', 'Amount', 'Status']}>
            {j.invoices.map((i) => (
              <tr key={i.id} className="border-b border-stone">
                <td className="py-1 pr-4">{formatDate(i.created_at)}</td>
                <td className="py-1 pr-4">{money(i.amount_cents, i.currency)}</td>
                <td className="py-1">{label(i.status)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      <Card title="Platform audit">
        <Table head={['When', 'Action', 'By']}>
          {audit.map((e) => (
            <tr key={e.id} className="border-b border-stone">
              <td className="py-1 pr-4">{formatDate(e.occurred_at)}</td>
              <td className="py-1 pr-4">{e.action}</td>
              <td className="py-1">{e.actor}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </section>
  );
}
