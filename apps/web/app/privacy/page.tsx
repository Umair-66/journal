import type { Metadata } from 'next';
import { SitePageView } from '@/components/site-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Privacy policy' };

export default async function PrivacyPage() {
  return SitePageView({ slug: 'privacy', eyebrow: 'Website' });
}
