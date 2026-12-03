import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { middleware, platformHosts } from '../middleware';

// The tenant middleware as it runs on Vercel: the host comes from
// X-Forwarded-Host, /api/* and /oai are proxied to API_URL with the
// journal's host and the visitor's address vouched for by WEB_PROXY_SECRET.

const env = { ...process.env };
beforeEach(() => {
  process.env.API_URL = 'https://api.jbi-platform.example';
  process.env.PLATFORM_DOMAIN = 'jbi-platform.example';
  process.env.PLATFORM_HOSTS = 'www.jbi-platform.example,jbi-web.vercel.app';
  process.env.WEB_PROXY_SECRET = 's'.repeat(40);
});
afterEach(() => {
  process.env = { ...env };
});

function run(url: string, headers: Record<string, string>) {
  const res = middleware(new NextRequest(url, { headers }));
  const forwarded = (name: string) => res.headers.get(`x-middleware-request-${name}`);
  return { res, rewrite: res.headers.get('x-middleware-rewrite'), forwarded };
}

describe('the /api proxy', () => {
  it('sends a custom domain’s /api calls to the api, naming the host and the visitor, with the secret', () => {
    const { rewrite, forwarded } = run('https://journal-of-soils.org/api/auth/me?x=1', {
      host: 'journal-of-soils.org',
      'x-forwarded-host': 'journal-of-soils.org',
      'x-real-ip': '198.51.100.9',
      'x-forwarded-for': '198.51.100.9',
    });
    expect(rewrite).toBe('https://api.jbi-platform.example/auth/me?x=1');
    expect(forwarded('x-jbi-host')).toBe('journal-of-soils.org');
    expect(forwarded('x-forwarded-host')).toBe('journal-of-soils.org');
    expect(forwarded('x-jbi-client-ip')).toBe('198.51.100.9');
    expect(forwarded('x-jbi-proxy-secret')).toBe('s'.repeat(40));
    expect(forwarded('x-journal')).toBeNull();
  });

  it('serves a wildcard subdomain the same way: the api resolves the journal from it', () => {
    const { rewrite, forwarded } = run('https://soil.jbi-platform.example/api/public/journal', {
      host: 'soil.jbi-platform.example',
      'x-forwarded-host': 'soil.jbi-platform.example:443',
    });
    expect(rewrite).toBe('https://api.jbi-platform.example/public/journal');
    expect(forwarded('x-jbi-host')).toBe('soil.jbi-platform.example');
    expect(forwarded('x-journal')).toBeNull();
  });

  it('proxies /oai, where harvesters expect it', () => {
    expect(run('https://journal-of-soils.org/oai?verb=Identify', { host: 'journal-of-soils.org' }).rewrite).toBe(
      'https://api.jbi-platform.example/oai?verb=Identify',
    );
  });

  it('drops proxy headers a browser sends, so nobody can claim another host or address', () => {
    const { forwarded } = run('https://journal-of-soils.org/api/auth/me', {
      host: 'journal-of-soils.org',
      'x-jbi-host': 'other-journal.org',
      'x-jbi-client-ip': '10.0.0.1',
      'x-jbi-proxy-secret': 'guess',
      'x-journal': 'jbi',
    });
    expect(forwarded('x-jbi-host')).toBe('journal-of-soils.org');
    expect(forwarded('x-jbi-client-ip')).toBeNull();
    expect(forwarded('x-jbi-proxy-secret')).toBe('s'.repeat(40));
    expect(forwarded('x-journal')).toBeNull();
  });

  it('leaves pages alone: no rewrite, and no secret in the headers pages see', () => {
    const { rewrite, forwarded } = run('https://journal-of-soils.org/articles/x', { host: 'journal-of-soils.org', 'x-jbi-proxy-secret': 'guess' });
    expect(rewrite).toBeNull();
    expect(forwarded('x-jbi-proxy-secret')).toBeNull();
    expect(forwarded('x-path')).toBe('/articles/x');
  });
});

describe('the platform’s own hosts', () => {
  it('names the journal from ?journal= on the platform domain and remembers it', () => {
    const { res, forwarded, rewrite } = run('https://jbi-platform.example/api/public/journal?journal=soil', { host: 'jbi-platform.example' });
    expect(rewrite).toBe('https://api.jbi-platform.example/public/journal?journal=soil');
    expect(forwarded('x-journal')).toBe('soil');
    expect(res.cookies.get('jbi_journal')?.value).toBe('soil');
  });

  it('falls back to the project’s own vercel.app addresses when PLATFORM_HOSTS leaves them out', () => {
    const hosts = platformHosts({
      PLATFORM_DOMAIN: 'jbi-platform.example',
      VERCEL_PROJECT_PRODUCTION_URL: 'journal-three-khaki.vercel.app',
      VERCEL_URL: 'journal-k30me7912-umair-f2ea.vercel.app',
    });
    expect(hosts.has('journal-three-khaki.vercel.app')).toBe(true);
    expect(hosts.has('journal-k30me7912-umair-f2ea.vercel.app')).toBe(true);
    expect(hosts.has('jbi-platform.example')).toBe(true);
    // Not set (local, CI): nothing extra.
    expect([...platformHosts({ PLATFORM_DOMAIN: 'localhost' })].sort()).toEqual(['127.0.0.1', 'localhost']);

    process.env.PLATFORM_HOSTS = '';
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'journal-three-khaki.vercel.app';
    const { forwarded } = run('https://journal-three-khaki.vercel.app/login?journal=jbi', { host: 'journal-three-khaki.vercel.app' });
    expect(forwarded('x-journal')).toBe('jbi');
  });

  it('treats PLATFORM_HOSTS (the vercel.app URL) as the platform too', () => {
    const { forwarded } = run('https://jbi-web.vercel.app/login', { host: 'jbi-web.vercel.app', cookie: 'jbi_journal=soil' });
    expect(forwarded('x-journal')).toBe('soil');
  });
});
