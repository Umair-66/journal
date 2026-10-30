import type { Metadata } from 'next';
import { BOARD_ROLE_GROUPS, type PublicBoardMember } from '@agriome/shared';
import { PublicPage } from '@/components/articles';
import { publicGet } from '@/lib/public-api';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Editorial board' };

// Board groups as the prototype names them; a group the list does not know
// (none today) is shown after them.
const ORDER: readonly string[] = BOARD_ROLE_GROUPS;

function Member({ m }: { m: PublicBoardMember }) {
  return (
    <li className="flex gap-3">
      {m.photo_url && (
        // eslint-disable-next-line @next/next/no-img-element -- a small public-bucket image; the image optimiser is off (D-220)
        <img src={m.photo_url} alt={`Photograph of ${m.name}`} width={64} height={64} className="h-16 w-16 rounded object-cover" />
      )}
      <div className="space-y-0.5">
        <p className="font-semibold">
          {m.profile_url ? <a href={m.profile_url} rel="noopener noreferrer">{m.name}</a> : m.name}
          {m.degrees ? `, ${m.degrees}` : ''}
        </p>
        {(m.affiliation || m.country) && (
          <p className="text-sm">
            {m.affiliation}
            {m.country ? ` (${m.country})` : ''}
          </p>
        )}
        {m.expertise && <p className="font-sans text-sm text-muted">{m.expertise}</p>}
        {m.orcid && (
          <p className="font-sans text-sm">
            ORCID <a href={`https://orcid.org/${m.orcid}`}>{m.orcid}</a>
          </p>
        )}
        {m.bio && <p className="max-w-prose text-sm">{m.bio}</p>}
      </div>
    </li>
  );
}

// Rendered from board_members (Phase 1R): only members an admin has shown,
// which requires their written consent (REQUIREMENTS.md §11), grouped by
// role in the prototype's order.
export default async function EditorialBoardPage() {
  const board = await publicGet<PublicBoardMember[]>('/board-members');
  const groups = [...new Set(board.map((m) => m.role_group))]
    .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99))
    .map((group) => ({ group, members: board.filter((m) => m.role_group === group) }));
  return (
    <PublicPage title="Editorial board" eyebrow="About the journal">
      {groups.length === 0 && <p className="text-muted">The editorial board will be listed here once appointed.</p>}
      {groups.map((g) => (
        <section key={g.group} className="space-y-3">
          <h2 className="text-xl font-semibold">{g.group}</h2>
          <ul className="grid gap-5 sm:grid-cols-2">
            {g.members.map((m) => (
              <Member key={`${m.role_group}-${m.name}`} m={m} />
            ))}
          </ul>
        </section>
      ))}
    </PublicPage>
  );
}
