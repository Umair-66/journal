import Link from 'next/link';
import { ARTICLE_TYPE_LABELS, type ArticleType } from '@agriome/shared';
import { Alert, Badge, Card, Page, Table, formatDate, label } from '@/components/ui';
import { apiGet, load, requireUser } from '@/lib/server-api';
import { DepositActions, ProductionActions, ProductionDownload } from './production-client';

export const dynamic = 'force-dynamic';

export interface ProductionView {
  id: string;
  reference: string;
  title: string;
  stage: string;
  article_type: ArticleType;
  authors: { given_name: string; family_name: string; affiliation: string; orcid: string; is_corresponding: boolean }[];
  article: {
    id: string;
    doi: string | null;
    slug: string;
    galley_url: string | null;
    published_at: string | null;
    issue: { id: string; volume: number; number: number; year: number; status: string } | null;
  } | null;
  rounds: {
    id: string;
    stage: 'copyediting' | 'proofreading';
    version: number;
    file: { id: string; name: string };
    uploaded_at: string;
    uploader: string;
    note: string | null;
    author_response: 'approved' | 'changes_requested' | null;
    author_comment: string | null;
    editor_signed_off_at: string | null;
  }[];
  publishable: { ok: boolean; failed: string[]; reasons: string[] } | null;
}

export interface DepositView {
  target: 'crossref' | 'doaj' | 'preservation';
  status: 'pending' | 'submitted' | 'succeeded' | 'failed';
  batch_id: string | null;
  receipt_id: string | null;
  attempts: number;
  message: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
  doi_resolved_at: string | null;
}

export default async function ProductionItemPage({ params }: { params: Promise<{ id: string }> }) {
  await requireUser();
  const { id } = await params;
  const p = await load<ProductionView>(`/production/submissions/${id}`);
  // Deposits are for editors and layout editors; other production roles see none.
  const deposits = p.article?.doi ? (await apiGet<DepositView[]>(`/production/articles/${p.article.id}/deposits`)).data : null;
  return (
    <Page title={p.title}>
      <p className="flex flex-wrap gap-3 font-sans text-sm">
        <span>{p.reference}</span>
        <Badge>{label(p.stage)}</Badge>
        <span>{ARTICLE_TYPE_LABELS[p.article_type]}</span>
        {p.article?.doi && <span>DOI {p.article.doi}</span>}
        {p.article?.issue && (
          <span>
            Vol. {p.article.issue.volume}, No. {p.article.issue.number} ({label(p.article.issue.status)})
          </span>
        )}
        {p.article?.published_at && (
          <Link href={`/articles/${p.article.slug}`}>Published {formatDate(p.article.published_at)}</Link>
        )}
      </p>
      <p className="text-sm">{p.authors.map((a) => `${a.given_name} ${a.family_name}`).join(', ')}</p>

      <ProductionActions view={p} />

      {p.publishable && (
        <Card title="Publish gate">
          {p.publishable.ok ? (
            <Alert kind="success">Every check passes: this article can be published.</Alert>
          ) : (
            <ul className="list-disc pl-6 text-sm">
              {p.publishable.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {p.article?.doi && deposits && (
        <Card title="Deposits">
          <Table head={['Service', 'Status', 'Detail']}>
            {(['crossref', 'preservation', 'doaj'] as const).map((target) => {
              const d = deposits.find((x) => x.target === target);
              return (
                <tr key={target} className="border-b border-stone align-top">
                  <td className="px-2 py-1">{target === 'crossref' ? 'Crossref' : target === 'doaj' ? 'DOAJ (export)' : 'Preservation'}</td>
                  <td className="px-2 py-1">{d ? label(d.status) : 'Not started'}</td>
                  <td className="px-2 py-1 text-xs">
                    {d?.message}
                    {d?.batch_id && <div>Batch {d.batch_id}</div>}
                    {d?.receipt_id && <div>Receipt {d.receipt_id}</div>}
                    {target === 'crossref' && d?.status === 'succeeded' && <div>{d.doi_resolved_at ? 'DOI resolves' : 'DOI does not resolve yet'}</div>}
                  </td>
                </tr>
              );
            })}
          </Table>
          <DepositActions articleId={p.article.id} deposits={deposits} />
        </Card>
      )}

      <Card title="Versions">
        <Table head={['Stage', 'Version', 'File', 'Uploaded', 'Author', 'Editor sign-off']}>
          {p.rounds.map((r) => (
            <tr key={r.id} className="border-b border-stone align-top">
              <td className="px-2 py-1">{label(r.stage)}</td>
              <td className="px-2 py-1">{r.version}</td>
              <td className="px-2 py-1">
                <ProductionDownload submissionId={p.id} fileId={r.file.id} name={r.file.name} />
                {r.note && <div className="text-xs text-muted">{r.note}</div>}
              </td>
              <td className="px-2 py-1">
                {formatDate(r.uploaded_at)}
                <div className="text-xs text-muted">{r.uploader}</div>
              </td>
              <td className="px-2 py-1">
                {r.author_response ? label(r.author_response) : 'Waiting'}
                {r.author_comment && <div className="text-xs">“{r.author_comment}”</div>}
              </td>
              <td className="px-2 py-1">{r.stage === 'proofreading' ? formatDate(r.editor_signed_off_at) : '—'}</td>
            </tr>
          ))}
        </Table>
        {p.article?.galley_url && (
          <p className="font-sans text-sm">
            Public galley: <a href={p.article.galley_url}>{p.article.galley_url}</a>
          </p>
        )}
      </Card>
    </Page>
  );
}
