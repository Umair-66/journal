'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Alert, Button, Field, Input, Textarea } from '@/components/ui';
import { api } from '@/lib/client-api';
import { useAction } from '@/lib/use-action';

interface Row {
  id: string;
  title: string;
  doi: string | null;
  first_page: number | null;
  last_page: number | null;
  reference: string | null;
  has_galley: boolean;
}

// Order and paginate the issue's articles, or remove one that has no DOI yet.
export function IssueOrder({ issueId, articles }: { issueId: string; articles: Row[] }) {
  const action = useAction();
  const router = useRouter();
  const [rows, setRows] = useState(articles);
  const [why, setWhy] = useState('');

  function move(i: number, by: number) {
    const j = i + by;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j]!, next[i]!];
    setRows(next);
  }

  function setPage(i: number, key: 'first_page' | 'last_page', value: string) {
    setRows((r) => r.map((row, k) => (k === i ? { ...row, [key]: value === '' ? null : Number(value) } : row)));
  }

  async function save() {
    const ok = await action.run(() =>
      api(`/admin/issues/${issueId}/order`, {
        method: 'PUT',
        body: {
          articles: rows.map((r) => ({ article_id: r.id, first_page: r.first_page, last_page: r.last_page })),
          justification: why,
        },
      }),
    );
    if (ok !== undefined) router.refresh();
  }

  async function remove(id: string) {
    const ok = await action.run(() => api(`/admin/issues/${issueId}/articles/${id}`, { method: 'DELETE', body: { justification: why } }));
    if (ok !== undefined) router.refresh();
  }

  if (rows.length === 0) return <p className="text-sm text-muted">No articles yet.</p>;
  return (
    <div className="space-y-3">
      {action.error && <Alert>{action.error}</Alert>}
      <ol className="space-y-2">
        {rows.map((r, i) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 border-b border-stone pb-2 text-sm">
            <span className="w-6 font-sans">{i + 1}.</span>
            <span className="min-w-60 flex-1">
              {r.title}
              <span className="block font-sans text-xs text-muted">
                {r.reference} · {r.doi ?? 'no DOI yet'} · {r.has_galley ? 'galley ready' : 'no galley'}
              </span>
            </span>
            <label className="font-sans text-xs">
              pp.{' '}
              <Input className="w-16" type="number" aria-label="First page" value={r.first_page ?? ''} onChange={(e) => setPage(i, 'first_page', e.target.value)} />
            </label>
            <label className="font-sans text-xs">
              –{' '}
              <Input className="w-16" type="number" aria-label="Last page" value={r.last_page ?? ''} onChange={(e) => setPage(i, 'last_page', e.target.value)} />
            </label>
            <Button type="button" variant="secondary" onClick={() => move(i, -1)} aria-label="Move up">
              ↑
            </Button>
            <Button type="button" variant="secondary" onClick={() => move(i, 1)} aria-label="Move down">
              ↓
            </Button>
            {!r.doi && (
              <Button type="button" variant="danger" onClick={() => remove(r.id)}>
                Remove
              </Button>
            )}
          </li>
        ))}
      </ol>
      <Field label="Justification (recorded in the audit log)">
        <Textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} />
      </Field>
      <Button onClick={save} disabled={action.pending}>
        Save order and pages
      </Button>
    </div>
  );
}
