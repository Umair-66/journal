import Link from 'next/link';
import { ROLE_NAMES, type RoleName } from '@agriome/shared';
import { AdminAction } from '@/components/admin-action';
import { Badge, Table, label } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface UserRow {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  affiliation: string | null;
  orcid: string | null;
  is_active: boolean;
  merged_into_id: string | null;
  board_listed_at: string | null;
  roles: { role: RoleName; section_id: number | null }[];
}

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
  const users = await load<UserRow[]>(`/admin/users?${qs}`);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Users</h1>
      <form className="flex flex-wrap items-end gap-3 font-sans text-sm" method="get">
        <label>
          Name, email or ORCID
          <input name="q" defaultValue={sp.q} className="ml-2 rounded border border-stone px-2 py-1" />
        </label>
        <label>
          Role
          <select name="role" defaultValue={sp.role ?? ''} className="ml-2 rounded border border-stone px-2 py-1">
            <option value="">Any</option>
            {ROLE_NAMES.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={sp.status ?? ''} className="ml-2 rounded border border-stone px-2 py-1">
            <option value="">Any</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="merged">Merged</option>
          </select>
        </label>
        <button className="rounded bg-field px-3 py-1 text-white">Search</button>
      </form>

      <AdminAction
        label="Create an account"
        path="/admin/users"
        fields={[
          { name: 'email', label: 'Email', type: 'email', required: true },
          { name: 'given_name', label: 'Given name', type: 'text', required: true },
          { name: 'family_name', label: 'Family name', type: 'text', required: true },
          { name: 'affiliation', label: 'Affiliation', type: 'text', required: true },
          { name: 'country', label: 'Country (2 letters)', type: 'text', required: true },
          { name: 'orcid', label: 'ORCID iD', type: 'text', required: true },
          { name: 'reviewing_interests', label: 'Reviewing interests (comma-separated)', type: 'list' },
        ]}
        extra={{ roles: [] }}
      />

      <Table head={['Name', 'Email', 'Roles', 'Status']}>
        {users.map((u) => (
          <tr key={u.id} className="border-b border-stone">
            <td className="px-2 py-1">
              <Link href={`/admin/users/${u.id}`}>
                {u.family_name}, {u.given_name}
              </Link>
              <div className="text-xs text-muted">{u.affiliation}</div>
            </td>
            <td className="px-2 py-1">{u.email}</td>
            <td className="px-2 py-1 text-xs">{u.roles.map((r) => label(r.role)).join(', ')}</td>
            <td className="px-2 py-1">
              <Badge>{u.merged_into_id ? 'merged' : u.is_active ? 'active' : 'suspended'}</Badge>
              {u.board_listed_at && <Badge>on board</Badge>}
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
