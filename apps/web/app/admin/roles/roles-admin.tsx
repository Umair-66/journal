'use client';

import { useState } from 'react';
import { ROLE_NAMES, type RoleName } from '@agriome/shared';
import { Alert, Button, Card, Field, Input, Select, label } from '@/components/ui';
import { api } from '@/lib/client-api';
import { useAction } from '@/lib/use-action';

export interface SectionOption {
  id: number;
  title: string;
}

interface FoundUser {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  affiliation: string | null;
  roles: { role: RoleName; section_id: number | null }[];
}

export function RolesAdmin({ sections }: { sections: SectionOption[] }) {
  const action = useAction();
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<FoundUser[]>([]);

  async function search(event?: React.FormEvent) {
    event?.preventDefault();
    const found = await action.run(() => api<FoundUser[]>(`/admin/users?email=${encodeURIComponent(query)}`));
    if (found) setUsers(found);
  }

  async function change(user: FoundUser, method: 'POST' | 'DELETE', role: RoleName, sectionId: number | null) {
    const ok = await action.run(() =>
      api(`/admin/users/${user.id}/roles`, { method, body: { role, section_id: sectionId } }),
    );
    if (ok !== undefined) await search();
  }

  const sectionTitle = (id: number | null) => sections.find((s) => s.id === id)?.title;

  return (
    <div className="space-y-4">
      {action.error && <Alert>{action.error}</Alert>}
      <form onSubmit={search} className="flex max-w-md items-end gap-2">
        <Field label="Find user by email">
          <Input value={query} onChange={(e) => setQuery(e.target.value)} required />
        </Field>
        <Button disabled={action.pending}>Search</Button>
      </form>
      {users.map((user) => (
        <Card key={user.id} title={`${user.given_name} ${user.family_name} — ${user.email}`}>
          <p className="text-sm text-muted">{user.affiliation}</p>
          <ul className="space-y-1 text-sm">
            {user.roles.map((r) => (
              <li key={`${r.role}-${r.section_id}`} className="flex items-center gap-2">
                {label(r.role)}
                {r.section_id ? ` — ${sectionTitle(r.section_id)}` : ''}
                <Button variant="secondary" onClick={() => change(user, 'DELETE', r.role, r.section_id)}>
                  Revoke
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const role = data.get('role') as RoleName;
              const section = data.get('section') ? Number(data.get('section')) : null;
              void change(user, 'POST', role, role === 'section_editor' ? section : null);
            }}
          >
            <Field label="Role">
              <Select name="role" defaultValue="reviewer">
                {ROLE_NAMES.map((r) => (
                  <option key={r} value={r}>
                    {label(r)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Section (section editors only)">
              <Select name="section" defaultValue="">
                <option value="">—</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Button disabled={action.pending}>Grant</Button>
          </form>
        </Card>
      ))}
    </div>
  );
}
