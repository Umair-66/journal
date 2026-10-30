import { EMBLEM_INNER, COVER_SVG } from '@/lib/brand';
import { STATUS } from '@/lib/constants';

export function Emblem({ size, className }: { size?: number; className?: string }) {
  return <svg viewBox="0 0 120 120" aria-hidden="true" focusable="false" width={size} height={size} className={className} dangerouslySetInnerHTML={{ __html: EMBLEM_INNER }} />;
}
export function Cover() {
  return <div className="cover" dangerouslySetInnerHTML={{ __html: COVER_SVG }} />;
}
export const Arrow = () => <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 10h13M11 5l5 5-5 5" /></svg>;
export const Chevron = () => <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="M2 3.5l3 3 3-3" /></svg>;
export const InfoIcon = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="10" cy="10" r="8" /><path d="M10 9v5M10 6.2v.1" /></svg>;
export const OkIcon = () => <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="10" cy="10" r="8" /><path d="M6.5 10.2l2.4 2.4 4.6-5" /></svg>;

export function Note({ children, ok }: { children: React.ReactNode; ok?: boolean }) {
  return <div className={'note' + (ok ? ' ok' : '')}>{ok ? <OkIcon /> : <InfoIcon />}<div>{children}</div></div>;
}
export function StatusPill({ s }: { s: string }) {
  const [label, cls] = STATUS[s] || [s, 'pa'];
  return <span className={`pill ${cls}`}><span className="dot" />{label}</span>;
}
