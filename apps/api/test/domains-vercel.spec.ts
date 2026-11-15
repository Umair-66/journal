import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseApiEnv } from '../src/config';
import { VercelDomainProvider } from '../src/platform/domain-provider';
import { PlatformService } from '../src/platform/platform.service';
import { createTestApp, createUser, login, loginAs, uniqueEmail, type TestApp } from './helpers';

// DOMAIN_PROVIDER=vercel: a journal's own domain is added to the Vercel
// project through Vercel's REST api, its verification records are stored
// and shown, it is verified on request and by the jobs, and it is detached
// when removed. Vercel is a local mock that records every call.

interface Call {
  method: string;
  path: string;
  query: URLSearchParams;
  auth: string | undefined;
  body: unknown;
}

const calls: Call[] = [];
// The mock's view of each domain.
const domains = new Map<string, { verified: boolean; txt: boolean; routed: boolean }>();
const elsewhere = new Set<string>(); // on another Vercel project
let server: Server;

const apex = (name: string) => name.split('.').slice(-2).join('.');
const projectDomain = (name: string) => {
  const d = domains.get(name)!;
  return {
    name,
    apexName: apex(name),
    projectId: 'prj_test',
    verified: d.verified,
    ...(d.verified ? {} : { verification: [{ type: 'TXT', domain: `_vercel.${apex(name)}`, value: `vc-domain-verify=${name},c0ffee`, reason: 'pending_domain_verification' }] }),
  };
};

function startMock(): Promise<string> {
  server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const url = new URL(req.url!, 'http://mock');
      calls.push({ method: req.method!, path: url.pathname, query: url.searchParams, auth: req.headers.authorization, body: raw ? JSON.parse(raw) : undefined });
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      const fail = (status: number, code: string, message: string) => send(status, { error: { code, message } });
      let m: RegExpMatchArray | null;
      if (req.method === 'POST' && url.pathname === '/v10/projects/prj_test/domains') {
        const name = (JSON.parse(raw) as { name: string }).name;
        if (elsewhere.has(name)) return fail(409, 'domain_already_in_use', 'The domain is already assigned to another Vercel project');
        if (domains.has(name)) return fail(400, 'domain_already_exists', 'The domain already exists on the project');
        domains.set(name, { verified: false, txt: false, routed: false });
        return send(200, projectDomain(name));
      }
      if ((m = url.pathname.match(/^\/v9\/projects\/prj_test\/domains\/([^/]+)\/verify$/)) && req.method === 'POST') {
        const d = domains.get(m[1]!);
        if (!d) return fail(404, 'not_found', 'Project domain not found');
        if (!d.txt) return fail(400, 'missing_txt_record', 'The domain does not have a TXT record that attempts to verify the project domain');
        d.verified = true;
        return send(200, projectDomain(m[1]!));
      }
      if ((m = url.pathname.match(/^\/v9\/projects\/prj_test\/domains\/([^/]+)$/))) {
        if (!domains.has(m[1]!)) return fail(404, 'not_found', 'Project domain not found');
        if (req.method === 'DELETE') {
          domains.delete(m[1]!);
          return send(200, {});
        }
        return send(200, projectDomain(m[1]!));
      }
      if ((m = url.pathname.match(/^\/v6\/domains\/([^/]+)\/config$/))) {
        const routed = domains.get(m[1]!)?.routed ?? false;
        return send(200, {
          acceptedChallenges: ['http-01'],
          configuredBy: routed ? 'CNAME' : null,
          misconfigured: !routed,
          recommendedCNAME: [{ rank: 2, value: 'cname.vercel-dns.com.' }, { rank: 1, value: 'd1d4fc829fe7bc7c.vercel-dns-017.com.' }],
          recommendedIPv4: [{ rank: 1, value: ['76.76.21.21'] }],
        });
      }
      fail(404, 'not_found', `no route ${req.method} ${url.pathname}`);
    });
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)));
}

let t: TestApp;
let admin: Awaited<ReturnType<typeof loginAs>>['agent'];
const saved = { ...process.env };
const slug = () => `vd-${randomBytes(3).toString('hex')}`;
const code = () => `V${randomBytes(3).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, 'Q')}`.slice(0, 7);

async function owner() {
  const body = { name: 'Journal of Vercel Domains', slug: slug(), short_code: code(), plan: 'starter', owner_email: uniqueEmail('owner'), owner_given_name: 'Vee', owner_family_name: 'Owner' };
  const j = { ...body, ...(await admin.post('/platform/journals').send(body).expect(201)).body } as typeof body & { id: string };
  const user = await createUser(t.db, { roles: ['journal_manager', 'site_admin'], journal: j.slug, mfa: true });
  const agent = await login(t, user);
  const as = (req: ReturnType<typeof agent.get>) => req.set('x-journal', j.slug);
  return { j, agent, as };
}

beforeAll(async () => {
  const url = await startMock();
  Object.assign(process.env, { DOMAIN_PROVIDER: 'vercel', VERCEL_TOKEN: 'tok_test', VERCEL_PROJECT_ID: 'prj_test', VERCEL_TEAM_ID: 'team_test', VERCEL_API_URL: url });
  t = await createTestApp();
  ({ agent: admin } = await loginAs(t, { roles: ['platform_admin'] }));
});
afterAll(async () => {
  process.env = { ...saved };
  await t.close();
  await new Promise((ok) => server.close(ok));
});
beforeEach(() => {
  calls.length = 0;
});

describe('a journal’s own domain on Vercel', () => {
  it('is added to the Vercel project, and the TXT and CNAME records to create are shown', async () => {
    const { as, agent } = await owner();
    const domain = `${slug()}.example.net`;
    await as(agent.post('/admin/domains')).send({ domain }).expect(204);

    const add = calls.find((c) => c.method === 'POST' && c.path === '/v10/projects/prj_test/domains')!;
    expect(add.body).toEqual({ name: domain });
    expect(add.auth).toBe('Bearer tok_test');
    expect(add.query.get('teamId')).toBe('team_test');

    const listed = (await as(agent.get('/admin/domains')).expect(200)).body as { domain: string; check: { ok: boolean; provider: string; message: string }; dns: unknown[] }[];
    const d = listed.find((x) => x.domain === domain)!;
    expect(d.check).toMatchObject({ ok: false, provider: 'vercel' });
    expect(d.check.message).toMatch(/TXT record/);
    expect(d.dns).toEqual([
      { type: 'TXT', name: '_vercel.example.net', value: `vc-domain-verify=${domain},c0ffee`, purpose: 'verification' },
      // rank 1, without the trailing dot
      { type: 'CNAME', name: domain, value: 'd1d4fc829fe7bc7c.vercel-dns-017.com', purpose: 'routing' },
    ]);
  });

  it('verifies once the TXT record and the CNAME are in place; only then can it be primary', async () => {
    const { j, as, agent } = await owner();
    const domain = `${slug()}.example.net`;
    await as(agent.post('/admin/domains')).send({ domain }).expect(204);

    let res = (await as(agent.post(`/admin/domains/${domain}/verify`)).expect(200)).body;
    expect(res.check.ok).toBe(false);
    expect(res.check.message).toContain('does not have a TXT record');
    await as(agent.post(`/admin/domains/${domain}/primary`)).expect(422);

    domains.get(domain)!.txt = true; // TXT in place, CNAME not yet
    res = (await as(agent.post(`/admin/domains/${domain}/verify`)).expect(200)).body;
    expect(res.check.ok).toBe(false);
    expect(res.check.message).toContain(`Point ${domain} at Vercel with the CNAME record`);
    expect(res.dns.map((r: { type: string }) => r.type)).toEqual(['CNAME']);

    domains.get(domain)!.routed = true;
    res = (await as(agent.post(`/admin/domains/${domain}/verify`)).expect(200)).body;
    expect(res.check).toMatchObject({ ok: true, message: null });
    await as(agent.post(`/admin/domains/${domain}/primary`)).expect(204);
    expect((await t.db.one<{ primary_domain: string }>('SELECT primary_domain FROM journals WHERE id = $1', [j.id]))!.primary_domain).toBe(domain);
    // The journal now answers there.
    expect((await t.http().get('/public/journal').set('Host', domain).expect(200)).body.slug).toBe(j.slug);
  });

  it('gives an apex domain an A record', async () => {
    const { as, agent } = await owner();
    const domain = `${slug()}.org`;
    await as(agent.post('/admin/domains')).send({ domain }).expect(204);
    const d = ((await as(agent.get('/admin/domains')).expect(200)).body as { domain: string; dns: { type: string; value: string }[] }[]).find((x) => x.domain === domain)!;
    expect(d.dns.at(-1)).toEqual({ type: 'A', name: domain, value: '76.76.21.21', purpose: 'routing' });
  });

  it('is refused, and not kept, when another Vercel project holds it', async () => {
    const { j, as, agent } = await owner();
    const domain = `${slug()}.example.net`;
    elsewhere.add(domain);
    const res = await as(agent.post('/admin/domains')).send({ domain }).expect(409);
    expect(res.body.message).toContain('already assigned to another Vercel project');
    expect((await t.db.one<{ extra_domains: string[] }>('SELECT extra_domains FROM journals WHERE id = $1', [j.id]))!.extra_domains).not.toContain(domain);
    expect(await t.db.one(`SELECT payload->>'domain' AS d FROM audit_events WHERE journal_id = $1 AND action = 'platform.domain_refused'`, [j.id])).toEqual({ d: domain });
  });

  it('accepts a domain already on this project (added again after a failure)', async () => {
    const { as, agent } = await owner();
    const domain = `${slug()}.example.net`;
    domains.set(domain, { verified: false, txt: false, routed: false });
    await as(agent.post('/admin/domains')).send({ domain }).expect(204);
  });

  it('is detached from the Vercel project when removed', async () => {
    const { as, agent } = await owner();
    const domain = `${slug()}.example.net`;
    await as(agent.post('/admin/domains')).send({ domain }).expect(204);
    await as(agent.delete(`/admin/domains/${domain}`)).expect(204);
    expect(calls.some((c) => c.method === 'DELETE' && c.path === `/v9/projects/prj_test/domains/${domain}`)).toBe(true);
    expect(domains.has(domain)).toBe(false);
  });

  it('is checked again by the jobs until Vercel says it is ready', async () => {
    const { j, as, agent } = await owner();
    const domain = `${slug()}.example.net`;
    await as(agent.post('/admin/domains')).send({ domain }).expect(204);
    Object.assign(domains.get(domain)!, { txt: true, routed: true });
    // Checked a while ago: due again.
    await t.db.query(`UPDATE domain_checks SET checked_at = now() - interval '10 minutes' WHERE journal_id = $1 AND domain = $2`, [j.id, domain]);
    await t.app.get(PlatformService).sweepDomains(new Date(), 10_000);
    expect(await t.db.one('SELECT ok, provider FROM domain_checks WHERE journal_id = $1 AND domain = $2', [j.id, domain])).toEqual({ ok: true, provider: 'vercel' });
    // The journal's wildcard subdomain is never sent to Vercel.
    expect(calls.some((c) => c.path.includes(`${j.slug}.platform.test`))).toBe(false);
  });
});

describe('VercelDomainProvider without credentials', () => {
  const env = { ...parseApiEnv(process.env), DOMAIN_PROVIDER: 'vercel' as const, VERCEL_TOKEN: undefined, VERCEL_PROJECT_ID: undefined, PLATFORM_DOMAIN: 'platform.test' };

  it('records the domain without calling Vercel, and says so', async () => {
    const fetchSpy = vi.fn();
    const state = await new VercelDomainProvider(env, fetchSpy).add('journal.example.net');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(state).toMatchObject({ ok: false, records: [{ type: 'CNAME', name: 'journal.example.net', value: 'cname.vercel-dns.com' }] });
    expect(state.message).toContain('Vercel is not configured');
  });

  it('treats the platform’s subdomains as the wildcard’s: ready, nothing to call', async () => {
    const fetchSpy = vi.fn();
    const state = await new VercelDomainProvider({ ...env, VERCEL_TOKEN: 'x', VERCEL_PROJECT_ID: 'p' }, fetchSpy).check('soil.platform.test');
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(state.ok).toBe(true);
  });
});
