import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { ArticleType, SubmissionStage } from '@jbi/shared';
import { Database, type Queryable } from '../db/database';
import { type AuthContext, editorSections, hasJournalWideEditorialRole } from '../auth/auth-context';

export interface SubmissionRow {
  id: string;
  journal_id: string;
  reference: string | null;
  section_id: number;
  article_type: ArticleType;
  title: string;
  abstract: string;
  keywords: string[];
  language: string;
  submitter_id: string;
  stage: SubmissionStage;
  current_round: number;
  submitted_at: Date | null;
  first_decision_at: Date | null;
  accepted_at: Date | null;
  closed_at: Date | null;
  cover_letter: string | null;
  conflict_statement: string | null;
  funding_statement: string | null;
  data_statement: string | null;
  ethics_approval: string | null;
  biosafety_approval: string | null;
  ai_disclosure: string | null;
  similarity_total: string | null;
  similarity_max_source: string | null;
  similarity_checked_at: Date | null;
  is_in_house: boolean;
  checklist: Record<string, boolean> | null;
  frozen_at: Date | null;
  frozen_reason: string | null;
  handling_editor_id: string | null;
  publication_blocked_at: Date | null;
  publication_block_reason: string | null;
  misconduct_flagged_at: Date | null;
  misconduct_note: string | null;
  subtopic: string | null;
  withdrawn_at: Date | null;
  withdrawal_reason: string | null;
  created_at: Date;
  updated_at: Date;
}

// The three resource guards (DELIVERY_PLAN 1a). Each answers 403, never 404,
// once the caller is known not to be entitled — a UUID that exists and one
// that does not are indistinguishable only to the entitled. A submission of
// another journal does not exist on this one: 404 (Phase 9).
@Injectable()
export class AccessService {
  constructor(private readonly db: Database) {}

  async submission(journalId: string, id: string, q: Queryable = this.db, lock = false): Promise<SubmissionRow> {
    const row = await this.db.one<SubmissionRow>(
      `SELECT * FROM submissions WHERE id = $1 AND journal_id = $2${lock ? ' FOR UPDATE' : ''}`,
      [id, journalId],
      q,
    );
    if (!row) throw new NotFoundException('No such submission');
    return row;
  }

  // Author guard: only the submitting author reaches a submission through the
  // author routes.
  async asSubmitter(auth: AuthContext, id: string, q?: Queryable, lock = false): Promise<SubmissionRow> {
    const row = await this.submission(auth.journalId, id, q, lock);
    if (row.submitter_id !== auth.user.id) {
      throw new ForbiddenException('This is not your submission');
    }
    return row;
  }

  // Section guard: the Editor-in-Chief and Journal Manager reach every
  // submission; a section editor only those in their sections. Nobody reaches
  // one they submitted or co-authored (in-house submissions are handled by an
  // unrelated editor, REQUIREMENTS.md §5.7).
  async asEditor(auth: AuthContext, id: string, q?: Queryable, lock = false): Promise<SubmissionRow> {
    const row = await this.submission(auth.journalId, id, q, lock);
    this.assertEditorialScope(auth, row);
    if (await this.isAuthorOf(auth, row.id, q)) {
      throw new ForbiddenException('You are an author of this submission');
    }
    if (row.stage === 'incomplete') {
      throw new ForbiddenException('The author has not finished this submission');
    }
    return row;
  }

  assertEditorialScope(auth: AuthContext, row: { section_id: number; handling_editor_id?: string | null }): void {
    if (hasJournalWideEditorialRole(auth)) return;
    // An admin may hand a submission to a named editor outside its section.
    if (row.handling_editor_id && row.handling_editor_id === auth.user.id) return;
    if (!editorSections(auth).includes(row.section_id)) {
      throw new ForbiddenException('This submission is not in your section');
    }
  }

  async isAuthorOf(auth: AuthContext, submissionId: string, q: Queryable = this.db): Promise<boolean> {
    const hit = await this.db.one(
      `SELECT 1 FROM submissions s
        WHERE s.id = $1 AND s.journal_id = $5
          AND (s.submitter_id = $2
               OR EXISTS (SELECT 1 FROM contributors c
                           WHERE c.submission_id = s.id AND c.journal_id = s.journal_id
                             AND (c.user_id = $2 OR c.orcid = $3 OR c.email = $4)))`,
      [submissionId, auth.user.id, auth.user.orcid, auth.user.email, auth.journalId],
      q,
    );
    return hit !== undefined;
  }

  // A submission an admin has frozen accepts no workflow change from anyone
  // until it is unfrozen. Reads still work.
  assertWritable(row: { frozen_at: Date | null; frozen_reason: string | null }): void {
    if (row.frozen_at) {
      throw new ConflictException({
        code: 'frozen',
        message: `This submission is frozen by the journal administrators${row.frozen_reason ? `: ${row.frozen_reason}` : ''}`,
      });
    }
  }
}
