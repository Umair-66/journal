import { apiStatus } from '@/lib/api-status';
import { webEnv } from '@/lib/env';

// Every public page is server-rendered per request: Google Scholar and DOAJ
// crawl HTML, not JavaScript.
export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const status = await apiStatus(webEnv().API_URL);

  return (
    <main>
      <h1>AGRIOME — Journal of Agricultural Biosciences</h1>
      <p>Hello from the Agriome platform.</p>
      <p>
        API status: <strong data-testid="api-status">{status}</strong>
      </p>
    </main>
  );
}
