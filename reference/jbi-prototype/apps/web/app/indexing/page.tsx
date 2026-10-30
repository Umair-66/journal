import { PageHead } from '@/components/Page';
import { Note } from '@/components/Brand';
import { getSettings } from '@/lib/api';
export const metadata = { title: 'Indexing and abstracting' };
export default async function Page() {
  const s: any = await getSettings(); const j = s.journal || {};
  const rows: [string, string, string][] = [
    ['ISSN registration', j.issn_online && !/pending/i.test(j.issn_online) ? 'Registered: ' + j.issn_online : 'Pending', 'Online and print ISSN'],
    ['DOI registration', 'Planned', 'Through an appropriate registration agency'],
    ['Long-term digital preservation', 'Planned', 'Arrangements to be confirmed'],
    ['Discovery and indexing services', 'Not yet eligible', 'Applications will be made when eligibility requirements are met'],
  ];
  return <>
    <PageHead eyebrow="About this journal" title="Indexing and abstracting" lead="JBI pursues abstracting and indexing opportunities as it becomes established and meets eligibility requirements." />
    <div className="wrap page-pad" style={{ display: 'grid', gap: 20, maxWidth: 980 }}>
      <div className="tbl-wrap"><table><thead><tr><th>Service</th><th>Status</th><th>Notes</th></tr></thead><tbody>{rows.map((r) => <tr key={r[0]}><td><strong>{r[0]}</strong></td><td>{r[1]}</td><td className="muted">{r[2]}</td></tr>)}</tbody></table></div>
      <Note>The journal does not claim indexing in Scopus, Web of Science, PubMed, MEDLINE, DOAJ, or any other service unless official acceptance has been confirmed. Registration identifiers, indexing statements, and badges are displayed only when verified.</Note>
    </div>
  </>;
}
