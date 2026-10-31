import type { Metadata } from 'next';
import type { SiteInfo } from '@jbi/shared';
import { PublicPage } from '@/components/articles';
import { confirmedOr, getSitePage, Markdown, Note } from '@/components/site-page';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Indexing and abstracting' };

// The prototype's indexing page. The ISSN row reads the settings and says
// "Pending" until a real ISSN is entered; the rest is the prototype's status.
export default async function IndexingPage() {
  const [page, site] = await Promise.all([getSitePage('indexing'), publicGet<SiteInfo>('/site')]);
  const issn = confirmedOr(site.issn_online, '');
  const rows: [string, string, string][] = [
    ['ISSN registration', issn ? `Registered: ${issn}` : 'Pending', 'Online and print ISSN'],
    ['DOI registration', 'Planned', 'Through an appropriate registration agency'],
    ['Long-term digital preservation', 'Planned', 'Arrangements to be confirmed'],
    ['Discovery and indexing services', 'Not yet eligible', 'Applications will be made when eligibility requirements are met'],
  ];
  const [lead, ...rest] = page.body_markdown.trim().split(/\n\s*\n/);
  return (
    <PublicPage title={page.title} eyebrow="About this journal">
      <Markdown source={lead ?? ''} />
      <div className="max-w-3xl overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-stone text-left">
              <th scope="col" className="py-2 pr-4">Service</th>
              <th scope="col" className="py-2 pr-4">Status</th>
              <th scope="col" className="py-2">Notes</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([service, status, notes]) => (
              <tr key={service} className="border-b border-stone align-top">
                <th scope="row" className="py-2 pr-4 text-left font-semibold">{service}</th>
                <td className="py-2 pr-4" data-testid={service === 'ISSN registration' ? 'issn-status' : undefined}>{status}</td>
                <td className="py-2 text-muted">{notes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rest.length > 0 && (
        <Note>
          <Markdown source={rest.join('\n\n')} />
        </Note>
      )}
    </PublicPage>
  );
}
