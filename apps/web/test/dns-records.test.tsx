import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { DomainView } from '@jbi/shared';
import { DomainStatus } from '../components/dns-records';

// What a journal's admin sees for a domain added through Vercel: the TXT
// record proving it is theirs and the CNAME routing it, until verified.
describe('DomainStatus', () => {
  const pending: DomainView = {
    domain: 'journal.example.net',
    primary: false,
    check: {
      checked_at: '2026-11-15T10:00:00.000Z',
      ok: false,
      resolved: [],
      expected: [],
      provider: 'vercel',
      message: 'Vercel is waiting for the TXT record that proves the domain is the journal’s.',
    },
    dns: [
      { type: 'TXT', name: '_vercel.example.net', value: 'vc-domain-verify=journal.example.net,abc123', purpose: 'verification' },
      { type: 'CNAME', name: 'journal.example.net', value: 'cname.vercel-dns.com', purpose: 'routing' },
    ],
  };

  it('shows the verification and routing records, and why the domain is not ready', () => {
    const html = renderToStaticMarkup(<DomainStatus d={pending} />);
    expect(html).toContain('not ready yet');
    expect(html).toContain('Vercel is waiting for the TXT record');
    expect(html).toContain('_vercel.example.net');
    expect(html).toContain('vc-domain-verify=journal.example.net,abc123');
    expect(html).toContain('proving the domain is yours');
    expect(html).toContain('cname.vercel-dns.com');
    expect(html).toContain('pointing it at the journal');
  });

  it('hides the records once verified', () => {
    const html = renderToStaticMarkup(<DomainStatus d={{ ...pending, check: { ...pending.check!, ok: true, message: null } }} />);
    expect(html).toContain('verified');
    expect(html).not.toContain('dns-records');
  });
});
