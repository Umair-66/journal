'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/client';
export function LoginForm() {
  const r = useRouter(); const sp = useSearchParams();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr(''); setBusy(true);
    const f = new FormData(e.currentTarget);
    try {
      const { user } = await api('POST', '/auth/login', { email: f.get('email'), password: f.get('password') });
      const next = sp.get('next');
      const home = user.roles.includes('admin') ? '/admin' : user.roles.includes('editor') ? '/editor' : '/dashboard';
      r.push(next && next.startsWith('/') && !next.startsWith('//') ? next : home); r.refresh();
    } catch (x: any) { setErr(x.message); setBusy(false); }
  }
  return <>
    <form className="form" onSubmit={submit}>
      <label htmlFor="l-email">Email<input id="l-email" name="email" type="email" required autoComplete="email" /></label>
      <label htmlFor="l-pass">Password<input id="l-pass" name="password" type="password" required autoComplete="current-password" /></label>
      <div style={{ display: 'flex', justifyContent: 'flex-end', fontSize: '.86rem' }}><Link href="/forgot-password">Forgot password?</Link></div>
      {err ? <p className="err" role="alert">{err}</p> : null}
      <button className="btn btn-p" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
    <p style={{ textAlign: 'center', fontSize: '.9rem' }}>New to the journal? <Link href="/register">Create an account</Link></p>
  </>;
}
