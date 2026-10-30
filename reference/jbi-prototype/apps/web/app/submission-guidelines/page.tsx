import Link from 'next/link';
import { Policy, UL } from '@/components/Page';
import { CHECKLIST } from '@/lib/constants';
export const metadata = { title: 'Submission guidelines' };
const STRUCT: [string, string][] = [
  ['Title page', 'Manuscript title, author names, institutional affiliations, corresponding-author details, and ORCID identifiers where available.'],
  ['Abstract', 'A concise summary of the research question, methods, main findings, and conclusions.'],
  ['Keywords', 'Relevant terms describing the research topic, methods, and field.'],
  ['Introduction', 'Scientific background, knowledge gap, rationale, and study objectives or hypotheses.'],
  ['Materials and Methods', 'Sufficient methodological detail to assess validity and reproducibility, including study design, sample selection, procedures, analytical methods, statistical methods, and ethical approvals as applicable.'],
  ['Results', 'Clear and accurate presentation of findings, supported by tables, figures, and supplementary materials where appropriate.'],
  ['Discussion', 'Interpretation of findings, comparison with existing evidence, significance, limitations, and implications.'],
  ['Declarations', 'Ethics and consent, funding, competing interests, author contributions, data availability, trial registration, acknowledgements, and AI-use disclosures as applicable.'],
  ['References', 'Complete and accurate references in the journal’s specified style.'],
  ['Tables, figures, and supplementary materials', 'Clearly numbered, cited, and legible, with appropriate permissions for reused content.'],
];
export default function Page() {
  return <Policy eyebrow="For authors" title="Submission guidelines" lead="JBI welcomes manuscripts within its aims and scope that meet appropriate standards of scientific quality, transparency, and ethical conduct." sections={[
    ['Before submission', <><p>Authors should:</p><UL items={['Confirm that the manuscript fits the journal’s aims and scope.', 'Ensure the work is original and not under consideration elsewhere, except where explicitly permitted.', 'Obtain permission for third-party figures, tables, images, and other copyrighted materials where required.', 'Prepare ethics, consent, funding, competing-interest, authorship, and data availability statements as applicable.', 'Include clinical trial registration details and reporting checklists where required.', 'Ensure that all authors have approved the submitted version.', 'Retain original data, supporting records, and research documentation.']} /></>],
    ['Manuscript structure', <><p>The required structure depends on article type and research design. Original research articles will commonly include:</p><div className="tbl-wrap"><table className="about-tbl"><tbody>{STRUCT.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table></div></>],
    ['Article-type requirements', <UL items={['Original research must present a clear research question, appropriate methods, complete results, and evidence-based interpretation.', 'Reviews must provide a balanced and critical synthesis of relevant literature.', 'Systematic reviews and meta-analyses must describe reproducible search, selection, and analytical methods.', 'Methods papers must provide appropriate validation.', 'Data and protocol articles must provide sufficient documentation and accessibility information.', 'Clinical case reports must satisfy relevant ethical and consent requirements.']} />],
    ['Ethical and administrative declarations', <p>Authors must provide applicable statements concerning ethics approval, informed consent, funding, competing interests, author contributions, data availability, trial registration, and AI use.</p>],
    ['Submission checklist', <><p>Before submission, authors should confirm that:</p><UL items={CHECKLIST.map((c) => c[1])} /></>],
    ['Online submission', <><p>Manuscripts are submitted through this website. Create an account, then use <Link href="/submit">Submit manuscript</Link>. Accepted file types include Word, PDF, LaTeX, images (PNG, JPG, TIFF, EPS), spreadsheets and ZIP archives. Submission does not guarantee external review, acceptance, or publication.</p></>],
    ['Manuscript revision', <p>When revision is requested, authors should submit a point-by-point response, a revised manuscript showing changes where requested, and a clean revised version. Additional data or documentation may be requested.</p>],
    ['Publication and proofreading', <p>Accepted manuscripts proceed through the publisher’s production process. Authors should carefully review proofs for errors in scientific content, author information, references, and production.</p>],
    ['Reference style and formatting', <p>JBI will specify its citation style, reference format, abstract and word limits, figure requirements, supplementary-file formats, and accepted submission formats before submissions open.</p>],
    ['Author inquiries', <p>Author inquiries can be sent through the <Link href="/contact">contact form</Link>.</p>],
  ]} />;
}
