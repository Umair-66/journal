import type { Metadata } from 'next';
import Link from 'next/link';
import type { SiteInfo } from '@agriome/shared';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Policies' };

// An index only. Each policy has its own URL (DOAJ scores a combined page
// lower); this page never repeats their text.
export default async function PoliciesPage() {
  const site = await publicGet<SiteInfo>('/site');
  return (
    <PublicPage title="Editorial policies">
      <ul className="space-y-2">
        {site.policies.map((p) => (
          <li key={p.slug}>
            <Link href={`/policies/${p.slug}`}>{p.title}</Link>
          </li>
        ))}
      </ul>
    </PublicPage>
  );
}
