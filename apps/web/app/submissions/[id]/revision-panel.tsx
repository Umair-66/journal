'use client';

import { useRouter } from 'next/navigation';
import { FileList, FileUpload } from '@/components/file-upload';
import { Alert, Button, Card } from '@/components/ui';
import { api } from '@/lib/client-api';
import type { AuthorSubmission } from '@/lib/types';
import { useAction } from '@/lib/use-action';

// Shown while a revision is requested: upload the clean revised manuscript,
// the version with tracked changes and the response to reviewers, then
// resubmit.
export function RevisionPanel({ submission }: { submission: AuthorSubmission }) {
  const action = useAction();
  const router = useRouter();
  const pending = submission.files.filter((f) => f.round_number === null);

  async function resubmit() {
    const ok = await action.run(() => api(`/submissions/${submission.id}/resubmit`, { method: 'POST' }));
    if (ok !== undefined) router.refresh();
  }

  return (
    <Card title="Revision requested">
      <p className="text-sm">
        Upload the anonymised revised manuscript twice — clean, and with tracked changes — and an anonymised
        point-by-point response to the reviewers (.docx), then resubmit. The clean version and the response are
        required. The revision goes back to the same reviewers.
      </p>
      {action.error && <Alert>{action.error}</Alert>}
      <FileUpload
        submissionId={submission.id}
        kinds={['revised_clean', 'revised_tracked', 'response_to_reviewers', 'figure', 'supplementary']}
      />
      <FileList submissionId={submission.id} files={pending} removable={() => true} />
      <Button onClick={resubmit} disabled={action.pending}>
        Resubmit revision
      </Button>
    </Card>
  );
}
