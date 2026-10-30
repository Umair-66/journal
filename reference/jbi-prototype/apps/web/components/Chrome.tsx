'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Arrow, Chevron, Cover, Emblem } from './Brand';
import { api } from '@/lib/client';
import type { Me } from '@/lib/api';

const PORTAL = ['/dashboard', '/reviewer', '/editor', '/admin', '/account', '/login', '/register', '/forgot-password', '/reset-password', '/verify-email'];
export const isPortal = (p: string) => PORTAL.some((x) => p === x || p.startsWith(x + '/'));

const LABELS: [string, string][] = [
  ['/about', 'About'], ['/aims-and-scope', 'Aims and scope'], ['/editorial-board', 'Editorial board'], ['/indexing', 'Indexing'],
  ['/contact', 'Contact'], ['/submission-guidelines', 'Submission guidelines'], ['/article-types', 'Article types'], ['/submit', 'Submit manuscript'],
  ['/fees', 'Publication fees'], ['/current-issue', 'Current issue'], ['/issues', 'Volumes and issues'], ['/articles', 'Articles'], ['/ethics', 'Publication ethics'],
  ['/peer-review', 'Peer review'], ['/open-access', 'Open access'], ['/copyright', 'Copyright'], ['/privacy', 'Privacy'], ['/terms', 'Terms'],
  ['/accessibility', 'Accessibility'], ['/updates', 'Journal updates'],
];

function roleHome(me: NonNullable<Me>) {
  if (me.roles.includes('admin')) return '/admin';
  if (me.roles.includes('editor')) return '/editor';
  return '/dashboard';
}

export function SiteHeader({ me, notice }: { me: Me; notice?: string }) {
  const router = useRouter();
  const person = <svg width="17" height="18" viewBox="0 0 18 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><circle cx="9" cy="6" r="4" /><path d="M1.5 19c.8-4 3.8-6 7.5-6s6.7 2 7.5 6" /></svg>;
  async function logout() {
    await api('POST', '/auth/logout').catch(() => {});
    router.push('/');
    router.refresh();
  }
  return (
    <>
      {notice ? <div className="notice-bar" role="status"><div className="wrap">{notice}</div></div> : null}
      <header className="site">
        <div className="wrap hdr">
          <Link className="brand" href="/" aria-label="Journal of Bioscience Integration, home">
            <Emblem />
            <span><span className="t1">Journal of</span><span className="t2">Bioscience Integration</span></span>
          </Link>
          <span className="acts">
            {me ? (
              <>
                <Link href={roleHome(me)}>{person}{me.first_name}</Link>
                <button onClick={logout}>Sign out</button>
              </>
            ) : (
              <>
                <Link href="/login">{person}Sign in</Link>
                <Link href="/register">Register</Link>
              </>
            )}
          </span>
        </div>
        <div className="gnav-row">
          <div className="wrap gnav">
            <Link href="/articles">Find articles</Link>
            <Link href="/submission-guidelines">Publish with us</Link>
            <Link href="/dashboard">Track your submission</Link>
            <span className="vsep" aria-hidden="true" />
            <Link href="/articles?focus=1" className="gsearch"><svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="8.5" cy="8.5" r="6" /><path d="M13 13l5 5" /></svg>Search</Link>
            {me && (me.roles.includes('reviewer')) ? <span className="gright"><Link href="/reviewer">Reviewer centre</Link></span> : null}
          </div>
        </div>
      </header>
    </>
  );
}

export function JournalBand({ settings }: { settings: any }) {
  const p = usePathname();
  if (isPortal(p)) return null;
  const full = p === '/';
  const label = full ? '' : (LABELS.find(([k]) => p === k || p.startsWith(k + '/'))?.[1] || '');
  const j = settings?.journal || {};
  return (
    <section className={'jband' + (full ? '' : ' compact')}>
      <div className="wrap">
        <div className="jcrumb">
          <Link href="/">Home</Link><span>›</span>
          {label ? <><Link href="/">Journal of Bioscience Integration</Link><span>›</span><span>{label}</span></> : <span>Journal of Bioscience Integration</span>}
        </div>
        <div className="jmain">
          {full ? <Cover /> : null}
          <div className="jt">
            {full ? <h1><Link href="/">Journal of Bioscience Integration</Link></h1> : <p className="jtitle"><Link href="/">Journal of Bioscience Integration</Link></p>}
            {full ? (
              <dl className="jmeta">
                <div><dt>Publishing model</dt><dd>{j.publishing_model || 'To be confirmed'}</dd></div>
                <div><dt>Peer review</dt><dd>Independent expert review</dd></div>
              </dl>
            ) : null}
            <div className="jcta">
              <Link className="btn-pill" href="/submit">Submit your manuscript <Arrow /></Link>
            </div>
          </div>
        </div>
      </div>
      {full ? (
        <div className="jstrip"><div className="wrap">
          <span>ISSN (online): {j.issn_online || 'Pending'}</span><span>Abbreviation: {j.abbreviation || 'JBI'}</span><span>Publisher: {j.publisher || 'To be confirmed'}</span>
        </div></div>
      ) : null}
    </section>
  );
}

const MENU: [string, [string, string][] | string][] = [
  ['About this journal', [['/about', 'About the journal'], ['/aims-and-scope', 'Aims and scope'], ['/editorial-board', 'Editorial board'], ['/indexing', 'Indexing and abstracting'], ['/contact', 'Contact us']]],
  ['Articles', [['/current-issue', 'Current issue'], ['/issues', 'Volumes and issues'], ['/articles', 'All articles']]],
  ['For authors', [['/submission-guidelines', 'Submission guidelines'], ['/article-types', 'Article types'], ['/submit', 'Submit manuscript'], ['/fees', 'Publication fees']]],
  ['Policies', [['/ethics', 'Publication ethics'], ['/peer-review', 'Peer-review policy'], ['/open-access', 'Open access and subscription'], ['/copyright', 'Copyright and licensing']]],
  ['Journal updates', '/updates'],
];

export function JournalNav({ showFees }: { showFees: boolean }) {
  const p = usePathname();
  const [open, setOpen] = useState<number | null>(null);
  const [mob, setMob] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { setOpen(null); setMob(false); }, [p]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(null); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); };
    document.addEventListener('click', h); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('click', h); document.removeEventListener('keydown', k); };
  }, []);
  if (isPortal(p)) return null;
  return (
    <div className="jnav-row" ref={ref}>
      <div className="wrap jnav-wrap">
        <button className="jburger" aria-expanded={mob} aria-controls="mainnav" onClick={() => setMob(!mob)}>Journal menu <Chevron /></button>
        <nav className={'main' + (mob ? ' show' : '')} id="mainnav" aria-label="Journal">
          {MENU.map(([label, items], i) => typeof items === 'string' ? (
            <div className="mi" key={label}><Link href={items}>{label}</Link></div>
          ) : (
            <div className={'mi' + (open === i ? ' open' : '')} key={label}>
              <button aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>{label} <Chevron /></button>
              <div className="dd">{items.filter(([h]) => showFees || h !== '/fees').map(([h, t]) => <Link key={h} href={h}>{t}</Link>)}</div>
            </div>
          ))}
        </nav>
      </div>
    </div>
  );
}

export function Footer({ settings }: { settings: any }) {
  const j = settings?.journal || {};
  return (
    <footer className="site">
      <div className="wrap">
        <div className="fgrid">
          <div>
            <Link className="fb" href="/" style={{ opacity: 1 }}>
              <Emblem />
              <span><span style={{ display: 'block', fontSize: '.66rem', letterSpacing: '.2em', fontWeight: 600, opacity: .7 }}>JOURNAL OF</span><span style={{ fontFamily: 'var(--f-display)', fontSize: '1.25rem', fontWeight: 600 }}>Bioscience Integration</span></span>
            </Link>
            <p className="small">An international, multidisciplinary journal integrating agricultural, molecular, computational and biomedical bioscience.</p>
            <p className="small mono" style={{ fontSize: '.76rem' }}>ISSN: {j.issn_online || 'pending'} · {j.abbreviation || 'JBI'}</p>
          </div>
          <div><h4>Journal</h4><Link href="/about">About</Link><Link href="/aims-and-scope">Aims and scope</Link><Link href="/editorial-board">Editorial board</Link><Link href="/indexing">Indexing</Link><Link href="/contact">Contact us</Link></div>
          <div><h4>Authors</h4><Link href="/submission-guidelines">Submission guidelines</Link><Link href="/article-types">Article types</Link><Link href="/submit">Submit manuscript</Link>{settings?.show_fees_page !== false ? <Link href="/fees">Publication fees</Link> : null}</div>
          <div><h4>Policies</h4><Link href="/ethics">Publication ethics</Link><Link href="/peer-review">Peer review</Link><Link href="/open-access">Open access</Link><Link href="/copyright">Copyright</Link></div>
          <div><h4>Website</h4><Link href="/current-issue">Current issue</Link><Link href="/articles">All articles</Link><Link href="/privacy">Privacy policy</Link><Link href="/terms">Terms of use</Link><Link href="/accessibility">Accessibility</Link></div>
        </div>
        <div className="fbase"><span>© {new Date().getFullYear()} Journal of Bioscience Integration. Publisher: {j.publisher || 'to be confirmed'}.</span><span>{j.editorial_email && !/confirm/i.test(j.editorial_email) ? j.editorial_email : ''}</span></div>
      </div>
    </footer>
  );
}
