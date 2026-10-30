import { Policy } from '@/components/Page';
export const metadata = { title: 'Open access and subscription' };
export default function Page() {
  return <Policy eyebrow="Policies" title="Open access and subscription" lead="JBI’s publishing model must be confirmed by the publisher before submissions open." sections={[
    ['Publishing options', <p>The journal may consider subscription-based publication, open-access publication, or a combination of publishing routes, depending on the arrangements established by the publisher.</p>],
    ['Open-access publication', <p>If an open-access option is offered, the journal will disclose applicable fees, copyright arrangements, licences, reuse permissions, and waiver policies before authors commit to publication. Any claim that open-access publication is free of charge must be supported by a confirmed funding arrangement.</p>],
    ['Subscription access', <p>If a subscription model is adopted, subscription prices, reader-access conditions, institutional arrangements, renewal terms, and support contacts will be published when the service is operational.</p>],
    ['Preprints', <p>The journal’s position on preprints and their disclosure is published with its copyright and licensing policy.</p>],
  ]} />;
}
