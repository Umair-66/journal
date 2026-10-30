import { Emblem } from './Brand';
export function AuthCard({ title, sub, children, wide }: { title: string; sub?: string; children: React.ReactNode; wide?: boolean }) {
  return <div className="wrap" style={{ paddingBlock: '48px 72px' }}><div className="auth-card" style={wide ? { maxWidth: 600 } : undefined}>
    <div className="brandmark"><Emblem /></div>
    <div style={{ textAlign: 'center' }}><h1 style={{ fontSize: '1.6rem' }}>{title}</h1>{sub ? <p className="muted" style={{ fontSize: '.92rem', marginTop: 4 }}>{sub}</p> : null}</div>
    {children}
  </div></div>;
}
