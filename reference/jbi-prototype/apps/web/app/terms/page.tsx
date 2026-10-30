import { Policy } from '@/components/Page';
export const metadata = { title: 'Terms of use' };
export default function Page() {
  return <Policy eyebrow="Website" title="Terms of use" lead="Permitted use of this website." sections={[
    ['Permitted use', <p>You may use this website to read, search and cite published articles, and to submit and review manuscripts through your account. Do not upload material you do not have the right to share, and do not attempt to access other users’ accounts or manuscripts.</p>],
    ['Accounts', <p>You are responsible for keeping your password secure. The journal may suspend accounts used for misconduct, spam, or abuse of the review system.</p>],
    ['Copyright notices', <p>Copyright in articles is governed by the licence shown on each article page. Site design and logo © Journal of Bioscience Integration.</p>],
    ['External links', <p>Links to external websites are provided for convenience; the journal is not responsible for their content.</p>],
    ['Limitations', <p>Applicable limitations of liability will be stated by the publisher.</p>],
  ]} />;
}
