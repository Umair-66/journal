import { redirect } from 'next/navigation';
import { load, requireUser } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

// Most senior dashboard first.
const PREFERENCE = ['editor_in_chief', 'journal_manager', 'section_editor', 'reviewer', 'author'];

export default async function JournalHome() {
  await requireUser();
  const roles = await load<string[]>('/journal/roles');
  const first = PREFERENCE.find((r) => roles.includes(r));
  if (!first) redirect('/account');
  redirect(`/journal/${first}`);
}
