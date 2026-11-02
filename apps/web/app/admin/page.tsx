import Link from 'next/link';
import type { SetupChecklist } from '@jbi/shared';
import { apiGet } from '@/lib/server-api';

export const dynamic = 'force-dynamic';

const AREAS = [
  ['/admin/users', 'Users', 'Find, create, suspend, reactivate, reset passwords, end sessions, grant roles, merge duplicates, see activity.'],
  ['/admin/submissions', 'Submissions', 'Every submission at any stage. Freeze, withdraw, reassign, override a decision, block publication, flag misconduct.'],
  ['/admin/articles', 'Published articles', 'Corrections, retractions and expressions of concern — each a separate citable notice.'],
  ['/admin/issues', 'Issues', 'Create, schedule, assemble, order, paginate and publish issues.'],
  ['/admin/board', 'Editorial board', 'Who the public board page lists: add, edit, photo, order, show or hide.'],
  ['/admin/announcements', 'Announcements', 'Journal updates on the public site.'],
  ['/admin/messages', 'Contact messages', 'Messages from the contact form; mark them handled.'],
  ['/admin/config', 'Configuration', 'Site switches (submissions open, fees page, notice, review model), sections, article types, review form wording, thresholds, ISSN and publisher details, email templates, policy pages.'],
  ['/admin/audit', 'Audit log', 'Search, filter and export everything that has happened. Read-only.'],
  ['/admin/billing', 'Plan and domains', 'The journal’s plan and invoices, and the domains it answers on.'],
] as const;

export default async function AdminHome() {
  // Phase 9: what a new journal still has to do before it opens.
  const setup = (await apiGet<SetupChecklist>('/admin/setup')).data;
  const todo = setup?.items.filter((i) => !i.done) ?? [];
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Administration</h1>
      <p className="text-sm text-muted">Every action here asks for a justification, which is written to the audit log with your name.</p>
      {setup && todo.length > 0 && (
        <div className="space-y-2 rounded border border-wheat bg-wheat/20 p-4" data-testid="setup-checklist">
          <h2 className="text-lg font-semibold">Setting up the journal</h2>
          <ul className="space-y-1 font-sans text-sm">
            {setup.items.map((i) => (
              <li key={i.key}>
                <span aria-hidden>{i.done ? '✓' : '○'}</span> {i.done ? i.label : <Link href={i.href}>{i.label}</Link>}
                <span className="sr-only">{i.done ? ' (done)' : ' (to do)'}</span>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">Open submissions in Configuration once these are done.</p>
        </div>
      )}
      <ul className="grid gap-4 sm:grid-cols-2">
        {AREAS.map(([href, title, text]) => (
          <li key={href} className="rounded border border-stone bg-sheet p-4">
            <Link href={href} className="text-lg font-semibold">
              {title}
            </Link>
            <p className="text-sm">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
