import { redirect } from 'next/navigation';
import { Alert, Page } from '@/components/ui';
import { siteInfo } from '@/lib/public-api';
import { load, requireUser } from '@/lib/server-api';
import type { Section } from '@/lib/types';
import { StepType } from '../submissions/[id]/edit/steps';

export const dynamic = 'force-dynamic';

export default async function SubmitPage() {
  const me = await requireUser();
  if (!me.roles.some((r) => r.role === 'author')) redirect('/forbidden');
  const site = await siteInfo();
  if (site?.submissions_open === false) {
    return (
      <Page title="Submit a manuscript">
        <Alert kind="info">Online submission is closed at the moment. Please check back later.</Alert>
      </Page>
    );
  }
  const sections = await load<Section[]>('/sections');
  return (
    <Page title="Submit a manuscript — step 1 of 5">
      {!me.email_verified && (
        <Alert kind="info">Confirm your email address before submitting. Check your inbox, or visit your account page.</Alert>
      )}
      <StepType sections={sections} />
    </Page>
  );
}
