'use client';
import { useState } from 'react';
import Link from 'next/link';
import { AuthCard } from '@/components/AuthCard';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
export default function Page() {
  const [sent, setSent] = useState(false); const [err, setErr] = useState('');
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr('');
    try { await api('POST', '/auth/forgot', { email: new FormData(e.currentTarget).get('email') }); setSent(true); } catch (x: any) { setErr(x.message); }
  }
  return <AuthCard title="Reset your password" sub="We will email you a link to choose a new password">
    {sent ? <Note ok>If an account exists for that address, a reset link is on its way. It is valid for 2 hours.</Note> :
      <form className="form" onSubmit={submit}><label htmlFor="f-email">Account email<input id="f-email" name="email" type="email" required /></label>{err ? <p className="err">{err}</p> : null}<button className="btn btn-p">Send reset link</button></form>}
    <p style={{ textAlign: 'center', fontSize: '.9rem' }}><Link href="/login">Back to sign in</Link></p>
  </AuthCard>;
}
