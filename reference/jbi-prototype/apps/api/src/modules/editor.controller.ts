import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { z } from 'zod';
import { q, one } from '../db/db';
import { CurrentUser, Roles, SessionUser, Zod } from '../common/auth';
import { uploadOptions } from '../common/files';
import { sendMail } from '../common/mail';
import { config } from '../config';
import { DECISIONS, authorsOf, filesOf, loadSubmission, logEvent, slugify, audit } from './workflow';

export const ArticleDto = z.object({
  title: z.string().trim().min(5).max(500),
  abstract: z.string().trim().min(20).max(8000),
  keywords: z.string().trim().max(600).default(''),
  article_type: z.string().trim().min(2).max(120),
  subject_area: z.string().trim().min(2).max(200),
  authors: z.array(z.object({ name: z.string().trim().min(1), affiliation: z.string().trim().default(''), orcid: z.string().trim().default(''), corresponding: z.boolean().default(false) })).min(1),
  volume: z.coerce.number().int().positive().nullable().optional(),
  issue: z.coerce.number().int().positive().nullable().optional(),
  pages: z.string().trim().max(40).default(''),
  doi: z.string().trim().max(200).default(''),
  license: z.string().trim().max(200).default(''),
  access_status: z.string().trim().max(120).default(''),
  received_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal('')),
  accepted_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().or(z.literal('')),
  published_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  body: z.string().max(400000).default(''),
  references_text: z.string().max(200000).default(''),
  declarations: z.string().max(20000).default(''),
});

export async function uniqueSlug(title: string, exceptId?: string) {
  const base = slugify(title) || 'article';
  let slug = base, i = 2;
  while (await one('SELECT 1 FROM articles WHERE slug=$1 AND ($2::uuid IS NULL OR id<>$2)', [slug, exceptId || null])) slug = `${base}-${i++}`;
  return slug;
}

const nul = (v: any) => (v === '' || v === undefined ? null : v);

@Roles('editor', 'admin')
@Controller('editor')
export class EditorController {
  @Get('submissions')
  list(@Query('status') status?: string, @Query('q') search?: string) {
    const p: any[] = [];
    const w = [`s.status<>'draft'`];
    if (status && status !== 'all') { p.push(status); w.push(`s.status=$${p.length}`); }
    if (search) { p.push(`%${search}%`); w.push(`(s.title ILIKE $${p.length} OR s.code ILIKE $${p.length})`); }
    return q(`SELECT s.id,s.code,s.title,s.article_type,s.subject_area,s.status,s.round,to_char(s.submitted_at,'YYYY-MM-DD') submitted_at,
        to_char(s.updated_at,'YYYY-MM-DD') updated_at, u.first_name||' '||u.last_name submitter, e.first_name||' '||e.last_name editor,
        (SELECT count(*) FROM reviews r WHERE r.submission_id=s.id AND r.round=s.round AND r.status='completed')::int reviews_done,
        (SELECT count(*) FROM reviews r WHERE r.submission_id=s.id AND r.round=s.round AND r.status IN ('invited','accepted','completed'))::int reviews_total
      FROM submissions s JOIN users u ON u.id=s.submitter_id LEFT JOIN users e ON e.id=s.handling_editor_id
      WHERE ${w.join(' AND ')} ORDER BY s.updated_at DESC LIMIT 500`, p);
  }

  @Get('stats')
  async stats() {
    const rows = await q(`SELECT status, count(*)::int n FROM submissions WHERE status<>'draft' GROUP BY status`);
    const m = await one(`SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM d.created_at - s.submitted_at)/86400)::numeric(10,1) median_days
      FROM decisions d JOIN submissions s ON s.id=d.submission_id WHERE d.round=1`);
    return { by_status: Object.fromEntries(rows.map((r: any) => [r.status, r.n])), median_days_first_decision: m?.median_days ?? null };
  }

  @Get('submissions/:id')
  async get(@Param('id') id: string) {
    const s = await loadSubmission(id);
    const reviews = await q(`SELECT r.id,r.round,r.status,to_char(r.due_date,'YYYY-MM-DD') due_date,r.recommendation,r.comments_author,r.comments_editor,
        to_char(r.invited_at,'YYYY-MM-DD') invited_at,to_char(r.completed_at,'YYYY-MM-DD') completed_at,
        u.id reviewer_id,u.first_name||' '||u.last_name reviewer_name,u.email reviewer_email,
        (SELECT json_agg(json_build_object('id',f.id,'name',f.original_name)) FROM files f WHERE f.review_id=r.id) attachments
      FROM reviews r JOIN users u ON u.id=r.reviewer_id WHERE r.submission_id=$1 ORDER BY r.round, r.invited_at`, [id]);
    const decisions = await q(`SELECT d.round,d.decision,d.letter,to_char(d.created_at,'YYYY-MM-DD') created_at,u.first_name||' '||u.last_name editor
      FROM decisions d JOIN users u ON u.id=d.editor_id WHERE d.submission_id=$1 ORDER BY d.created_at`, [id]);
    const events = await q(`SELECT e.kind,e.note,e.internal,to_char(e.created_at,'YYYY-MM-DD HH24:MI') created_at,u.first_name||' '||u.last_name actor
      FROM events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.submission_id=$1 ORDER BY e.created_at`, [id]);
    const article = await one('SELECT id,slug FROM articles WHERE submission_id=$1', [id]);
    return { ...s, authors: await authorsOf(id), files: await filesOf(id), reviews, decisions, events, article };
  }

  @Get('people')
  people(@Query('role') role = 'reviewer', @Query('q') search = '') {
    return q(`SELECT id, first_name||' '||last_name AS name, email, affiliation, expertise,
        (SELECT count(*) FROM reviews r WHERE r.reviewer_id=u.id AND r.status IN ('invited','accepted'))::int active_reviews
      FROM users u WHERE $1 = ANY(roles) AND status='active' AND ($2='' OR first_name||' '||last_name||' '||email||' '||coalesce(expertise,'') ILIKE '%'||$2||'%')
      ORDER BY last_name LIMIT 100`, [role, search]);
  }

  @Post('submissions/:id/assign-editor') @HttpCode(200)
  async assignEditor(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ editor_id: z.string().uuid() }))) b: any) {
    const s = await loadSubmission(id);
    const e = await one(`SELECT id,email,first_name,last_name FROM users WHERE id=$1 AND 'editor'=ANY(roles)`, [b.editor_id]);
    if (!e) throw new BadRequestException('Choose a user with the editor role');
    await q(`UPDATE submissions SET handling_editor_id=$2, status=CASE WHEN status='submitted' THEN 'with_editor' ELSE status END, updated_at=now() WHERE id=$1`, [id, e.id]);
    await logEvent(id, me.id, 'editor_assigned', `Handling editor: ${e.first_name} ${e.last_name}`, true);
    if (s.status === 'submitted') await logEvent(id, me.id, 'status', 'Passed initial screening; with editor');
    if (e.id !== me.id) await sendMail(e.email, `Assigned as handling editor: ${s.code}`, [`You have been assigned "${s.title}".`], { href: `${config.siteUrl}/editor/submissions/${id}`, label: 'Open submission' });
    return { ok: true };
  }

  @Post('submissions/:id/invite') @HttpCode(200)
  async invite(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({
    reviewer_id: z.string().uuid().optional(),
    new_reviewer: z.object({ first_name: z.string().trim().min(1), last_name: z.string().trim().min(1), email: z.string().trim().toLowerCase().email(), affiliation: z.string().trim().default('') }).optional(),
    due_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    message: z.string().max(5000).default(''),
  }))) b: any) {
    const s = await loadSubmission(id);
    if (!['submitted', 'with_editor', 'under_review', 'revised'].includes(s.status)) throw new BadRequestException('Reviewers can only be invited while the manuscript is with the editor or under review');
    let reviewer: any;
    let setupLink: string | null = null;
    if (b.reviewer_id) reviewer = await one(`SELECT id,email,first_name FROM users WHERE id=$1 AND status='active'`, [b.reviewer_id]);
    else if (b.new_reviewer) {
      reviewer = await one('SELECT id,email,first_name,roles FROM users WHERE email=$1', [b.new_reviewer.email]);
      if (reviewer) {
        if (!reviewer.roles.includes('reviewer')) await q(`UPDATE users SET roles=array_append(roles,'reviewer') WHERE id=$1`, [reviewer.id]);
      } else {
        const pw = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
        reviewer = await one(`INSERT INTO users(email,password_hash,first_name,last_name,affiliation,roles,email_verified) VALUES ($1,$2,$3,$4,$5,ARRAY['reviewer','author'],true) RETURNING id,email,first_name`,
          [b.new_reviewer.email, pw, b.new_reviewer.first_name, b.new_reviewer.last_name, b.new_reviewer.affiliation || null]);
        const raw = crypto.randomBytes(32).toString('base64url');
        await q(`INSERT INTO tokens(user_id,kind,token_hash,expires_at) VALUES ($1,'reset',$2, now() + interval '14 days')`, [reviewer.id, crypto.createHash('sha256').update(raw).digest('hex')]);
        setupLink = `${config.siteUrl}/reset-password?token=${raw}`;
      }
    }
    if (!reviewer) throw new BadRequestException('Choose a reviewer or enter a new reviewer’s details');
    if (reviewer.id === s.submitter_id) throw new BadRequestException('The submitting author cannot review their own manuscript');
    if (await one(`SELECT 1 FROM reviews WHERE submission_id=$1 AND reviewer_id=$2 AND round=$3 AND status IN ('invited','accepted','completed')`, [id, reviewer.id, s.round]))
      throw new BadRequestException('This reviewer is already assigned for this round');
    const r = await one(`INSERT INTO reviews(submission_id,reviewer_id,invited_by,round,due_date) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [id, reviewer.id, me.id, s.round, b.due_date]);
    if (['submitted', 'revised'].includes(s.status) || s.status === 'with_editor') await q(`UPDATE submissions SET status='under_review', updated_at=now(), handling_editor_id=coalesce(handling_editor_id,$2) WHERE id=$1`, [id, me.id]);
    await logEvent(id, me.id, 'reviewer_invited', `Reviewer invited (round ${s.round})`, true);
    if (s.status !== 'under_review') await logEvent(id, me.id, 'status', 'Under peer review');
    await sendMail(reviewer.email, `Invitation to review: ${s.code}`, [
      `Dear ${reviewer.first_name},`,
      `You are invited to review the manuscript "${s.title}" (${s.article_type}) for the ${config.journalName}. The review is requested by ${b.due_date}.`,
      `Abstract:\n${s.abstract.slice(0, 1500)}`, b.message,
      setupLink ? `An account has been created for you. Use the button below to set your password, then open your review invitations. This link is valid for 14 days.` : 'Please accept or decline from your reviewer dashboard.',
    ], setupLink ? { href: setupLink, label: 'Set password and respond' } : { href: `${config.siteUrl}/reviewer/${r.id}`, label: 'Respond to invitation' });
    return { ok: true };
  }

  @Post('reviews/:reviewId/cancel') @HttpCode(200)
  async cancelReview(@CurrentUser() me: SessionUser, @Param('reviewId') rid: string) {
    const r = await one(`UPDATE reviews SET status='cancelled' WHERE id=$1 AND status IN ('invited','accepted') RETURNING submission_id`, [rid]);
    if (!r) throw new NotFoundException('Review not found or already finished');
    await logEvent(r.submission_id, me.id, 'review_cancelled', undefined, true);
    return { ok: true };
  }

  @Post('submissions/:id/note') @HttpCode(200)
  async note(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ note: z.string().trim().min(1).max(5000) }))) b: any) {
    await loadSubmission(id);
    await logEvent(id, me.id, 'note', b.note, true);
    return { ok: true };
  }

  @Post('submissions/:id/decision') @HttpCode(200)
  async decide(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({
    decision: z.enum(Object.keys(DECISIONS) as [string, ...string[]]), letter: z.string().trim().min(10).max(30000),
  }))) b: any) {
    const s = await loadSubmission(id);
    if (!['submitted', 'with_editor', 'under_review', 'revised'].includes(s.status)) throw new BadRequestException('A decision cannot be recorded at this stage');
    const d = DECISIONS[b.decision];
    await q('INSERT INTO decisions(submission_id,editor_id,round,decision,letter) VALUES ($1,$2,$3,$4,$5)', [id, me.id, s.round, b.decision, b.letter]);
    await q(`UPDATE submissions SET status=$2, updated_at=now(), handling_editor_id=coalesce(handling_editor_id,$3) WHERE id=$1`, [id, d.status, me.id]);
    await q(`UPDATE reviews SET status='cancelled' WHERE submission_id=$1 AND round=$2 AND status IN ('invited','accepted')`, [id, s.round]);
    await logEvent(id, me.id, 'decision', `Decision: ${d.label}`);
    await sendMail(s.submitter_email, `Decision on ${s.code}: ${d.label}`, [`Dear ${s.submitter_first},`, b.letter], { href: `${config.siteUrl}/dashboard/submissions/${id}`, label: 'View decision and reviewer comments' });
    return { ok: true };
  }

  /** Publish an accepted submission as a public article. */
  @Post('submissions/:id/publish') @HttpCode(200)
  async publish(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(ArticleDto)) b: z.infer<typeof ArticleDto>) {
    const s = await loadSubmission(id);
    if (s.status !== 'accepted') throw new BadRequestException('Only accepted manuscripts can be published');
    if (await one('SELECT 1 FROM articles WHERE submission_id=$1', [id])) throw new BadRequestException('This manuscript is already published');
    const slug = await uniqueSlug(b.title);
    const a = await one(`INSERT INTO articles(submission_id,slug,title,abstract,keywords,article_type,subject_area,authors,volume,issue,pages,doi,license,access_status,received_at,accepted_at,published_at,body,references_text,declarations)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,coalesce($17::date,current_date),$18,$19,$20) RETURNING id,slug`,
      [id, slug, b.title, b.abstract, b.keywords, b.article_type, b.subject_area, JSON.stringify(b.authors), b.volume ?? null, b.issue ?? null, b.pages, b.doi, b.license, b.access_status,
        nul(b.received_at) ?? s.submitted_at, nul(b.accepted_at), nul(b.published_at), b.body, b.references_text, b.declarations]);
    await q(`UPDATE submissions SET status='published', updated_at=now() WHERE id=$1`, [id]);
    await logEvent(id, me.id, 'published', `Published online as /articles/${slug}`);
    await audit(me.id, 'article.publish', a.id);
    await sendMail(s.submitter_email, `Published: ${b.title}`, [`Dear ${s.submitter_first},`, 'Your article is now published online.'], { href: `${config.siteUrl}/articles/${slug}`, label: 'View article' });
    return a;
  }

  @Post('articles/:articleId/pdf')
  @UseInterceptors(FileInterceptor('file', uploadOptions()))
  async articlePdf(@CurrentUser() me: SessionUser, @Param('articleId') aid: string, @UploadedFile() f: Express.Multer.File) {
    if (!f) throw new BadRequestException('Choose a PDF file');
    if (!f.originalname.toLowerCase().endsWith('.pdf')) throw new BadRequestException('The article file must be a PDF');
    const a = await one('SELECT id,submission_id FROM articles WHERE id=$1', [aid]);
    if (!a) throw new NotFoundException('Article not found');
    const file = await one(`INSERT INTO files(submission_id,uploader_id,kind,original_name,stored_name,mime,size,is_public) VALUES ($1,$2,'article_pdf',$3,$4,'application/pdf',$5,true) RETURNING id`,
      [a.submission_id, me.id, f.originalname, f.filename, f.size]);
    await q('UPDATE articles SET pdf_file_id=$2 WHERE id=$1', [aid, file.id]);
    return { pdf_file_id: file.id };
  }
}
