import Link from 'next/link';
import { EDITORIAL_ROLES, type MeResponse, type RoleName, type SiteInfo } from '@agriome/shared';
import { LogoutButton } from './logout-button';

function holds(me: MeResponse, ...roles: readonly RoleName[]) {
  return me.roles.some((r) => roles.includes(r.role));
}

export function SiteHeader({ me, site = null }: { me: MeResponse | null; site?: SiteInfo | null }) {
  const open = site?.submissions_open !== false;
  return (
    <header className="bg-ink text-sheet">
      <div className="mx-auto max-w-5xl px-4 pt-4">
        <Link href="/" className="font-serif text-xl font-semibold text-sheet no-underline sm:text-2xl">
          AGRIOME <span className="font-normal">— Journal of Agricultural Biosciences</span>
        </Link>
      </div>
      <nav aria-label="Main" className="mx-auto max-w-5xl px-4 py-3">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 font-sans text-sm [&_a]:inline-block [&_a]:py-1 [&_a]:text-sheet [&_a]:no-underline [&_a:hover]:underline">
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
      <div className="border-t border-field">
        <ul className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-5 gap-y-1 px-4 py-1 font-sans text-xs [&_a]:inline-block [&_a]:py-1.5 [&_a]:text-stone [&_a]:no-underline [&_a:hover]:underline [&_button]:py-1.5">
          {me ? (
            <>
              <li><Link href="/journal">Dashboard</Link></li>
              {holds(me, 'author') && <li><Link href="/submissions">My submissions</Link></li>}
              {holds(me, 'reviewer') && <li><Link href="/reviews">My reviews</Link></li>}
              {holds(me, ...EDITORIAL_ROLES) && <li><Link href="/editorial">Editorial</Link></li>}
              {holds(me, ...EDITORIAL_ROLES, 'copyeditor', 'layout_editor', 'proofreader') && <li><Link href="/production">Production</Link></li>}
              {holds(me, 'journal_manager', 'site_admin') && <li><Link href="/admin">Admin</Link></li>}
              <li className="ml-auto"><Link href="/account">{me.given_name} {me.family_name}</Link></li>
              <li className="text-stone"><LogoutButton /></li>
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
    <footer className="mt-12 bg-ink font-sans text-sm text-stone">
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-8 sm:grid-cols-3 [&_a]:inline-block [&_a]:py-1 [&_a]:text-stone">
        <div className="space-y-1">
          <p className="font-serif text-base text-sheet">AGRIOME — Journal of Agricultural Biosciences</p>
          <p data-testid="issn">
            ISSN {site?.issn_online ?? '0000-0000'} (Online) · ISSN {site?.issn_print ?? '0000-0000'} (Print){/* preflight-allow: fallback if the api is down; the database check covers the settings */}
          </p>
          <p>
            Published by {site?.publisher_name ?? '[Publisher name]'}, {site?.publisher_street ?? '[Street address]'},{' '}{/* preflight-allow: fallback if the api is down */}
            {site?.publisher_city ?? '[City]'}, {site?.publisher_country ?? 'Pakistan'}
          </p>
        </div>
        <div>
          <p className="mb-1 text-sheet">Policies</p>
          <ul className="columns-2 gap-4">
            {(site?.policies ?? []).map((p) => (
              <li key={p.slug}>
                <Link href={`/policies/${p.slug}`}>{p.title}</Link>
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-1">
          <p>
            Articles are open access under{' '}
            <a href="https://creativecommons.org/licenses/by/4.0/" rel="license noopener noreferrer">
              CC BY 4.0
            </a>
            . No fees to publish or to read.
          </p>
          <p>
            <Link href="/about/contact">Contact</Link> · <Link href="/about/editorial-board">Editorial board</Link>
          </p>
        </div>
      </div>
    </footer>
  );
}
