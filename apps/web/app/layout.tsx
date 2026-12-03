import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';
import { siteInfo } from '@/lib/public-api';
import { getMe } from '@/lib/server-api';
import { currentPath, journalHere } from '@/lib/tenant';
import './globals.css';

// The prototype's type (Phase 1R.1): Literata for headings and body, IBM Plex
// Sans for interface, labels and tables. Both are variable fonts, the latin
// subset, kept in public/fonts/ (with their OFL licences) and served from this
// site: the build never fetches from Google (Google-hosted fonts broke the
// Vercel build), and readers' browsers never call Google either.
const literata = localFont({
  src: [{ path: '../public/fonts/literata-latin-variable.woff2', weight: '400 600', style: 'normal' }],
  variable: '--font-literata',
  display: 'swap',
  fallback: ['Georgia', 'Times New Roman', 'serif'],
});
const plex = localFont({
  src: [{ path: '../public/fonts/ibm-plex-sans-latin-variable.woff2', weight: '400 600', style: 'normal' }],
  variable: '--font-plex',
  display: 'swap',
  fallback: ['system-ui', 'Segoe UI', 'sans-serif'],
});

// Phase 9: the title is the journal's own; on the platform's own pages, the
// platform's.
export async function generateMetadata(): Promise<Metadata> {
  const journal = PLATFORM_PATHS.test(await currentPath()) ? null : await journalHere();
  if (!journal) return { title: { default: 'Journal platform', template: '%s · Journal platform' } };
  return {
    title: { default: journal.name, template: `%s · ${journal.short_code}` },
    description:
      journal.slug === 'jbi'
        ? 'Journal of Bioscience Integration (JBI): an international, multidisciplinary peer-reviewed journal integrating the biological sciences.'
        : `${journal.name}: a peer-reviewed journal.`,
  };
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

// The platform's own pages, shown in the platform's frame whatever journal
// the host names.
const PLATFORM_PATHS = /^\/(platform|start)(\/|$)/;
// What a suspended or cancelled journal still shows: signing in, and the
// owner's billing page (to pay or choose a plan).
const OPEN_WHEN_SUSPENDED = /^\/(login|mfa|forgot-password|reset-password|verify-email|admin\/billing)(\/|$)/;

export default async function RootLayout({ children }: { children: ReactNode }) {
  const path = await currentPath();
  const shell = (body: ReactNode) => (
    <html lang="en" className={`${literata.variable} ${plex.variable}`}>
      <body className="min-h-screen font-serif">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:bg-sheet focus:p-2">
          Skip to content
        </a>
        {body}
      </body>
    </html>
  );

  const journal = await journalHere();
  if (PLATFORM_PATHS.test(path) || !journal) {
    const me = await getMe();
    return shell(
      <>
        <PlatformHeader signedIn={me !== null} admin={me?.platform_admin === true} />
        <main id="main">{journal || PLATFORM_PATHS.test(path) || OPEN_WHEN_SUSPENDED.test(path) ? children : <NoJournal />}</main>
      </>,
    );
  }

  const [me, site] = await Promise.all([getMe(), siteInfo()]);
  const closed = journal.status === 'suspended' || journal.status === 'cancelled';
  return shell(
    <>
      {site?.site_notice && !closed && (
        <div role="status" data-testid="site-notice" className="bg-wheat px-4 py-2 text-center font-sans text-sm text-ink">
          {site.site_notice}
        </div>
      )}
      <SiteHeader me={me} site={site} journal={journal} />
      <main id="main">{closed && !OPEN_WHEN_SUSPENDED.test(path) ? <Suspended name={journal.name} cancelled={journal.status === 'cancelled'} /> : children}</main>
      {!closed && <SiteFooter site={site} journal={journal} />}
    </>,
  );
}

function PlatformHeader({ signedIn, admin }: { signedIn: boolean; admin: boolean }) {
  return (
    <header className="bg-band text-band-fg">
      <nav aria-label="Platform" className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-4 font-sans text-sm [&_a]:text-band-fg [&_a]:no-underline [&_a:hover]:underline">
        <span className="font-serif text-xl font-semibold">Journal platform</span>
        <Link href="/start">Start a journal</Link>
        {admin && <Link href="/platform">Platform portal</Link>}
        <span className="ml-auto">{signedIn ? <Link href="/account">Your account</Link> : <Link href="/login">Sign in</Link>}</span>
      </nav>
    </header>
  );
}

function NoJournal() {
  return (
    <div className="mx-auto max-w-3xl space-y-3 px-4 py-12">
      <h1 className="text-3xl font-semibold">Journals, published here</h1>
      <p>This is the home of a publishing platform for peer-reviewed journals. Each journal lives at its own address.</p>
      <p className="font-sans">
        <Link href="/start">Start a journal</Link>
      </p>
    </div>
  );
}

function Suspended({ name, cancelled }: { name: string; cancelled: boolean }) {
  return (
    <div className="mx-auto max-w-3xl space-y-3 px-4 py-12" data-testid="journal-suspended">
      <h1 className="text-3xl font-semibold">{cancelled ? `${name} is closed` : `${name} is unavailable`}</h1>
      <p>
        {cancelled
          ? 'This journal is no longer published on this platform.'
          : 'This journal is temporarily unavailable. Its articles and records are kept, and the journal will be back once its administrators have resolved the matter.'}
      </p>
      <p className="font-sans text-sm">
        Administrators: <Link href="/login?next=/admin/billing">sign in</Link> to see the journal’s plan and billing.
      </p>
    </div>
  );
}
