'use client';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AuthCard } from '@/components/AuthCard';
import { Note } from '@/components/Brand';
import { api } from '@/lib/client';
function Inner() {
  const token = useSearchParams().get('token') || '';
  const [st, setSt] = useState<'wait' | 'ok' | 'err'>('wait'); const [msg, setMsg] = useState('');
  useEffect(() => { api('POST', '/auth/verify', { token }).then(() => setSt('ok')).catch((e) => { setMsg(e.message); setSt('err'); }); }, [token]);
  if (st === 'wait') return <p className="muted" style={{ textAlign: 'center' }}>Confirming…</p>;
  return st === 'ok' ? <><Note ok>Your email address is confirmed.</Note><Link className="btn btn-p" href="/dashboard">Go to your dashboard</Link></> : <Note>{msg}</Note>;
}
export default function Page() { return <AuthCard title="Confirm email"><Suspense><Inner /></Suspense></AuthCard>; }
