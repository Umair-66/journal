import { Alert, Card, Page, label } from '@/components/ui';
import { apiGet, requireUser } from '@/lib/server-api';
import { ProfileForm, ResendVerification, SessionList, type SessionRow } from './account-client';

export const dynamic = 'force-dynamic';

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ registered?: string }>;
}) {
  const me = await requireUser();
  const { registered } = await searchParams;
  const sessions = (await apiGet<SessionRow[]>('/auth/sessions')).data ?? [];

  return (
    <Page title="Your account">
      {registered && <Alert kind="success">Account created. Check your email to confirm your address.</Alert>}
      {!me.email_verified && (
        <Alert kind="info">
          Your email address is not confirmed yet. You cannot submit a manuscript until it is.{' '}
          <ResendVerification />
        </Alert>
      )}
      <Card title="Profile">
        <dl className="grid grid-cols-[10rem_1fr] gap-1 text-sm">
          <dt>Name</dt>
          <dd>
            {me.given_name} {me.family_name}
          </dd>
          <dt>Email</dt>
          <dd>{me.email}</dd>
          <dt>ORCID iD</dt>
          <dd>{me.orcid ?? '—'}</dd>
          <dt>Roles</dt>
          <dd>{me.roles.map((r) => label(r.role) + (r.section_id ? ` (section ${r.section_id})` : '')).join(', ')}</dd>
          <dt>Two-factor</dt>
          <dd>{me.mfa_enabled ? 'On' : me.mfa_required ? 'Required — not set up' : 'Off'}</dd>
        </dl>
        <ProfileForm me={me} />
      </Card>
      <Card title="Signed-in sessions">
        <SessionList sessions={sessions} />
      </Card>
    </Page>
  );
}
