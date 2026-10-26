import { describe, expect, it } from 'vitest';
import {
  assertCanDecide,
  assertIssueGate,
  assertCanDeskReject,
  assertCanInvite,
  assertCanSendToReview,
  assertNoConflict,
  GateError,
  type DecisionFacts,
  type ScreeningFacts,
} from './gates';

function reasons(fn: () => void): string[] {
  try {
    fn();
  } catch (error) {
    if (error instanceof GateError) return error.reasons;
    throw error;
  }
  return [];
}

describe('assertCanSendToReview', () => {
  const ok: ScreeningFacts = {
    stage: 'screening',
    similarityTotal: 12,
    similarityMaxSource: 3,
    hasReleasableManuscript: true,
  };

  it('passes when screened, under threshold and with a releasable manuscript', () => {
    expect(() => assertCanSendToReview(ok)).not.toThrow();
  });

  it('throws when similarity has not been recorded', () => {
    expect(() => assertCanSendToReview({ ...ok, similarityTotal: null, similarityMaxSource: null })).toThrow(GateError);
  });

  it('throws at 19% total', () => {
    expect(() => assertCanSendToReview({ ...ok, similarityTotal: 19 })).toThrow(/over the threshold/);
  });

  it('throws above 5% from a single source', () => {
    expect(() => assertCanSendToReview({ ...ok, similarityMaxSource: 5.5 })).toThrow(/over the threshold/);
  });

  it('throws when no manuscript is cleared for reviewers', () => {
    expect(() => assertCanSendToReview({ ...ok, hasReleasableManuscript: false })).toThrow(/cleared for reviewers/);
  });

  it('throws when the submission is not awaiting screening', () => {
    expect(() => assertCanSendToReview({ ...ok, stage: 'under_review' })).toThrow(GateError);
  });

  it('reports every failing reason at once', () => {
    expect(
      reasons(() =>
        assertCanSendToReview({ stage: 'screening', similarityTotal: 30, similarityMaxSource: 9, hasReleasableManuscript: false }),
      ),
    ).toHaveLength(2);
  });
});

describe('assertCanDeskReject', () => {
  it('throws once the submission is past screening', () => {
    expect(() => assertCanDeskReject('under_review')).toThrow(GateError);
    expect(() => assertCanDeskReject('submitted')).not.toThrow();
  });
});

describe('assertCanInvite', () => {
  it('throws unless under review', () => {
    expect(() => assertCanInvite('screening')).toThrow(GateError);
    expect(() => assertCanInvite('under_review')).not.toThrow();
  });
});

describe('assertNoConflict', () => {
  it('throws on any conflict', () => {
    expect(() => assertNoConflict(['same institution as an author'])).toThrow(/Conflict of interest/);
    expect(() => assertNoConflict([])).not.toThrow();
  });
});

describe('assertCanDecide', () => {
  const ok: DecisionFacts = {
    stage: 'under_review',
    decision: 'accept',
    submittedReports: 2,
    similarityCheckedThisRound: true,
    similarityTotal: 10,
    similarityMaxSource: 2,
  };

  it('passes with two reports and a current similarity check', () => {
    expect(() => assertCanDecide(ok)).not.toThrow();
  });

  it('throws with one report', () => {
    expect(() => assertCanDecide({ ...ok, submittedReports: 1 })).toThrow(/two review reports/);
  });

  it('throws for a revision decision with one report too', () => {
    expect(() => assertCanDecide({ ...ok, decision: 'major_revision', submittedReports: 1 })).toThrow(GateError);
  });

  it('throws when accepting without a similarity check this round', () => {
    expect(() => assertCanDecide({ ...ok, similarityCheckedThisRound: false })).toThrow(/similarity check/);
  });

  it('throws when accepting over the similarity threshold', () => {
    expect(() => assertCanDecide({ ...ok, similarityTotal: 22 })).toThrow(/over the threshold/);
  });

  it('does not need a fresh similarity check to request a revision', () => {
    expect(() => assertCanDecide({ ...ok, decision: 'minor_revision', similarityCheckedThisRound: false })).not.toThrow();
  });

  it('throws when the submission is not under review', () => {
    expect(() => assertCanDecide({ ...ok, stage: 'revision_requested' })).toThrow(GateError);
  });
});

describe('assertIssueGate', () => {
  const ok = {
    status: 'in_preparation' as const,
    researchArticles: 5,
    minimumResearchArticles: 5,
    articlesWithoutDoi: 0,
    totalArticles: 6,
  };

  it('passes with five research articles', () => {
    expect(() => assertIssueGate(ok)).not.toThrow();
  });

  it('throws with four research articles', () => {
    expect(() => assertIssueGate({ ...ok, researchArticles: 4 })).toThrow(/at least 5 are required/);
  });

  it('passes short with an override justification', () => {
    expect(() => assertIssueGate({ ...ok, researchArticles: 4, override: { justification: 'Inaugural issue' } })).not.toThrow();
  });

  it('throws when an article has no DOI, override or not', () => {
    expect(() => assertIssueGate({ ...ok, articlesWithoutDoi: 1, override: { justification: 'x'.repeat(10) } })).toThrow(/no DOI/);
  });

  it('throws when empty', () => {
    expect(() => assertIssueGate({ ...ok, totalArticles: 0, researchArticles: 0, override: { justification: 'x'.repeat(10) } })).toThrow(/no articles/);
  });

  it('throws when already published', () => {
    expect(() => assertIssueGate({ ...ok, status: 'published' })).toThrow(/already published/);
  });
});
