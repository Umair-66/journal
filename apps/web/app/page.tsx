import Link from 'next/link';
import { apiStatus } from '@/lib/api-status';
import { webEnv } from '@/lib/env';

// Every public page is server-rendered per request: Google Scholar and DOAJ
// crawl HTML, not JavaScript.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const status = await apiStatus(webEnv().API_URL);

  return (
    <section className="mx-auto max-w-4xl space-y-4 px-4 py-8">
      <h1 className="text-2xl font-semibold">AGRIOME — Journal of Agricultural Biosciences</h1>
      <p>Hello from the Agriome platform.</p>
      <p>
        <Link href="/submit">Submit a manuscript</Link> · <Link href="/login">Sign in</Link> ·{' '}
        <Link href="/register">Register as an author</Link>
      </p>
      <p className="text-sm text-muted">
        API status: <strong data-testid="api-status">{status}</strong>
      </p>
    </section>
  );
}
