import type { Metadata } from 'next';
import type { SiteInfo } from '@jbi/shared';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';
import { ContactForm } from './contact-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Contact' };

export default async function ContactPage() {
  const site = await publicGet<SiteInfo>('/site');
  return (
    <PublicPage title="Contact" eyebrow="About the journal">
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Publisher</h2>
        <address className="not-italic" data-testid="address">
          {site.publisher_name}
          <br />
          {site.publisher_street}
          <br />
          {site.publisher_city}
          <br />
          {site.publisher_country}
        </address>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Editorial office</h2>
        <p>Email: {site.contact_email}</p>
        <p className="max-w-3xl text-sm">
          Please quote your manuscript reference ({site.journal.short_code}-YYYY-NNNN) in any correspondence about a submission. Messages
          sent from the journal come from an unmonitored address and should not be replied to.
        </p>
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Write to the editorial office</h2>
        <ContactForm />
      </section>
      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Journal</h2>
        <p>
          ISSN {site.issn_online} (Online) · ISSN {site.issn_print} (Print)
        </p>
        <p>Funding: {site.funding_source}</p>
      </section>
    </PublicPage>
  );
}
