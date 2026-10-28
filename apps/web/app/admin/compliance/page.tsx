import { Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

type State = 'pass' | 'fail' | 'manual';

interface Report {
  summary: Record<State, number>;
  checks: { key: string; source: string; requirement: string; state: State; reason: string }[];
  articles: {
    id: string;
    doi: string | null;
    title: string;
    published_at: string;
    crossref: string | null;
    doi_resolves: boolean;
    preservation: string | null;
    doaj: string | null;
    open_alerts: string[];
  }[];
}

// Text as well as colour, so the state reads without colour vision.
const STATE: Record<State, { text: string; className: string }> = {
  pass: { text: 'Pass', className: 'border-green-700 bg-green-50 text-green-900' },
  fail: { text: 'Fail', className: 'border-red-700 bg-red-50 text-red-900' },
  manual: { text: 'Manual', className: 'border-stone bg-sheet text-ink' },
};

// The self-audit page (DELIVERY_PLAN 4): every HEC and DOAJ checkpoint as a
// live assertion, recomputed on every load, and deposit status per article.
export default async function CompliancePage() {
  const r = await load<Report>('/admin/compliance');
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Compliance</h1>
      <p className="text-sm text-muted">
        Every checkpoint HEC and DOAJ apply (REQUIREMENTS §5.3 and §5.6), checked live. A nightly job also re-runs the
        publish gate on every published article and emails the Editor-in-Chief and Journal Managers on any drift.
      </p>
      <p className="font-sans text-sm" data-testid="compliance-summary">
        {r.summary.pass} pass · {r.summary.fail} fail · {r.summary.manual} checked by hand
      </p>
      <Table head={['Checkpoint', 'Source', 'State', 'Why']}>
        {r.checks.map((c) => (
          <tr key={c.key} className="border-b border-stone align-top">
            <td className="px-2 py-1">{c.requirement}</td>
            <td className="px-2 py-1 text-xs">{c.source}</td>
            <td className="px-2 py-1">
              <span className={`inline-block rounded border px-2 py-0.5 font-sans text-xs font-semibold ${STATE[c.state].className}`}>
                {STATE[c.state].text}
              </span>
            </td>
            <td className="px-2 py-1 text-sm">{c.reason}</td>
          </tr>
        ))}
      </Table>

      <h2 className="text-xl font-semibold">Deposits per article</h2>
      {r.articles.length === 0 ? (
        <p className="text-sm">Nothing published yet.</p>
      ) : (
        <Table head={['Article', 'Published', 'Crossref', 'Preservation', 'DOAJ', 'Open alerts']}>
          {r.articles.map((a) => (
            <tr key={a.id} className="border-b border-stone align-top">
              <td className="px-2 py-1">
                {a.title}
                <div className="text-xs text-muted">{a.doi ?? '—'}</div>
              </td>
              <td className="px-2 py-1">{formatDate(a.published_at)}</td>
              <td className="px-2 py-1">
                {a.crossref ? label(a.crossref) : 'None'}
                {a.crossref === 'succeeded' && <div className="text-xs">{a.doi_resolves ? 'DOI resolves' : 'DOI does not resolve yet'}</div>}
              </td>
              <td className="px-2 py-1">{a.preservation ? label(a.preservation) : 'None'}</td>
              <td className="px-2 py-1">{a.doaj ? 'Exported' : 'None'}</td>
              <td className="px-2 py-1 text-xs">{a.open_alerts.length ? a.open_alerts.join('; ') : '—'}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
