import type { Metadata } from 'next';
import { SitePageView } from '@/components/site-page';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Accessibility' };

export default async function AccessibilityPage() {
  return SitePageView({ slug: 'accessibility', eyebrow: 'Website' });
}
