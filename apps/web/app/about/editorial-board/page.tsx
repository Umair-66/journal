import type { Metadata } from 'next';
import type { BoardMember } from '@agriome/shared';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Editorial board' };

const ROLE_TITLES: Record<BoardMember['role'], string> = {
  editor_in_chief: 'Editor-in-Chief',
  journal_manager: 'Managing Editor',
  section_editor: 'Section Editors',
};

function Member({ m }: { m: BoardMember }) {
  return (
    <li className="space-y-0.5">
      <p className="font-semibold">
        {m.given_name} {m.family_name}
        {m.degrees ? `, ${m.degrees}` : ''}
      </p>
      {m.section && <p className="font-sans text-sm text-muted">{m.section}</p>}
      <p className="text-sm">
        {m.affiliation}
        {m.country ? ` (${m.country})` : ''}
      </p>
      {m.orcid && (
        <p className="font-sans text-sm">
          ORCID <a href={`https://orcid.org/${m.orcid}`}>{m.orcid}</a>
        </p>
      )}
    </li>
  );
}

export default async function EditorialBoardPage() {
  const board = await publicGet<BoardMember[]>('/board');
  const groups = (['editor_in_chief', 'journal_manager', 'section_editor'] as const)
    .map((role) => ({ role, members: board.filter((m) => m.role === role) }))
    .filter((g) => g.members.length > 0);
  return (
    <PublicPage title="Editorial board" eyebrow="About the journal">
      {groups.length === 0 && <p className="text-muted">The editorial board will be listed here once appointed.</p>}
      {groups.map((g) => (
        <section key={g.role} className="space-y-3">
          <h2 className="text-xl font-semibold">{ROLE_TITLES[g.role]}</h2>
          <ul className="grid gap-5 sm:grid-cols-2">
            {g.members.map((m) => (
              <Member key={`${m.orcid}-${m.role}-${m.section}`} m={m} />
            ))}
          </ul>
        </section>
      ))}
    </PublicPage>
  );
}
