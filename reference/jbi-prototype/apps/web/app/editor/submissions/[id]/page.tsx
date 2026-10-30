'use client';
import Link from 'next/link';
import { useState } from 'react';
import { Portal, useLoad, useToast } from '@/components/Portal';
import { Note, StatusPill } from '@/components/Brand';
import { FileTable, Timeline } from '@/components/Timeline';
import { ArticleForm } from '@/components/ArticleForm';
import { api } from '@/lib/client';
import { DECISION_LABEL } from '@/lib/constants';

const OPEN = ['submitted', 'with_editor', 'under_review', 'revised'];
const LETTERS: Record<string, string> = {
  accept: 'Dear authors,\n\nThank you for submitting your manuscript to the Journal of Bioscience Integration. I am pleased to inform you that it has been accepted for publication.\n\nThe production team will contact you about proofs.\n\nWith best regards,',
  minor_revision: 'Dear authors,\n\nThank you for submitting your manuscript to the Journal of Bioscience Integration. The reviewers find merit in the work and request minor revisions, as detailed in their comments.\n\nPlease submit a revised manuscript together with a point-by-point response.\n\nWith best regards,',
  major_revision: 'Dear authors,\n\nThank you for submitting your manuscript to the Journal of Bioscience Integration. The reviewers have raised substantial points that need to be addressed before the manuscript can be considered further.\n\nPlease submit a revised manuscript together with a point-by-point response to each comment.\n\nWith best regards,',
  reject: 'Dear authors,\n\nThank you for submitting your manuscript to the Journal of Bioscience Integration. After careful consideration of the reviewers’ reports, I regret that we are unable to accept it for publication.\n\nThe reviewers’ comments are included below and we hope they are useful.\n\nWith best regards,',
  desk_reject: 'Dear authors,\n\nThank you for submitting your manuscript to the Journal of Bioscience Integration. After editorial assessment, we have decided not to send it for external review because\n\nWith best regards,',
};
const plus = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

export default function Page({ params }: { params: { id: string } }) {
  const { data: s, error, reload } = useLoad<any>(`/editor/submissions/${params.id}`);
  const editors = useLoad<any[]>('/editor/people?role=editor').data || [];
  const [rq, setRq] = useState('');
  const reviewers = useLoad<any[]>(`/editor/people?role=reviewer&q=${encodeURIComponent(rq)}`, [rq]).data || [];
  const { toast, node } = useToast();
  const [err, setErr] = useState('');
  const [dec, setDec] = useState('minor_revision'); const [letter, setLetter] = useState(LETTERS.minor_revision);
  const [newRev, setNewRev] = useState(false);
  const act = async (fn: () => Promise<any>, msg: string) => { setErr(''); try { await fn(); toast(msg); reload(); } catch (e: any) { setErr(e.message); window.scrollTo(0, 0); } };

  if (error) return <Portal title="Manuscript" need={['editor', 'admin']}><Note>{error}</Note></Portal>;
  if (!s) return <Portal title="Manuscript" need={['editor', 'admin']}><p className="muted">Loading…</p></Portal>;
  const cur = s.reviews.filter((r: any) => r.round === s.round);
  const decl = s.declarations || {};
  return <Portal title={`Manuscript ${s.code}`} need={['editor', 'admin']} actions={<StatusPill s={s.status} />}>
    {node}
    {err ? <Note>{err}</Note> : null}
    <section className="panel"><span className="mono muted">Version {s.round} · submitted {s.submitted_at?.slice(0, 10)}</span><h2 style={{ fontSize: '1.25rem' }}>{s.title}</h2>
      <dl className="dl-grid"><dt>Article type</dt><dd>{s.article_type}</dd><dt>Subject area</dt><dd>{s.subject_area}</dd><dt>Submitting author</dt><dd>{s.submitter_first} {s.submitter_last} · {s.submitter_email}</dd>
        <dt>Authors</dt><dd>{s.authors.map((a: any) => `${a.name}${a.affiliation ? ` (${a.affiliation})` : ''}${a.is_corresponding ? ` · corresponding, ${a.email}` : ''}`).join('; ')}</dd>
        <dt>Keywords</dt><dd>{s.keywords}</dd><dt>Handling editor</dt><dd>{s.editor_first ? `${s.editor_first} ${s.editor_last}` : 'Unassigned'}</dd></dl>
      <details><summary style={{ cursor: 'pointer', fontWeight: 500 }}>Abstract</summary><p className="prose-body" style={{ marginTop: 8 }}>{s.abstract}</p></details>
      {s.cover_letter ? <details><summary style={{ cursor: 'pointer', fontWeight: 500 }}>Cover letter</summary><p className="prose-body" style={{ marginTop: 8 }}>{s.cover_letter}</p></details> : null}
      <details><summary style={{ cursor: 'pointer', fontWeight: 500 }}>Declarations</summary><dl className="dl-grid" style={{ marginTop: 8 }}>{Object.entries(decl).filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k.replace(/_/g, ' ')}</dt><dd className="prose-body">{String(v)}</dd></div>)}</dl></details>
    </section>
    <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Files</h2><FileTable files={s.files} /></section>

    {OPEN.includes(s.status) ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Handling editor</h2>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('ed'); act(() => api('POST', `/editor/submissions/${s.id}/assign-editor`, { editor_id: v }), 'Editor assigned'); }}>
        <label htmlFor="ed">Assign to<select id="ed" name="ed" defaultValue="">{<option value="" disabled>Choose an editor</option>}{editors.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label><button className="btn btn-o">Assign</button></form>
      {s.status === 'submitted' ? <p className="field-hint">Assigning an editor marks the manuscript as having passed initial screening.</p> : null}
    </section> : null}

    <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Peer review · version {s.round}</h2>
      {cur.length ? <div style={{ display: 'grid', gap: 12 }}>{cur.map((r: any) => <div className="card" key={r.id}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}><strong>{r.reviewer_name} <span className="muted" style={{ fontWeight: 400 }}>· {r.reviewer_email}</span></strong><StatusPill s={r.status} /></div>
        <span className="muted" style={{ fontSize: '.84rem' }}>Invited {r.invited_at} · due {r.due_date}{r.completed_at ? ` · completed ${r.completed_at}` : ''}</span>
        {r.status === 'completed' ? <><p><strong>Recommendation:</strong> {DECISION_LABEL[r.recommendation]}</p><span className="eyebrow">To authors</span><div className="letter">{r.comments_author}</div>{r.comments_editor ? <><span className="eyebrow">Confidential to editor</span><div className="letter">{r.comments_editor}</div></> : null}
          {r.attachments?.length ? <p>{r.attachments.map((f: any) => <a key={f.id} href={`/api/files/${f.id}`} style={{ marginRight: 12 }}>{f.name}</a>)}</p> : null}</> : null}
        {['invited', 'accepted'].includes(r.status) ? <div><button className="btn btn-o btn-s" onClick={() => act(() => api('POST', `/editor/reviews/${r.id}/cancel`), 'Review cancelled')}>Cancel invitation</button></div> : null}
      </div>)}</div> : <p className="muted" style={{ fontSize: '.9rem' }}>No reviewers invited for this version.</p>}
      {OPEN.includes(s.status) ? <div className="card" style={{ background: 'var(--wash)' }}><h3>Invite a reviewer</h3>
        <div className="filters" style={{ margin: 0 }}><button type="button" className="chip" aria-pressed={!newRev} onClick={() => setNewRev(false)}>Registered reviewer</button><button type="button" className="chip" aria-pressed={newRev} onClick={() => setNewRev(true)}>New reviewer by email</button></div>
        <form className="form" style={{ maxWidth: 'none' }} onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget);
          const body: any = { due_date: f.get('due'), message: f.get('msg') || '' };
          if (newRev) body.new_reviewer = { first_name: f.get('fn'), last_name: f.get('ln'), email: f.get('em'), affiliation: f.get('af') || '' }; else body.reviewer_id = f.get('rid');
          act(() => api('POST', `/editor/submissions/${s.id}/invite`, body), 'Invitation sent'); e.currentTarget.reset(); }}>
          {newRev ? <><div className="row2"><label htmlFor="fn">First name<input id="fn" name="fn" required /></label><label htmlFor="ln">Last name<input id="ln" name="ln" required /></label></div><div className="row2"><label htmlFor="em">Email<input id="em" name="em" type="email" required /></label><label htmlFor="af">Affiliation<input id="af" name="af" /></label></div><p className="field-hint">An account is created for them and they receive a link to set a password and respond.</p></>
            : <><label htmlFor="rq">Search reviewers by name, email or expertise<input id="rq" value={rq} onChange={(e) => setRq(e.target.value)} /></label>
              <label htmlFor="rid">Reviewer<select id="rid" name="rid" required defaultValue="">{<option value="" disabled>{reviewers.length ? 'Choose a reviewer' : 'No matching reviewers'}</option>}{reviewers.filter((r) => r.id !== undefined).map((r) => <option key={r.id} value={r.id}>{r.name} · {r.email}{r.expertise ? ` · ${r.expertise.slice(0, 50)}` : ''} ({r.active_reviews} active)</option>)}</select></label></>}
          <div className="row2"><label htmlFor="due">Review due<input id="due" name="due" type="date" defaultValue={plus(21)} required /></label><span /></div>
          <label htmlFor="msg">Personal message (optional)<textarea id="msg" name="msg" style={{ minHeight: 70 }} /></label>
          <div><button className="btn btn-p">Send invitation</button></div></form></div> : null}
      {s.reviews.some((r: any) => r.round < s.round) ? <details><summary style={{ cursor: 'pointer', fontWeight: 500 }}>Earlier rounds</summary>{s.reviews.filter((r: any) => r.round < s.round).map((r: any) => <div key={r.id} style={{ marginTop: 10 }}><strong>v{r.round} · {r.reviewer_name}</strong> · {r.recommendation ? DECISION_LABEL[r.recommendation] : r.status}{r.comments_author ? <div className="letter" style={{ marginTop: 6 }}>{r.comments_author}</div> : null}</div>)}</details> : null}
    </section>

    {OPEN.includes(s.status) ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Record a decision</h2>
      <form className="form" style={{ maxWidth: 'none' }} onSubmit={(e) => { e.preventDefault(); act(() => api('POST', `/editor/submissions/${s.id}/decision`, { decision: dec, letter }), 'Decision recorded and author notified'); }}>
        <label htmlFor="dec">Decision<select id="dec" value={dec} onChange={(e) => { setDec(e.target.value); setLetter(LETTERS[e.target.value]); }}>{Object.entries(DECISION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label htmlFor="let">Letter to the authors<textarea id="let" value={letter} onChange={(e) => setLetter(e.target.value)} style={{ minHeight: 200 }} /></label>
        <p className="field-hint">Completed reviewer comments to authors are shared with the decision. Confidential comments are not.</p>
        <div><button className="btn btn-p">Send decision</button></div></form></section> : null}

    {s.status === 'accepted' ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Publish online</h2><p className="muted" style={{ fontSize: '.9rem' }}>Check the metadata, then publish. You can upload the final PDF on the next screen.</p>
      <ArticleForm submitLabel="Publish article" initial={{ title: s.title, abstract: s.abstract, keywords: s.keywords, article_type: s.article_type, subject_area: s.subject_area, authors: s.authors.map((a: any) => ({ name: a.name, affiliation: a.affiliation || '', orcid: a.orcid || '', corresponding: a.is_corresponding })), volume: '', issue: '', pages: '', doi: '', license: '', access_status: '', received_at: s.submitted_at?.slice(0, 10) || '', accepted_at: new Date().toISOString().slice(0, 10), published_at: new Date().toISOString().slice(0, 10), body: '', references_text: '', declarations: Object.entries(decl).filter(([, v]) => v).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join('\n') }}
        onSubmit={async (a) => { await api('POST', `/editor/submissions/${s.id}/publish`, a); toast('Published'); reload(); }} /></section> : null}

    {s.article ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Published article</h2><p><Link href={`/articles/${s.article.slug}`}>View article page</Link> · <Link href={`/admin/articles/${s.article.id}`}>Edit metadata</Link></p>
      <label htmlFor="pdf" style={{ fontWeight: 500 }}>Upload or replace the article PDF<input id="pdf" type="file" accept="application/pdf,.pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); await act(() => api('POST', `/editor/articles/${s.article.id}/pdf`, fd), 'PDF uploaded'); e.target.value = ''; }} /></label></section> : null}

    <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>History and notes</h2>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; const n = new FormData(f).get('note'); act(() => api('POST', `/editor/submissions/${s.id}/note`, { note: n }), 'Note added'); f.reset(); }}><label htmlFor="note">Internal note (editors only)<input id="note" name="note" required /></label><button className="btn btn-o">Add note</button></form>
      <Timeline events={s.events} /></section>
  </Portal>;
}
