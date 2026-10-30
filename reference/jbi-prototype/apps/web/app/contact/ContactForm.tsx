'use client';
import { useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';
import { Note } from '@/components/Brand';
const TOPICS = ['Author inquiry', 'Submission or manuscript status', 'Peer review', 'Publication ethics concern', 'Permissions and reuse', 'Subscription or institutional access', 'Editorial board interest', 'Website or account help', 'Other'];
export function ContactForm({ topic }: { topic?: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [err, setErr] = useState('');
  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    if (!f.get('consent')) { setErr('Tick the privacy consent to send your message.'); return; }
    setState('sending');
    try {
      await api('POST', '/public/contact', { name: f.get('name'), email: f.get('email'), topic: f.get('topic'), message: f.get('message'), website: f.get('website') || '' });
      setState('sent');
    } catch (x: any) { setErr(x.message); setState('idle'); }
  }
  if (state === 'sent') return <div className="panel"><Note ok>Thank you. Your message has been sent to the editorial office.</Note></div>;
  return (
    <form className="form panel" style={{ maxWidth: 'none' }} onSubmit={onSubmit}>
      <h2 style={{ fontSize: '1.3rem' }}>Send a message</h2>
      <div className="row2"><label htmlFor="c-name">Full name<input id="c-name" name="name" required maxLength={120} /></label><label htmlFor="c-email">Email<input id="c-email" name="email" type="email" required maxLength={200} /></label></div>
      <label htmlFor="c-topic">Topic<select id="c-topic" name="topic" defaultValue={topic && TOPICS.includes(topic) ? topic : TOPICS[0]}>{TOPICS.map((t) => <option key={t}>{t}</option>)}</select></label>
      <label htmlFor="c-msg">Message<textarea id="c-msg" name="message" required minLength={5} maxLength={5000} /></label>
      <input name="website" tabIndex={-1} autoComplete="off" className="sr" aria-hidden="true" />
      <label className="check" htmlFor="c-consent"><input type="checkbox" id="c-consent" name="consent" /> I agree that my details are used to respond to this enquiry, as described in the <Link href="/privacy">privacy policy</Link>.</label>
      {err ? <p className="err" role="alert">{err}</p> : null}
      <div><button className="btn btn-p" type="submit" disabled={state === 'sending'}>{state === 'sending' ? 'Sending…' : 'Send message'}</button></div>
    </form>
  );
}
