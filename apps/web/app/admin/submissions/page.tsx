import Link from 'next/link';
import { SUBMISSION_STAGES, type SubmissionStage } from '@agriome/shared';
import { Badge, Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  reference: string | null;
  title: string;
  stage: SubmissionStage;
  section_title: string;
  submitter: string;
  handling_editor: string | null;
  created_at: string;
  frozen_at: string | null;
  publication_blocked_at: string | null;
  misconduct_flagged_at: string | null;
}

export default async function AdminSubmissionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const qs = new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][]);
  const rows = await load<Row[]>(`/admin/submissions?${qs}`);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Submissions</h1>
      <form className="flex flex-wrap items-end gap-3 font-sans text-sm" method="get">
        <label>
          Reference, title or author
          <input name="q" defaultValue={sp.q} className="ml-2 rounded border border-stone px-2 py-1" />
        </label>
        <label>
          Stage
          <select name="stage" defaultValue={sp.stage ?? ''} className="ml-2 rounded border border-stone px-2 py-1">
            <option value="">Any</option>
            {SUBMISSION_STAGES.map((s) => (
              <option key={s} value={s}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Flag
          <select name="flag" defaultValue={sp.flag ?? ''} className="ml-2 rounded border border-stone px-2 py-1">
            <option value="">None</option>
            <option value="frozen">Frozen</option>
            <option value="blocked">Publication blocked</option>
            <option value="misconduct">Misconduct</option>
          </select>
        </label>
        <button className="rounded bg-field px-3 py-1 text-white">Filter</button>
      </form>
      <Table head={['Reference', 'Title', 'Section', 'Submitter', 'Stage', 'Created']}>
        {rows.map((s) => (
          <tr key={s.id} className="border-b border-stone">
            <td className="px-2 py-1">{s.reference ?? 'Draft'}</td>
            <td className="px-2 py-1">
              <Link href={`/admin/submissions/${s.id}`}>{s.title || 'Untitled draft'}</Link>
            </td>
            <td className="px-2 py-1">{s.section_title}</td>
            <td className="px-2 py-1">{s.submitter}</td>
            <td className="space-x-1 px-2 py-1">
              <Badge>{label(s.stage)}</Badge>
              {s.frozen_at && <Badge>frozen</Badge>}
              {s.publication_blocked_at && <Badge>blocked</Badge>}
              {s.misconduct_flagged_at && <Badge>misconduct</Badge>}
            </td>
            <td className="px-2 py-1">{formatDate(s.created_at)}</td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
