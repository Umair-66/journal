'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/client';
export function RegisterForm() {
  const r = useRouter();
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setErr('');
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('password2')) { setErr('The two passwords do not match.'); return; }
    if (!f.get('terms')) { setErr('Accept the terms of use and privacy policy to continue.'); return; }
    setBusy(true);
    try {
      const res = await api('POST', '/auth/register', {
        title: f.get('title') || undefined, first_name: f.get('first_name'), last_name: f.get('last_name'), email: f.get('email'), password: f.get('password'),
        affiliation: f.get('affiliation') || undefined, country: f.get('country') || undefined, orcid: f.get('orcid') || '',
        wants_review: !!f.get('review'), wants_alerts: !!f.get('alerts'), accept_terms: true,
      });
      r.push(res.verificationRequired ? '/dashboard?verify=1' : '/dashboard'); r.refresh();
    } catch (x: any) { setErr(x.message); setBusy(false); }
  }
  return (
    <form className="form" onSubmit={submit}>
      <div className="row2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}>
        <label htmlFor="r-title">Title<select id="r-title" name="title" defaultValue=""><option value="">—</option><option>Dr</option><option>Prof</option><option>Mr</option><option>Ms</option><option>Mx</option></select></label>
        <label htmlFor="r-first">First name<input id="r-first" name="first_name" required maxLength={80} autoComplete="given-name" /></label>
      </div>
      <label htmlFor="r-last">Last name<input id="r-last" name="last_name" required maxLength={80} autoComplete="family-name" /></label>
      <label htmlFor="r-email">Email<input id="r-email" name="email" type="email" required autoComplete="email" /><span className="field-hint">Use your institutional email where possible.</span></label>
      <div className="row2"><label htmlFor="r-aff">Affiliation<input id="r-aff" name="affiliation" placeholder="Department, institution" /></label><label htmlFor="r-country">Country<input id="r-country" name="country" autoComplete="country-name" /></label></div>
      <label htmlFor="r-orcid">ORCID iD (optional)<input id="r-orcid" name="orcid" placeholder="0000-0000-0000-0000" pattern="(\d{4}-){3}\d{3}[\dX]" /></label>
      <div className="row2"><label htmlFor="r-pass">Password<input id="r-pass" name="password" type="password" required minLength={10} autoComplete="new-password" /><span className="field-hint">At least 10 characters.</span></label><label htmlFor="r-pass2">Confirm password<input id="r-pass2" name="password2" type="password" required minLength={10} autoComplete="new-password" /></label></div>
      <fieldset style={{ border: '1px solid var(--line)', borderRadius: 6, padding: 12, display: 'grid', gap: 8 }}>
        <legend style={{ fontSize: '.86rem', fontWeight: 500, padding: '0 4px' }}>Options</legend>
        <label className="check" htmlFor="r-review"><input type="checkbox" id="r-review" name="review" /> I am willing to review manuscripts for JBI</label>
        <label className="check" htmlFor="r-alerts"><input type="checkbox" id="r-alerts" name="alerts" /> Email me when a new issue is published</label>
      </fieldset>
      <label className="check" htmlFor="r-terms"><input type="checkbox" id="r-terms" name="terms" /> I accept the <Link href="/terms">terms of use</Link> and <Link href="/privacy">privacy policy</Link>.</label>
      {err ? <p className="err" role="alert">{err}</p> : null}
      <button className="btn btn-p" type="submit" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
      <p style={{ textAlign: 'center', fontSize: '.9rem' }}>Already registered? <Link href="/login">Sign in</Link></p>
    </form>
  );
}
