import type { Metadata } from 'next';
import type { SiteInfo } from '@agriome/shared';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';
import { renderMarkdown } from '@/lib/markdown';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Aims and scope' };

export default async function AimsAndScopePage() {
  const [page, site] = await Promise.all([
    publicGet<{ title: string; body_markdown: string }>('/pages/aims-and-scope'),
    publicGet<SiteInfo>('/site'),
  ]);
  return (
    <PublicPage title={page.title} eyebrow="About the journal">
      <div className="prose-agriome" dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body_markdown) }} />
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Sections</h2>
        <dl className="max-w-3xl space-y-3">
          {site.sections.map((s) => (
            <div key={s.id}>
              <dt className="font-semibold">{s.title}</dt>
              <dd>{s.scope}</dd>
            </div>
          ))}
        </dl>
      </section>
    </PublicPage>
  );
}
