import { ARTICLE_TYPE_LABELS, type ArticleType, type FileKind, type ReviewStatus } from '@jbi/shared';
import { Badge, Card, Page, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';
import { ReviewAttachment } from './attachment';
import { ReportForm, Respond, ReviewerFiles } from './review-client';

export const dynamic = 'force-dynamic';

// Mirrors ReviewerAssignmentView in apps/api/src/reviewer/reviewer-view.ts.
export interface ReviewerAssignment {
  id: string;
  status: ReviewStatus;
  round_number: number;
  invited_at: string;
  response_due: string;
  review_due: string;
  responded_at: string | null;
  completed_at: string | null;
  manuscript: { title: string; abstract: string; keywords: string[]; section: string; article_type: ArticleType };
  files: { id: string; kind: FileKind; name: string; size_bytes: number; round_number: number }[];
  attachment: { name: string; size_bytes: number } | null;
  report: Record<string, unknown> | null;
}

export default async function ReviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const [a, form] = await Promise.all([
    load<ReviewerAssignment>(`/reviewer/assignments/${id}`),
    load<{ field: string; label: string; help_text: string }[]>('/reviewer/assignments/form'),
  ]);
  const working = ['accepted', 'in_progress', 'overdue'].includes(a.status);

  return (
    <Page title={a.manuscript.title}>
      <p className="flex flex-wrap gap-3 text-sm">
        <Badge>{label(a.status)}</Badge>
        <span>{a.manuscript.section}</span>
        <span>{ARTICLE_TYPE_LABELS[a.manuscript.article_type]}</span>
        <span>Round {a.round_number}</span>
        {a.status === 'invited' && <span>Please respond by {formatDate(a.response_due)}</span>}
        {working && <span>Review due {formatDate(a.review_due)}</span>}
      </p>
      <p className="text-sm text-muted">
        The authors are not shown to you, and you are not named to them. Please do not try to identify the authors, and
        do not upload the manuscript to generative AI tools.
      </p>
      <Card title="Abstract">
        <p className="text-sm">{a.manuscript.abstract}</p>
        <p className="text-sm text-muted">Keywords: {a.manuscript.keywords.join(', ')}</p>
      </Card>
      {a.status === 'invited' && <Respond id={a.id} />}
      {(working || a.status === 'submitted') && (
        <Card title="Files">
          <ReviewerFiles id={a.id} files={a.files} />
        </Card>
      )}
      {(working || a.attachment) && <ReviewAttachment id={a.id} attachment={a.attachment} editable={working} />}
      {working && <ReportForm id={a.id} form={form} />}
      {a.status === 'submitted' && <Card title="Your report">Submitted {formatDate(a.completed_at)}. Thank you.</Card>}
    </Page>
  );
}
