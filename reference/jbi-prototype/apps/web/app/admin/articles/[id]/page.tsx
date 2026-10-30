'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Portal, useLoad } from '@/components/Portal';
import { Note } from '@/components/Brand';
import { ArticleForm, emptyArticle } from '@/components/ArticleForm';
import { api } from '@/lib/client';
export default function Page({ params }: { params: { id: string } }) {
  const isNew = params.id === 'new'; const router = useRouter();
  const { data, error, reload } = useLoad<any>(isNew ? null : `/admin/articles/${params.id}`);
  const [msg, setMsg] = useState('');
  const init = isNew ? emptyArticle() : data ? { ...emptyArticle(), ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, v ?? ''])), authors: data.authors } : null;
  return <Portal title={isNew ? 'Add article' : 'Edit article'} need={['admin']}>
    {error ? <Note>{error}</Note> : !init ? <p className="muted">Loading…</p> : <>
      {msg ? <Note ok>{msg}</Note> : null}
      <section className="panel"><ArticleForm key={data?.id || 'new'} initial={init as any} submitLabel={isNew ? 'Publish article' : 'Save changes'} onSubmit={async (a) => {
        if (isNew) { const r = await api('POST', '/admin/articles', a); router.push(`/admin/articles/${r.id}`); } else { await api('PUT', `/admin/articles/${params.id}`, a); setMsg('Saved'); reload(); }
      }} /></section>
      {!isNew && data ? <section className="panel"><h2 style={{ fontSize: '1.2rem' }}>Article PDF</h2>{data.pdf_file_id ? <p><a href={`/api/files/${data.pdf_file_id}`}>Download current PDF</a></p> : <p className="muted">No PDF uploaded.</p>}
        <label htmlFor="apdf" style={{ fontWeight: 500 }}>Upload {data.pdf_file_id ? 'a replacement' : 'the'} PDF<input id="apdf" type="file" accept=".pdf,application/pdf" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const fd = new FormData(); fd.append('file', f); try { await api('POST', `/editor/articles/${params.id}/pdf`, fd); setMsg('PDF uploaded'); reload(); } catch (x: any) { setMsg(x.message); } }} /></label>
        <p><Link href={`/articles/${data.slug}`}>View public article page</Link></p></section> : null}
    </>}
  </Portal>;
}
