'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, fmtSize } from '@/lib/client';
import { ARTICLE_TYPES, CHECKLIST, SUBJECT_AREAS, FILE_KIND_LABEL } from '@/lib/constants';
import { Note } from './Brand';

type Author = { name: string; email: string; affiliation: string; orcid: string; is_corresponding: boolean };
type Draft = { article_type: string; subject_area: string; title: string; abstract: string; keywords: string; cover_letter: string; declarations: Record<string, string>; checklist: Record<string, boolean>; authors: Author[] };
const STEPS = ['Type and section', 'Manuscript details', 'Authors', 'Files', 'Declarations', 'Review and submit'];
const DECL: [string, string, string][] = [
  ['competing_interests', 'Competing interests (required)', 'e.g. The authors declare no competing interests.'],
  ['data_availability', 'Data availability (required)', 'Where the data, code and materials can be accessed, or why access is restricted.'],
  ['funding', 'Funding', 'Funders, grant numbers and the funder’s role.'],
  ['ethics', 'Ethics approval and consent', 'Committee name, approval number, consent; or why not applicable.'],
  ['contributions', 'Author contributions', 'CRediT roles for each author.'],
  ['ai_use', 'Use of AI tools', 'Describe any AI use in research or writing, or state none.'],
  ['trial_registration', 'Trial registration', 'Registry and number, if applicable.'],
];

export function Wizard({ draftId }: { draftId?: string }) {
  const router = useRouter();
  const [me, setMe] = useState<any>(undefined);
  const [open, setOpen] = useState<boolean>(true);
  const [id, setId] = useState<string | undefined>(draftId);
  const [step, setStep] = useState(0);
  const [d, setD] = useState<Draft | null>(null);
  const [files, setFiles] = useState<any[]>([]);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [saved, setSaved] = useState('');
  const [done, setDone] = useState<string | null>(null);
  const kindRef = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    api('GET', '/auth/me').then((r) => setMe(r.user)).catch(() => setMe(null));
    api('GET', '/public/settings').then((s) => setOpen(s.submissions_open !== false)).catch(() => {});
  }, []);
  useEffect(() => {
    if (!me) return;
    if (draftId) {
      api('GET', `/submissions/${draftId}`).then((s) => {
        if (s.status !== 'draft') { router.replace(`/dashboard/submissions/${draftId}`); return; }
        setD({ article_type: s.article_type, subject_area: s.subject_area, title: s.title, abstract: s.abstract, keywords: s.keywords, cover_letter: s.cover_letter, declarations: s.declarations || {}, checklist: s.checklist || {},
          authors: s.authors.length ? s.authors.map((a: any) => ({ name: a.name, email: a.email || '', affiliation: a.affiliation || '', orcid: a.orcid || '', is_corresponding: a.is_corresponding })) : [] });
        setFiles(s.files);
      }).catch((e) => setErr(e.message));
    } else {
      setD({ article_type: ARTICLE_TYPES[0], subject_area: SUBJECT_AREAS[0], title: '', abstract: '', keywords: '', cover_letter: '', declarations: {}, checklist: {},
        authors: [{ name: `${me.title ? me.title + ' ' : ''}${me.first_name} ${me.last_name}`, email: me.email, affiliation: me.affiliation || '', orcid: me.orcid || '', is_corresponding: true }] });
    }
  }, [me, draftId, router]);

  if (me === undefined || (me && !d && !err)) return <div className="wrap page-pad"><p className="muted">Loading…</p></div>;
  if (!open) return <div className="wrap page-pad" style={{ maxWidth: 760 }}><h1 style={{ marginBottom: 14 }}>Submit a manuscript</h1><Note>Online submission is currently closed. Please check back soon or <Link href="/contact">contact the editorial office</Link>.</Note></div>;
  if (!me) return <div className="wrap page-pad" style={{ display: 'grid', gap: 20, maxWidth: 760 }}>
    <h1>Submit a manuscript</h1><p className="muted">Sign in or create a free author account to start a submission.</p>
    <div className="grid2"><div className="card"><h3>Have an account?</h3><p>Sign in to continue a draft or start a new submission.</p><Link className="btn btn-p" href="/login?next=/submit" style={{ justifySelf: 'start' }}>Sign in</Link></div>
      <div className="card"><h3>New to JBI?</h3><p>Create an account with your ORCID and institution.</p><Link className="btn btn-o" href="/register" style={{ justifySelf: 'start' }}>Create account</Link></div></div></div>;
  if (done) return <div className="wrap page-pad" style={{ maxWidth: 760, display: 'grid', gap: 18 }}><h1>Submission received</h1>
    <Note ok>Thank you. Your manuscript has been submitted with the ID <strong className="mono">{done}</strong>. A confirmation email has been sent to you.</Note>
    <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}><Link className="btn btn-p" href={`/dashboard/submissions/${id}`}>View submission</Link><Link className="btn btn-o" href="/dashboard">My submissions</Link></div></div>;
  if (!d) return <div className="wrap page-pad"><Note>{err}</Note></div>;

  const set = (k: keyof Draft, v: any) => setD({ ...d, [k]: v });
  const setA = (i: number, k: keyof Author, v: any) => set('authors', d.authors.map((a, j) => (j === i ? { ...a, [k]: v } : k === 'is_corresponding' && v ? { ...a, is_corresponding: false } : a)));

  async function save(): Promise<string | undefined> {
    setErr('');
    if (!id) {
      const r = await api('POST', '/submissions', d); setId(r.id);
      window.history.replaceState(null, '', `/submit/${r.id}`); return r.id;
    }
    await api('PUT', `/submissions/${id}`, d); return id;
  }
  async function next() {
    if (step === 1 && d!.title.trim().length < 10) { setErr('Enter the full manuscript title.'); return; }
    if (step === 2 && (!d!.authors.length || d!.authors.some((a) => !a.name.trim()))) { setErr('Every author needs a name.'); return; }
    if (step === 2 && !d!.authors.some((a) => a.is_corresponding && a.email.trim())) { setErr('Mark one author as corresponding and give their email.'); return; }
    setBusy(true);
    try { await save(); setStep(step + 1); window.scrollTo(0, 0); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function saveDraft() { setBusy(true); try { await save(); setSaved('Draft saved'); setTimeout(() => setSaved(''), 2500); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } }
  async function upload(list: FileList | null) {
    if (!list?.length) return; setErr(''); setBusy(true);
    const picked = Array.from(list); const kind = kindRef.current?.value || 'manuscript';
    try {
      const sid = await save();
      const fd = new FormData(); fd.append('kind', kind); picked.forEach((f) => fd.append('files', f));
      const r = await api('POST', `/submissions/${sid}/files`, fd); setFiles(r.files);
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  async function removeFile(fid: string) { try { const r = await api('DELETE', `/submissions/${id}/files/${fid}`); setFiles(r.files); } catch (e: any) { setErr(e.message); } }
  async function submit() {
    setBusy(true); setErr('');
    try { await save(); const r = await api('POST', `/submissions/${id}/submit`); setDone(r.code); window.scrollTo(0, 0); } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }

  let body: React.ReactNode = null;
  if (step === 0) body = <>
    <label htmlFor="w-type">Article type<select id="w-type" value={d.article_type} onChange={(e) => set('article_type', e.target.value)}>{ARTICLE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label>
    <label htmlFor="w-area">Subject area<select id="w-area" value={d.subject_area} onChange={(e) => set('subject_area', e.target.value)}>{SUBJECT_AREAS.map((t) => <option key={t}>{t}</option>)}</select></label>
    <Note>Check that your manuscript fits the <Link href="/aims-and-scope" target="_blank">aims and scope</Link> and follows the <Link href="/submission-guidelines" target="_blank">submission guidelines</Link>.</Note></>;
  if (step === 1) body = <>
    <label htmlFor="w-title">Title<input id="w-title" value={d.title} maxLength={500} onChange={(e) => set('title', e.target.value)} /></label>
    <label htmlFor="w-abs">Abstract<textarea id="w-abs" value={d.abstract} maxLength={6000} style={{ minHeight: 200 }} onChange={(e) => set('abstract', e.target.value)} /><span className="field-hint">{d.abstract.trim().split(/\s+/).filter(Boolean).length} words</span></label>
    <label htmlFor="w-kw">Keywords<input id="w-kw" value={d.keywords} placeholder="Separate with commas" onChange={(e) => set('keywords', e.target.value)} /></label>
    <label htmlFor="w-cl">Cover letter (optional)<textarea id="w-cl" value={d.cover_letter} onChange={(e) => set('cover_letter', e.target.value)} /></label></>;
  if (step === 2) body = <>
    {d.authors.map((a, i) => <div className="card" style={{ gap: 12 }} key={i}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}><strong>Author {i + 1}</strong>
        <div style={{ display: 'flex', gap: 8 }}>
          {i > 0 ? <button type="button" className="btn btn-o btn-s" onClick={() => { const n = [...d.authors]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; set('authors', n); }}>Move up</button> : null}
          {d.authors.length > 1 ? <button type="button" className="btn btn-o btn-s" onClick={() => set('authors', d.authors.filter((_, j) => j !== i))}>Remove</button> : null}
        </div></div>
      <div className="row2"><label htmlFor={`an${i}`}>Full name<input id={`an${i}`} value={a.name} onChange={(e) => setA(i, 'name', e.target.value)} /></label><label htmlFor={`ae${i}`}>Email<input id={`ae${i}`} type="email" value={a.email} onChange={(e) => setA(i, 'email', e.target.value)} /></label></div>
      <div className="row2"><label htmlFor={`aa${i}`}>Affiliation<input id={`aa${i}`} value={a.affiliation} onChange={(e) => setA(i, 'affiliation', e.target.value)} /></label><label htmlFor={`ao${i}`}>ORCID iD<input id={`ao${i}`} value={a.orcid} placeholder="0000-0000-0000-0000" onChange={(e) => setA(i, 'orcid', e.target.value)} /></label></div>
      <label className="check" htmlFor={`ac${i}`}><input type="checkbox" id={`ac${i}`} checked={a.is_corresponding} onChange={(e) => setA(i, 'is_corresponding', e.target.checked)} /> Corresponding author</label>
    </div>)}
    <button type="button" className="btn btn-o" style={{ justifySelf: 'start' }} onClick={() => set('authors', [...d.authors, { name: '', email: '', affiliation: '', orcid: '', is_corresponding: false }])}>+ Add author</button></>;
  if (step === 3) body = <>
    <div className="inline-form">
      <label htmlFor="w-kind">File type<select id="w-kind" ref={kindRef} defaultValue={files.some((f) => f.kind === 'manuscript') ? 'figure' : 'manuscript'}>{['manuscript', 'figure', 'table', 'supplementary', 'cover_letter', 'other'].map((k) => <option key={k} value={k}>{FILE_KIND_LABEL[k]}</option>)}</select></label>
      <label className="btn btn-p" htmlFor="w-files" style={{ cursor: busy ? 'wait' : 'pointer' }}>{busy ? 'Uploading…' : 'Choose files to upload'}<input id="w-files" type="file" multiple className="sr" disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ''; }} /></label>
    </div>
    <p className="field-hint">Accepted: PDF, DOC/DOCX, ODT, RTF, TEX, TXT, ZIP, XLS/XLSX, CSV, PNG, JPG, TIFF, EPS. Up to 50 MB per file. A manuscript file is required.</p>
    <div className="filelist">{files.length ? files.map((f) => <div key={f.id}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}><strong style={{ fontWeight: 500 }}>{FILE_KIND_LABEL[f.kind] || f.kind}</strong> · {f.original_name} <span className="muted">({fmtSize(f.size)})</span></span><button type="button" className="btn btn-o btn-s" onClick={() => removeFile(f.id)}>Remove</button></div>) : <p className="muted" style={{ fontSize: '.88rem' }}>No files uploaded yet.</p>}</div></>;
  if (step === 4) body = <>
    {DECL.map(([k, label, ph]) => <label key={k} htmlFor={`d-${k}`}>{label}<textarea id={`d-${k}`} style={{ minHeight: 70 }} placeholder={ph} value={d.declarations[k] || ''} onChange={(e) => set('declarations', { ...d.declarations, [k]: e.target.value })} /></label>)}
    <h3 style={{ marginTop: 8 }}>Submission checklist</h3>
    {CHECKLIST.map(([k, t]) => <label className="check" htmlFor={`ck-${k}`} key={k}><input type="checkbox" id={`ck-${k}`} checked={!!d.checklist[k]} onChange={(e) => set('checklist', { ...d.checklist, [k]: e.target.checked })} /> {t}</label>)}</>;
  if (step === 5) {
    const rows: [string, React.ReactNode][] = [['Article type', d.article_type], ['Subject area', d.subject_area], ['Title', d.title || <span className="err">Missing</span>], ['Abstract', d.abstract ? `${d.abstract.slice(0, 220)}${d.abstract.length > 220 ? '…' : ''}` : <span className="err">Missing</span>], ['Keywords', d.keywords || <span className="err">Missing</span>],
      ['Authors', d.authors.map((a) => a.name + (a.is_corresponding ? ' (corresponding)' : '')).join(', ')], ['Files', files.length ? files.map((f) => `${FILE_KIND_LABEL[f.kind]}: ${f.original_name}`).join('; ') : <span className="err">No files</span>],
      ['Checklist', `${CHECKLIST.filter(([k]) => d.checklist[k]).length} of ${CHECKLIST.length} confirmed`]];
    body = <><div className="tbl-wrap"><table className="about-tbl"><tbody>{rows.map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}</tbody></table></div><Note>Submission does not guarantee external review, acceptance, or publication. After submitting you can no longer edit the manuscript unless the editor requests a revision.</Note></>;
  }

  return (
    <><section className="pagehead"><div className="wrap"><div className="eyebrow">For authors</div><h1>Submit a manuscript</h1><p className="lead">Six steps. Your draft is saved as you go{id ? '' : ' once you continue past the first step'}.</p></div></section>
    <div className="wrap page-pad" style={{ maxWidth: 940 }}>
      <ol className="steps" style={{ padding: 0 }}>{STEPS.map((s, i) => <li key={s} className={i < step ? 'done' : i === step ? 'on' : ''}><b>{i < step ? '✓ Done' : `Step ${i + 1}`}</b>{i < step ? <button type="button" onClick={() => setStep(i)} style={{ all: 'unset', cursor: 'pointer', textDecoration: 'underline' }}>{s}</button> : s}</li>)}</ol>
      <form className="form panel" style={{ maxWidth: 'none' }} onSubmit={(e) => { e.preventDefault(); step === 5 ? submit() : next(); }}>
        {body}
        {err ? <p className="err" role="alert">{err}</p> : null}
        <div className="wiz-nav">
          <button type="button" className="btn btn-o" onClick={() => { setErr(''); setStep(step - 1); }} style={{ visibility: step === 0 ? 'hidden' : 'visible' }}>Back</button>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>{saved ? <span className="okmsg">{saved}</span> : null}
            <button type="button" className="btn btn-o" onClick={saveDraft} disabled={busy}>Save draft</button>
            <button type="submit" className="btn btn-p" disabled={busy}>{step === 5 ? (busy ? 'Submitting…' : 'Submit manuscript') : 'Continue'}</button></div>
        </div>
      </form>
    </div></>
  );
}
