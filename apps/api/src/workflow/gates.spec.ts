import { describe, expect, it } from 'vitest';
import {
  assertCanDecide,
  assertIssueGate,
  inHouseCapGate,
  publishGate,
  PublishGateError,
  type PublishFacts,
  assertCanAssignHandlingEditor,
  assertCanDeskReject,
  assertCanInvite,
  assertCanWithdraw,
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
    expect(() => assertCanDeskReject('with_editor')).not.toThrow();
  });
});

describe('assertCanWithdraw', () => {
  it('throws after a final decision, and for a draft', () => {
    for (const stage of ['accepted', 'rejected', 'desk_rejected', 'withdrawn', 'copyediting', 'published', 'incomplete'] as const) {
      expect(() => assertCanWithdraw(stage)).toThrow(GateError);
    }
    expect(reasons(() => assertCanWithdraw('accepted'))[0]).toMatch(/decision has been made/);
    for (const stage of ['submitted', 'with_editor', 'screening', 'under_review', 'revision_requested'] as const) {
      expect(() => assertCanWithdraw(stage)).not.toThrow();
    }
  });
});

describe('assertCanAssignHandlingEditor', () => {
  it('throws once a final decision is made', () => {
    expect(() => assertCanAssignHandlingEditor('accepted')).toThrow(GateError);
    expect(() => assertCanAssignHandlingEditor('incomplete')).toThrow(GateError);
    expect(() => assertCanAssignHandlingEditor('submitted')).not.toThrow();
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

describe('publishGate', () => {
  const ok: PublishFacts = {
    submittedReportsFinalRound: 2,
    requiredReports: 2,
    hasAcceptDecision: true,
    doi: '10.XXXXX/agriome.v1i1.1',
    declarations: { conflict_statement: 'None.', funding_statement: 'Grant.', data_statement: 'NCBI.', ethics_approval: 'N/A', biosafety_approval: 'N/A', ai_disclosure: 'None.', cover_letter: 'Cover.' },
    galleyKey: 'galleys/x.pdf',
    galleyReachable: true,
    publicationBlocked: false,
    scholarMissing: [],
    depositsRequired: true,
    crossrefConfirmed: true,
    preservationReceipt: true,
  };

  function failed(facts: PublishFacts): string[] {
    try {
      publishGate(facts);
    } catch (e) {
      if (e instanceof PublishGateError) return e.failed;
      throw e;
    }
    return [];
  }

  it('passes when every check holds', () => {
    expect(() => publishGate(ok)).not.toThrow();
  });

  it('throws with one review in the final round', () => {
    expect(failed({ ...ok, submittedReportsFinalRound: 1 })).toEqual(['reports']);
  });

  it('throws with no accept decision', () => {
    expect(failed({ ...ok, hasAcceptDecision: false })).toEqual(['accept_decision']);
  });

  it('throws with no DOI', () => {
    expect(failed({ ...ok, doi: null })).toEqual(['doi']);
  });

  it('throws when any declaration is null or blank', () => {
    expect(failed({ ...ok, declarations: { ...ok.declarations, funding_statement: null } })).toEqual(['declarations']);
    expect(failed({ ...ok, declarations: { ...ok.declarations, ai_disclosure: '  ' } })).toEqual(['declarations']);
  });

  it('throws with no galley', () => {
    expect(failed({ ...ok, galleyKey: null, galleyReachable: null })).toEqual(['galley']);
  });

  it('throws when the galley is not publicly reachable', () => {
    expect(failed({ ...ok, galleyReachable: false })).toEqual(['galley_reachable']);
  });

  it('throws when an admin has blocked publication', () => {
    expect(failed({ ...ok, publicationBlocked: true })).toEqual(['publication_not_blocked']);
  });

  it('takes a manually entered article’s peer-review note in place of reports and an accept decision', () => {
    const manual = { ...ok, enteredManually: true, submittedReportsFinalRound: 0, hasAcceptDecision: false };
    expect(() => publishGate({ ...manual, peerReviewNote: 'Reviewed twice in 2025; reports with the EiC.' })).not.toThrow();
    expect(failed({ ...manual, peerReviewNote: '  ' })).toEqual(['manual_entry_record']);
    // Every other check still applies.
    expect(failed({ ...manual, peerReviewNote: 'Editorial, not peer reviewed.', doi: null })).toEqual(['doi']);
  });

  it('throws when a required Google Scholar tag cannot be resolved', () => {
    expect(failed({ ...ok, scholarMissing: ['citation_author'] })).toEqual(['scholar_tags']);
  });

  it('throws when Crossref has not confirmed the deposit', () => {
    expect(failed({ ...ok, crossrefConfirmed: false })).toEqual(['crossref_confirmed']);
  });

  it('throws when there is no preservation receipt', () => {
    expect(failed({ ...ok, preservationReceipt: false })).toEqual(['preservation_receipt']);
  });

  it('skips the deposit checks only when deposits are not required (development)', () => {
    expect(failed({ ...ok, depositsRequired: false, crossrefConfirmed: false, preservationReceipt: false })).toEqual([]);
  });

  it('reports a tag missing only for want of a DOI or galley under that check, once', () => {
    const noDoi = ['citation_doi', 'citation_abstract_html_url'];
    expect(failed({ ...ok, doi: null, scholarMissing: noDoi })).toEqual(['doi']);
    expect(failed({ ...ok, galleyKey: null, galleyReachable: null, scholarMissing: ['citation_pdf_url'] })).toEqual(['galley']);
    expect(failed({ ...ok, doi: null, scholarMissing: [...noDoi, 'citation_title'] })).toEqual(['doi', 'scholar_tags']);
  });

  it('names every failed check at once, in a typed error', () => {
    const error = (() => {
      try {
        publishGate({ ...ok, doi: null, galleyKey: null, galleyReachable: null, hasAcceptDecision: false });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(PublishGateError);
    expect(error).toBeInstanceOf(GateError);
    expect((error as PublishGateError).failed).toEqual(['accept_decision', 'doi', 'galley']);
    expect((error as PublishGateError).getResponse()).toMatchObject({ gate: 'publish', failed: ['accept_decision', 'doi', 'galley'] });
  });
});

describe('inHouseCapGate', () => {
  it('passes while the year stays at or under 10%', () => {
    expect(() => inHouseCapGate({ year: 2027, acceptedThisYear: 19, inHouseThisYear: 1, capPercent: 10 })).not.toThrow(); // 2 of 20
  });

  it('throws when one more would take the year over 10%', () => {
    expect(() => inHouseCapGate({ year: 2027, acceptedThisYear: 18, inHouseThisYear: 1, capPercent: 10 })).toThrow(/over the 10% cap/); // 2 of 19
  });

  it('throws for the first acceptance of a year if it is in-house', () => {
    expect(() => inHouseCapGate({ year: 2027, acceptedThisYear: 0, inHouseThisYear: 0, capPercent: 10 })).toThrow(GateError);
  });

  it('allows the tenth article to be the first in-house one', () => {
    expect(() => inHouseCapGate({ year: 2027, acceptedThisYear: 9, inHouseThisYear: 0, capPercent: 10 })).not.toThrow(); // 1 of 10
  });
});
