'use client';
import { useState } from 'react';
export function CiteBox({ a }: { a: any }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const yr = a.published_at?.slice(0, 4);
  const v = `${a.authors.map((x: any) => x.name).join(', ')}. ${a.title}. J Biosci Integr. ${yr}${a.volume ? `;${a.volume}${a.issue ? `(${a.issue})` : ''}` : ''}${a.pages ? `:${a.pages}` : ''}.${a.doi ? ` doi:${a.doi}` : ''}`;
  async function copy() {
    try { await navigator.clipboard.writeText(v); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  }
  return <>
    <button className="btn btn-o" onClick={() => setOpen(!open)} aria-expanded={open}>Cite this article</button>
    {open ? <div style={{ display: 'grid', gap: 8 }}><div className="cite-box" id="cite-text">{v}</div><button className="btn btn-o btn-s" onClick={copy}>{copied ? 'Copied' : 'Copy citation'}</button></div> : null}
  </>;
}
