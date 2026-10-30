import { UnprocessableEntityException } from '@nestjs/common';
import {
  POST_REVIEW_DECISIONS,
  SIMILARITY_THRESHOLDS,
  similarityWithinThreshold,
  type PublishCheck,
  type SimilarityThresholds,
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

// Awaiting screening: submitted, with a handling editor (Phase 1R), or
// screened for similarity.
const SCREENABLE: SubmissionStage[] = ['submitted', 'with_editor', 'screening'];

export interface ScreeningFacts {
  stage: SubmissionStage;
  similarityTotal: number | null;
  similarityMaxSource: number | null;
  // An anonymised manuscript in the current round with metadata_scrubbed_at set.
  hasReleasableManuscript: boolean;
  thresholds?: SimilarityThresholds;
}

// Screening → review. Blocks when the similarity check is missing or over the
// thresholds (19% total / 5% single source), or when there is no manuscript a
// reviewer could be given.
export function assertCanSendToReview(f: ScreeningFacts): void {
  const limits = f.thresholds ?? SIMILARITY_THRESHOLDS;
  const recorded = f.similarityTotal !== null && f.similarityMaxSource !== null;
  check('send_to_review', [
    !SCREENABLE.includes(f.stage) && `The submission is ${f.stage}, not awaiting screening.`,
    !recorded && 'The similarity check has not been recorded.',
    recorded &&
      !similarityWithinThreshold(f.similarityTotal!, f.similarityMaxSource!, limits) &&
      `Similarity is over the threshold (total must be below ${limits.total}%, no single source above ${limits.maxSource}%).`,
    !f.hasReleasableManuscript &&
      'No anonymised manuscript is cleared for reviewers (its document properties have not been removed).',
  ]);
}

export function assertCanDeskReject(stage: SubmissionStage): void {
  check('desk_reject', [!SCREENABLE.includes(stage) && `The submission is ${stage}, not awaiting screening.`]);
}

// An author may withdraw until a final decision: while waiting, under review,
// or asked to revise. Not a draft (it has not been submitted), and not after
// acceptance, rejection or a desk rejection.
const WITHDRAWABLE: SubmissionStage[] = ['submitted', 'with_editor', 'screening', 'under_review', 'revision_requested'];

export function assertCanWithdraw(stage: SubmissionStage): void {
  check('withdraw', [
    !WITHDRAWABLE.includes(stage) &&
      (stage === 'incomplete'
        ? 'This draft has not been submitted, so there is nothing to withdraw.'
        : `The submission is ${stage.replace(/_/g, ' ')}: a decision has been made and it can no longer be withdrawn. Write to the editorial office.`),
  ]);
}

// A handling editor is assigned from submission until a decision.
export function assertCanAssignHandlingEditor(stage: SubmissionStage): void {
  check('handling_editor', [
    !['submitted', 'with_editor', 'screening', 'under_review', 'revision_requested'].includes(stage) &&
      `A handling editor cannot be assigned while the submission is ${stage.replace(/_/g, ' ')}.`,
  ]);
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
  thresholds?: SimilarityThresholds;
  requiredReports?: number;
}

// A decision after peer review needs at least two reports from the current
// round (REQUIREMENTS.md §2.2, [REQUIRED]). Acceptance additionally needs a
// similarity check made in the current round and within the thresholds —
// "screened on receipt and again before acceptance" (§5.7).
export function assertCanDecide(f: DecisionFacts): void {
  const required = f.requiredReports ?? 2;
  const reasons: (string | false)[] = [
    f.stage !== 'under_review' && `A decision can only be made while the submission is under review (it is ${f.stage}).`,
    f.submittedReports < required &&
      `At least ${required === 2 ? 'two' : required} review reports are required in this round; ${f.submittedReports} submitted.`,
  ];
  if (f.decision === 'accept') {
    reasons.push(
      !f.similarityCheckedThisRound && 'Re-run the similarity check on this round’s manuscript before accepting.',
      f.similarityCheckedThisRound &&
        !similarityWithinThreshold(f.similarityTotal ?? 100, f.similarityMaxSource ?? 100, f.thresholds) &&
        'Similarity is over the threshold.',
    );
  }
  check('decision', reasons);
}

export interface IssueFacts {
  status: 'future' | 'in_preparation' | 'published';
  researchArticles: number;
  minimumResearchArticles: number;
  articlesWithoutDoi: number;
  totalArticles: number;
  // An admin's justification for publishing short. Allows publication under
  // the minimum, and only that.
  override?: { justification: string };
}

// Issue gate (DELIVERY_PLAN 3, HEC §5.3): fewer research articles than the
// minimum (five) blocks publication unless an admin overrides with a
// justification, which the caller audits. Nothing else can be overridden.
export function assertIssueGate(f: IssueFacts): void {
  check('issue', [
    f.status === 'published' && 'The issue is already published.',
    f.totalArticles === 0 && 'The issue has no articles.',
    f.articlesWithoutDoi > 0 && `${f.articlesWithoutDoi} article(s) in the issue have no DOI yet.`,
    f.researchArticles < f.minimumResearchArticles &&
      !f.override &&
      `The issue has ${f.researchArticles} research article(s); at least ${f.minimumResearchArticles} are required (HEC). An administrator may override with a justification.`,
  ]);
}

// ------------------------------------------------------- publish gate

export interface PublishFacts {
  // Back-content or an editorial entered by an admin (Phase 1R): reviewed, if
  // at all, outside the system. Its recorded peer-review note stands in for
  // the reports and the accept decision; every other check still applies.
  enteredManually?: boolean;
  peerReviewNote?: string | null;
  submittedReportsFinalRound: number;
  requiredReports: number;
  hasAcceptDecision: boolean;
  doi: string | null;
  // Every declaration the author made; all must be present.
  declarations: Record<string, string | null>;
  galleyKey: string | null;
  // Result of fetching the public galley URL; null if there is no galley.
  galleyReachable: boolean | null;
  publicationBlocked: boolean;
  // Required Google Scholar tags the article page would not carry
  // (missingScholarTags); empty when indexable.
  scholarMissing: string[];
  // Crossref has confirmed the DOI and the preservation service has issued a
  // receipt. Not required when PUBLISH_GATE_SKIP_DEPOSITS is set (development
  // only; refused in production by the env schema).
  depositsRequired: boolean;
  crossrefConfirmed: boolean;
  preservationReceipt: boolean;
}

export class PublishGateError extends GateError {
  constructor(
    readonly failed: PublishCheck[],
    reasons: string[],
  ) {
    super('publish', reasons);
    this.failed = failed;
  }

  override getResponse() {
    return { ...(super.getResponse() as object), failed: this.failed };
  }
}

// The publish gate (DELIVERY_PLAN 3). Pure: given the facts, either returns
// or throws a PublishGateError naming every failed check. Callers run it
// before changing anything, so a refused publication changes nothing.
export function publishGate(f: PublishFacts): void {
  // A tag missing only because the DOI or galley is missing is reported once,
  // under that check.
  const explained = new Set([
    ...(f.doi ? [] : ['citation_doi', 'citation_abstract_html_url']),
    ...(f.galleyKey ? [] : ['citation_pdf_url']),
  ]);
  const scholarMissing = f.scholarMissing.filter((t) => !explained.has(t));
  const review: [PublishCheck, boolean, string][] = f.enteredManually
    ? [['manual_entry_record', (f.peerReviewNote ?? '').trim().length > 0, 'A manually entered article needs a record of its peer review.']]
    : [
        ['reports', f.submittedReportsFinalRound >= f.requiredReports, `At least ${f.requiredReports} review reports are required in the final round; ${f.submittedReportsFinalRound} submitted.`],
        ['accept_decision', f.hasAcceptDecision, 'There is no accept decision.'],
      ];
  const checks: [PublishCheck, boolean, string][] = [
    ...review,
    ['doi', f.doi !== null && f.doi.length > 0, 'No DOI has been minted (place the article in an issue).'],
    [
      'declarations',
      Object.values(f.declarations).every((v) => v !== null && v.trim().length > 0),
      `Missing declarations: ${Object.entries(f.declarations).filter(([, v]) => !v || !v.trim()).map(([k]) => k).join(', ')}.`,
    ],
    ['galley', f.galleyKey !== null, 'There is no galley PDF.'],
    ['galley_reachable', f.galleyKey === null || f.galleyReachable === true, 'The galley PDF is not publicly reachable.'],
    ['publication_not_blocked', !f.publicationBlocked, 'An administrator has blocked publication or suspended the article.'],
    ['crossref_confirmed', !f.depositsRequired || f.crossrefConfirmed, 'Crossref has not confirmed the DOI deposit.'],
    ['preservation_receipt', !f.depositsRequired || f.preservationReceipt, 'There is no preservation receipt for the article.'],
    ['scholar_tags', scholarMissing.length === 0, `The article page would lack Google Scholar tags: ${scholarMissing.join(', ')}.`],
  ];
  const failed = checks.filter(([, ok]) => !ok);
  if (failed.length > 0) throw new PublishGateError(failed.map(([name]) => name), failed.map(([, , reason]) => reason));
}

// ------------------------------------------------------ in-house cap

export interface InHouseFacts {
  year: number;
  acceptedThisYear: number;
  inHouseThisYear: number;
  capPercent: number;
}

// HEC §5.3: in-house articles at most 10% of a calendar year's accepted
// articles. Throws if accepting one more in-house article would take the year
// over the cap. Strict: early in a year a single in-house acceptance is over
// 10% until enough others have been accepted; an admin override is the way
// round it, and is audited.
export function inHouseCapGate(f: InHouseFacts): void {
  const after = ((f.inHouseThisYear + 1) / (f.acceptedThisYear + 1)) * 100;
  check('in_house_cap', [
    after > f.capPercent &&
      `Accepting this in-house article would make ${f.inHouseThisYear + 1} of ${f.acceptedThisYear + 1} accepted articles in ${f.year} in-house (${after.toFixed(1)}%), over the ${f.capPercent}% cap.`,
  ]);
}
