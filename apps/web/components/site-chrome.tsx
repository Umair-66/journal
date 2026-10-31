import Link from 'next/link';
import { EDITORIAL_ROLES, PUBLISHING_MODEL_LABELS, publishingModel, type MeResponse, type RoleName, type SiteInfo } from '@jbi/shared';
import { LogoutButton } from './logout-button';

function holds(me: MeResponse, ...roles: readonly RoleName[]) {
  return me.roles.some((r) => roles.includes(r.role));
}

export function SiteHeader({ me, site = null }: { me: MeResponse | null; site?: SiteInfo | null }) {
  const open = site?.submissions_open !== false;
  return (
    <header className="bg-band text-band-fg">
      <div className="mx-auto max-w-5xl px-4 pt-4">
        <Link href="/" className="flex items-center gap-3 text-band-fg no-underline">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed SVG; next/image adds nothing */}
          <img src="/brand/jbi-emblem-white.svg" alt="" width={48} height={48} className="h-12 w-12 flex-none" />
          <span className="leading-tight">
            <span className="block font-sans text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-band-fg/80">Journal of</span>
            <span className="block font-serif text-xl font-semibold sm:text-2xl">Bioscience Integration</span>
            <span className="sr-only"> (JBI)</span>
          </span>
        </Link>
      </div>
      <nav aria-label="Main" className="mx-auto max-w-5xl px-4 py-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 font-sans text-sm [&_a]:inline-block [&_a]:py-1 [&_a]:text-band-fg [&_a]:no-underline [&_a:hover]:underline">
          <li><Link href="/about">About</Link></li>
          <li><Link href="/about/aims-and-scope">Aims and scope</Link></li>
          <li><Link href="/about/editorial-board">Editorial board</Link></li>
          <li><Link href="/issues">Issues</Link></li>
          <li><Link href="/for-authors/guidelines">For authors</Link></li>
          <li><Link href="/policies">Policies</Link></li>
          <li><Link href="/search">Search</Link></li>
          <li><Link href="/announcements">Updates</Link></li>
          <li><Link href="/about/contact">Contact</Link></li>
        </ul>
      </nav>
      <div className="border-t border-band-fg/20">
        <ul className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1 font-sans text-xs [&_a]:inline-block [&_a]:py-1.5 [&_a]:text-band-fg/80 [&_a]:no-underline [&_a:hover]:underline [&_button]:py-1.5">
          {me ? (
            <>
              <li><Link href="/journal">Dashboard</Link></li>
              {holds(me, 'author') && <li><Link href="/submissions">My submissions</Link></li>}
              {holds(me, 'reviewer') && <li><Link href="/reviews">My reviews</Link></li>}
              {holds(me, ...EDITORIAL_ROLES) && <li><Link href="/editorial">Editorial</Link></li>}
              {holds(me, ...EDITORIAL_ROLES, 'copyeditor', 'layout_editor', 'proofreader') && <li><Link href="/production">Production</Link></li>}
              {holds(me, 'journal_manager', 'site_admin') && <li><Link href="/admin">Admin</Link></li>}
              <li className="ml-auto"><Link href="/account">{me.given_name} {me.family_name}</Link></li>
              <li className="text-band-fg/80"><LogoutButton /></li>
            </>
          ) : (
            <>
              {open && <li><Link href="/submit">Submit a manuscript</Link></li>}
              <li className="ml-auto"><Link href="/login">Sign in</Link></li>
              <li><Link href="/register">Register</Link></li>
            </>
          )}
        </ul>
      </div>
    </header>
  );
}

export function SiteFooter({ site }: { site: SiteInfo | null }) {
  return (
    <footer className="mt-12 bg-band font-sans text-sm text-band-fg/80">
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-8 sm:grid-cols-3 [&_a]:inline-block [&_a]:py-1 [&_a]:text-band-fg/80">
        <div className="space-y-1">
          <p className="font-serif text-base text-band-fg">Journal of Bioscience Integration</p>
          <p data-testid="issn">
            ISSN {site?.issn_online ?? '0000-0000'} (Online) · ISSN {site?.issn_print ?? '0000-0000'} (Print){/* preflight-allow: fallback if the api is down; the database check covers the settings */}
          </p>
          <p>
            Published by {site?.publisher_name ?? '[Publisher name]'}, {site?.publisher_street ?? '[Street address]'},{' '}{/* preflight-allow: fallback if the api is down */}
            {site?.publisher_city ?? '[City]'}, {site?.publisher_country ?? 'Pakistan'}
          </p>
        </div>
        <div>
          <p className="mb-1 text-band-fg">Policies</p>
          <ul className="columns-2 gap-4">
            {(site?.policies ?? []).map((p) => (
              <li key={p.slug}>
                <Link href={`/policies/${p.slug}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-1">
          {/* R4, R5: the access model is a setting, and the licence is per article. */}
          <p data-testid="footer-model">
            Publishing model: {PUBLISHING_MODEL_LABELS[publishingModel(site?.publishing_model)]}. The licence of each article is shown on its
            page.
          </p>
          <p>
            <Link href="/about">About</Link> · <Link href="/about/contact">Contact</Link> · <Link href="/about/editorial-board">Editorial board</Link> ·{' '}
            <Link href="/about/indexing">Indexing</Link>
          </p>
          <p>
            <Link href="/privacy">Privacy</Link> · <Link href="/terms">Terms of use</Link> · <Link href="/accessibility">Accessibility</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
