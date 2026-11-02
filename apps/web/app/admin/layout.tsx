import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireUser } from '@/lib/server-api';

const SECTIONS = [
  ['/admin/users', 'Users'],
  ['/admin/submissions', 'Submissions'],
  ['/admin/articles', 'Published articles'],
  ['/admin/issues', 'Issues'],
  ['/admin/board', 'Board'],
  ['/admin/announcements', 'Announcements'],
  ['/admin/messages', 'Messages'],
  ['/admin/config', 'Configuration'],
  ['/admin/audit', 'Audit log'],
  ['/admin/compliance', 'Compliance'],
  ['/admin/billing', 'Plan and domains'],
] as const;

// Site admins and Journal Managers only. The api refuses everyone else (403)
// whatever this page does; this only keeps others from seeing an empty shell.
export default async function AdminLayout({ children }: { children: ReactNode }) {
  const me = await requireUser();
  if (!me.roles.some((r) => r.role === 'site_admin' || r.role === 'journal_manager')) redirect('/forbidden');
  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <nav aria-label="Admin" className="mb-4 flex flex-wrap gap-4 border-b border-stone pb-2 font-sans text-sm">
        <Link href="/admin" className="font-semibold">
          Admin
        </Link>
        {SECTIONS.map(([href, label]) => (
          <Link key={href} href={href}>
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
