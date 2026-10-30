import { AdminAction, type ActionField } from '@/components/admin-action';
import { Badge, Card } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Announcement {
  id: string;
  title: string;
  body_markdown: string;
  published_on: string;
  visible: boolean;
}

function fields(a?: Announcement): ActionField[] {
  return [
    { name: 'title', label: 'Title', type: 'text', defaultValue: a?.title, required: true },
    { name: 'body_markdown', label: 'Text (markdown)', type: 'textarea', defaultValue: a?.body_markdown, required: true },
    { name: 'published_on', label: 'Date shown', type: 'date', defaultValue: a?.published_on },
  ];
}

export default async function AdminAnnouncementsPage() {
  const items = await load<Announcement[]>('/admin/announcements');
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Announcements</h1>
      <p className="text-sm text-muted">Journal updates on the public announcements page, newest first.</p>
      <AdminAction label="Post an announcement" path="/admin/announcements" fields={fields()} />
      {items.map((a) => (
        <Card key={a.id} title={a.title}>
          <p className="font-sans text-xs">
            {a.published_on} {a.visible ? <Badge>shown</Badge> : <Badge>hidden</Badge>}
          </p>
          <pre className="whitespace-pre-wrap font-sans text-sm">{a.body_markdown}</pre>
          <div className="flex flex-wrap gap-2">
            <AdminAction label="Edit" method="PATCH" path={`/admin/announcements/${a.id}`} fields={fields(a)} />
            <AdminAction
              label={a.visible ? 'Hide' : 'Show'}
              method="PATCH"
              path={`/admin/announcements/${a.id}`}
              extra={{ visible: !a.visible }}
            />
            <AdminAction label="Delete" method="DELETE" variant="danger" path={`/admin/announcements/${a.id}`} confirm="Delete this announcement." />
          </div>
        </Card>
      ))}
      {items.length === 0 && <p className="text-muted">No announcements yet.</p>}
    </section>
  );
}
