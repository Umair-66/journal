import type { Metadata } from 'next';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Article types' };

interface ArticleTypeRow {
  article_type: string;
  label: string;
  min_words: number | null;
  max_words: number | null;
  abstract_words: number;
  notes: string | null;
}

function length(t: ArticleTypeRow): string {
  const fmt = (n: number) => n.toLocaleString('en-GB');
  if (t.min_words && t.max_words) return `${fmt(t.min_words)}–${fmt(t.max_words)} words`;
  if (t.max_words) return `Up to ${fmt(t.max_words)} words`;
  return '—';
}

export default async function ArticleTypesPage() {
  const types = await publicGet<ArticleTypeRow[]>('/article-types');
  return (
    <PublicPage title="Article types" eyebrow="For authors">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-stone text-left">
              <th scope="col" className="py-2 pr-4">Type</th>
              <th scope="col" className="py-2 pr-4">Length</th>
              <th scope="col" className="py-2 pr-4">Abstract</th>
              <th scope="col" className="py-2">Notes</th>
            </tr>
          </thead>
          <tbody>
            {types.map((t) => (
              <tr key={t.article_type} className="border-b border-stone align-top">
                <th scope="row" className="py-2 pr-4 text-left font-semibold">{t.label}</th>
                <td className="py-2 pr-4">{length(t)}</td>
                <td className="py-2 pr-4">Up to {t.abstract_words} words</td>
                <td className="py-2">{t.notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm">Titles and abstracts are in English, whatever the language of the full text.</p>
    </PublicPage>
  );
}
