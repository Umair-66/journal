'use client';
import { Portal, useLoad } from '@/components/Portal';
function Log() {
  const { data } = useLoad<any[]>('/admin/audit');
  if (!data) return <p className="muted">Loading…</p>;
  return <div className="tbl-wrap"><table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th></tr></thead><tbody>{data.map((a, i) => <tr key={i}><td className="mono">{a.created_at}</td><td>{a.actor}</td><td>{a.action}</td><td style={{ overflowWrap: 'anywhere' }}>{a.target}</td></tr>)}</tbody></table></div>;
}
export default function Page() { return <Portal title="Admin activity log" need={['admin']}><Log /></Portal>; }
