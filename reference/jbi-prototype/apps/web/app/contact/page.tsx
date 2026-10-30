import { PageHead } from '@/components/Page';
import { getSettings } from '@/lib/api';
import { ContactForm } from './ContactForm';
export const metadata = { title: 'Contact us' };
export default async function Page({ searchParams }: { searchParams: { topic?: string } }) {
  const s: any = await getSettings(); const j = s.journal || {};
  const rows: [string, string][] = [['Journal', 'Journal of Bioscience Integration'], ['Abbreviation', j.abbreviation], ['Publisher', j.publisher], ['Editorial office', j.editorial_office], ['Editorial email', j.editorial_email], ['ISSN', j.issn_online]];
  return <>
    <PageHead eyebrow="About this journal" title="Contact us" lead="Questions about submissions, peer review, permissions or the journal." />
    <div className="wrap layout">
      <div><ContactForm topic={searchParams.topic} /></div>
      <aside className="rail"><div className="box"><h4>Editorial office</h4><dl style={{ margin: 0, display: 'grid', gap: 10, fontSize: '.88rem' }}>{rows.map(([k, v]) => <div key={k}><dt className="muted" style={{ fontSize: '.72rem', letterSpacing: '.1em', textTransform: 'uppercase', fontWeight: 600 }}>{k}</dt><dd style={{ margin: 0 }}>{v || 'To be confirmed'}</dd></div>)}</dl></div></aside>
    </div>
  </>;
}
