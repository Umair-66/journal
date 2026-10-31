import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  FEES_STATUS_LABELS,
  feesStatus,
  PUBLISHING_MODEL_LABELS,
  publishingModel,
  type FeesStatus,
  type SiteInfo,
} from '@jbi/shared';
import { PublicPage } from '@/components/articles';
import { confirmedOr, getSitePage, Markdown, Note } from '@/components/site-page';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = await getSitePage((await params).slug);
  return { title: page.title };
}

// The prototype's list of charges (its fees page). Each row's status follows
// the fees_status setting (R6): to be confirmed, none, or an APC.
const CHARGES = ['Article processing charge (APC)', 'Submission fee', 'Peer-review fee', 'Page charges', 'Colour charges', 'Other production fees'];

function chargeStatus(status: FeesStatus, charge: string): string {
  if (status === 'none') return 'None';
  if (status === 'apc' && charge.startsWith('Article processing charge')) return 'Applies';
  return 'To be confirmed';
}

function FeesStatusTable({ site }: { site: SiteInfo }) {
  const status = feesStatus(site.fees_status);
  const funding = confirmedOr(site.funding_source, '');
  return (
    <section className="space-y-3" aria-labelledby="fees-status">
      <h2 id="fees-status" className="text-xl font-semibold">Current status</h2>
      {status === 'tbc' && <Note>The publisher has not yet confirmed any charges. Each item below is updated only when confirmed.</Note>}
      <p className="font-sans text-sm" data-testid="fees-status">{FEES_STATUS_LABELS[status]}</p>
      <div className="max-w-3xl overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-stone text-left">
              <th scope="col" className="py-2 pr-4">Charge</th>
              <th scope="col" className="py-2">Status</th>
            </tr>
          </thead>
          <tbody>
            {CHARGES.map((c) => (
              <tr key={c} className="border-b border-stone">
                <th scope="row" className="py-2 pr-4 text-left font-normal">{c}</th>
                <td className="py-2">{chargeStatus(status, c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* DOAJ asks for the journal's funding to be stated; shown once set. */}
      {funding && <p className="max-w-3xl">The journal’s operating costs are funded by {funding}.</p>}
    </section>
  );
}

function PublishingModelNote({ site }: { site: SiteInfo }) {
  const model = publishingModel(site.publishing_model);
  return (
    <Note>
      <span data-testid="publishing-model">
        Current publishing model: <strong>{PUBLISHING_MODEL_LABELS[model]}</strong>.
      </span>
    </Note>
  );
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await getSitePage(slug);
  if (page.kind !== 'policy') notFound();
  const site = slug === 'fees' || slug === 'open-access' ? await publicGet<SiteInfo>('/site') : null;
  // The page's opening paragraph, then what the settings say, then the rest.
  const [lead, ...rest] = page.body_markdown.trim().split(/\n\s*\n/);
  const split = site !== null && !lead!.startsWith('#') && !lead!.startsWith('>');
  return (
    <PublicPage title={page.title} eyebrow="Policy">
      {split ? (
        <>
          <Markdown source={lead!} />
          {slug === 'fees' ? <FeesStatusTable site={site} /> : <PublishingModelNote site={site} />}
          <Markdown source={rest.join('\n\n')} />
        </>
      ) : (
        <>
          {site && (slug === 'fees' ? <FeesStatusTable site={site} /> : <PublishingModelNote site={site} />)}
          <Markdown source={page.body_markdown} />
        </>
      )}
      <p className="font-sans text-xs text-muted">
        Last updated {new Date(page.updated_at).toLocaleDateString('en-GB', { dateStyle: 'long' })}
      </p>
    </PublicPage>
  );
}
