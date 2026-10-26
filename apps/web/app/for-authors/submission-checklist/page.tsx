import type { Metadata } from 'next';
import Link from 'next/link';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Submission checklist' };

export default async function ChecklistPage() {
  const items = await publicGet<{ key: string; text: string }[]>('/checklist');
  return (
    <PublicPage title="Submission checklist" eyebrow="For authors">
      <p>When you submit, you confirm each of these statements:</p>
      <ol className="max-w-3xl list-decimal space-y-2 pl-6">
        {items.map((i) => (
          <li key={i.key}>{i.text}</li>
        ))}
      </ol>
      <p className="font-sans text-sm">
        <Link href="/submit">Submit a manuscript</Link>
      </p>
    </PublicPage>
  );
}
