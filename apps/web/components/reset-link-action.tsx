'use client';

import { useState } from 'react';
import { AdminAction } from './admin-action';
import { Alert } from './ui';

// "Reset link": emailed where there is a mail service; where there is none
// (SMTP_ENABLED=false, never in production) the api returns the link for the
// admin to pass on, and it is shown here once.
export function ResetLinkAction({ userId }: { userId: string }) {
  const [result, setResult] = useState<{ emailed: boolean; link?: string; expires_in_hours: number } | null>(null);
  return (
    <div className="space-y-2">
      <AdminAction
        label="Send a reset link"
        path={`/admin/users/${userId}/reset-link`}
        onDone={(r) => setResult(r as typeof result)}
      />
      {result?.emailed && <Alert kind="success">Emailed. It expires in {result.expires_in_hours} hour(s).</Alert>}
      {result && !result.emailed && result.link && (
        <Alert kind="info">
          No mail service is set up, so pass this link on yourself. It works once and expires in {result.expires_in_hours}{' '}
          hours: <code className="break-all">{result.link}</code>
        </Alert>
      )}
    </div>
  );
}
