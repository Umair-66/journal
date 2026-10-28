import 'server-only';
import { scholarTags, type PublicArticle, type ScholarTag } from '@agriome/shared';
import { webEnv } from './env';
import { siteInfo } from './public-api';

// Google Scholar tags, built by the same function the publish gate checks.
export async function articleScholarTags(a: PublicArticle): Promise<ScholarTag[]> {
  const site = await siteInfo();
  return scholarTags({
    ...a,
    pdf_url: a.galley_url,
    abstract_html_url: `${webEnv().NEXT_PUBLIC_SITE_URL}/articles/${a.slug}`,
    issn_online: site?.issn_online ?? null,
    issn_print: site?.issn_print ?? null,
  });
}

// Next's metadata API renders "other" as <meta name content> in <head>; a
// repeated tag (citation_author) is an array, emitted in order.
export function asMetaOther(tags: ScholarTag[]): Record<string, string | string[]> {
  const other: Record<string, string | string[]> = {};
  for (const [name, content] of tags) {
    const prev = other[name];
    other[name] = prev === undefined ? content : [...(Array.isArray(prev) ? prev : [prev]), content];
  }
  return other;
}

