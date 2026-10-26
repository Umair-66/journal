'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/client-api';
import { useAction } from '@/lib/use-action';
import { Alert, Button, Field, Input, Select, Textarea } from './ui';

export type ActionField =
  | { name: string; label: string; type: 'text' | 'textarea' | 'date' | 'email'; defaultValue?: string; hint?: string; required?: boolean }
  | { name: string; label: string; type: 'number'; defaultValue?: number | null; hint?: string; required?: boolean; nullable?: boolean }
  | { name: string; label: string; type: 'select'; options: { value: string; label: string }[]; defaultValue?: string; hint?: string; numeric?: boolean; nullable?: boolean }
  | { name: string; label: string; type: 'checkbox'; defaultValue?: boolean; hint?: string }
  | { name: string; label: string; type: 'list'; defaultValue?: string[]; hint?: string };

// One admin action: its fields, a mandatory justification (recorded in the
// audit log), and a confirm step for anything destructive.
export function AdminAction({
  label,
  method = 'POST',
  path,
  fields = [],
  extra = {},
  variant = 'primary',
  confirm,
  justification = true,
  onDone,
  open: startOpen = false,
}: {
  label: string;
  method?: 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  fields?: ActionField[];
  extra?: Record<string, unknown>;
  variant?: 'primary' | 'secondary' | 'danger';
  confirm?: string;
  justification?: boolean;
  onDone?: (result: unknown) => void;
  open?: boolean;
}) {
  const action = useAction();
  const router = useRouter();
  const [open, setOpen] = useState(startOpen);
  const [done, setDone] = useState(false);

  if (!open) {
    return (
      <Button type="button" variant={variant === 'danger' ? 'danger' : 'secondary'} onClick={() => setOpen(true)}>
        {label}…
      </Button>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body: Record<string, unknown> = { ...extra };
    for (const f of fields) {
      const raw = data.get(f.name);
      if (f.type === 'checkbox') body[f.name] = raw === 'on';
      else if (f.type === 'number') body[f.name] = raw === '' || raw === null ? (f.nullable ? null : undefined) : Number(raw);
      else if (f.type === 'select') body[f.name] = raw === '' ? (f.nullable ? null : undefined) : f.numeric ? Number(raw) : raw;
      else if (f.type === 'list') body[f.name] = String(raw ?? '').split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
      else body[f.name] = raw === '' ? undefined : raw;
    }
    // 'a.b' field names build nested objects (e.g. override.justification).
    for (const key of Object.keys(body)) {
      if (!key.includes('.')) continue;
      const [outer, inner] = key.split('.') as [string, string];
      if (body[key] !== undefined) body[outer] = { ...((body[outer] as object) ?? {}), [inner]: body[key] };
      delete body[key];
    }
    if (justification) body.justification = data.get('justification');
    const result = await action.run(() => api(path, { method, body }));
    if (result !== undefined) {
      setDone(true);
      onDone?.(result);
      router.refresh();
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-3 rounded border border-stone bg-sheet p-3">
      <p className="font-sans text-sm font-semibold">{label}</p>
      {action.error && <Alert>{action.error}</Alert>}
      {done && <Alert kind="success">Done.</Alert>}
      {fields.map((f) => (
        <Field key={f.name} label={f.label} hint={f.hint} error={action.fieldErrors[f.name]}>
          {f.type === 'textarea' ? (
            <Textarea name={f.name} rows={6} defaultValue={f.defaultValue} required={f.required} />
          ) : f.type === 'select' ? (
            <Select name={f.name} defaultValue={f.defaultValue ?? ''}>
              {f.nullable && <option value="">—</option>}
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </Select>
          ) : f.type === 'checkbox' ? (
            <input type="checkbox" name={f.name} defaultChecked={f.defaultValue} />
          ) : f.type === 'list' ? (
            <Input name={f.name} defaultValue={f.defaultValue?.join(', ')} />
          ) : (
            <Input
              name={f.name}
              type={f.type}
              defaultValue={f.defaultValue === null ? '' : (f.defaultValue as string | number | undefined)}
              required={'required' in f ? f.required : undefined}
            />
          )}
        </Field>
      ))}
      {justification && (
        <Field label="Justification (recorded in the audit log)" error={action.fieldErrors.justification}>
          <Textarea name="justification" rows={2} required minLength={10} />
        </Field>
      )}
      {confirm && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" required /> {confirm}
        </label>
      )}
      <div className="flex gap-2">
        <Button variant={variant} disabled={action.pending}>
          {label}
        </Button>
        {!startOpen && (
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            Close
          </Button>
        )}
      </div>
    </form>
  );
}
