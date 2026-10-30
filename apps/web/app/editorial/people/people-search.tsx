'use client';

import { useState } from 'react';
import { Alert, Button, Field, Input, Select, Table, label } from '@/components/ui';
import { api } from '@/lib/client-api';
import { formValues, useAction } from '@/lib/use-action';
import type { Person } from '../submissions/[id]/types';

const ROLES = ['reviewer', 'section_editor', 'editor_in_chief', 'journal_manager'] as const;

export function PeopleSearch() {
  const action = useAction();
  const [people, setPeople] = useState<Person[] | null>(null);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const params = new URLSearchParams(
      Object.entries(formValues(e.currentTarget)).filter(([, v]) => v) as [string, string][],
    );
    const found = await action.run(() => api<Person[]>(`/editorial/people?${params}`));
    if (found) setPeople(found);
  }

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
        <Field label="Role">
          <Select name="role" defaultValue="reviewer">
            <option value="">Any</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {label(r)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name, email or expertise">
          <Input name="q" />
        </Field>
        <Button disabled={action.pending}>Search</Button>
      </form>
      {action.error && <Alert>{action.error}</Alert>}
      {people && (
        <Table head={['Name', 'Roles', 'Expertise', 'Open reviews']}>
          {people.map((p) => (
            <tr key={p.id} className="border-b border-stone align-top">
              <td className="px-2 py-1">
                {p.title ? `${p.title} ` : ''}
                {p.given_name} {p.family_name}
                <div className="text-xs text-muted">
                  {p.email} · {p.affiliation} {p.country && `(${p.country})`}
                </div>
              </td>
              <td className="px-2 py-1 text-xs">
                {p.roles.map(label).join(', ')}
                {p.wants_review && <div>Willing to review</div>}
              </td>
              <td className="px-2 py-1 text-xs">
                {p.expertise ?? ''}
                {p.reviewing_interests.length > 0 && <div className="text-muted">{p.reviewing_interests.join(', ')}</div>}
              </td>
              <td className="px-2 py-1">{p.active_load}</td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
}
