import { notFound } from 'next/navigation';
import { Policy } from '@/components/Page';
import { Note } from '@/components/Brand';
import { getSettings } from '@/lib/api';
export const metadata = { title: 'Publication fees' };
export default async function Page() {
  const s: any = await getSettings();
  if (s.show_fees_page === false) notFound();
  return <Policy eyebrow="For authors" title="Publication fees" lead="No fee policy is advertised until the applicable arrangements have been confirmed." sections={[
    ['Current status', <><Note>The publisher has not yet confirmed any charges. Each item below is updated only when confirmed.</Note>
      <div className="tbl-wrap"><table><thead><tr><th>Charge</th><th>Status</th></tr></thead><tbody>{['Article processing charge (APC)', 'Submission fee', 'Peer-review fee', 'Page charges', 'Colour charges', 'Other production fees'].map((c) => <tr key={c}><td>{c}</td><td><span className="pill warn"><span className="dot" />To be confirmed</span></td></tr>)}</tbody></table></div></>],
    ['Publication charges', <p>The final policy will clearly state whether authors are charged article processing charges, submission fees, peer-review fees, page charges, colour charges, or other production-related fees.</p>],
    ['Waivers and financial assistance', <p>If publication charges apply, the publisher may establish transparent waiver or discount procedures, specifying eligibility, application procedures, and decision criteria. Financial decisions remain separate from editorial decisions.</p>],
  ]} />;
}
