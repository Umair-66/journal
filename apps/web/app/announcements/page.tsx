import type { Metadata } from 'next';
import type { PublicAnnouncement } from '@agriome/shared';
import { PublicPage } from '@/components/articles';
import { renderMarkdown } from '@/lib/markdown';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Journal updates' };

export default async function AnnouncementsPage() {
  const items = await publicGet<PublicAnnouncement[]>('/announcements');
  return (
    <PublicPage title="Journal updates" eyebrow="Announcements">
      {items.length === 0 && <p className="text-muted">No announcements yet.</p>}
      {items.map((a) => (
        <section key={a.id} className="space-y-2 border-b border-stone pb-4">
          <h2 className="text-xl font-semibold">{a.title}</h2>
          <p className="font-sans text-xs text-muted">
            <time dateTime={a.published_on}>{new Date(a.published_on).toLocaleDateString('en-GB', { dateStyle: 'long' })}</time>
          </p>
          <div className="prose-agriome" dangerouslySetInnerHTML={{ __html: renderMarkdown(a.body_markdown) }} />
        </section>
      ))}
    </PublicPage>
  );
}
