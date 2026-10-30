import { BOARD_ROLE_GROUPS } from '@agriome/shared';
import { AdminAction, type ActionField } from '@/components/admin-action';
import { AdminUpload } from '@/components/admin-upload';
import { Badge, Card } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Member {
  id: string;
  role_group: string;
  name: string;
  degrees: string | null;
  affiliation: string;
  country: string;
  orcid: string | null;
  expertise: string;
  bio: string;
  profile_url: string;
  photo_url: string | null;
  ord: number;
  visible: boolean;
}

function fields(m?: Member): ActionField[] {
  return [
    { name: 'role_group', label: 'Role', type: 'select', options: BOARD_ROLE_GROUPS.map((g) => ({ value: g, label: g })), defaultValue: m?.role_group },
    { name: 'name', label: 'Name as published (with title)', type: 'text', defaultValue: m?.name, required: true },
    { name: 'degrees', label: 'Degrees (PhD, MBBS…)', type: 'text', defaultValue: m?.degrees ?? '' },
    { name: 'affiliation', label: 'Affiliation', type: 'text', defaultValue: m?.affiliation },
    { name: 'country', label: 'Country', type: 'text', defaultValue: m?.country },
    { name: 'orcid', label: 'ORCID iD', type: 'text', defaultValue: m?.orcid ?? '' },
    { name: 'expertise', label: 'Expertise', type: 'text', defaultValue: m?.expertise },
    { name: 'bio', label: 'Short biography', type: 'textarea', defaultValue: m?.bio },
    { name: 'profile_url', label: 'Profile page (https://…)', type: 'text', defaultValue: m?.profile_url },
    { name: 'ord', label: 'Order', type: 'number', defaultValue: m?.ord ?? 0 },
  ];
}

// The public editorial board, kept here rather than derived from accounts
// (Phase 1R). Nobody is shown without written consent (REQUIREMENTS.md §11):
// new members start hidden.
export default async function AdminBoardPage() {
  const members = await load<Member[]>('/admin/board');
  const ids = members.map((m) => m.id);
  const moved = (i: number, by: number) => {
    const next = [...ids];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    return next;
  };
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Editorial board</h1>
      <p className="text-sm text-muted">
        What the public board page shows, in this order. A member is hidden until shown; show someone only once their
        written consent is on file. Which role groups form the editorial board and which the advisory board is for the
        Editor-in-Chief to confirm (R8).
      </p>
      <AdminAction label="Add a board member" path="/admin/board" fields={fields()} />
      {members.map((m, i) => (
        <Card key={m.id} title={`${m.name}${m.degrees ? `, ${m.degrees}` : ''}`}>
          <p className="font-sans text-sm">
            {m.role_group} · {m.affiliation || 'no affiliation'} {m.country && `(${m.country})`} · ORCID {m.orcid ?? '—'}{' '}
            {m.visible ? <Badge>shown</Badge> : <Badge>hidden</Badge>}
          </p>
          {m.photo_url && <p className="text-xs text-muted">Photo: {m.photo_url}</p>}
          <div className="flex flex-wrap gap-2">
            <AdminAction label="Edit" method="PATCH" path={`/admin/board/${m.id}`} fields={fields(m)} />
            {m.visible ? (
              <AdminAction label="Hide" method="PATCH" path={`/admin/board/${m.id}`} extra={{ visible: false }} />
            ) : (
              <AdminAction
                label="Show on the board"
                method="PATCH"
                path={`/admin/board/${m.id}`}
                extra={{ visible: true }}
                confirm="This person's written consent to be listed is on file."
              />
            )}
            <AdminUpload label="Photo" path={`/admin/board/${m.id}/photo`} accept=".png,.jpg,.jpeg" hint="PNG or JPEG, at most 2 MB." />
            {i > 0 && <AdminAction label="Move up" method="PUT" path="/admin/board/order" extra={{ ids: moved(i, -1) }} />}
            {i < members.length - 1 && <AdminAction label="Move down" method="PUT" path="/admin/board/order" extra={{ ids: moved(i, 1) }} />}
            <AdminAction label="Remove" method="DELETE" variant="danger" path={`/admin/board/${m.id}`} confirm="Remove this member from the board." />
          </div>
        </Card>
      ))}
      {members.length === 0 && <p className="text-muted">No board members yet.</p>}
    </section>
  );
}
