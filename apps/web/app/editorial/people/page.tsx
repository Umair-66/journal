import { Page } from '@/components/ui';
import { requireUser } from '@/lib/server-api';
import { PeopleSearch } from './people-search';

export const dynamic = 'force-dynamic';

export default async function PeoplePage() {
  await requireUser();
  return (
    <Page title="People">
      <p className="text-sm text-muted">
        Reviewers, editors and people who have said they are willing to review — by role, name, email or expertise,
        with the reviews each has open.
      </p>
      <PeopleSearch />
    </Page>
  );
}
