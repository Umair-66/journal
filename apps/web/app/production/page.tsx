import Link from 'next/link';
import { Badge, Page, Table, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  reference: string;
  title: string;
  stage: string;
  accepted_at: string;
  section_title: string;
  doi: string | null;
  has_galley: boolean | null;
  published_at: string | null;
  volume: number | null;
  issue: number | null;
  latest: { stage: string; version: number; author_response: string | null; editor_signed_off_at: string | null } | null;
}

function next(r: Row): string {
  if (r.stage === 'accepted') return 'Start production';
  if (!r.latest || r.latest.stage !== r.stage) return r.stage === 'copyediting' ? 'Upload the copyedit' : 'Upload the proof';
  if (r.latest.author_response === null) return 'Waiting for the author';
  if (r.latest.author_response === 'changes_requested') return 'Author asked for changes — upload a new version';
  if (r.stage === 'copyediting') return 'Copyedit approved — start proofreading';
  if (!r.latest.editor_signed_off_at) return 'Proof approved by the author — editor sign-off';
  return 'Publish the galley';
}

export default async function ProductionPage() {
  await requireUser();
  const rows = await load<Row[]>('/production');
  return (
    <Page title="Production">
      <Table head={['Reference', 'Title', 'Section', 'Stage', 'Next step', 'DOI']}>
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-stone align-top">
            <td className="px-2 py-1">{r.reference}</td>
            <td className="px-2 py-1">
              <Link href={`/production/${r.id}`}>{r.title}</Link>
            </td>
            <td className="px-2 py-1">{r.section_title}</td>
            <td className="px-2 py-1">
              <Badge>{label(r.stage)}</Badge>
            </td>
            <td className="px-2 py-1 text-sm">{r.stage === 'scheduled' ? (r.doi ? 'Ready to publish' : 'Place in an issue for a DOI') : next(r)}</td>
            <td className="px-2 py-1 text-xs">{r.doi ?? '—'}</td>
          </tr>
        ))}
      </Table>
      {rows.length === 0 && <p className="text-muted">Nothing in production.</p>}
      <p className="font-sans text-xs text-muted">Accepted {rows.length ? formatDate(rows[0]!.accepted_at) : ''}</p>
    </Page>
  );
}
