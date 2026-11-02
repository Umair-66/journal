import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
} from '@nestjs/common';
import {
  articleDoi,
  articleSlug,
  issueDoi as formatIssueDoi,
  type ApiEnv,
  type ProductionStage,
  type productionResponseSchema,
  type RoleName,
} from '@jbi/shared';
import type { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { actingRole, type AuthContext, editorSections, hasRole } from '../auth/auth-context';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { NotifyService } from '../mail/notify.service';
import { AccessService, type SubmissionRow } from '../submissions/access.service';
import { FilesService, type UploadedFile } from '../submissions/files.service';
import { journalKey } from '../storage/storage.service';
import { SettingsService } from '../settings/settings.service';
import { JournalsService } from '../tenancy/tenancy';
import { GateError } from '../workflow/gates';
import { IssuesService, type IssueRow } from './issues.service';
import { PublicationService } from './publication.service';

const PRODUCTION_STAGES = ['accepted', 'copyediting', 'proofreading', 'scheduled', 'published'];
const EDITORS: RoleName[] = ['editor_in_chief', 'journal_manager', 'section_editor'];

interface RoundRow {
  id: string;
  public_id: string;
  submission_id: string;
  stage: ProductionStage;
  version: number;
  file_id: string;
  uploaded_by: string;
  uploaded_at: Date;
  note: string | null;
  author_response: 'approved' | 'changes_requested' | null;
  author_comment: string | null;
  author_responded_at: Date | null;
  editor_signed_off_at: Date | null;
  editor_signed_off_by: string | null;
}

// Production (DELIVERY_PLAN 3): copyediting → proofreading → galley → DOI →
// online first and/or an issue. Each copyedit and proof is a versioned round,
// like a review round: staff upload, the author approves or asks for changes,
// a proof also needs an editor's sign-off. Who may act:
//   editors (EiC, Journal Manager, section editor of the section or the
//     handling editor): everything;
//   copyeditors: copyedits; layout editors: proofs and the galley;
//   proofreaders: proof sign-off.
// Nobody acts on a paper they are an author of.
@Injectable()
export class ProductionService implements OnModuleInit {
  constructor(
    private readonly db: Database,
    private readonly access: AccessService,
    private readonly files: FilesService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly publication: PublicationService,
    private readonly issues: IssuesService,
    private readonly settings: SettingsService,
    private readonly journals: JournalsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // Placing an article in an issue mints its DOI; an issue going out runs
  // the publish gate on every article not yet published.
  onModuleInit(): void {
    this.issues.useHooks({
      onAssigned: (articleId, issue, q) => this.mintDoi(articleId, issue, q),
      beforePublish: (journalId, articleId, q) => this.publication.assertPublishable(journalId, articleId, q),
    });
  }

  // ------------------------------------------------------------- access

  // The production guard: 403 for anyone without a production role for this
  // submission, or who is one of its authors.
  async asProduction(auth: AuthContext, id: string, roles: RoleName[], q?: Queryable, lock = false): Promise<SubmissionRow> {
    const s = await this.access.submission(auth.journalId, id, q, lock);
    const isEditor =
      hasRole(auth, 'editor_in_chief', 'journal_manager') ||
      (hasRole(auth, 'section_editor') && (editorSections(auth).includes(s.section_id) || s.handling_editor_id === auth.user.id));
    const allowed = (isEditor && roles.some((r) => EDITORS.includes(r))) || roles.some((r) => !EDITORS.includes(r) && hasRole(auth, r));
    if (!allowed) throw new ForbiddenException('Your role cannot do this in production');
    if (await this.access.isAuthorOf(auth, s.id, q)) throw new ForbiddenException('You are an author of this submission');
    if (!PRODUCTION_STAGES.includes(s.stage)) throw new ConflictException(`The submission is ${s.stage}, not in production`);
    return s;
  }

  private role(auth: AuthContext) {
    return actingRole(auth, [...EDITORS, 'copyeditor', 'layout_editor', 'proofreader']);
  }

  private record(
    journalId: string,
    auth: AuthContext | null,
    submissionId: string,
    action: string,
    payload: Record<string, unknown>,
    q?: Queryable,
  ) {
    return this.audit.record(
      {
        journalId,
        actorId: auth?.user.id ?? null,
        actorRole: auth ? this.role(auth) : null,
        action,
        subjectType: 'submission',
        subjectId: submissionId,
        payload,
        meta: auth?.meta,
      },
      q,
    );
  }

  // --------------------------------------------------------- worklist

  async worklist(auth: AuthContext) {
    const journalWide = hasRole(auth, 'editor_in_chief', 'journal_manager', 'copyeditor', 'layout_editor', 'proofreader');
    const { rows } = await this.db.query(
      `SELECT s.id, s.reference, s.title, s.stage, s.accepted_at, sec.title AS section_title,
              a.id AS article_id, a.doi, a.galley_key IS NOT NULL AS has_galley, a.published_at,
              i.volume, i.number AS issue,
              (SELECT row_to_json(r) FROM (SELECT stage, version, author_response, editor_signed_off_at
                                             FROM production_rounds p WHERE p.submission_id = s.id AND p.journal_id = s.journal_id
                                            ORDER BY p.id DESC LIMIT 1) r) AS latest
         FROM submissions s
         JOIN sections sec ON sec.id = s.section_id
         LEFT JOIN articles a ON a.submission_id = s.id
         LEFT JOIN issues i ON i.id = a.issue_id
        WHERE s.journal_id = $6 AND s.stage IN ('accepted', 'copyediting', 'proofreading', 'scheduled')
          -- articles entered by hand have no production (admin portal)
          AND (a.id IS NULL OR NOT a.entered_manually)
          AND ($1 OR s.section_id = ANY($2::int[]) OR s.handling_editor_id = $3)
          AND s.submitter_id <> $3
          AND NOT EXISTS (SELECT 1 FROM contributors c WHERE c.submission_id = s.id
                           AND (c.user_id = $3 OR c.orcid = $4 OR c.email = $5))
        ORDER BY s.accepted_at`,
      [journalWide, editorSections(auth), auth.user.id, auth.user.orcid, auth.user.email, auth.journalId],
    );
    return rows;
  }

  async view(auth: AuthContext, id: string) {
    const s = await this.asProduction(auth, id, [...EDITORS, 'copyeditor', 'layout_editor', 'proofreader']);
    const article = await this.db.one<{ id: string; doi: string | null; slug: string; galley_key: string | null; published_at: Date | null; issue_id: number | null }>(
      'SELECT id, doi, slug, galley_key, published_at, issue_id FROM articles WHERE submission_id = $1 AND journal_id = $2',
      [s.id, auth.journalId],
    );
    const issue = article?.issue_id
      ? await this.db.one('SELECT public_id AS id, volume, number, year, status FROM issues WHERE id = $1 AND journal_id = $2', [
          article.issue_id,
          auth.journalId,
        ])
      : null;
    const rounds = await this.rounds(auth.journalId, s.id);
    const { rows: authors } = await this.db.query(
      `SELECT given_name, family_name, affiliation, orcid, is_corresponding FROM contributors
        WHERE submission_id = $1 AND journal_id = $2 ORDER BY sort_order`,
      [s.id, auth.journalId],
    );
    let publishable: { ok: boolean; failed: string[]; reasons: string[] } | null = null;
    if (article && !article.published_at) {
      try {
        await this.publication.assertPublishable(auth.journalId, article.id);
        publishable = { ok: true, failed: [], reasons: [] };
      } catch (error) {
        if (!(error instanceof GateError)) throw error;
        publishable = { ok: false, failed: (error as GateError & { failed?: string[] }).failed ?? [], reasons: error.reasons };
      }
    }
    return {
      id: s.id,
      reference: s.reference,
      title: s.title,
      stage: s.stage,
      article_type: s.article_type,
      authors,
      article: article
        ? { ...article, galley_url: article.galley_key ? this.publication.galleyUrl(article.galley_key) : null, issue }
        : null,
      rounds,
      publishable,
    };
  }

  async rounds(journalId: string, submissionId: string, q: Queryable = this.db) {
    const { rows } = await q.query<RoundRow & { file_public_id: string; file_name: string; uploader: string }>(
      `SELECT p.*, f.public_id AS file_public_id, f.original_name AS file_name,
              u.given_name || ' ' || u.family_name AS uploader
         FROM production_rounds p
         JOIN submission_files f ON f.id = p.file_id
         JOIN users u ON u.id = p.uploaded_by
        WHERE p.submission_id = $1 AND p.journal_id = $2 ORDER BY p.stage, p.version`,
      [submissionId, journalId],
    );
    return rows.map((r) => ({
      id: r.public_id,
      stage: r.stage,
      version: r.version,
      file: { id: r.file_public_id, name: r.file_name },
      uploaded_at: r.uploaded_at,
      uploader: r.uploader,
      note: r.note,
      author_response: r.author_response,
      author_comment: r.author_comment,
      author_responded_at: r.author_responded_at,
      editor_signed_off_at: r.editor_signed_off_at,
    }));
  }

  // Any production role may download the submission's files (title page,
  // manuscript, copyedits, proofs): production follows acceptance.
  async fileUrl(auth: AuthContext, id: string, fileId: string) {
    const s = await this.asProduction(auth, id, [...EDITORS, 'copyeditor', 'layout_editor', 'proofreader']);
    return this.files.signedUrl(await this.files.byPublicId(auth.journalId, s.id, fileId));
  }

  // ------------------------------------------------------------ stages

  // accepted → copyediting. The article row exists from here on.
  async start(auth: AuthContext, id: string) {
    await this.db.tx(async (q) => {
      const s = await this.asProduction(auth, id, EDITORS, q, true);
      this.access.assertWritable(s);
      if (s.stage !== 'accepted') throw new ConflictException(`Production starts from an accepted submission (this one is ${s.stage})`);
      const existing = await this.db.one('SELECT 1 FROM articles WHERE submission_id = $1 AND journal_id = $2', [s.id, auth.journalId], q);
      const articleId = randomUUID();
      if (!existing) {
        await q.query(`INSERT INTO articles (journal_id, id, submission_id, slug) VALUES ($4, $1, $2, $3)`, [
          articleId,
          s.id,
          `pending-${articleId}`,
          auth.journalId,
        ]);
      }
      await q.query(`UPDATE submissions SET stage = 'copyediting' WHERE id = $1 AND journal_id = $2`, [s.id, auth.journalId]);
      await this.record(auth.journalId, auth, s.id, 'production.started', { article_id: existing ? null : articleId }, q);
    });
  }

  // A new copyedit (copyeditor) or proof (layout editor) version.
  async upload(auth: AuthContext, id: string, stage: ProductionStage, file: UploadedFile | undefined, note?: string) {
    const roles: RoleName[] = stage === 'copyediting' ? [...EDITORS, 'copyeditor'] : [...EDITORS, 'layout_editor'];
    const { s, version } = await this.db.tx(async (q) => {
      const s = await this.asProduction(auth, id, roles, q, true);
      this.access.assertWritable(s);
      if (s.stage !== stage) throw new ConflictException(`The submission is in ${s.stage}, not ${stage}`);
      const latest = await this.latest(auth.journalId, s.id, stage, q);
      if (latest && latest.author_response === null) {
        throw new ConflictException('The author has not responded to the current version yet');
      }
      if (latest?.author_response === 'approved' && (stage === 'copyediting' || latest.editor_signed_off_at)) {
        throw new ConflictException('The current version is already approved');
      }
      const stored = await this.files.uploadProduction(auth, s, stage === 'copyediting' ? 'copyedited' : 'proof', file, q);
      const version = (latest?.version ?? 0) + 1;
      await q.query(
        `INSERT INTO production_rounds (journal_id, submission_id, stage, version, file_id, uploaded_by, note)
         VALUES ($7, $1, $2, $3, $4, $5, $6)`,
        [s.id, stage, version, stored.id, auth.user.id, note ?? null, auth.journalId],
      );
      await this.record(auth.journalId, auth, s.id, stage === 'copyediting' ? 'production.copyedit_uploaded' : 'production.proof_uploaded', {
        version,
        file_id: stored.public_id,
        sha256: stored.sha256,
      }, q);
      return { s, version };
    });
    const link = await this.notify.link(auth.journalId, `/submissions/${s.id}`);
    await this.notify.user(auth.journalId, s.submitter_id, 'production_notice', () => ({
      reference: s.reference ?? '',
      title: s.title,
      event: stage === 'copyediting' ? `Copyedited manuscript ready for your approval (version ${version})` : `Proof ready for your sign-off (version ${version})`,
      detail: note ?? 'Please download it, check it carefully, and approve it or say what must change.',
      link,
    }), { submissionId: s.id });
  }

  // The author approves the current version or asks for changes.
  async authorRespond(auth: AuthContext, id: string, roundId: string, body: z.output<typeof productionResponseSchema>) {
    const { s, round } = await this.db.tx(async (q) => {
      const s = await this.access.asSubmitter(auth, id, q, true);
      this.access.assertWritable(s);
      const round = await this.round(auth.journalId, s.id, roundId, q);
      const latest = await this.latest(auth.journalId, s.id, round.stage, q);
      if (latest?.id !== round.id || s.stage !== round.stage) throw new ConflictException('This is not the current version');
      if (round.author_response) throw new ConflictException('You have already responded to this version');
      await q.query(
        `UPDATE production_rounds SET author_response = $2, author_comment = $3, author_responded_at = now()
          WHERE id = $1 AND journal_id = $4`,
        [round.id, body.approve ? 'approved' : 'changes_requested', body.comment ?? null, auth.journalId],
      );
      await this.audit.record({
        journalId: auth.journalId,
        actorId: auth.user.id,
        actorRole: 'author',
        action: body.approve ? `production.${round.stage === 'copyediting' ? 'copyedit' : 'proof'}_approved` : `production.${round.stage === 'copyediting' ? 'copyedit' : 'proof'}_changes_requested`,
        subjectType: 'submission',
        subjectId: s.id,
        payload: { version: round.version },
        meta: auth.meta,
      }, q);
      return { s, round };
    });
    await this.notify.toEditors(
      auth.journalId,
      s.id,
      s.reference ?? '',
      `Author ${body.approve ? 'approved' : 'asked for changes to'} the ${round.stage === 'copyediting' ? 'copyedit' : 'proof'} (version ${round.version})`,
      body.comment,
    );
    const link = await this.notify.link(auth.journalId, `/production/${s.id}`);
    await this.notify.user(auth.journalId, round.uploaded_by, 'production_notice', () => ({
      reference: s.reference ?? '',
      title: s.title,
      event: `The author ${body.approve ? 'approved' : 'asked for changes to'} version ${round.version}`,
      detail: body.comment ?? '',
      link,
    }));
  }

  // An editor's (or proofreader's) sign-off on the current proof.
  async signOff(auth: AuthContext, id: string, roundId: string) {
    await this.db.tx(async (q) => {
      const s = await this.asProduction(auth, id, [...EDITORS, 'proofreader'], q, true);
      this.access.assertWritable(s);
      const round = await this.round(auth.journalId, s.id, roundId, q);
      if (round.stage !== 'proofreading') throw new ConflictException('Only proofs are signed off');
      const latest = await this.latest(auth.journalId, s.id, 'proofreading', q);
      if (latest?.id !== round.id) throw new ConflictException('This is not the current proof');
      if (round.editor_signed_off_at) throw new ConflictException('Already signed off');
      await q.query(
        'UPDATE production_rounds SET editor_signed_off_at = now(), editor_signed_off_by = $2 WHERE id = $1 AND journal_id = $3',
        [round.id, auth.user.id, auth.journalId],
      );
      await this.record(auth.journalId, auth, s.id, 'production.proof_signed_off', { version: round.version }, q);
    });
  }

  // copyediting → proofreading, once the author has approved the copyedit.
  async startProofreading(auth: AuthContext, id: string) {
    await this.db.tx(async (q) => {
      const s = await this.asProduction(auth, id, EDITORS, q, true);
      this.access.assertWritable(s);
      if (s.stage !== 'copyediting') throw new ConflictException(`The submission is ${s.stage}`);
      const latest = await this.latest(auth.journalId, s.id, 'copyediting', q);
      if (latest?.author_response !== 'approved') throw new ConflictException('The author has not approved the copyedited manuscript');
      await q.query(`UPDATE submissions SET stage = 'proofreading' WHERE id = $1 AND journal_id = $2`, [s.id, auth.journalId]);
      await this.record(auth.journalId, auth, s.id, 'production.proofreading_started', { copyedit_version: latest.version }, q);
    });
  }

  // The proof both the author and an editor signed off becomes the galley:
  // copied to the public bucket at journals/<journal id>/galleys/<article
  // id>.pdf, where readers and Google Scholar fetch it without signing in.
  async publishGalley(auth: AuthContext, id: string) {
    await this.db.tx(async (q) => {
      const s = await this.asProduction(auth, id, [...EDITORS, 'layout_editor'], q, true);
      this.access.assertWritable(s);
      if (s.stage !== 'proofreading') throw new ConflictException(`The submission is ${s.stage}`);
      const proof = await this.latest(auth.journalId, s.id, 'proofreading', q);
      if (!proof || proof.author_response !== 'approved' || !proof.editor_signed_off_at) {
        throw new ConflictException('The current proof needs the author’s approval and an editor’s sign-off');
      }
      const article = await this.db.one<{ id: string }>(
        'SELECT id FROM articles WHERE submission_id = $1 AND journal_id = $2 FOR UPDATE',
        [s.id, auth.journalId],
        q,
      );
      const key = journalKey(auth.journalId, `galleys/${article!.id}.pdf`);
      await this.files.publishCopy(await this.files.byId(auth.journalId, proof.file_id, q), key);
      await q.query('UPDATE articles SET galley_key = $2 WHERE id = $1 AND journal_id = $3', [article!.id, key, auth.journalId]);
      await q.query(`UPDATE submissions SET stage = 'scheduled' WHERE id = $1 AND journal_id = $2`, [s.id, auth.journalId]);
      await this.record(auth.journalId, auth, s.id, 'production.galley_published', { article_id: article!.id, galley_key: key, proof_version: proof.version }, q);
    });
  }

  // ---------------------------------------------------------------- DOI

  // 10.PREFIX/{journal}.v{volume}i{issue}.{n}, minted when the article is
  // placed in an issue, stored before any deposit, never changed after. The
  // issue's own DOI (10.PREFIX/{journal}.v{volume}i{issue}) is minted with
  // its first article. The prefix and the journal slug are the issue's
  // journal's (Phase 9).
  async mintDoi(articleId: string, issue: IssueRow, q: Queryable): Promise<Record<string, unknown>> {
    const journalId = issue.journal_id;
    const article = await this.publication.article(journalId, articleId, q, true);
    const prefix = await this.settings.doiPrefix(journalId, q);
    const slug = (await this.journals.byId(journalId, q)).slug;
    const minted: Record<string, unknown> = {};
    if (!issue.doi) {
      const issueDoi = formatIssueDoi(prefix, slug, issue.volume, issue.number);
      await q.query('UPDATE issues SET doi = $2 WHERE id = $1 AND journal_id = $3 AND doi IS NULL', [issue.id, issueDoi, journalId]);
      minted.issue_doi = issueDoi;
    }
    if (article.doi) return minted;
    const { rows } = await q.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM articles WHERE issue_id = $1 AND journal_id = $2 AND doi IS NOT NULL`,
      [issue.id, journalId],
    );
    let n = rows[0]!.n + 1;
    let doi = articleDoi(prefix, slug, issue.volume, issue.number, n);
    // A number freed by a removal is never reused: DOIs are permanent. DOIs
    // are unique across the platform, not only the journal.
    while (await this.db.one('SELECT 1 FROM articles WHERE doi = $1 AND journal_id IS NOT NULL', [doi], q)) {
      n++;
      doi = articleDoi(prefix, slug, issue.volume, issue.number, n);
    }
    await q.query('UPDATE articles SET doi = $2, slug = $3 WHERE id = $1 AND journal_id = $4', [articleId, doi, articleSlug(doi), journalId]);
    if (article.submission_id) await this.record(journalId, null, article.submission_id, 'production.doi_minted', { article_id: articleId, doi }, q);
    return { ...minted, doi };
  }

  // ------------------------------------------------------- online first

  // Publishes an article before its issue (DELIVERY_PLAN 3, online first). It
  // must already be placed in an issue — the DOI encodes it — and pass the
  // publish gate. It shows "online first" until the issue publishes, then
  // gains volume, issue and pages.
  async publishOnlineFirst(auth: AuthContext, articleId: string) {
    const { s, article } = await this.db.tx(async (q) => {
      const article = await this.publication.article(auth.journalId, articleId, q, true);
      if (article.kind !== 'article' || !article.submission_id) throw new NotFoundException('No such article');
      const s = await this.asProduction(auth, article.submission_id, EDITORS, q, true);
      this.access.assertWritable(s);
      if (article.published_at) throw new ConflictException('Already published');
      await this.publication.assertPublishable(auth.journalId, article.id, q);
      await this.publication.markPublished(auth.journalId, article.id, q);
      await this.record(auth.journalId, auth, s.id, 'production.published_online_first', { article_id: article.id, doi: article.doi }, q);
      return { s, article };
    });
    const link = await this.notify.link(auth.journalId, `/articles/${article.slug}`);
    await this.notify.user(auth.journalId, s.submitter_id, 'production_notice', () => ({
      reference: s.reference ?? '',
      title: s.title,
      event: 'Your article is published',
      detail: `DOI: ${article.doi}`,
      link,
    }));
  }

  // ---------------------------------------------------------- helpers

  private async latest(journalId: string, submissionId: string, stage: ProductionStage, q: Queryable): Promise<RoundRow | undefined> {
    return this.db.one<RoundRow>(
      'SELECT * FROM production_rounds WHERE submission_id = $1 AND journal_id = $3 AND stage = $2 ORDER BY version DESC LIMIT 1',
      [submissionId, stage, journalId],
      q,
    );
  }

  private async round(journalId: string, submissionId: string, publicId: string, q: Queryable): Promise<RoundRow> {
    const round = await this.db.one<RoundRow>(
      'SELECT * FROM production_rounds WHERE submission_id = $1 AND journal_id = $3 AND public_id = $2 FOR UPDATE',
      [submissionId, publicId, journalId],
      q,
    );
    if (!round) throw new NotFoundException('No such version');
    return round;
  }
}
