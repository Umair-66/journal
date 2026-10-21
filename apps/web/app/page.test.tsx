import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HomePage from './page';

describe('HomePage', () => {
  beforeEach(() => {
    vi.stubEnv('API_URL', 'http://api.test');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://web.test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('renders the masthead and a healthy api', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({ status: 'ok', service: 'api', time: new Date().toISOString() }),
      ),
    );
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toContain('AGRIOME — Journal of Agricultural Biosciences');
    expect(html).toContain('>ok<');
  });

  it('reports an unreachable api instead of failing to render', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('ECONNREFUSED'))));
    const html = renderToStaticMarkup(await HomePage());
    expect(html).toContain('>unreachable<');
  });
});
