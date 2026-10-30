'use client';
import { useState } from 'react';
import { Portal, useUser } from '@/components/Portal';
import { api } from '@/lib/client';
function Forms() {
  const { user, reload } = useUser();
  const [m1, setM1] = useState(''); const [e1, setE1] = useState(''); const [m2, setM2] = useState(''); const [e2, setE2] = useState('');
  async function profile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setM1(''); setE1(''); const f = new FormData(e.currentTarget);
    try { await api('PUT', '/auth/profile', { title: f.get('title') || '', first_name: f.get('first_name'), last_name: f.get('last_name'), affiliation: f.get('affiliation') || '', country: f.get('country') || '', orcid: f.get('orcid') || '', expertise: f.get('expertise') || '', wants_review: !!f.get('review'), wants_alerts: !!f.get('alerts') }); setM1('Profile saved'); reload(); } catch (x: any) { setE1(x.message); }
  }
  async function pw(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setM2(''); setE2(''); const f = new FormData(e.currentTarget);
    if (f.get('next') !== f.get('next2')) { setE2('The new passwords do not match.'); return; }
    try { await api('PUT', '/auth/password', { current: f.get('current'), next: f.get('next') }); setM2('Password changed'); e.currentTarget.reset(); } catch (x: any) { setE2(x.message); }
  }
  return <>
    <form className="form panel" style={{ maxWidth: 'none' }} onSubmit={profile}><h2 style={{ fontSize: '1.2rem' }}>Profile</h2>
      <p className="muted" style={{ fontSize: '.9rem' }}>Signed in as {user.email}</p>
      <div className="row2" style={{ gridTemplateColumns: '110px minmax(0,1fr)' }}><label htmlFor="a-title">Title<input id="a-title" name="title" defaultValue={user.title || ''} /></label><label htmlFor="a-first">First name<input id="a-first" name="first_name" defaultValue={user.first_name} required /></label></div>
      <label htmlFor="a-last">Last name<input id="a-last" name="last_name" defaultValue={user.last_name} required /></label>
      <div className="row2"><label htmlFor="a-aff">Affiliation<input id="a-aff" name="affiliation" defaultValue={user.affiliation || ''} /></label><label htmlFor="a-c">Country<input id="a-c" name="country" defaultValue={user.country || ''} /></label></div>
      <label htmlFor="a-orcid">ORCID iD<input id="a-orcid" name="orcid" defaultValue={user.orcid || ''} placeholder="0000-0000-0000-0000" /></label>
      <label htmlFor="a-exp">Areas of expertise (helps editors find reviewers)<textarea id="a-exp" name="expertise" defaultValue={user.expertise || ''} style={{ minHeight: 70 }} /></label>
      <label className="check" htmlFor="a-rev"><input type="checkbox" id="a-rev" name="review" defaultChecked={user.roles.includes('reviewer')} /> I am willing to review manuscripts for JBI</label>
      <label className="check" htmlFor="a-al"><input type="checkbox" id="a-al" name="alerts" defaultChecked={!!user.wants_alerts} /> Email me when a new issue is published</label>
      {e1 ? <p className="err">{e1}</p> : null}{m1 ? <p className="okmsg">{m1}</p> : null}<div><button className="btn btn-p">Save profile</button></div></form>
    <form className="form panel" style={{ maxWidth: 'none' }} onSubmit={pw}><h2 style={{ fontSize: '1.2rem' }}>Change password</h2>
      <label htmlFor="p-c">Current password<input id="p-c" name="current" type="password" required autoComplete="current-password" /></label>
      <div className="row2"><label htmlFor="p-n">New password<input id="p-n" name="next" type="password" required minLength={10} autoComplete="new-password" /></label><label htmlFor="p-n2">Confirm new password<input id="p-n2" name="next2" type="password" required minLength={10} autoComplete="new-password" /></label></div>
      {e2 ? <p className="err">{e2}</p> : null}{m2 ? <p className="okmsg">{m2}</p> : null}<div><button className="btn btn-p">Change password</button></div></form>
  </>;
}
export default function Page() { return <Portal title="Account settings"><Forms /></Portal>; }
