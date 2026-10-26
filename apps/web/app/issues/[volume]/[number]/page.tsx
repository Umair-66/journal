import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { PublicIssue } from '@agriome/shared';
import { ArticleList, doiLink, PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';

type Params = Promise<{ volume: string; number: string }>;

async function loadIssue(params: Params): Promise<PublicIssue> {
  const { volume, number } = await params;
  if (!/^\d+$/.test(volume) || !/^\d+$/.test(number)) notFound();
  return publicGet<PublicIssue>(`/issues/${volume}/${number}`);
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const i = await loadIssue(params);
  return { title: `Vol. ${i.volume}, No. ${i.number} (${i.year})` };
}

export default async function IssuePage({ params }: { params: Params }) {
  const issue = await loadIssue(params);
  return (
    <PublicPage title={`Vol. ${issue.volume}, No. ${issue.number} (${issue.year})${issue.title ? ` — ${issue.title}` : ''}`} eyebrow="Issue">
      <p className="font-sans text-sm text-muted">
        Published {new Date(issue.published_at).toLocaleDateString('en-GB', { dateStyle: 'long' })}
        {issue.doi && <> · {doiLink(issue.doi)}</>}
      </p>
      <ArticleList articles={issue.articles} />
    </PublicPage>
  );
}
