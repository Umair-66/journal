import type { Metadata } from 'next';
import type { SiteInfo } from '@jbi/shared';
import { PublicPage } from '@/components/articles';
import { getSitePage, Markdown } from '@/components/site-page';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Aims and scope' };

// Where the subject areas go in the page text; without the marker they
// follow it.
const AREAS_MARKER = '<!-- subject-areas -->';

export default async function AimsAndScopePage() {
  const [page, site] = await Promise.all([getSitePage('aims-and-scope'), publicGet<SiteInfo>('/site')]);
  const [before, after = ''] = page.body_markdown.split(AREAS_MARKER);
  return (
    <PublicPage title={page.title} eyebrow="About this journal">
      <Markdown source={before!} />
      {/* The nine subject areas (R2), from the sections table. */}
      <section className="space-y-4" aria-labelledby="subject-areas">
        <h2 id="subject-areas" className="text-xl font-semibold">Subject areas</h2>
        <div className="grid gap-6 sm:grid-cols-2">
          {site.sections.map((s) => (
            <div key={s.id} className="space-y-2">
              <h3 className="text-lg font-semibold">{s.title}</h3>
              {s.subtopics && s.subtopics.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {s.subtopics.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm">{s.scope}</p>
              )}
            </div>
          ))}
        </div>
      </section>
      {after.trim() && <Markdown source={after} />}
    </PublicPage>
  );
}
