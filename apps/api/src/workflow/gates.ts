import { UnprocessableEntityException } from '@nestjs/common';
import {
  POST_REVIEW_DECISIONS,
  SIMILARITY_THRESHOLDS,
  similarityWithinThreshold,
  type SubmissionStage,
} from '@agriome/shared';

// Gate functions. Each is pure: it takes the facts, and either returns or
// throws a GateError listing every reason. Callers run them inside the
// transaction, before any write, so a refused transition changes nothing.

export class GateError extends UnprocessableEntityException {
  constructor(
    readonly gate: string,
    readonly reasons: string[],
  ) {
    super({ message: reasons.join(' '), code: 'gate', gate, reasons });
  }
}

function check(gate: string, reasons: (string | false)[]): void {
  const failed = reasons.filter((r): r is string => r !== false);
  if (failed.length > 0) throw new GateError(gate, failed);
}

const SCREENABLE: SubmissionStage[] = ['submitted', 'screening'];

export interface ScreeningFacts {
  stage: SubmissionStage;
  similarityTotal: number | null;
  similarityMaxSource: number | null;
  // An anonymised manuscript in the current round with metadata_scrubbed_at set.
  hasReleasableManuscript: boolean;
}

// Screening → review. Blocks when the similarity check is missing or over the
// thresholds (19% total / 5% single source), or when there is no manuscript a
// reviewer could be given.
export function assertCanSendToReview(f: ScreeningFacts): void {
  const recorded = f.similarityTotal !== null && f.similarityMaxSource !== null;
  check('send_to_review', [
    !SCREENABLE.includes(f.stage) && `The submission is ${f.stage}, not awaiting screening.`,
    !recorded && 'The similarity check has not been recorded.',
    recorded &&
      !similarityWithinThreshold(f.similarityTotal!, f.similarityMaxSource!) &&
      `Similarity is over the threshold (total must be below ${SIMILARITY_THRESHOLDS.total}%, no single source above ${SIMILARITY_THRESHOLDS.maxSource}%).`,
    !f.hasReleasableManuscript &&
      'No anonymised manuscript is cleared for reviewers (its document properties have not been removed).',
  ]);
}

export function assertCanDeskReject(stage: SubmissionStage): void {
  check('desk_reject', [!SCREENABLE.includes(stage) && `The submission is ${stage}, not awaiting screening.`]);
}

export function assertCanInvite(stage: SubmissionStage): void {
  check('invite', [stage !== 'under_review' && `Reviewers can only be invited while the submission is under review (it is ${stage}).`]);
}

// Conflict of interest on assignment: any reason blocks.
export function assertNoConflict(reasons: string[]): void {
  check('conflict_of_interest', reasons.map((r) => `Conflict of interest: ${r}.`));
}

export interface DecisionFacts {
  stage: SubmissionStage;
  decision: (typeof POST_REVIEW_DECISIONS)[number];
  // Reports submitted in the current round.
  submittedReports: number;
  // Similarity re-checked during the current round (required to accept).
  similarityCheckedThisRound: boolean;
  similarityTotal: number | null;
  similarityMaxSource: number | null;
}

// A decision after peer review needs at least two reports from the current
// round (REQUIREMENTS.md §2.2, [REQUIRED]). Acceptance additionally needs a
// similarity check made in the current round and within the thresholds —
// "screened on receipt and again before acceptance" (§5.7).
export function assertCanDecide(f: DecisionFacts): void {
  const reasons: (string | false)[] = [
    f.stage !== 'under_review' && `A decision can only be made while the submission is under review (it is ${f.stage}).`,
    f.submittedReports < 2 && `At least two review reports are required in this round; ${f.submittedReports} submitted.`,
  ];
  if (f.decision === 'accept') {
    reasons.push(
      !f.similarityCheckedThisRound && 'Re-run the similarity check on this round’s manuscript before accepting.',
      f.similarityCheckedThisRound &&
        !similarityWithinThreshold(f.similarityTotal ?? 100, f.similarityMaxSource ?? 100) &&
        'Similarity is over the threshold.',
    );
  }
  check('decision', reasons);
}
