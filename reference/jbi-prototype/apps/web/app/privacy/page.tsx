import { Policy } from '@/components/Page';
export const metadata = { title: 'Privacy policy' };
export default function Page() {
  return <Policy eyebrow="Website" title="Privacy policy" lead="How this website and its submission system handle personal data." sections={[
    ['Data we collect', <p>Account details (name, email, affiliation, country, ORCID iD), manuscripts, reviews and editorial correspondence, messages sent through the contact form, and technical logs needed to keep the site secure. A single session cookie keeps you signed in; no advertising or tracking cookies are used.</p>],
    ['How it is used', <p>To operate submission and peer review, communicate with authors and reviewers, publish article metadata, and respond to enquiries.</p>],
    ['Who can access it', <p>Editors and administrators on a need-to-know basis under the journal’s confidentiality rules. Reviewers see the manuscripts they agree to review, without author names. Published article metadata (titles, author names, affiliations, abstracts) is public.</p>],
    ['Retention', <p>Account and manuscript records are kept for as long as needed to maintain the scholarly record and handle appeals or integrity questions. You can ask for your account to be closed through the contact form.</p>],
    ['Contact', <p>Questions about personal data go to the editorial office through the contact page.</p>],
  ]} />;
}
