import Link from 'next/link';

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
] as const;

export default function AdminHome() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Administration</h1>
      <p className="text-sm text-muted">Every action here asks for a justification, which is written to the audit log with your name.</p>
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
