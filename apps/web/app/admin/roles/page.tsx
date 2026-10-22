import { redirect } from 'next/navigation';
import { Page } from '@/components/ui';
import { apiGet, requireUser } from '@/lib/server-api';
import { RolesAdmin, type SectionOption } from './roles-admin';

export const dynamic = 'force-dynamic';

export default async function RolesPage() {
  const me = await requireUser();
  if (!me.roles.some((r) => r.role === 'journal_manager' || r.role === 'site_admin')) redirect('/forbidden');
  const sections = (await apiGet<SectionOption[]>('/sections')).data ?? [];
  return (
    <Page title="Roles">
      <p className="text-sm text-muted">
        Grant reviewer and editorial roles. Section editors are scoped to one section per grant. Every change is
        written to the audit log.
      </p>
      <RolesAdmin sections={sections} />
    </Page>
  );
}
