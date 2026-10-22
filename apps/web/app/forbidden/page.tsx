import Link from 'next/link';
import { Page } from '@/components/ui';

export default function ForbiddenPage() {
  return (
    <Page title="Not available to you">
      <p>Your account does not have access to that page.</p>
      <Link href="/">Return home</Link>
    </Page>
  );
}
