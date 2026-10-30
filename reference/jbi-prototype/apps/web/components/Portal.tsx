'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useContext, useEffect, useState } from 'react';
import { api } from '@/lib/client';

export type User = { id: string; email: string; title?: string; first_name: string; last_name: string; affiliation?: string; country?: string; orcid?: string; expertise?: string; roles: string[]; email_verified: boolean; wants_review?: boolean; wants_alerts?: boolean };
const Ctx = createContext<{ user: User; reload: () => void } | null>(null);
export const useUser = () => useContext(Ctx)!;

export function Portal({ title, need, children, actions }: { title: string; need?: string[]; children: React.ReactNode; actions?: React.ReactNode }) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const router = useRouter(); const path = usePathname();
  const load = () => api<{ user: User | null }>('GET', '/auth/me').then((r) => setUser(r.user)).catch(() => setUser(null));
  useEffect(() => { load(); }, []);
  useEffect(() => { if (user === null) router.replace('/login?next=' + encodeURIComponent(path)); }, [user, path, router]);
  if (!user) return <div className="wrap page-pad"><p className="muted">Loading…</p></div>;
  if (need && !need.some((r) => user.roles.includes(r))) return <div className="wrap page-pad"><h1>Access denied</h1><p className="muted" style={{ marginTop: 8 }}>Your account does not have permission to open this page.</p><p style={{ marginTop: 12 }}><Link href="/dashboard">Go to your dashboard</Link></p></div>;
  const r = user.roles;
  const links: [string, string][] = [['/dashboard', 'My submissions'], ['/submit', 'New submission']];
  if (r.includes('reviewer')) links.push(['/reviewer', 'Reviewer centre']);
  if (r.includes('editor') || r.includes('admin')) links.push(['/editor', 'Editorial workspace']);
  if (r.includes('admin')) links.push(['/admin', 'Admin overview'], ['/admin/users', 'Users'], ['/admin/articles', 'Articles'], ['/admin/board', 'Editorial board'], ['/admin/announcements', 'Announcements'], ['/admin/messages', 'Messages']);
  links.push(['/account', 'Account settings']);
  const active = links.map((l) => l[0]).filter((h) => path === h || path.startsWith(h + '/')).sort((a, b) => b.length - a.length)[0];
  return (
    <Ctx.Provider value={{ user, reload: load }}>
      <section className="portal-head"><div className="wrap"><h1>{title}</h1><div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>{actions}<span className="pill p2">{user.first_name} {user.last_name} · {r.filter((x) => x !== 'author').join(', ') || 'author'}</span></div></div></section>
      <div className="wrap dash">
        <nav className="side" aria-label="Dashboard">{links.map(([h, t]) => <Link key={h} href={h} className={h === active ? 'on' : ''}>{t}</Link>)}<Link href="/">Journal home</Link></nav>
        <div style={{ minWidth: 0, display: 'grid', gap: 20, alignContent: 'start' }}>{children}</div>
      </div>
    </Ctx.Provider>
  );
}

export function useLoad<T>(path: string | null, deps: any[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const reload = () => { if (!path) return; api<T>('GET', path).then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reload, [path, ...deps]);
  return { data, error, reload, setData };
}

export function Toast({ msg, onDone }: { msg: string; onDone: () => void }) {
  useEffect(() => { if (msg) { const t = setTimeout(onDone, 3200); return () => clearTimeout(t); } }, [msg, onDone]);
  return <div className={'toast' + (msg ? ' show' : '')} role="status" aria-live="polite">{msg}</div>;
}
export function useToast() {
  const [msg, setMsg] = useState('');
  return { toast: setMsg, node: <Toast msg={msg} onDone={() => setMsg('')} /> };
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose(); document.addEventListener('keydown', k); return () => document.removeEventListener('keydown', k); }, [onClose]);
  return <div className="modal-bg" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}><div className="modal" role="dialog" aria-modal="true" aria-label={title} style={{ maxWidth: 640 }}>
    <header><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close" style={{ width: 34, height: 34 }}>✕</button></header>{children}</div></div>;
}
