import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Page } from '@/components/ui';
import { siteInfo } from '@/lib/public-api';
import { load, requireUser } from '@/lib/server-api';
import type { AuthorSubmission, ChecklistItem, Section } from '@/lib/types';
import { StepConfirm, StepDeclarations, StepFiles, StepMetadata, StepType } from './steps';

export const dynamic = 'force-dynamic';

const STEPS = ['Section and type', 'Metadata and authors', 'Files', 'Declarations', 'Checklist and confirm'];

export default async function EditSubmissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ step?: string }>;
}) {
  await requireUser();
  const { id } = await params;
  const step = Math.min(5, Math.max(1, Number((await searchParams).step ?? 2) || 2));
  const submission = await load<AuthorSubmission>(`/submissions/${id}`);
  if (submission.stage !== 'incomplete') redirect(`/submissions/${id}`);
  const sections = await load<Section[]>('/sections');
  const checklist = step === 5 ? await load<ChecklistItem[]>('/public/checklist') : [];
  const open = (await siteInfo())?.submissions_open !== false;

  return (
    <Page title={`Submit a manuscript — step ${step} of 5: ${STEPS[step - 1]}`}>
      <ol className="flex flex-wrap gap-3 text-sm">
        {STEPS.map((name, i) => (
          <li key={name}>
            {i + 1 === step ? <strong>{i + 1}. {name}</strong> : <Link href={`?step=${i + 1}`}>{i + 1}. {name}</Link>}
          </li>
        ))}
      </ol>
      {step === 1 && <StepType sections={sections} submission={submission} />}
      {step === 2 && <StepMetadata submission={submission} />}
      {step === 3 && <StepFiles submission={submission} />}
      {step === 4 && <StepDeclarations submission={submission} />}
      {step === 5 && <StepConfirm submission={submission} checklist={checklist} open={open} />}
    </Page>
  );
}
