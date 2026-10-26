import Link from 'next/link';
import { DECISION_KINDS } from '@agriome/shared';
import { AdminAction } from '@/components/admin-action';
import { Alert, Badge, Card, Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';
import type { Section } from '@/lib/types';
import type { EditorSubmission } from '../../../editorial/submissions/[id]/types';

export const dynamic = 'force-dynamic';

type AdminView = EditorSubmission & {
  frozen: boolean;
  frozen_reason: string | null;
  publication_blocked: boolean;
  misconduct_flagged: boolean;
  misconduct_note: string | null;
};

export default async function AdminSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [s, sections, editors] = await Promise.all([
    load<AdminView>(`/admin/submissions/${id}`),
    load<Section[]>('/sections'),
    load<{ id: string; given_name: string; family_name: string }[]>('/admin/users?role=section_editor'),
  ]);
  const eics = await load<{ id: string; given_name: string; family_name: string }[]>('/admin/users?role=editor_in_chief');
  const editorOptions = [...editors, ...eics].map((e) => ({ value: e.id, label: `${e.given_name} ${e.family_name}` }));
  const base = `/admin/submissions/${s.id}`;

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{s.title || 'Untitled draft'}</h1>
      <p className="flex flex-wrap gap-2 font-sans text-sm">
        <span>{s.reference ?? 'Draft'}</span>
        <Badge>{label(s.stage)}</Badge>
        <span>{s.section?.title}</span>
        <span>Round {s.current_round}</span>
        {s.is_in_house && <Badge>in-house</Badge>}
      </p>
      {s.frozen && <Alert>Frozen: {s.frozen_reason}</Alert>}
      {s.publication_blocked && <Alert>Publication is blocked.</Alert>}
      {s.misconduct_flagged && <Alert kind="info">Flagged for misconduct: {s.misconduct_note}</Alert>}
      {s.stage !== 'incomplete' && (
        <p className="font-sans text-sm">
          <Link href={`/editorial/submissions/${s.id}`}>Open in the editorial workflow</Link>
        </p>
      )}

      <Card title="Administrative actions">
        <div className="flex flex-wrap gap-2">
          {s.frozen ? (
            <AdminAction label="Unfreeze" path={`${base}/unfreeze`} />
          ) : (
            <AdminAction label="Freeze" variant="danger" path={`${base}/freeze`} confirm="Nobody can change this submission until it is unfrozen." />
          )}
          <AdminAction label="Withdraw" variant="danger" path={`${base}/withdraw`} confirm="Withdrawal closes the submission and cancels open reviews." />
          <AdminAction
            label="Reassign"
            path={`${base}/reassign`}
            fields={[
              { name: 'section_id', label: 'Section', type: 'select', options: sections.map((x) => ({ value: String(x.id), label: x.title })), defaultValue: String(s.section?.id), numeric: true },
              { name: 'handling_editor_id', label: 'Handling editor', type: 'select', options: editorOptions, nullable: true },
            ]}
          />
          <AdminAction
            label="Override decision"
            variant="danger"
            path={`${base}/override-decision`}
            fields={[
              { name: 'decision', label: 'Decision', type: 'select', options: DECISION_KINDS.map((d) => ({ value: d, label: label(d) })) },
              { name: 'letter_to_author', label: 'Letter to the author', type: 'textarea', required: true },
            ]}
            confirm="This bypasses the workflow gates and is recorded as an override."
          />
          {s.publication_blocked ? (
            <AdminAction label="Unblock publication" path={`${base}/unblock-publication`} />
          ) : (
            <AdminAction label="Block publication" variant="danger" path={`${base}/block-publication`} />
          )}
          {s.misconduct_flagged ? (
            <AdminAction label="Clear misconduct flag" path={`${base}/clear-misconduct`} />
          ) : (
            <AdminAction label="Flag misconduct" variant="danger" path={`${base}/flag-misconduct`} />
          )}
        </div>
      </Card>

      <Card title="Decisions">
        {s.decisions.length === 0 && <p className="text-sm text-muted">None yet.</p>}
        {s.decisions.map((d, i) => (
          <p key={i} className="text-sm">
            Round {d.round_number} · {label(d.decision)} · {d.decided_by} · {formatDate(d.decided_at)}
            {d.internal_note && <span className="text-muted"> — {d.internal_note}</span>}
          </p>
        ))}
      </Card>

      <Card title="Audit trail">
        <Table head={['When', 'Action', 'By']}>
          {s.audit.map((e, i) => (
            <tr key={i} className="border-b border-stone">
              <td className="whitespace-nowrap px-2 py-1">{formatDate(e.occurred_at)}</td>
              <td className="px-2 py-1">{e.action}</td>
              <td className="px-2 py-1">{e.actor}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </section>
  );
}
