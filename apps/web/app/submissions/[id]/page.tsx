import { redirect } from 'next/navigation';
import { ARTICLE_TYPE_LABELS } from '@agriome/shared';
import { FileList } from '@/components/file-upload';
import { Alert, Badge, Card, Page, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';
import type { AuthorSubmission } from '@/lib/types';
import { ProductionPanel } from './production-panel';
import { RevisionPanel } from './revision-panel';

export const dynamic = 'force-dynamic';

export default async function SubmissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ submitted?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const s = await load<AuthorSubmission>(`/submissions/${id}`);
  if (s.stage === 'incomplete') redirect(`/submissions/${id}/edit`);
  const { submitted } = await searchParams;

  return (
    <Page title={s.title}>
      {submitted && (
        <Alert kind="success">
          Submitted. Your reference is <strong>{s.reference}</strong>; a confirmation email is on its way.
        </Alert>
      )}
      <p className="flex flex-wrap gap-3 text-sm">
        <span>{s.reference}</span>
        <Badge>{label(s.stage)}</Badge>
        <span>{s.section.title}</span>
        <span>{ARTICLE_TYPE_LABELS[s.article_type]}</span>
        <span>Round {s.current_round}</span>
        <span>Submitted {formatDate(s.submitted_at)}</span>
      </p>

      {s.stage === 'revision_requested' && <RevisionPanel submission={s} />}
      {s.production.length > 0 && <ProductionPanel submission={s} />}
      {s.article?.published_at && (
        <Alert kind="success">
          Published. <a href={`/articles/${s.article.slug}`}>View the article</a>
        </Alert>
      )}

      {s.decisions.length > 0 && (
        <Card title="Decisions">
          {s.decisions.map((d, i) => (
            <div key={i} className="space-y-1 border-b border-stone pb-3">
              <p className="text-sm">
                Round {d.round_number} · <strong>{label(d.decision)}</strong> · {formatDate(d.decided_at)}
              </p>
              <pre className="whitespace-pre-wrap font-sans text-sm">{d.letter_to_author}</pre>
            </div>
          ))}
        </Card>
      )}

      {s.reviews.length > 0 && (
        <Card title="Reviewer comments">
          {s.reviews.map((r, i) => (
            <div key={i} className="space-y-1">
              <p className="text-sm font-medium">
                Round {r.round_number} — {r.reviewer}
              </p>
              <pre className="whitespace-pre-wrap font-sans text-sm">{r.comments}</pre>
            </div>
          ))}
        </Card>
      )}

      <Card title="Abstract">
        <p className="text-sm">{s.abstract}</p>
        <p className="text-sm text-muted">Keywords: {s.keywords.join(', ')}</p>
      </Card>
      <Card title="Authors">
        <ul className="text-sm">
          {s.contributors.map((c) => (
            <li key={c.orcid}>
              {c.given_name} {c.family_name}, {c.affiliation} — ORCID {c.orcid}
              {c.is_corresponding ? ' (corresponding)' : ''}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Files">
        <FileList submissionId={s.id} files={s.files} />
      </Card>
    </Page>
  );
}
