import { ROLE_NAMES, type RoleName } from '@agriome/shared';
import { AdminAction } from '@/components/admin-action';
import { ResetLinkAction } from '@/components/reset-link-action';
import { Badge, Card, Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';
import type { Section } from '@/lib/types';

export const dynamic = 'force-dynamic';

interface UserDetail {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  affiliation: string | null;
  country: string | null;
  orcid: string | null;
  degrees: string | null;
  reviewing_interests: string[] | null;
  is_active: boolean;
  suspended_at: string | null;
  suspended_reason: string | null;
  merged_into_id: string | null;
  board_listed_at: string | null;
  email_verified_at: string | null;
  mfa_enabled_at: string | null;
  created_at: string;
  roles: { role: RoleName; section_id: number | null }[];
  sessions: { id: string; created_at: string; last_seen_at: string; ip_address: string | null; user_agent: string | null }[];
}

interface Activity {
  id: string;
  occurred_at: string;
  action: string;
  actor: string;
  subject_type: string;
  subject_id: string;
  payload: Record<string, unknown>;
}

export default async function AdminUserPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [u, activity, sections] = await Promise.all([
    load<UserDetail>(`/admin/users/${id}`),
    load<Activity[]>(`/admin/users/${id}/activity`),
    load<Section[]>('/sections'),
  ]);
  const sectionTitle = (sid: number | null) => sections.find((s) => s.id === sid)?.title;
  const roleOptions = ROLE_NAMES.map((r) => ({ value: r, label: label(r) }));
  const sectionOptions = sections.map((s) => ({ value: String(s.id), label: s.title }));

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">
        {u.given_name} {u.family_name}
      </h1>
      <p className="flex flex-wrap gap-2 font-sans text-sm">
        <Badge>{u.merged_into_id ? 'merged' : u.is_active ? 'active' : 'suspended'}</Badge>
        {u.email_verified_at ? <Badge>email verified</Badge> : <Badge>email not verified</Badge>}
        {u.mfa_enabled_at && <Badge>MFA on</Badge>}
        {u.board_listed_at && <Badge>listed on the editorial board</Badge>}
      </p>
      {u.suspended_reason && <p className="text-sm">Suspended {formatDate(u.suspended_at)}: {u.suspended_reason}</p>}

      <Card title="Profile">
        <dl className="grid grid-cols-[10rem_1fr] gap-1 font-sans text-sm">
          <dt>Email</dt>
          <dd>{u.email}</dd>
          <dt>ORCID</dt>
          <dd>{u.orcid ?? '—'}</dd>
          <dt>Affiliation</dt>
          <dd>
            {u.affiliation ?? '—'} {u.country && `(${u.country})`}
          </dd>
          <dt>Degrees</dt>
          <dd>{u.degrees ?? '—'}</dd>
          <dt>Reviewing interests</dt>
          <dd>{u.reviewing_interests?.join(', ') || '—'}</dd>
          <dt>Created</dt>
          <dd>{formatDate(u.created_at)}</dd>
        </dl>
        <AdminAction
          label="Edit profile"
          method="PATCH"
          path={`/admin/users/${u.id}`}
          fields={[
            { name: 'given_name', label: 'Given name', type: 'text', defaultValue: u.given_name },
            { name: 'family_name', label: 'Family name', type: 'text', defaultValue: u.family_name },
            { name: 'affiliation', label: 'Affiliation', type: 'text', defaultValue: u.affiliation ?? '' },
            { name: 'country', label: 'Country', type: 'text', defaultValue: u.country ?? '' },
            { name: 'degrees', label: 'Degrees (shown on the board)', type: 'text', defaultValue: u.degrees ?? '' },
            { name: 'reviewing_interests', label: 'Reviewing interests', type: 'list', defaultValue: u.reviewing_interests ?? [] },
            {
              name: 'board_listed',
              label: 'List on the public editorial board (only with written consent on file)',
              type: 'checkbox',
              defaultValue: u.board_listed_at !== null,
            },
          ]}
        />
      </Card>

      <Card title="Roles">
        <ul className="space-y-2 text-sm">
          {u.roles.map((r) => (
            <li key={`${r.role}-${r.section_id}`} className="flex flex-wrap items-center gap-2">
              {label(r.role)}
              {r.section_id ? ` — ${sectionTitle(r.section_id)}` : ''}
              <AdminAction label="Revoke" method="DELETE" variant="danger" path={`/admin/users/${u.id}/roles`} extra={{ role: r.role, section_id: r.section_id }} />
            </li>
          ))}
        </ul>
        <AdminAction
          label="Grant a role"
          path={`/admin/users/${u.id}/roles`}
          fields={[
            { name: 'role', label: 'Role', type: 'select', options: roleOptions, defaultValue: 'reviewer' },
            { name: 'section_id', label: 'Section (section editors only)', type: 'select', options: sectionOptions, nullable: true, numeric: true },
          ]}
        />
      </Card>

      <Card title="Account">
        <div className="flex flex-wrap gap-2">
          {u.is_active ? (
            <AdminAction label="Suspend" variant="danger" path={`/admin/users/${u.id}/suspend`} confirm="Suspending ends every session at once." />
          ) : (
            !u.merged_into_id && <AdminAction label="Reactivate" path={`/admin/users/${u.id}/reactivate`} />
          )}
          <AdminAction label="Force password reset" variant="danger" path={`/admin/users/${u.id}/force-password-reset`} />
          <AdminAction label="Sign out everywhere" path={`/admin/users/${u.id}/revoke-sessions`} />
          <ResetLinkAction userId={u.id} />
          {!u.merged_into_id && (
            <AdminAction
              label="Merge into another account"
              variant="danger"
              path={`/admin/users/${u.id}/merge`}
              fields={[{ name: 'into_user_id', label: 'Account to keep (user id)', type: 'text', required: true }]}
              confirm="This account's submissions, reviews and roles move to the other account, and this one is deactivated."
            />
          )}
        </div>
        <p className="font-sans text-sm">{u.sessions.length} active session(s).</p>
      </Card>

      <Card title="Activity">
        <Table head={['When', 'Action', 'By', 'Subject', 'Detail']}>
          {activity.map((e) => (
            <tr key={e.id} className="border-b border-stone align-top">
              <td className="whitespace-nowrap px-2 py-1">{formatDate(e.occurred_at)}</td>
              <td className="px-2 py-1">{e.action}</td>
              <td className="px-2 py-1">{e.actor}</td>
              <td className="px-2 py-1 text-xs">
                {e.subject_type} {e.subject_id.slice(0, 8)}
              </td>
              <td className="max-w-md truncate px-2 py-1 font-mono text-xs">{JSON.stringify(e.payload)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </section>
  );
}
