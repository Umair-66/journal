import type { Metadata, Viewport } from 'next';
import { Archivo, Spectral } from 'next/font/google';
import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { siteInfo } from '@/lib/public-api';
import { getMe } from '@/lib/server-api';
import './globals.css';

// REQUIREMENTS.md §8.1: Spectral for headings and body, Archivo for interface,
// labels and tables. Self-hosted by next/font; no request to Google at runtime.
const spectral = Spectral({ subsets: ['latin'], weight: ['400', '600'], variable: '--font-spectral', display: 'swap' });
const archivo = Archivo({ subsets: ['latin'], variable: '--font-archivo', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'AGRIOME — Journal of Agricultural Biosciences', template: '%s · AGRIOME' },
  description:
    'Agriome — Journal of Agricultural Biosciences: a peer-reviewed, open-access journal of agriculture and plant science.',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [me, site] = await Promise.all([getMe(), siteInfo()]);
  return (
    <html lang="en" className={`${spectral.variable} ${archivo.variable}`}>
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
