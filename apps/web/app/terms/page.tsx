import type { Metadata } from 'next';
import { SitePageView } from '@/components/site-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Terms of use' };

export default async function TermsPage() {
  return SitePageView({ slug: 'terms', eyebrow: 'Website' });
}
