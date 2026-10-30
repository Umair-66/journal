'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { inviteByEmailSchema, noteSchema } from '@agriome/shared';
import { Alert, Button, Field, Input, Table, Textarea, formatDate, label } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';
import type { EditorSubmission, Person } from './types';

// Phase 1R editor panels: handling editor, invite by email, notes, review
// attachments.

export function HandlingEditor({ submission: s, canAssign }: { submission: EditorSubmission; canAssign: boolean }) {
  const action = useAction();
  const router = useRouter();
  const [people, setPeople] = useState<Person[] | null>(null);

  async function search(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const q = formValues(e.currentTarget).q ?? '';
    const found = await action.run(async () => {
      const [section, chief, managers] = await Promise.all(
        (['section_editor', 'editor_in_chief', 'journal_manager'] as const).map((role) =>
          api<Person[]>(`/editorial/people?${new URLSearchParams({ role, ...(q ? { q } : {}) })}`),
        ),
      );
      const all = [...section!, ...chief!, ...managers!];
      return all.filter((p, i) => all.findIndex((x) => x.id === p.id) === i);
    });
    if (found) setPeople(found);
  }

  async function assign(id: string) {
    const ok = await action.run(() =>
      api(`/editorial/submissions/${s.id}/handling-editor`, { method: 'PUT', body: { editor_id: id } }),
    );
    if (ok !== undefined) {
      setPeople(null);
      router.refresh();
    }
  }

  return (
    <div className="space-y-2">
      <p className="text-sm">
        Handling editor: <strong>{s.handling_editor?.name ?? 'not yet assigned'}</strong>
      </p>
      {canAssign && (
        <>
          <form onSubmit={search} className="flex flex-wrap items-end gap-3">
            <Field label="Find an editor by name or expertise">
              <Input name="q" />
            </Field>
            <Button variant="secondary" disabled={action.pending}>
              Search editors
            </Button>
          </form>
          {action.error && <Alert>{action.error}</Alert>}
          {people && (
            <Table head={['Editor', 'Roles', 'Open reviews', '']}>
              {people.map((p) => (
                <tr key={p.id} className="border-b border-stone align-top">
                  <td className="px-2 py-1">
                    {p.title ? `${p.title} ` : ''}
                    {p.given_name} {p.family_name}
                    <div className="text-xs text-muted">{p.affiliation}</div>
                  </td>
                  <td className="px-2 py-1 text-xs">{p.roles.map(label).join(', ')}</td>
                  <td className="px-2 py-1">{p.active_load}</td>
                  <td className="px-2 py-1">
                    <Button disabled={action.pending || p.id === s.handling_editor?.id} onClick={() => assign(p.id)}>
                      Assign
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
    </div>
  );
}

// Invite someone who may not have an account. One is made with the reviewer
// role and a set-password link; the conflict check runs first.
export function InviteByEmail({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const router = useRouter();
  const [done, setDone] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const result = await action.run(() =>
      api<{ account_created: boolean }>(`/editorial/submissions/${s.id}/assignments/by-email`, {
        body: action.validate(inviteByEmailSchema, formValues(form)),
      }),
    );
    if (result) {
      setDone(result.account_created ? 'Invited. An account was created and a set-password link sent.' : 'Invited.');
      form.reset();
      router.refresh();
    }
  }

  return (
    <details className="text-sm">
      <summary className="font-medium">Invite a reviewer by email</summary>
      <form onSubmit={onSubmit} className="mt-2 grid gap-3 sm:grid-cols-3">
        {action.error && <div className="sm:col-span-3"><Alert>{action.error}</Alert></div>}
        {done && <div className="sm:col-span-3"><Alert kind="success">{done}</Alert></div>}
        <Field label="Email" error={action.fieldErrors.email}>
          <Input name="email" type="email" required />
        </Field>
        <Field label="Given name" error={action.fieldErrors.given_name}>
          <Input name="given_name" required />
        </Field>
        <Field label="Family name" error={action.fieldErrors.family_name}>
          <Input name="family_name" required />
        </Field>
        <Field label="Affiliation" error={action.fieldErrors.affiliation}>
          <Input name="affiliation" required />
        </Field>
        <Field label="Country (2 letters)" error={action.fieldErrors.country}>
          <Input name="country" maxLength={2} required />
        </Field>
        <Field label="ORCID iD" hint="Required on every account." error={action.fieldErrors.orcid}>
          <Input name="orcid" required />
        </Field>
        <div className="sm:col-span-3">
          <Button disabled={action.pending}>Invite</Button>
        </div>
      </form>
    </details>
  );
}

// Editors' notes, in time order with the rest of the history. Never shown to
// the author or a reviewer.
export function Notes({ submission: s }: { submission: EditorSubmission }) {
  const action = useAction();
  const router = useRouter();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const ok = await action.run(() =>
      api(`/editorial/submissions/${s.id}/notes`, { body: action.validate(noteSchema, formValues(form)) }),
    );
    if (ok !== undefined) {
      form.reset();
      router.refresh();
    }
  }

  const timeline = [
    ...s.notes.map((n) => ({ at: n.created_at, who: n.author, what: n.body, note: true })),
    ...s.audit.map((e) => ({ at: e.occurred_at, who: e.actor, what: e.action, note: false })),
  ].sort((a, b) => a.at.localeCompare(b.at));

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit} className="space-y-2">
        {action.error && <Alert>{action.error}</Alert>}
        <Field label="Add a note (editors only)" error={action.fieldErrors.body}>
          <Textarea name="body" rows={2} required />
        </Field>
        <Button variant="secondary" disabled={action.pending}>
          Add note
        </Button>
      </form>
      <ol className="space-y-1 text-sm">
        {timeline.map((e, i) => (
          <li key={i} className={e.note ? 'rounded bg-yellow-50 px-2 py-1' : ''}>
            <span className="text-muted">{formatDate(e.at)}</span> — {e.who}: {e.note ? e.what : <code className="text-xs">{e.what}</code>}
          </li>
        ))}
      </ol>
    </div>
  );
}

// A reviewer's attachment: editors may open it, clear it if the scrubber
// could not, and forward it to the author once the report is in.
export function AttachmentCell({ submissionId, a }: { submissionId: string; a: EditorSubmission['assignments'][number] }) {
  const action = useAction();
  const router = useRouter();
  if (!a.attachment_id) return null;
  const id = a.attachment_id;

  async function open() {
    const { url } = await api<{ url: string }>(`/editorial/submissions/${submissionId}/files/${id}/url`);
    window.location.href = url;
  }
  async function clear() {
    const note = window.prompt('What did you check? (comments, tracked changes, PDF properties)');
    if (!note) return;
    const ok = await action.run(() => api(`/editorial/submissions/${submissionId}/files/${id}/clear`, { body: { note } }));
    if (ok !== undefined) router.refresh();
  }
  async function forward() {
    const ok = await action.run(() => api(`/editorial/assignments/${a.id}/attachment/forward`, { method: 'POST' }));
    if (ok !== undefined) router.refresh();
  }

  return (
    <div className="space-y-1 text-xs">
      <button type="button" className="underline" onClick={open}>
        Attachment
      </button>
      {a.attachment_forwarded_at ? (
        <div>Forwarded {formatDate(a.attachment_forwarded_at)}</div>
      ) : (
        <>
          {!a.attachment_cleared && (
            <Button variant="secondary" onClick={clear} disabled={action.pending}>
              Clear
            </Button>
          )}{' '}
          {a.status === 'submitted' && (
            <Button variant="secondary" onClick={forward} disabled={action.pending || !a.attachment_cleared}>
              Forward to author
            </Button>
          )}
        </>
      )}
      {action.error && <Alert>{action.error}</Alert>}
    </div>
  );
}
