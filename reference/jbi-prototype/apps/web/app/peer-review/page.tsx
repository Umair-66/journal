import { Policy, OL, UL } from '@/components/Page';
export const metadata = { title: 'Peer-review policy' };
export default function Page() {
  return <Policy eyebrow="Policies" title="Editorial and peer-review policy" lead="A rigorous editorial process evaluating scientific quality, originality, methodological validity, relevance, and ethical compliance." sections={[
    ['Editorial workflow', <OL items={[<><strong>Initial screening:</strong> assessment of journal scope, manuscript completeness, originality, declarations, and submission requirements.</>, <><strong>Editorial assessment:</strong> evaluation by an editor to determine scientific suitability and whether external peer review is appropriate.</>, <><strong>Peer review:</strong> independent assessment by qualified reviewers with relevant subject expertise.</>, <><strong>Editorial decision:</strong> a decision based on the manuscript, reviewer assessments, and the editor’s independent judgment.</>, <><strong>Revision and reassessment:</strong> evaluation of revised manuscripts and point-by-point responses when revisions are requested.</>, <><strong>Final decision and production:</strong> accepted manuscripts proceed through editing, proofreading, metadata, and publication.</>]} />],
    ['Review model', <p>Reviewers see the manuscript and its files but not the author list (single-anonymised review). Reviewer identities are not disclosed to authors. The complete review model, reviewer-selection criteria, decision categories, confidentiality requirements, appeals procedures, and expected timelines are maintained on this page.</p>],
    ['Decision categories', <UL items={['Accept', 'Minor revision', 'Major revision', 'Reject', 'Reject without external review']} />],
    ['Basis for decisions', <p>Editorial decisions must be based on scholarly merit, relevance, methodological quality, and ethical compliance. They must not be influenced by publication charges, commercial interests, institutional prestige, or personal relationships.</p>],
    ['Competing interests', <p>Editors and reviewers must disclose relevant competing interests and recuse themselves when impartiality may be compromised.</p>],
    ['Become a reviewer', <p>Researchers can tick “I am willing to review for JBI” when they <a href="/register">create an account</a> or in their account settings.</p>],
  ]} />;
}
