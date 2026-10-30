'use client';
import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AuthCard } from '@/components/AuthCard';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
function Inner() {
  const token = useSearchParams().get('token') || '';
  const [done, setDone] = useState(false); const [err, setErr] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    if (f.get('p1') !== f.get('p2')) { setErr('The two passwords do not match.'); return; }
    try { await api('POST', '/auth/reset', { token, password: f.get('p1') }); setDone(true); } catch (x: any) { setErr(x.message); }
  }
  if (!token) return <Note>This link is incomplete. Request a new one from <Link href="/forgot-password">Reset your password</Link>.</Note>;
  return done ? <><Note ok>Your password has been set.</Note><Link className="btn btn-p" href="/login">Sign in</Link></> :
    <form className="form" onSubmit={submit}><label htmlFor="p1">New password<input id="p1" name="p1" type="password" required minLength={10} autoComplete="new-password" /><span className="field-hint">At least 10 characters.</span></label><label htmlFor="p2">Confirm new password<input id="p2" name="p2" type="password" required minLength={10} autoComplete="new-password" /></label>{err ? <p className="err" role="alert">{err}</p> : null}<button className="btn btn-p">Set password</button></form>;
}
export default function Page() { return <AuthCard title="Choose a password"><Suspense><Inner /></Suspense></AuthCard>; }
