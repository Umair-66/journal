import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getMe, getSettings } from '@/lib/api';
import { Footer, JournalBand, JournalNav, SiteHeader } from '@/components/Chrome';

const SITE = process.env.SITE_URL || 'http://localhost:3000';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'Journal of Bioscience Integration', template: '%s | Journal of Bioscience Integration' },
  description: 'An international, multidisciplinary peer-reviewed journal integrating agricultural, molecular, computational and biomedical bioscience.',
  openGraph: { siteName: 'Journal of Bioscience Integration', type: 'website' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [me, settings] = await Promise.all([getMe(), getSettings()]);
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Literata:opsz,wght@7..72,400;7..72,500;7..72,600;7..72,700&family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500&display=swap" />
      </head>
      <body>
        <SiteHeader me={me} notice={settings?.maintenance_notice} />
        <JournalBand settings={settings} />
        <JournalNav showFees={settings?.show_fees_page !== false} />
        <main id="main">{children}</main>
        <Footer settings={settings} />
      </body>
    </html>
  );
}
