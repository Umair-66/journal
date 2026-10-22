import { redirect } from 'next/navigation';
import { Page } from '@/components/ui';
import { getMe } from '@/lib/server-api';
import { MfaForm } from './mfa-form';

export const dynamic = 'force-dynamic';

export default async function MfaPage() {
  const me = await getMe();
  if (!me) redirect('/login');
  if (me.mfa_verified) redirect('/');
  return (
    <Page title="Two-factor authentication">
      <p className="text-sm text-muted">
        Editorial roles require a code from an authenticator app (Google Authenticator, Microsoft
        Authenticator, 1Password, Aegis…) every time you sign in.
      </p>
      <MfaForm enrolled={me.mfa_enabled} />
    </Page>
  );
}
