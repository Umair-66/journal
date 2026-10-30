import { PageHead } from '@/components/Page';
import { Note } from '@/components/Brand';
export const metadata = { title: 'Article types' };
const TYPES: [string, string][] = [
  ['Original Research Articles', 'Reports of original experimental, observational, computational, agricultural, environmental, or biomedical research.'],
  ['Review Articles', 'Critical and comprehensive evaluations of established knowledge and emerging developments in a defined research area.'],
  ['Systematic Reviews and Meta-Analyses', 'Evidence syntheses conducted using transparent, reproducible methods.'],
  ['Short Communications', 'Concise reports of significant findings suitable for focused communication.'],
  ['Brief Reports', 'Focused studies presenting useful and clearly supported scientific findings.'],
  ['Methods and Technical Reports', 'New research methods, analytical approaches, biological tools, and validated technical advances.'],
  ['Data and Protocol Articles', 'Research datasets and detailed experimental or computational protocols, subject to appropriate documentation and validation.'],
  ['Perspectives and Commentaries', 'Scholarly discussions of emerging concepts, scientific debates, and future research directions.'],
  ['Case Reports and Case Series', 'Clinically informative reports, subject to appropriate consent and editorial criteria.'],
  ['Editorials', 'Scholarly commentary commissioned or approved by the editorial team.'],
];
export default function Page() {
  return <>
    <PageHead eyebrow="For authors" title="Article types" lead="Subject to editorial policies and available editorial capacity, JBI considers the following manuscript categories." />
    <div className="wrap page-pad" style={{ display: 'grid', gap: 20 }}>
      <div className="grid2">{TYPES.map(([t, d]) => <div className="card" key={t}><h3>{t}</h3><p>{d}</p></div>)}</div>
      <Note>Only manuscript categories supported by appropriate editorial expertise and review procedures will be accepted.</Note>
    </div>
  </>;
}
