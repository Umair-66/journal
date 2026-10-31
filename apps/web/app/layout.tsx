import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans, Literata } from 'next/font/google';
import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { siteInfo } from '@/lib/public-api';
import { getMe } from '@/lib/server-api';
import './globals.css';

// The prototype's type (Phase 1R.1): Literata for headings and body, IBM Plex
// Sans for interface, labels and tables. Self-hosted by next/font; no request
// to Google at runtime.
const literata = Literata({ subsets: ['latin'], weight: ['400', '600'], variable: '--font-literata', display: 'swap' });
const plex = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '500', '600'], variable: '--font-plex', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'Journal of Bioscience Integration', template: '%s · JBI' },
  description:
    'Journal of Bioscience Integration (JBI): an international, multidisciplinary peer-reviewed journal integrating the biological sciences.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [me, site] = await Promise.all([getMe(), siteInfo()]);
  return (
    <html lang="en" className={`${literata.variable} ${plex.variable}`}>
      <body className="min-h-screen font-serif">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:bg-sheet focus:p-2">
          Skip to content
        </a>
        {site?.site_notice && (
          <div role="status" data-testid="site-notice" className="bg-wheat px-4 py-2 text-center font-sans text-sm text-ink">
            {site.site_notice}
          </div>
        )}
        <SiteHeader me={me} site={site} />
        <main id="main">{children}</main>
        <SiteFooter site={site} />
      </body>
    </html>
  );
}
