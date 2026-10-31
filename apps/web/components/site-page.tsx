import type { ReactNode } from 'react';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';
import { renderMarkdown } from '@/lib/markdown';

export interface SitePageData {
  slug: string;
  kind: string;
  title: string;
  body_markdown: string;
  updated_at: string;
}

export function getSitePage(slug: string): Promise<SitePageData> {
  return publicGet<SitePageData>(`/pages/${encodeURIComponent(slug)}`);
}

export function Markdown({ source }: { source: string }) {
  return <div className="prose-jbi" dangerouslySetInnerHTML={{ __html: renderMarkdown(source) }} />;
}

// The prototype's note box: a statement the reader should not miss.
export function Note({ children }: { children: ReactNode }) {
  return (
    <div role="note" className="max-w-3xl rounded border border-stone bg-wash p-4 font-sans text-sm">
      {children}
    </div>
  );
}

// A setting that is still a placeholder (bracketed text, the all-zero ISSN,
// blank) reads as "To be confirmed", as on the prototype's pages.
export function confirmedOr(value: string | null | undefined, fallback = 'To be confirmed'): string {
  const v = (value ?? '').trim();
  if (!v || /^\[.*\]$/.test(v) || v === '0000-0000') return fallback; // preflight-allow: recognises the placeholder
  return v;
}

export function KeyValueTable({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <div className="max-w-3xl overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b border-stone align-top">
              <th scope="row" className="py-2 pr-4 text-left font-semibold">{k}</th>
              <td className="py-2">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// A page from site_pages, as markdown, with optional content around it.
export async function SitePageView({ slug, eyebrow, before, after }: { slug: string; eyebrow: string; before?: ReactNode; after?: ReactNode }) {
  const page = await getSitePage(slug);
  return (
    <PublicPage title={page.title} eyebrow={eyebrow}>
      {before}
      <Markdown source={page.body_markdown} />
      {after}
    </PublicPage>
  );
}
