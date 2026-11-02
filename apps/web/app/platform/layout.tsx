import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { requireUser } from '@/lib/server-api';

// /platform: the platform owner's portal (Phase 9). Platform admins only; the
// api refuses everyone else (403) whatever this page does.
export default async function PlatformLayout({ children }: { children: ReactNode }) {
  const me = await requireUser();
  if (!me.platform_admin) redirect('/forbidden');
  return (
    <div className="mx-auto max-w-6xl px-4 py-6">
      <nav aria-label="Platform admin" className="mb-4 flex flex-wrap gap-4 border-b border-stone pb-2 font-sans text-sm">
        <Link href="/platform" className="font-semibold">
          Dashboard
        </Link>
        <Link href="/platform/journals">Journals</Link>
        <Link href="/platform/audit">Audit</Link>
      </nav>
      {children}
    </div>
  );
}
