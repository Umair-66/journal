import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseApiEnv } from '../config';
import { CROSSREF_SANDBOX_URL, HttpCrossrefClient, NotConfiguredError, NotConfiguredPreservationClient } from './clients';

// The real Crossref client is exercised against a stubbed fetch only: no test
// ever reaches Crossref.

const env = (extra: Record<string, string> = {}) => parseApiEnv({ ...process.env, ...extra });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HttpCrossrefClient', () => {
  it('uses the sandbox by default', () => {
    expect(new HttpCrossrefClient(env()).base).toBe(CROSSREF_SANDBOX_URL);
  });

  it('refuses to send or poll without credentials', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const client = new HttpCrossrefClient(env({ CROSSREF_USERNAME: '' }));
    await expect(client.submit('<x/>', 'b1')).rejects.toBeInstanceOf(NotConfiguredError);
    await expect(client.status('b1')).rejects.toBeInstanceOf(NotConfiguredError);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('posts the file to the sandbox deposit servlet and polls the submission log by batch id', async () => {
    const fetch = vi.fn(async (input: URL | string) =>
      String(input).includes('/servlet/deposit')
        ? new Response('<html><h2>SUCCESS</h2></html>')
        : new Response('<doi_batch_diagnostic status="completed"><record_diagnostic status="Success"><msg>Successfully added</msg></record_diagnostic></doi_batch_diagnostic>'),
    );
    vi.stubGlobal('fetch', fetch);
    const client = new HttpCrossrefClient(env({ CROSSREF_USERNAME: 'user', CROSSREF_PASSWORD: 'pass' }));
    await client.submit('<doi_batch/>', 'agriome-1');
    expect(String(fetch.mock.calls[0]![0])).toBe(`${CROSSREF_SANDBOX_URL}/servlet/deposit`);
    expect(await client.status('agriome-1')).toEqual({ state: 'success', message: 'Successfully added' });
    const poll = new URL(String(fetch.mock.calls[1]![0]));
    expect(poll.origin + poll.pathname).toBe(`${CROSSREF_SANDBOX_URL}/servlet/submissionDownload`);
    expect(poll.searchParams.get('doi_batch_id')).toBe('agriome-1');
  });

  it('treats an upload page without SUCCESS as a failed send', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>FAILURE: login</html>')));
    const client = new HttpCrossrefClient(env({ CROSSREF_USERNAME: 'user', CROSSREF_PASSWORD: 'pass' }));
    await expect(client.submit('<x/>', 'b')).rejects.toThrow(/refused the deposit/);
  });
});

describe('environment rules', () => {
  it('refuses the Crossref production service outside production', () => {
    expect(() => env({ NODE_ENV: 'development', CROSSREF_SANDBOX: 'false' })).toThrow(/CROSSREF_SANDBOX/);
  });

  it('refuses to skip the deposit checks in production', () => {
    expect(() => env({ NODE_ENV: 'production', PUBLISH_GATE_SKIP_DEPOSITS: 'true' })).toThrow(/PUBLISH_GATE_SKIP_DEPOSITS/);
  });
});

describe('preservation before a provider is contracted', () => {
  it('refuses every deposit as not configured', async () => {
    await expect(new NotConfiguredPreservationClient().deposit()).rejects.toBeInstanceOf(NotConfiguredError);
  });
});
