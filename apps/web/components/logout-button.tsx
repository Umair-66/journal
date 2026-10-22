'use client';

import { api } from '@/lib/client-api';

export function LogoutButton() {
  return (
    <button
      type="button"
      className="underline"
      onClick={async () => {
        await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
        window.location.href = '/';
      }}
    >
      Sign out
    </button>
  );
}
