import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';
import { renderMarkdown } from '@/lib/markdown';

export const dynamic = 'force-dynamic';

interface Page {
  title: string;
  kind: string;
  body_markdown: string;
  updated_at: string;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await publicGet<Page>(`/pages/${encodeURIComponent((await params).slug)}`);
  return { title: page.title };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const page = await publicGet<Page>(`/pages/${encodeURIComponent((await params).slug)}`);
  if (page.kind !== 'policy') notFound();
  return (
    <PublicPage title={page.title} eyebrow="Policy">
      <div className="prose-agriome" dangerouslySetInnerHTML={{ __html: renderMarkdown(page.body_markdown) }} />
      <p className="font-sans text-xs text-muted">
        Last updated {new Date(page.updated_at).toLocaleDateString('en-GB', { dateStyle: 'long' })}
      </p>
    </PublicPage>
  );
}
