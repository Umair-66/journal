import { Policy, UL } from '@/components/Page';
export const metadata = { title: 'Copyright and licensing' };
export default function Page() {
  return <Policy eyebrow="Policies" title="Copyright and licensing" lead="Clear copyright, licensing, and reuse policies consistent with the confirmed publishing model." sections={[
    ['What the policy covers', <UL items={['Copyright ownership and publication agreements.', 'Open-access licences and reuse permissions, where applicable.', 'Requirements for third-party content and attribution.', 'Repository-deposition rules and any applicable embargoes.', 'The journal’s position on preprints and their disclosure.']} />],
    ['Per publishing route', <p>JBI publishes clear terms explaining copyright ownership, publication agreements, licensing, permitted reuse, and repository-deposition rights for each publication route. The licence of each article is shown on its article page.</p>],
    ['Permissions', <p>Requests to reuse figures or text from JBI articles can be sent through the contact form.</p>],
  ]} />;
}
