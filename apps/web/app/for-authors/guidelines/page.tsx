import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';
import { renderMarkdown } from '@/lib/markdown';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Submission guidelines' };

export default async function GuidelinesPage() {
  const page = await publicGet<{ title: string; body_markdown: string }>('/pages/author-guidelines');
  return (
    <PublicPage title={page.title} eyebrow="For authors">
      <p className="flex flex-wrap gap-4 font-sans text-sm">
        <Link href="/for-authors/article-types">Article types</Link>
        <Link href="/for-authors/submission-checklist">Submission checklist</Link>
        <Link href="/submit">Submit a manuscript</Link>
      </p>
      <div className="prose-jbi" dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body_markdown) }} />
    </PublicPage>
  );
}
