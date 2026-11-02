import type { Metadata } from 'next';
import type { PlanView } from '@jbi/shared';
import { webEnv } from '@/lib/env';
import { tenantHeaders } from '@/lib/tenant';
import { StartForm } from './start-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Start a journal' };

// Public sign-up for a new journal (Phase 9): it starts in a free trial,
// and its owner gets an email with a link into the journal's /admin.
export default async function StartPage() {
  const res = await fetch(new URL('/platform/public/plans', webEnv().API_URL), { cache: 'no-store', headers: await tenantHeaders() });
  const { plans } = (await res.json()) as { plans: PlanView[] };
  return (
    <section className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <h1 className="text-3xl font-semibold">Start a journal</h1>
      <p>
        Create your journal now. It starts with a free trial of 30 days, with the full editorial workflow, its own public site and its own
        address. We email you a link to choose a password and set the journal up.
      </p>
      <StartForm plans={plans} />
    </section>
  );
}
