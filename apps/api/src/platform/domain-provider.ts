import type { ApiEnv, DnsRecord } from '@jbi/shared';

// Who serves a journal's own domain (DOMAIN_PROVIDER):
//
//   vercel  the web app runs on Vercel, so the domain must be added to the
//           Vercel project. Vercel answers with what the journal's owner must
//           put in DNS: a TXT record proving the domain is theirs (only when
//           Vercel asks for one) and the A or CNAME record routing it to
//           Vercel. Vercel then issues the certificate.
//   caddy   everything on this server: the A record must resolve to
//           SERVER_IPS, and Caddy obtains the certificate on demand
//           (GET /platform/tls/ask).
//
// The journals' <slug>.<PLATFORM_DOMAIN> addresses are not added one by one:
// the platform's wildcard domain covers them.

export const DOMAIN_PROVIDER = Symbol('DOMAIN_PROVIDER');
export const FETCH = Symbol('FETCH');

export interface DomainState {
  // Usable: the provider routes it and can serve HTTPS for it.
  ok: boolean;
  records: DnsRecord[];
  // What to tell the journal's owner (a reason it is not ready yet), or null.
  message: string | null;
  // The DNS answer seen and the answer wanted (Caddy; empty for Vercel).
  resolved: string[];
  expected: string[];
}

export class DomainProviderError extends Error {
  constructor(
    message: string,
    // 409: the provider says the domain is someone else's.
    readonly status: 409 | 422 | 502,
  ) {
    super(message);
  }
}

export interface DomainProvider {
  readonly kind: 'caddy' | 'vercel';
  // Attach the domain; the records to create. Throws DomainProviderError
  // when the provider refuses it.
  add(domain: string): Promise<DomainState>;
  // Re-check (and for Vercel, ask it to verify) the domain.
  check(domain: string): Promise<DomainState>;
  // Detach the domain. A domain the provider no longer has is not an error.
  remove(domain: string): Promise<void>;
  // The records to show before the domain has been checked.
  instructions(domain: string): DnsRecord[];
}

export type DnsResolver = (domain: string) => Promise<string[]>;
export type Fetch = typeof fetch;

function serverIps(env: ApiEnv): string[] {
  return env.SERVER_IPS.split(',').map((s) => s.trim()).filter(Boolean);
}

// ------------------------------------------------------------------ caddy

export class CaddyDomainProvider implements DomainProvider {
  readonly kind = 'caddy' as const;

  constructor(
    private readonly env: ApiEnv,
    private readonly resolve: DnsResolver,
  ) {}

  instructions(domain: string): DnsRecord[] {
    return serverIps(this.env).map((ip) => ({ type: 'A', name: domain, value: ip, purpose: 'routing' }));
  }

  async add(domain: string): Promise<DomainState> {
    const expected = serverIps(this.env);
    return {
      ok: false,
      records: this.instructions(domain),
      message: expected.length
        ? `Create an A record for ${domain} pointing at ${expected.join(' and ')}. Once it resolves, the platform obtains its HTTPS certificate on the first visit.`
        : 'The platform has no server address configured yet (SERVER_IPS); ask the platform administrator.',
      resolved: [],
      expected,
    };
  }

  // Verified when the domain's A record resolves to one of this server's
  // addresses, and only to them.
  async check(domain: string): Promise<DomainState> {
    const expected = serverIps(this.env);
    let resolved: string[];
    try {
      resolved = await this.resolve(domain);
    } catch {
      resolved = [];
    }
    const ok = expected.length > 0 && resolved.length > 0 && resolved.every((ip) => expected.includes(ip));
    return {
      ok,
      records: this.instructions(domain),
      message: ok ? null : resolved.length ? `${domain} resolves to ${resolved.join(', ')}, not to this server.` : `${domain} does not resolve yet.`,
      resolved,
      expected,
    };
  }

  async remove(): Promise<void> {
    // Caddy keeps nothing per domain: once no journal holds it, the api
    // refuses its certificate.
  }
}

// ----------------------------------------------------------------- vercel

interface VercelProjectDomain {
  name: string;
  apexName: string;
  verified: boolean;
  verification?: { type: string; domain: string; value: string; reason: string }[];
}

interface VercelDomainConfig {
  misconfigured: boolean;
  configuredBy?: string | null;
  recommendedIPv4?: { rank: number; value: string[] }[];
  recommendedCNAME?: { rank: number; value: string }[];
}

// Vercel's documented defaults, used if a config answer lists none.
const VERCEL_A = '76.76.21.21';
const VERCEL_CNAME = 'cname.vercel-dns.com';

export class VercelDomainProvider implements DomainProvider {
  readonly kind = 'vercel' as const;

  constructor(
    private readonly env: ApiEnv,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  private get configured(): boolean {
    return Boolean(this.env.VERCEL_TOKEN && this.env.VERCEL_PROJECT_ID);
  }

  private async call<T>(method: string, path: string, body?: unknown, query: Record<string, string> = {}): Promise<{ status: number; data: T | null; error: string | null; code: string | null }> {
    const url = new URL(path, this.env.VERCEL_API_URL);
    if (this.env.VERCEL_TEAM_ID) url.searchParams.set('teamId', this.env.VERCEL_TEAM_ID);
    for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method,
        headers: { authorization: `Bearer ${this.env.VERCEL_TOKEN}`, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new DomainProviderError(`Vercel could not be reached: ${(error as Error).message}`, 502);
    }
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.ok) return { status: res.status, data: json as T, error: null, code: null };
    const err = (json as { error?: { message?: string; code?: string } } | null)?.error;
    return { status: res.status, data: null, error: err?.message ?? `Vercel answered ${res.status}`, code: err?.code ?? null };
  }

  private project(path = ''): string {
    return `/v9/projects/${encodeURIComponent(this.env.VERCEL_PROJECT_ID!)}/domains${path}`;
  }

  private underPlatform(domain: string): boolean {
    return domain === this.env.PLATFORM_DOMAIN || domain.endsWith(`.${this.env.PLATFORM_DOMAIN}`);
  }

  private notConfigured(domain: string): DomainState {
    return {
      ok: false,
      records: this.instructions(domain),
      message: 'Vercel is not configured on this server (VERCEL_TOKEN, VERCEL_PROJECT_ID): the domain is recorded but not attached to the web app yet.',
      resolved: [],
      expected: [],
    };
  }

  private wildcard(): DomainState {
    return { ok: true, records: [], message: `Served by the platform’s wildcard domain *.${this.env.PLATFORM_DOMAIN}.`, resolved: [], expected: [] };
  }

  // Before Vercel has answered: a CNAME for a subdomain, an A record for an
  // apex (a guess at which it is; the real answer replaces it on add).
  instructions(domain: string): DnsRecord[] {
    const apex = domain.split('.').length === 2;
    return [apex ? { type: 'A', name: domain, value: VERCEL_A, purpose: 'routing' } : { type: 'CNAME', name: domain, value: VERCEL_CNAME, purpose: 'routing' }];
  }

  async add(domain: string): Promise<DomainState> {
    if (this.underPlatform(domain)) return this.wildcard();
    if (!this.configured) return this.notConfigured(domain);
    const added = await this.call<VercelProjectDomain>('POST', `/v10/projects/${encodeURIComponent(this.env.VERCEL_PROJECT_ID!)}/domains`, { name: domain });
    let pd = added.data;
    if (!pd) {
      // Already on this project (a 400, or a 409 for "on this account"): fine.
      const existing = await this.call<VercelProjectDomain>('GET', this.project(`/${encodeURIComponent(domain)}`));
      if (existing.data) pd = existing.data;
      else if (added.status === 409 || added.status === 403) throw new DomainProviderError(`Vercel refused the domain: ${added.error}`, 409);
      else if (added.status === 400) throw new DomainProviderError(`Vercel refused the domain: ${added.error}`, 422);
      else throw new DomainProviderError(`Vercel could not add the domain: ${added.error}`, 502);
    }
    return this.state(domain, pd, null);
  }

  async check(domain: string): Promise<DomainState> {
    if (this.underPlatform(domain)) return this.wildcard();
    if (!this.configured) return this.notConfigured(domain);
    const got = await this.call<VercelProjectDomain>('GET', this.project(`/${encodeURIComponent(domain)}`));
    if (got.status === 404) return this.add(domain); // removed on Vercel's side: attach it again
    if (!got.data) throw new DomainProviderError(`Vercel could not be asked about the domain: ${got.error}`, 502);
    let pd = got.data;
    let reason: string | null = null;
    if (!pd.verified) {
      const verified = await this.call<VercelProjectDomain>('POST', this.project(`/${encodeURIComponent(domain)}/verify`));
      if (verified.data) pd = { ...pd, ...verified.data, verification: verified.data.verified ? [] : pd.verification };
      else reason = verified.error;
    }
    return this.state(domain, pd, reason);
  }

  async remove(domain: string): Promise<void> {
    if (this.underPlatform(domain) || !this.configured) return;
    const res = await this.call('DELETE', this.project(`/${encodeURIComponent(domain)}`));
    if (res.status !== 404 && res.error) throw new DomainProviderError(`Vercel could not remove the domain: ${res.error}`, 502);
  }

  // The records to create, from the project domain and Vercel's view of the
  // domain's DNS.
  private async state(domain: string, pd: VercelProjectDomain, reason: string | null): Promise<DomainState> {
    const config = await this.call<VercelDomainConfig>('GET', `/v6/domains/${encodeURIComponent(domain)}/config`, undefined, {
      projectIdOrName: this.env.VERCEL_PROJECT_ID!,
    });
    const cfg = config.data;
    const apex = pd.apexName === domain;
    const best = <T extends { rank: number }>(list: T[] | undefined) => [...(list ?? [])].sort((a, b) => a.rank - b.rank)[0];
    const routing: DnsRecord = apex
      ? { type: 'A', name: domain, value: best(cfg?.recommendedIPv4)?.value[0] ?? VERCEL_A, purpose: 'routing' }
      : { type: 'CNAME', name: domain, value: (best(cfg?.recommendedCNAME)?.value ?? VERCEL_CNAME).replace(/\.$/, ''), purpose: 'routing' };
    const proof: DnsRecord[] = pd.verified
      ? []
      : (pd.verification ?? []).map((v) => ({ type: v.type as DnsRecord['type'], name: v.domain, value: v.value, purpose: 'verification' as const }));
    const routed = cfg ? !cfg.misconfigured : false;
    const ok = pd.verified && routed;
    const why = [
      !pd.verified && (reason ?? 'Vercel is waiting for the TXT record that proves the domain is the journal’s.'),
      !routed && (cfg ? `Point ${domain} at Vercel with the ${routing.type} record below.` : `Vercel could not check the domain’s DNS: ${config.error}`),
    ].filter(Boolean);
    return { ok, records: [...proof, routing], message: ok ? null : why.join(' '), resolved: [], expected: [] };
  }
}

export function domainProviderFor(env: ApiEnv, resolve: DnsResolver, fetchFn: Fetch): DomainProvider {
  return env.DOMAIN_PROVIDER === 'caddy' ? new CaddyDomainProvider(env, resolve) : new VercelDomainProvider(env, fetchFn);
}
