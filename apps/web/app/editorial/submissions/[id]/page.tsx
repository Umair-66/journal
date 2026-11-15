import { ARTICLE_TYPE_LABELS, DECLARATION_LABELS } from '@jbi/shared';
import { Badge, Card, Page, Table, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';
import {
  Assignments,
  DecisionPanel,
  DeskReject,
  EditorFiles,
  ReviewerSearch,
  SendToReview,
  Similarity,
} from './panels';
import { HandlingEditor, InviteByEmail, Notes } from './team-panels';
import type { EditorSubmission } from './types';

export const dynamic = 'force-dynamic';

export default async function EditorSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  // The HEC export carries every reviewer's identity: EiC and Journal
  // Managers only, as the api enforces (403 for anyone else).
  const canExport = me.roles.some((r) => r.role === 'editor_in_chief' || r.role === 'journal_manager');
  const { id } = await params;
  const s = await load<EditorSubmission>(`/editorial/submissions/${id}`);
  const screening = s.stage === 'submitted' || s.stage === 'with_editor' || s.stage === 'screening';
  const reviewing = s.stage === 'under_review';
  const assignable = screening || reviewing || s.stage === 'revision_requested';

  return (
    <Page title={s.title}>
      <p className="flex flex-wrap gap-3 text-sm">
        <span>{s.reference}</span>
        <Badge>{label(s.stage)}</Badge>
        {s.is_in_house && <Badge>in-house</Badge>}
        <span>
          {s.section.title}
          {s.subtopic ? ` — ${s.subtopic}` : ''}
        </span>
        <span>{ARTICLE_TYPE_LABELS[s.article_type]}</span>
        <span>Round {s.current_round}</span>
        <span>Submitted {formatDate(s.submitted_at)}</span>
      </p>

      {s.withdrawn_at && (
        <Card title="Withdrawn">
          <p className="text-sm">
            {formatDate(s.withdrawn_at)}: {s.withdrawal_reason}
          </p>
        </Card>
      )}

      <Card title="Handling editor">
        <HandlingEditor submission={s} canAssign={assignable} />
      </Card>

      {screening && (
        <Card title="Screening">
          <Similarity submission={s} />
          <SendToReview submission={s} />
          <DeskReject submission={s} />
        </Card>
      )}

      {(reviewing || s.assignments.length > 0) && (
        <Card title="Reviewers">
          <Assignments submission={s} />
          {reviewing && <ReviewerSearch submission={s} />}
          {reviewing && <InviteByEmail submission={s} />}
        </Card>
      )}

      {/* Accepting needs a similarity check made in the current round, so a
          revised manuscript must be checked again (gate assertCanDecide). The
          form was only shown during screening, which left no way to accept a
          revision from the browser (Phase 5, finding H-4). */}
      {reviewing && (
        <Card title="Similarity check">
          <p className="text-sm">Record the check for this round before accepting; a revised manuscript is checked again.</p>
          <Similarity submission={s} />
        </Card>
      )}

      {reviewing && <DecisionPanel submission={s} />}

      {s.decisions.length > 0 && (
        <Card title="Decisions">
          {s.decisions.map((d, i) => (
            <div key={i} className="space-y-1 border-b border-stone pb-2 text-sm">
              <p>
                Round {d.round_number} · <strong>{label(d.decision)}</strong> · {d.decided_by} · {formatDate(d.decided_at)}
              </p>
              {d.letter_to_author && <pre className="whitespace-pre-wrap font-sans">{d.letter_to_author}</pre>}
              {d.internal_note && <p className="text-muted">Internal note: {d.internal_note}</p>}
            </div>
          ))}
        </Card>
      )}

      <Card title="Manuscript">
        <p className="text-sm">{s.abstract}</p>
        <p className="text-sm text-muted">Keywords: {s.keywords.join(', ')}</p>
      </Card>

      <Card title="Authors (editors only)">
        <ul className="text-sm">
          {s.contributors.map((c) => (
            <li key={c.orcid}>
              {c.given_name} {c.family_name} &lt;{c.email}&gt;, {c.affiliation} — ORCID {c.orcid}
              {c.is_corresponding ? ' (corresponding)' : ''}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Files">
        <EditorFiles submission={s} />
      </Card>

      <Card title="Declarations">
        <dl className="space-y-2 text-sm">
          {Object.entries(DECLARATION_LABELS).map(([key, name]) => (
            <div key={key}>
              <dt className="font-medium">{name}</dt>
              <dd className="whitespace-pre-wrap">{s.declarations[key] ?? '—'}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Notes and history (editors only)">
        <Notes submission={s} />
      </Card>

      <Card title="Audit log">
        {canExport && (
          <p className="text-sm">
            <a href={`/api/editorial/submissions/${s.id}/audit-export.pdf`}>Download reports and decisions as PDF (HEC export)</a>
          </p>
        )}
        <Table head={['When', 'Action', 'By', 'Detail']}>
          {s.audit.map((e, i) => (
            <tr key={i} className="border-b border-stone align-top">
              <td className="px-2 py-1 whitespace-nowrap">{formatDate(e.occurred_at)}</td>
              <td className="px-2 py-1">{e.action}</td>
              <td className="px-2 py-1">
                {e.actor}
                {e.actor_role ? ` (${label(e.actor_role)})` : ''}
              </td>
              <td className="px-2 py-1 font-mono text-xs">{JSON.stringify(e.payload)}</td>
            </tr>
          ))}
        </Table>
      </Card>
    </Page>
  );
}
