'use client';

import { useState } from 'react';
import type { z } from 'zod';
import { ApiError } from './client-api';

export interface ActionState {
  pending: boolean;
  error: string | null;
  fieldErrors: Record<string, string>;
}

// Runs a form action: validates with the shared zod schema first (same rules
// as the api), then calls the api and maps any error back onto the form.
export function useAction() {
  const [state, setState] = useState<ActionState>({ pending: false, error: null, fieldErrors: {} });

  async function run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    setState({ pending: true, error: null, fieldErrors: {} });
    try {
      const result = await fn();
      setState({ pending: false, error: null, fieldErrors: {} });
      return result;
    } catch (error) {
      const fieldErrors: Record<string, string> = {};
      if (error instanceof ApiError) {
        for (const issue of error.issues) fieldErrors[issue.path] ??= issue.message;
      }
      setState({
        pending: false,
        error: error instanceof Error ? error.message : 'Something went wrong',
        fieldErrors,
      });
      return undefined;
    }
  }

  function validate<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
    const result = schema.safeParse(value);
    if (!result.success) {
      throw new ApiError(
        400,
        'Please correct the highlighted fields',
        result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      );
    }
    return result.data;
  }

  return { ...state, run, validate };
}

export function formValues(form: HTMLFormElement): Record<string, string> {
  return Object.fromEntries(
    [...new FormData(form).entries()].filter(([, v]) => typeof v === 'string') as [string, string][],
  );
}
