import { EVENT_LABEL, FILE_KIND_LABEL } from '@/lib/constants';
export function Timeline({ events }: { events: any[] }) {
  return <ul className="timeline">{events.map((e, i) => <li key={i}><time>{e.created_at}</time><span><strong style={{ fontWeight: 500 }}>{EVENT_LABEL[e.kind] || e.kind}</strong>{e.internal ? <span className="tag-int">Internal</span> : null}{e.note ? <span className="muted"> · {e.note}</span> : null}{e.actor ? <span className="muted"> · {e.actor}</span> : null}</span></li>)}</ul>;
}
export function FileTable({ files }: { files: any[] }) {
  if (!files.length) return <p className="muted" style={{ fontSize: '.9rem' }}>No files.</p>;
  return <div className="tbl-wrap"><table><thead><tr><th>File</th><th>Type</th><th>Version</th><th></th></tr></thead><tbody>{files.map((f) => <tr key={f.id}><td style={{ overflowWrap: 'anywhere' }}>{f.original_name}</td><td>{FILE_KIND_LABEL[f.kind] || f.kind}</td><td className="mono">{f.round}</td><td><a className="btn btn-o btn-s" href={`/api/files/${f.id}`}>Download</a></td></tr>)}</tbody></table></div>;
}
