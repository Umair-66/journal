import { AdminAction } from '@/components/admin-action';
import { Alert, Badge, Card, Table, label } from '@/components/ui';
import { load } from '@/lib/server-api';
import { IssueOrder } from './issue-order';

export const dynamic = 'force-dynamic';

interface IssueDetail {
  id: string;
  volume: number;
  number: number;
  year: number;
  title: string | null;
  status: 'future' | 'in_preparation' | 'published';
  scheduled_for: string;
  doi: string | null;
  minimum_research_articles: number;
  articles: {
    id: string;
    title: string;
    doi: string | null;
    first_page: number | null;
    last_page: number | null;
    article_type: string | null;
    reference: string | null;
    stage: string | null;
    published_at: string | null;
    has_galley: boolean;
  }[];
  candidates: { id: string; title: string; reference: string; article_type: string; stage: string; doi: string | null }[];
}

export default async function AdminIssuePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const issue = await load<IssueDetail>(`/admin/issues/${id}`);
  const research = issue.articles.filter((a) => a.article_type === 'research_article').length;
  const short = research < issue.minimum_research_articles;
  const editable = issue.status !== 'published';

  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">
        Vol. {issue.volume}, No. {issue.number} ({issue.year}){issue.title ? ` — ${issue.title}` : ''}
      </h1>
      <p className="flex flex-wrap gap-2 font-sans text-sm">
        <Badge>{label(issue.status)}</Badge>
        <span>Scheduled {issue.scheduled_for}</span>
        <span>
          {research} of {issue.minimum_research_articles} research articles
        </span>
        {issue.doi && <span>DOI {issue.doi}</span>}
      </p>
      {editable && short && (
        <Alert kind="info">
          This issue has fewer than {issue.minimum_research_articles} research articles. HEC requires five per issue;
          publishing short needs an override with a justification, which is audited.
        </Alert>
      )}

      {editable && (
        <Card title="Schedule">
          <AdminAction
            label="Edit"
            method="PATCH"
            path={`/admin/issues/${issue.id}`}
            fields={[
              { name: 'title', label: 'Title', type: 'text', defaultValue: issue.title ?? '' },
              { name: 'scheduled_for', label: 'Scheduled for', type: 'date', defaultValue: issue.scheduled_for },
              {
                name: 'status',
                label: 'Status',
                type: 'select',
                options: [
                  { value: 'future', label: 'Future' },
                  { value: 'in_preparation', label: 'In preparation' },
                ],
                defaultValue: issue.status,
              },
            ]}
          />
        </Card>
      )}

      <Card title="Contents">
        {editable ? (
          <IssueOrder issueId={issue.id} articles={issue.articles} />
        ) : (
          <Table head={['#', 'Article', 'Pages', 'DOI']}>
            {issue.articles.map((a, i) => (
              <tr key={a.id} className="border-b border-stone">
                <td className="px-2 py-1">{i + 1}</td>
                <td className="px-2 py-1">{a.title}</td>
                <td className="px-2 py-1">{a.first_page ? `${a.first_page}–${a.last_page}` : '—'}</td>
                <td className="px-2 py-1 text-xs">{a.doi}</td>
              </tr>
            ))}
          </Table>
        )}
      </Card>

      {editable && (
        <Card title="Add articles">
          {issue.candidates.length === 0 && <p className="text-sm text-muted">No accepted articles are waiting for an issue.</p>}
          <ul className="space-y-2 text-sm">
            {issue.candidates.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {c.reference} — {c.title} <span className="text-muted">({label(c.article_type)}, {label(c.stage)})</span>
                </span>
                <AdminAction label="Add to this issue" path={`/admin/issues/${issue.id}/articles`} extra={{ article_id: c.id }} />
              </li>
            ))}
          </ul>
        </Card>
      )}

      {editable && (
        <Card title="Publish">
          <AdminAction
            label="Publish this issue"
            variant="danger"
            path={`/admin/issues/${issue.id}/publish`}
            confirm="Every article in the issue becomes public now."
          />
          {short && (
            <AdminAction
              label="Publish with fewer than the minimum research articles"
              variant="danger"
              path={`/admin/issues/${issue.id}/publish`}
              fields={[{ name: 'override.justification', label: 'Why this issue may publish short (audited separately)', type: 'textarea', required: true }]}
              confirm="I understand HEC requires five research articles per issue."
            />
          )}
        </Card>
      )}
    </section>
  );
}
