import type { DomainView } from '@jbi/shared';
import { Badge } from './ui';

// One of a journal's domains: its state, why it is not ready, and the DNS
// records its owner must create (Vercel's TXT challenge and the A or CNAME
// record routing the domain to the web app; or, with Caddy, the A record to
// this server).
export function DomainStatus({ d }: { d: DomainView }) {
  const state = !d.check ? 'not checked' : d.check.ok ? 'verified' : 'not ready yet';
  return (
    <>
      <p>
        <strong>{d.domain}</strong> {d.primary && <Badge>primary</Badge>} <Badge>{state}</Badge>
      </p>
      {d.check?.message && (
        <p className="text-muted" data-testid="domain-message">
          {d.check.message}
        </p>
      )}
      {d.check && !d.check.ok && d.check.provider === 'caddy' && d.check.resolved.length > 0 && (
        <p className="text-muted">It resolves to {d.check.resolved.join(', ')}.</p>
      )}
      {d.dns.length > 0 && !d.check?.ok && (
        <table className="mt-2 w-full text-left text-xs" data-testid="dns-records">
          <thead>
            <tr>
              <th className="pr-3">Type</th>
              <th className="pr-3">Name</th>
              <th className="pr-3">Value</th>
              <th>For</th>
            </tr>
          </thead>
          <tbody>
            {d.dns.map((r) => (
              <tr key={`${r.type}-${r.name}-${r.value}`}>
                <td className="pr-3 font-mono">{r.type}</td>
                <td className="pr-3 font-mono break-all">{r.name}</td>
                <td className="pr-3 font-mono break-all">{r.value}</td>
                <td>{r.purpose === 'verification' ? 'proving the domain is yours' : 'pointing it at the journal'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
