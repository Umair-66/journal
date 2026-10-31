import type { Metadata } from 'next';
import { PUBLISHING_MODEL_LABELS, publishingModel, type SiteInfo } from '@jbi/shared';
import { PublicPage } from '@/components/articles';
import { confirmedOr, getSitePage, KeyValueTable, Markdown } from '@/components/site-page';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'About the journal' };

// The prototype's About page: Dr Chachar's text (site_pages "about"), then
// the journal information from the settings, "To be confirmed" until real.
export default async function AboutPage() {
  const [page, site] = await Promise.all([getSitePage('about'), publicGet<SiteInfo>('/site')]);
  const model = publishingModel(site.publishing_model);
  return (
    <PublicPage title={page.title} eyebrow="About this journal">
      <Markdown source={page.body_markdown} />
      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Journal information</h2>
        <KeyValueTable
          rows={[
            ['Journal', 'Journal of Bioscience Integration'],
            ['Abbreviation', 'JBI'],
            ['Publisher', confirmedOr(site.publisher_name)],
            ['ISSN (online)', confirmedOr(site.issn_online)],
            ['ISSN (print)', confirmedOr(site.issn_print)],
            ['Publication frequency', confirmedOr(site.publication_frequency)],
            ['Publishing model', PUBLISHING_MODEL_LABELS[model]],
          ]}
        />
      </section>
    </PublicPage>
  );
}
