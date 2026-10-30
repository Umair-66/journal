'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Portal, useLoad, Modal } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
import { FileTable, Timeline } from '@/components/Timeline';
import { api, fmtSize } from '@/lib/client';
import { DECISION_LABEL, FILE_KIND_LABEL } from '@/lib/constants';

function Revision({ s, reload }: { s: any; reload: () => void }) {
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [note, setNote] = useState('');
  const next = s.files.filter((f: any) => f.round === s.round + 1);
  async function up(kind: string, list: FileList | null) {
    if (!list?.length) return; setErr(''); setBusy(true);
    const fd = new FormData(); fd.append('kind', kind); Array.from(list).forEach((f) => fd.append('files', f));
    try { await api('POST', `/submissions/${s.id}/files`, fd); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function send() { setErr(''); setBusy(true); try { await api('POST', `/submissions/${s.id}/revision`, { note }); reload(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }
  return <section className="panel" style={{ borderColor: 'var(--amber)' }}><h2>Submit your revision</h2>
    <p className="muted" style={{ fontSize: '.92rem' }}>Upload a point-by-point response to the reviewers and a clean revised manuscript. A tracked-changes version is recommended.</p>
    <div className="grid3">{[['response_to_reviewers', 'Response to reviewers (required)'], ['revised_clean', 'Revised manuscript, clean (required)'], ['revised_tracked', 'Revised manuscript, tracked changes']].map(([k, l]) =>
      <label key={k} className="card" htmlFor={`rv-${k}`} style={{ cursor: 'pointer' }}><strong style={{ fontSize: '.92rem' }}>{l}</strong>
        {next.filter((f: any) => f.kind === k).map((f: any) => <span key={f.id} className="okmsg">✓ {f.original_name} ({fmtSize(f.size)})</span>)}
        <span className="btn btn-o btn-s" style={{ justifySelf: 'start' }}>Choose file</span><input id={`rv-${k}`} type="file" className="sr" onChange={(e) => { up(k, e.target.files); e.target.value = ''; }} /></label>)}</div>
    <label htmlFor="rv-more" style={{ fontWeight: 500 }}>Additional revised figures or supplementary files<input id="rv-more" type="file" multiple onChange={(e) => { up('supplementary', e.target.files); e.target.value = ''; }} /></label>
    <label htmlFor="rv-note">Message to the editor (optional)<textarea id="rv-note" value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 80 }} /></label>
    {err ? <p className="err">{err}</p> : null}
    <div><button className="btn btn-p" disabled={busy} onClick={send}>Submit revision</button></div></section>;
}

export default function Page({ params }: { params: { id: string } }) {
  const { data: s, error, reload } = useLoad<any>(`/submissions/${params.id}`);
  const [w, setW] = useState(false); const [reason, setReason] = useState(''); const [werr, setWerr] = useState('');
  return <Portal title={s?.code ? `Manuscript ${s.code}` : 'Manuscript'} actions={s ? <StatusPill s={s.status} /> : null}>
    {error ? <Note>{error}</Note> : !s ? <p className="muted">Loading…</p> : <>
      {s.article_slug ? <Note ok>Your article is published. <Link href={`/articles/${s.article_slug}`}>View the article page</Link>.</Note> : null}
      <section className="panel"><h2 style={{ fontSize: '1.25rem' }}>{s.title}</h2>
        <dl className="dl-grid"><dt>Article type</dt><dd>{s.article_type}</dd><dt>Subject area</dt><dd>{s.subject_area}</dd><dt>Submitted</dt><dd>{s.submitted_at?.slice(0, 10) || '—'}</dd><dt>Version</dt><dd>{s.round}</dd>
          <dt>Authors</dt><dd>{s.authors.map((a: any) => a.name + (a.is_corresponding ? ' *' : '')).join(', ')}</dd><dt>Keywords</dt><dd>{s.keywords}</dd></dl>
        <details><summary style={{ cursor: 'pointer', fontWeight: 500 }}>Abstract</summary><p className="prose-body" style={{ marginTop: 8 }}>{s.abstract}</p></details>
      </section>
      {s.status === 'revision_requested' ? <Revision s={s} reload={reload} /> : null}
      {s.decisions.length ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Decisions and reviewer comments</h2>
        {s.decisions.map((d: any, i: number) => <div key={i} style={{ display: 'grid', gap: 10 }}>
          <p><strong>{DECISION_LABEL[d.decision] || d.decision}</strong> <span className="muted">· version {d.round} · {d.created_at}</span></p>
          <div className="letter">{d.letter}</div>
          {s.reviews.filter((r: any) => r.round === d.round).map((r: any, j: number) => <div key={j} style={{ display: 'grid', gap: 6 }}><strong style={{ fontSize: '.92rem' }}>Reviewer {j + 1}</strong><div className="letter">{r.comments_author}</div></div>)}
        </div>)}</section> : null}
      <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Files</h2><FileTable files={s.files} /></section>
      <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>History</h2><Timeline events={s.events} /></section>
      {['submitted', 'with_editor', 'under_review', 'revision_requested', 'revised'].includes(s.status) ? <div><button className="btn btn-d btn-s" onClick={() => setW(true)}>Withdraw manuscript</button></div> : null}
      {w ? <Modal title="Withdraw manuscript" onClose={() => setW(false)}><p className="muted">Withdrawing stops the review process. This cannot be undone.</p>
        <label htmlFor="wr">Reason<textarea id="wr" value={reason} onChange={(e) => setReason(e.target.value)} /></label>{werr ? <p className="err">{werr}</p> : null}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}><button className="btn btn-o" onClick={() => setW(false)}>Cancel</button><button className="btn btn-d" onClick={async () => { try { await api('POST', `/submissions/${s.id}/withdraw`, { reason }); setW(false); reload(); } catch (e: any) { setWerr(e.message); } }}>Withdraw</button></div></Modal> : null}
    </>}
  </Portal>;
}
