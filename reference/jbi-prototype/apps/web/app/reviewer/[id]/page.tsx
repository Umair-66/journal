'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Portal, useLoad } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
import { FileTable } from '@/components/Timeline';
import { api } from '@/lib/client';
import { DECISION_LABEL } from '@/lib/constants';
export default function Page({ params }: { params: { id: string } }) {
  const { data: r, error, reload } = useLoad<any>(`/reviews/${params.id}`);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [att, setAtt] = useState<any[]>([]);
  async function respond(accept: boolean) { setBusy(true); setErr(''); try { await api('POST', `/reviews/${params.id}/respond`, { accept }); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(''); const f = new FormData(e.currentTarget);
    if (!f.get('recommendation')) { setErr('Choose a recommendation.'); return; }
    setBusy(true);
    try { await api('POST', `/reviews/${params.id}/submit`, { recommendation: f.get('recommendation'), comments_author: f.get('ca'), comments_editor: f.get('ce') || '' }); reload(); } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  }
  async function attach(list: FileList | null) { if (!list?.length) return; const fd = new FormData(); Array.from(list).forEach((f) => fd.append('files', f)); try { setAtt(await api('POST', `/reviews/${params.id}/files`, fd)); } catch (e: any) { setErr(e.message); } }
  return <Portal title="Review" need={['reviewer', 'editor', 'admin']} actions={r ? <StatusPill s={r.status} /> : null}>
    {error ? <Note>{error}</Note> : !r ? <p className="muted">Loading…</p> : <>
      <section className="panel"><span className="mono muted">{r.submission.code} · version {r.round} · due {r.due_date}</span><h2 style={{ fontSize: '1.25rem' }}>{r.submission.title}</h2>
        <dl className="dl-grid"><dt>Article type</dt><dd>{r.submission.article_type}</dd><dt>Subject area</dt><dd>{r.submission.subject_area}</dd><dt>Keywords</dt><dd>{r.submission.keywords}</dd></dl>
        <h3>Abstract</h3><p className="prose-body">{r.submission.abstract}</p></section>
      {r.status === 'invited' ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Will you review this manuscript?</h2><p className="muted">Accept only if you have the expertise and no competing interest, and can complete the review by {r.due_date}.</p>
        {err ? <p className="err">{err}</p> : null}<div style={{ display: 'flex', gap: 10 }}><button className="btn btn-p" disabled={busy} onClick={() => respond(true)}>Accept invitation</button><button className="btn btn-o" disabled={busy} onClick={() => respond(false)}>Decline</button></div></section> : null}
      {['accepted', 'completed'].includes(r.status) ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Manuscript files</h2><FileTable files={r.files} /></section> : null}
      {r.status === 'accepted' ? <form className="form panel" style={{ maxWidth: 'none' }} onSubmit={submit}><h2 style={{ fontSize: '1.2rem' }}>Your review</h2>
        <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: 8 }}><legend style={{ fontWeight: 500, fontSize: '.9rem', marginBottom: 6 }}>Recommendation</legend>
          {['accept', 'minor_revision', 'major_revision', 'reject'].map((k) => <label className="check" key={k} htmlFor={`rec-${k}`}><input type="radio" id={`rec-${k}`} name="recommendation" value={k} /> {DECISION_LABEL[k]}</label>)}</fieldset>
        <label htmlFor="ca">Comments to the authors<textarea id="ca" name="ca" required minLength={20} style={{ minHeight: 220 }} placeholder="Summary, major issues, minor issues. These comments are shared with the authors without your name." /></label>
        <label htmlFor="ce">Confidential comments to the editor (optional)<textarea id="ce" name="ce" style={{ minHeight: 100 }} /></label>
        <label htmlFor="ra">Attach an annotated file (optional)<input id="ra" type="file" multiple onChange={(e) => attach(e.target.files)} /></label>{att.map((a) => <span key={a.id} className="okmsg">✓ {a.original_name}</span>)}
        {err ? <p className="err" role="alert">{err}</p> : null}<div><button className="btn btn-p" disabled={busy}>Submit review</button></div></form> : null}
      {r.status === 'completed' ? <Note ok>Thank you. Your review was submitted with the recommendation <strong>{DECISION_LABEL[r.recommendation]}</strong>.</Note> : null}
      {r.status === 'declined' ? <Note>You declined this invitation.</Note> : null}
      <p><Link href="/reviewer">Back to reviewer centre</Link></p>
    </>}
  </Portal>;
}
