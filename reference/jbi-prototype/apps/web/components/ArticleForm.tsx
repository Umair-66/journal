'use client';
import { useState } from 'react';
import { ARTICLE_TYPES, SUBJECT_AREAS } from '@/lib/constants';
export type ArticleInput = { title: string; abstract: string; keywords: string; article_type: string; subject_area: string; authors: { name: string; affiliation: string; orcid: string; corresponding: boolean }[]; volume: any; issue: any; pages: string; doi: string; license: string; access_status: string; received_at: string; accepted_at: string; published_at: string; body: string; references_text: string; declarations: string };
export const emptyArticle = (): ArticleInput => ({ title: '', abstract: '', keywords: '', article_type: ARTICLE_TYPES[0], subject_area: SUBJECT_AREAS[0], authors: [{ name: '', affiliation: '', orcid: '', corresponding: true }], volume: '', issue: '', pages: '', doi: '', license: '', access_status: '', received_at: '', accepted_at: '', published_at: new Date().toISOString().slice(0, 10), body: '', references_text: '', declarations: '' });

export function ArticleForm({ initial, submitLabel, onSubmit }: { initial: ArticleInput; submitLabel: string; onSubmit: (a: any) => Promise<void> }) {
  const [a, setA] = useState<ArticleInput>(initial);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const set = (k: keyof ArticleInput, v: any) => setA({ ...a, [k]: v });
  const setAu = (i: number, k: string, v: any) => set('authors', a.authors.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  async function go(e: React.FormEvent) {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await onSubmit({ ...a, volume: a.volume ? Number(a.volume) : null, issue: a.issue ? Number(a.issue) : null }); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  }
  const opt = (list: string[], v: string) => (list.includes(v) ? list : [v, ...list]);
  return <form className="form" style={{ maxWidth: 'none' }} onSubmit={go}>
    <label htmlFor="ar-t">Title<input id="ar-t" value={a.title} onChange={(e) => set('title', e.target.value)} required /></label>
    <div className="row2"><label htmlFor="ar-ty">Article type<select id="ar-ty" value={a.article_type} onChange={(e) => set('article_type', e.target.value)}>{opt(ARTICLE_TYPES, a.article_type).map((t) => <option key={t}>{t}</option>)}</select></label>
      <label htmlFor="ar-ar">Subject area<select id="ar-ar" value={a.subject_area} onChange={(e) => set('subject_area', e.target.value)}>{opt(SUBJECT_AREAS, a.subject_area).map((t) => <option key={t}>{t}</option>)}</select></label></div>
    <fieldset style={{ border: '1px solid var(--line)', borderRadius: 6, padding: 12, display: 'grid', gap: 10 }}><legend style={{ fontSize: '.86rem', fontWeight: 500, padding: '0 4px' }}>Authors (in publication order)</legend>
      {a.authors.map((x, i) => <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1.6fr) minmax(0,1fr) auto', gap: 8, alignItems: 'end' }}>
        <label htmlFor={`au-n${i}`}>Name<input id={`au-n${i}`} value={x.name} onChange={(e) => setAu(i, 'name', e.target.value)} /></label>
        <label htmlFor={`au-a${i}`}>Affiliation<input id={`au-a${i}`} value={x.affiliation} onChange={(e) => setAu(i, 'affiliation', e.target.value)} /></label>
        <label htmlFor={`au-o${i}`}>ORCID<input id={`au-o${i}`} value={x.orcid} onChange={(e) => setAu(i, 'orcid', e.target.value)} /></label>
        <button type="button" className="btn btn-o btn-s" onClick={() => set('authors', a.authors.filter((_, j) => j !== i))} disabled={a.authors.length < 2}>Remove</button></div>)}
      <button type="button" className="btn btn-o btn-s" style={{ justifySelf: 'start' }} onClick={() => set('authors', [...a.authors, { name: '', affiliation: '', orcid: '', corresponding: false }])}>+ Add author</button></fieldset>
    <label htmlFor="ar-ab">Abstract<textarea id="ar-ab" value={a.abstract} onChange={(e) => set('abstract', e.target.value)} style={{ minHeight: 160 }} required /></label>
    <label htmlFor="ar-kw">Keywords<input id="ar-kw" value={a.keywords} onChange={(e) => set('keywords', e.target.value)} placeholder="Comma separated" /></label>
    <div className="grid3"><label htmlFor="ar-v">Volume<input id="ar-v" type="number" min={1} value={a.volume ?? ''} onChange={(e) => set('volume', e.target.value)} /></label><label htmlFor="ar-i">Issue<input id="ar-i" type="number" min={1} value={a.issue ?? ''} onChange={(e) => set('issue', e.target.value)} /></label><label htmlFor="ar-p">Pages / article number<input id="ar-p" value={a.pages} onChange={(e) => set('pages', e.target.value)} placeholder="1–14" /></label></div>
    <div className="grid3"><label htmlFor="ar-rd">Received<input id="ar-rd" type="date" value={a.received_at || ''} onChange={(e) => set('received_at', e.target.value)} /></label><label htmlFor="ar-ad">Accepted<input id="ar-ad" type="date" value={a.accepted_at || ''} onChange={(e) => set('accepted_at', e.target.value)} /></label><label htmlFor="ar-pd">Published<input id="ar-pd" type="date" value={a.published_at || ''} onChange={(e) => set('published_at', e.target.value)} /></label></div>
    <div className="grid3"><label htmlFor="ar-doi">DOI (when assigned)<input id="ar-doi" value={a.doi} onChange={(e) => set('doi', e.target.value)} placeholder="10.xxxx/jbi.2026.0001" /></label><label htmlFor="ar-l">Licence<input id="ar-l" value={a.license} onChange={(e) => set('license', e.target.value)} placeholder="e.g. CC BY 4.0" /></label><label htmlFor="ar-as">Access status<input id="ar-as" value={a.access_status} onChange={(e) => set('access_status', e.target.value)} placeholder="e.g. Open access" /></label></div>
    <label htmlFor="ar-b">Full text (optional, plain text)<textarea id="ar-b" value={a.body} onChange={(e) => set('body', e.target.value)} style={{ minHeight: 160 }} /></label>
    <label htmlFor="ar-d">Declarations<textarea id="ar-d" value={a.declarations} onChange={(e) => set('declarations', e.target.value)} style={{ minHeight: 100 }} /></label>
    <label htmlFor="ar-r">References (one per line)<textarea id="ar-r" value={a.references_text} onChange={(e) => set('references_text', e.target.value)} style={{ minHeight: 140 }} /></label>
    {err ? <p className="err" role="alert">{err}</p> : null}
    <div><button className="btn btn-p" disabled={busy}>{busy ? 'Saving…' : submitLabel}</button></div>
  </form>;
}
