import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Badge, Card, Page, Table, formatDate, label } from '@/components/ui';
import { load, requireUser } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

const TITLES: Record<string, string> = {
  author: 'Author',
  reviewer: 'Reviewer',
  section_editor: 'Section editor',
  editor_in_chief: 'Editor-in-Chief',
  journal_manager: 'Journal Manager',
};

interface Sub { id: string; reference: string | null; title: string; stage: string; section_title?: string; updated_at?: string }
interface Assignment { id: string; status: string; round_number: number; response_due: string; review_due: string; completed_at: string | null; title: string }
interface Attention { id: string; reference: string; title: string; stage: string; section: string; reports: number; open_reviews: number; overdue: number; reason: string }

// The role switcher: one link per dashboard the user may open. Switching
// changes the view only; what the user may do is decided per request by the
// api, whichever dashboard they came from.
function Switcher({ roles, current }: { roles: string[]; current: string }) {
  if (roles.length < 2) return null;
  return (
    <nav aria-label="Switch role" className="flex flex-wrap gap-2 font-sans text-sm">
      <span className="text-muted">View as:</span>
      {roles.map((r) => (
        <Link key={r} href={`/journal/${r}`} aria-current={r === current ? 'page' : undefined} className={r === current ? 'font-semibold no-underline' : ''}>
          {TITLES[r] ?? label(r)}
        </Link>
      ))}
    </nav>
  );
}

function AuthorDashboard({ d }: { d: { submissions: Sub[]; needs_action: Sub[]; counts: Record<string, number> } }) {
  const action: Record<string, string> = {
    incomplete: 'Finish and submit',
    revision_requested: 'Revise and resubmit',
    copyediting: 'Review the copyedit',
    proofreading: 'Sign off the proof',
  };
  return (
    <>
      <Card title="Needs your action">
        {d.needs_action.length === 0 && <p className="text-sm text-muted">Nothing right now.</p>}
        <ul className="space-y-1 text-sm">
          {d.needs_action.map((s) => (
            <li key={s.id}>
              <Link href={s.stage === 'incomplete' ? `/submissions/${s.id}/edit` : `/submissions/${s.id}`}>{s.title || 'Untitled draft'}</Link> —{' '}
              {action[s.stage]}
            </li>
          ))}
        </ul>
      </Card>
      <Card title="My submissions">
        <p className="flex flex-wrap gap-2 font-sans text-xs">
          {Object.entries(d.counts).map(([stage, n]) => (
            <Badge key={stage}>
              {label(stage)}: {n}
            </Badge>
          ))}
        </p>
        <Table head={['Reference', 'Title', 'Status']}>
          {d.submissions.map((s) => (
            <tr key={s.id} className="border-b border-stone">
              <td className="px-2 py-1">{s.reference ?? 'Draft'}</td>
              <td className="px-2 py-1">
                <Link href={`/submissions/${s.id}`}>{s.title || 'Untitled draft'}</Link>
              </td>
              <td className="px-2 py-1">{label(s.stage)}</td>
            </tr>
          ))}
        </Table>
        <p className="font-sans text-sm">
          <Link href="/submit">Start a new submission</Link>
        </p>
      </Card>
    </>
  );
}

function ReviewerDashboard({ d }: { d: { open: Assignment[]; completed: Assignment[]; counts: Record<string, number> } }) {
  return (
    <>
      <p className="flex flex-wrap gap-2 font-sans text-xs">
        <Badge>Invitations awaiting reply: {d.counts.invited}</Badge>
        <Badge>In hand: {d.counts.in_hand}</Badge>
        <Badge>Overdue: {d.counts.overdue}</Badge>
        <Badge>Completed: {d.counts.completed}</Badge>
      </p>
      <Card title="My reviews">
        <Table head={['Manuscript', 'Round', 'Status', 'Due']}>
          {d.open.map((a) => (
            <tr key={a.id} className="border-b border-stone">
              <td className="px-2 py-1">
                <Link href={`/reviews/${a.id}`}>{a.title}</Link>
              </td>
              <td className="px-2 py-1">{a.round_number}</td>
              <td className="px-2 py-1">
                <Badge>{label(a.status)}</Badge>
              </td>
              <td className={`px-2 py-1 ${a.status === 'overdue' ? 'font-semibold text-red-700' : ''}`}>
                {a.status === 'invited' ? `Reply by ${formatDate(a.response_due)}` : formatDate(a.review_due)}
              </td>
            </tr>
          ))}
        </Table>
        {d.open.length === 0 && <p className="text-sm text-muted">No reviews in hand.</p>}
      </Card>
    </>
  );
}

function EditorDashboard({
  d,
}: {
  d: {
    stage_counts: { section: string; stage: string; n: number }[];
    totals: Record<string, number>;
    attention: Attention[];
    upcoming_issues?: { id: string; volume: number; number: number; year: number; status: string; scheduled_for: string; research_articles: number }[];
    minimum_research_articles?: number;
    in_house?: { year: number; accepted: number; in_house: number; cap_percent: number };
  };
}) {
  const sections = [...new Set(d.stage_counts.map((c) => c.section))];
  const stages = [...new Set(d.stage_counts.map((c) => c.stage))];
  return (
    <>
      <Card title="Needs attention">
        {d.attention.length === 0 && <p className="text-sm text-muted">Nothing waiting.</p>}
        <Table head={['Reference', 'Title', 'Section', 'Why', 'Reports', 'Open reviews']}>
          {d.attention.map((a) => (
            <tr key={a.id} className="border-b border-stone">
              <td className="px-2 py-1">{a.reference}</td>
              <td className="px-2 py-1">
                <Link href={`/editorial/submissions/${a.id}`}>{a.title}</Link>
              </td>
              <td className="px-2 py-1">{a.section}</td>
              <td className="px-2 py-1">{a.reason}</td>
              <td className="px-2 py-1">{a.reports}</td>
              <td className="px-2 py-1">
                {a.open_reviews}
                {a.overdue > 0 && <span className="text-red-700"> ({a.overdue} overdue)</span>}
              </td>
            </tr>
          ))}
        </Table>
      </Card>
      <Card title="Submissions by stage">
        <Table head={['Section', ...stages.map(label)]}>
          {sections.map((s) => (
            <tr key={s} className="border-b border-stone">
              <td className="px-2 py-1">{s}</td>
              {stages.map((st) => (
                <td key={st} className="px-2 py-1">
                  {d.stage_counts.find((c) => c.section === s && c.stage === st)?.n ?? 0}
                </td>
              ))}
            </tr>
          ))}
          <tr className="font-semibold">
            <td className="px-2 py-1">All</td>
            {stages.map((st) => (
              <td key={st} className="px-2 py-1">
                {d.totals[st] ?? 0}
              </td>
            ))}
          </tr>
        </Table>
      </Card>
      {d.upcoming_issues && (
        <Card title="Upcoming issues">
          <Table head={['Issue', 'Scheduled', 'Research articles']}>
            {d.upcoming_issues.map((i) => (
              <tr key={i.id} className="border-b border-stone">
                <td className="px-2 py-1">
                  Vol. {i.volume}, No. {i.number} ({i.year})
                </td>
                <td className="px-2 py-1">{i.scheduled_for}</td>
                <td className={`px-2 py-1 ${i.research_articles < (d.minimum_research_articles ?? 5) ? 'font-semibold text-red-700' : ''}`}>
                  {i.research_articles} of {d.minimum_research_articles}
                </td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {d.in_house && (
        <Card title={`In-house articles, ${d.in_house.year}`}>
          <p className="text-sm">
            {d.in_house.in_house} of {d.in_house.accepted} accepted articles are in-house (cap {d.in_house.cap_percent}%).
          </p>
        </Card>
      )}
    </>
  );
}

export default async function RoleDashboard({ params }: { params: Promise<{ role: string }> }) {
  await requireUser();
  const { role } = await params;
  if (!TITLES[role]) notFound();
  const [roles, data] = await Promise.all([load<string[]>('/journal/roles'), load<Record<string, unknown>>(`/journal/dashboard/${role}`)]);
  return (
    <Page title={`${TITLES[role]} dashboard`}>
      <Switcher roles={roles} current={role} />
      {role === 'author' && <AuthorDashboard d={data as never} />}
      {role === 'reviewer' && <ReviewerDashboard d={data as never} />}
      {['section_editor', 'editor_in_chief', 'journal_manager'].includes(role) && <EditorDashboard d={data as never} />}
    </Page>
  );
}
