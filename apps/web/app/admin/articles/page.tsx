import Link from 'next/link';
import { NOTICE_KINDS, NOTICE_LABELS, type ArticleKind } from '@jbi/shared';
import { AdminAction } from '@/components/admin-action';
import { AdminUpload } from '@/components/admin-upload';
import { Badge, Table, formatDate, label } from '@/components/ui';
import { load } from '@/lib/server-api';
import type { Section } from '@/lib/types';
import { ManualEntry } from './manual-entry';

export const dynamic = 'force-dynamic';

interface Row {
  id: string;
  kind: ArticleKind;
  title: string;
  doi: string | null;
  slug: string;
  published_at: string | null;
  retracted_at: string | null;
  concern_at: string | null;
  reference: string | null;
  stage: string | null;
  volume: number | null;
  issue: number | null;
  deposits: Partial<Record<'crossref' | 'doaj' | 'preservation', string>>;
  suspended_at: string | null;
  suspended_reason: string | null;
  entered_manually: boolean;
  has_galley: boolean;
  licence?: string;
}

export default async function AdminArticlesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const rows = await load<Row[]>(`/admin/articles${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const sections = await load<Section[]>('/sections');
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Published articles</h1>
      <p className="text-sm text-muted">
        A correction, retraction or expression of concern is published as a separate notice with its own DOI. The
        original stays online and is linked to it; a retraction puts a banner on the original.
      </p>
      <p className="font-sans text-sm">
        <a href="/api/admin/deposits/doaj-export.json">Download DOAJ metadata for every published article</a> (to upload
        by hand once the journal is accepted into DOAJ).
      </p>
      <ManualEntry sections={sections} />
      <form method="get" className="font-sans text-sm">
        <input name="q" defaultValue={q} placeholder="Title, DOI or reference" className="rounded border border-stone px-2 py-1" />{' '}
        <button className="rounded bg-field px-3 py-1 text-sheet">Search</button>
      </form>
      <Table head={['Article', 'DOI', 'Issue', 'Published', 'Status', 'Deposits', 'Actions']}>
        {rows.map((a) => (
          <tr key={a.id} className="border-b border-stone align-top">
            <td className="px-2 py-1">
              {a.published_at ? <Link href={`/articles/${a.slug}`}>{a.title}</Link> : a.title}
              <div className="text-xs text-muted">{a.reference ?? label(a.kind)}</div>
            </td>
            <td className="px-2 py-1 text-xs">{a.doi ?? '—'}</td>
            <td className="px-2 py-1">{a.volume !== null ? `${a.volume}(${a.issue})` : '—'}</td>
            <td className="px-2 py-1">{formatDate(a.published_at)}</td>
            <td className="space-x-1 px-2 py-1">
              {a.kind !== 'article' && <Badge>{label(a.kind)}</Badge>}
              {a.retracted_at && <Badge>retracted</Badge>}
              {a.concern_at && <Badge>concern</Badge>}
              {a.suspended_at && <Badge>suspended</Badge>}
              {a.entered_manually && <Badge>entered by hand</Badge>}
            </td>
            <td className="px-2 py-1 text-xs">
              {a.doi ? (
                <>
                  <div>Crossref: {a.deposits.crossref ? label(a.deposits.crossref) : 'none'}</div>
                  <div>Preservation: {a.deposits.preservation ? label(a.deposits.preservation) : 'none'}</div>
                  <div>DOAJ: {a.deposits.doaj ? 'exported' : 'none'}</div>
                </>
              ) : (
                '—'
              )}
            </td>
            <td className="space-y-1 px-2 py-1">
              {a.entered_manually && !a.published_at && (
                <>
                  <AdminUpload label={a.has_galley ? 'Replace the PDF' : 'Upload the PDF'} path={`/admin/articles/${a.id}/galley`} accept=".pdf" />
                  {a.doi ? (
                    <AdminAction label="Publish (online first)" path={`/admin/articles/${a.id}/publish`} confirm="The publish gate runs first; the article goes public at once." />
                  ) : (
                    <p className="text-xs text-muted">Place it in an issue to mint its DOI.</p>
                  )}
                </>
              )}
              {a.kind === 'article' &&
                (a.suspended_at ? (
                  <AdminAction label="Reinstate" path={`/admin/articles/${a.id}/unsuspend`} />
                ) : (
                  <AdminAction
                    label="Suspend"
                    variant="danger"
                    path={`/admin/articles/${a.id}/suspend`}
                    confirm="The article leaves the public site (and OAI-PMH reports it deleted) until reinstated; unpublished, it cannot publish."
                  />
                ))}
              {a.kind === 'article' && (!a.published_at || !a.licence) && (
                <AdminAction
                  label={a.licence ? `Licence: ${a.licence}` : 'Set the licence'}
                  method="PUT"
                  variant="secondary"
                  path={`/admin/articles/${a.id}/licence`}
                  fields={[{ name: 'licence', label: 'Licence', type: 'text', defaultValue: a.licence ?? '', hint: 'For example CC BY 4.0. Once the article is published with a licence, it cannot be changed.' }]}
                />
              )}
              {a.kind === 'article' && a.published_at && a.licence && <div className="text-xs">Licence: {a.licence}</div>}
              {a.doi && (
                <AdminAction
                  label="Re-trigger a deposit"
                  variant="secondary"
                  path={`/admin/articles/${a.id}/redeposit`}
                  fields={[
                    {
                      name: 'target',
                      label: 'Service',
                      type: 'select',
                      options: [
                        { value: 'crossref', label: 'Crossref' },
                        { value: 'preservation', label: 'Preservation' },
                      ],
                    },
                  ]}
                />
              )}
              {a.kind === 'article' && a.published_at && (
                <AdminAction
                  label="Publish a notice"
                  variant="danger"
                  path={`/admin/articles/${a.id}/notices`}
                  fields={[
                    { name: 'kind', label: 'Kind', type: 'select', options: NOTICE_KINDS.map((k) => ({ value: k, label: NOTICE_LABELS[k] })) },
                    { name: 'notice_text', label: 'Notice text (published)', type: 'textarea', required: true },
                  ]}
                  confirm="The notice is published immediately with its own DOI and cannot be withdrawn."
                />
              )}
            </td>
          </tr>
        ))}
      </Table>
    </section>
  );
}
