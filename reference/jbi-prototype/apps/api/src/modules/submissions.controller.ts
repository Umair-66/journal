import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put,
  UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import * as fs from 'fs';
import { z } from 'zod';
import { q, one, tx } from '../db/db';
import { CurrentUser, SessionUser, Zod } from '../common/auth';
import { FILE_KINDS, filePath, uploadOptions } from '../common/files';
import { sendMail } from '../common/mail';
import { config } from '../config';
import { getSettings } from './public.controller';
import { ARTICLE_TYPES, CHECKLIST_KEYS, SUBJECT_AREAS, authorsOf, filesOf, loadSubmission, logEvent, nextCode } from './workflow';

const AuthorDto = z.object({
  name: z.string().trim().max(200).default(''),
  email: z.string().trim().max(200).default(''),
  affiliation: z.string().trim().max(400).default(''),
  orcid: z.string().trim().max(40).default(''),
  is_corresponding: z.boolean().default(false),
});
const DraftDto = z.object({
  article_type: z.enum(ARTICLE_TYPES as [string, ...string[]]),
  subject_area: z.enum(SUBJECT_AREAS as [string, ...string[]]),
  title: z.string().trim().max(500).default(''),
  abstract: z.string().trim().max(6000).default(''),
  keywords: z.string().trim().max(600).default(''),
  cover_letter: z.string().trim().max(10000).default(''),
  declarations: z.object({
    ethics: z.string().max(3000).default(''), funding: z.string().max(3000).default(''), competing_interests: z.string().max(3000).default(''),
    data_availability: z.string().max(3000).default(''), contributions: z.string().max(3000).default(''), ai_use: z.string().max(3000).default(''),
    trial_registration: z.string().max(500).default(''),
  }).partial().default({}),
  checklist: z.record(z.boolean()).default({}),
  authors: z.array(AuthorDto).max(60).default([]),
});

const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', submitted: 'Submitted', with_editor: 'With editor', under_review: 'Under review', revision_requested: 'Revision requested',
  revised: 'Revision submitted', accepted: 'Accepted', rejected: 'Rejected', withdrawn: 'Withdrawn', published: 'Published',
};

async function own(id: string, me: SessionUser) {
  const s = await loadSubmission(id);
  if (s.submitter_id !== me.id) throw new NotFoundException('Submission not found');
  return s;
}

@Controller('submissions')
export class SubmissionsController {
  @Get('meta')
  meta() { return { article_types: ARTICLE_TYPES, subject_areas: SUBJECT_AREAS, checklist: CHECKLIST_KEYS, file_kinds: FILE_KINDS, status_labels: STATUS_LABEL }; }

  @Get()
  mine(@CurrentUser() me: SessionUser) {
    return q(`SELECT id,code,title,article_type,subject_area,status,round,to_char(created_at,'YYYY-MM-DD') created_at,
      to_char(submitted_at,'YYYY-MM-DD') submitted_at,to_char(updated_at,'YYYY-MM-DD') updated_at
      FROM submissions WHERE submitter_id=$1 ORDER BY updated_at DESC`, [me.id]);
  }

  @Post()
  async create(@CurrentUser() me: SessionUser, @Body(new Zod(DraftDto)) b: z.infer<typeof DraftDto>) {
    const st = await getSettings();
    if (!st.submissions_open) throw new ForbiddenException('Online submission is currently closed.');
    if (config.requireVerification && !me.email_verified) throw new ForbiddenException('Confirm your email address before submitting.');
    const s = await tx(async (c) => {
      const r = await c.query(`INSERT INTO submissions(submitter_id,article_type,subject_area,title,abstract,keywords,cover_letter,declarations,checklist)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [me.id, b.article_type, b.subject_area, b.title, b.abstract, b.keywords, b.cover_letter, b.declarations, b.checklist]);
      const id = r.rows[0].id;
      let i = 0;
      for (const a of b.authors) await c.query('INSERT INTO submission_authors(submission_id,ord,name,email,affiliation,orcid,is_corresponding) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, i++, a.name, a.email, a.affiliation, a.orcid, a.is_corresponding]);
      return id;
    });
    await logEvent(s, me.id, 'draft_created');
    return { id: s };
  }

  @Get(':id')
  async get(@CurrentUser() me: SessionUser, @Param('id') id: string) {
    const s = await own(id, me);
    const decisions = await q(`SELECT round,decision,letter,to_char(created_at,'YYYY-MM-DD') created_at FROM decisions WHERE submission_id=$1 ORDER BY created_at`, [id]);
    // reviewer comments to authors are released once a decision for that round exists
    const reviews = await q(`SELECT r.round, r.recommendation, r.comments_author FROM reviews r
      WHERE r.submission_id=$1 AND r.status='completed' AND EXISTS (SELECT 1 FROM decisions d WHERE d.submission_id=r.submission_id AND d.round=r.round)
      ORDER BY r.round, r.completed_at`, [id]);
    const events = await q(`SELECT kind,note,to_char(created_at,'YYYY-MM-DD HH24:MI') created_at FROM events WHERE submission_id=$1 AND NOT internal ORDER BY created_at`, [id]);
    const article = await one('SELECT slug FROM articles WHERE submission_id=$1', [id]);
    return {
      ...pick(s), authors: await authorsOf(id), files: await filesOf(id), decisions,
      reviews: reviews.map((r: any, i: number) => ({ ...r, reviewer: `Reviewer ${i + 1}` })), events, article_slug: article?.slug || null,
    };
  }

  @Put(':id')
  async update(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(DraftDto)) b: z.infer<typeof DraftDto>) {
    const s = await own(id, me);
    if (s.status !== 'draft') throw new BadRequestException('Only drafts can be edited. Use the revision upload for changes after submission.');
    await tx(async (c) => {
      await c.query(`UPDATE submissions SET article_type=$2,subject_area=$3,title=$4,abstract=$5,keywords=$6,cover_letter=$7,declarations=$8,checklist=$9,updated_at=now() WHERE id=$1`,
        [id, b.article_type, b.subject_area, b.title, b.abstract, b.keywords, b.cover_letter, b.declarations, b.checklist]);
      await c.query('DELETE FROM submission_authors WHERE submission_id=$1', [id]);
      let i = 0;
      for (const a of b.authors) await c.query('INSERT INTO submission_authors(submission_id,ord,name,email,affiliation,orcid,is_corresponding) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, i++, a.name, a.email, a.affiliation, a.orcid, a.is_corresponding]);
    });
    return { ok: true };
  }

  @Delete(':id')
  async deleteDraft(@CurrentUser() me: SessionUser, @Param('id') id: string) {
    const s = await own(id, me);
    if (s.status !== 'draft') throw new BadRequestException('Only drafts can be deleted. Submitted manuscripts can be withdrawn.');
    const files = await q('SELECT stored_name FROM files WHERE submission_id=$1', [id]);
    await q('DELETE FROM submissions WHERE id=$1', [id]);
    files.forEach((f: any) => fs.rm(filePath(f.stored_name), { force: true }, () => {}));
    return { ok: true };
  }

  @Post(':id/files')
  @UseInterceptors(FilesInterceptor('files', 20, uploadOptions()))
  async upload(@CurrentUser() me: SessionUser, @Param('id') id: string, @UploadedFiles() files: Express.Multer.File[], @Body('kind') kind: string) {
    const s = await own(id, me);
    const allowed = s.status === 'draft' ? ['manuscript', 'figure', 'table', 'supplementary', 'cover_letter', 'other']
      : s.status === 'revision_requested' ? ['response_to_reviewers', 'revised_tracked', 'revised_clean', 'figure', 'table', 'supplementary', 'other'] : [];
    if (!allowed.includes(kind)) { files?.forEach((f) => fs.rm(f.path, { force: true }, () => {})); throw new BadRequestException('Files cannot be added at this stage'); }
    if (!files?.length) throw new BadRequestException('Choose at least one file');
    const round = s.status === 'revision_requested' ? s.round + 1 : s.round;
    for (const f of files) {
      await q('INSERT INTO files(submission_id,uploader_id,kind,original_name,stored_name,mime,size,round) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [id, me.id, kind, f.originalname, f.filename, f.mimetype || 'application/octet-stream', f.size, round]);
    }
    return { files: await filesOf(id) };
  }

  @Delete(':id/files/:fileId')
  async removeFile(@CurrentUser() me: SessionUser, @Param('id') id: string, @Param('fileId') fileId: string) {
    const s = await own(id, me);
    const f = await one('SELECT * FROM files WHERE id=$1 AND submission_id=$2 AND uploader_id=$3', [fileId, id, me.id]);
    if (!f) throw new NotFoundException('File not found');
    const editableRound = s.status === 'draft' ? f.round === s.round : s.status === 'revision_requested' ? f.round === s.round + 1 : false;
    if (!editableRound) throw new BadRequestException('This file can no longer be removed');
    await q('DELETE FROM files WHERE id=$1', [fileId]);
    fs.rm(filePath(f.stored_name), { force: true }, () => {});
    return { files: await filesOf(id) };
  }

  @Post(':id/submit') @HttpCode(200)
  async submit(@CurrentUser() me: SessionUser, @Param('id') id: string) {
    const s = await own(id, me);
    if (s.status !== 'draft') throw new BadRequestException('This manuscript has already been submitted');
    const st = await getSettings();
    if (!st.submissions_open) throw new ForbiddenException('Online submission is currently closed.');
    const problems: string[] = [];
    if (s.title.length < 10) problems.push('a full title');
    if (s.abstract.length < 100) problems.push('an abstract (at least 100 characters)');
    if (!s.keywords) problems.push('keywords');
    const authors = await authorsOf(id);
    if (!authors.length || authors.some((a: any) => !a.name)) problems.push('names for every author');
    if (!authors.some((a: any) => a.is_corresponding && a.email)) problems.push('a corresponding author with an email address');
    const files = await filesOf(id);
    if (!files.some((f: any) => f.kind === 'manuscript')) problems.push('the manuscript file');
    const d = s.declarations || {};
    if (!d.competing_interests) problems.push('a competing-interests statement');
    if (!d.data_availability) problems.push('a data availability statement');
    if (CHECKLIST_KEYS.some((k) => !s.checklist?.[k])) problems.push('every item in the submission checklist');
    if (problems.length) throw new BadRequestException('Before submitting, please provide ' + problems.join(', ') + '.');
    const code = s.code || (await nextCode());
    await q(`UPDATE submissions SET status='submitted', code=$2, submitted_at=now(), updated_at=now() WHERE id=$1`, [id, code]);
    await logEvent(id, me.id, 'submitted', `Manuscript ${code} submitted`);
    await sendMail(me.email, `Submission received: ${code}`, [`Dear ${me.first_name},`, `Thank you for submitting "${s.title}" to the ${config.journalName}. Your manuscript ID is ${code}.`, 'You can follow its progress in your dashboard. Submission does not guarantee external review, acceptance, or publication.'], { href: `${config.siteUrl}/dashboard/submissions/${id}`, label: 'View submission' });
    const editors = await q(`SELECT email FROM users WHERE 'editor' = ANY(roles) AND status='active'`);
    if (editors.length) await sendMail(editors.map((e: any) => e.email), `New submission ${code}`, [`A new manuscript has been submitted: "${s.title}" (${s.article_type}, ${s.subject_area}).`], { href: `${config.siteUrl}/editor/submissions/${id}`, label: 'Open in editorial workspace' });
    return { ok: true, code };
  }

  @Post(':id/revision') @HttpCode(200)
  async submitRevision(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ note: z.string().max(5000).default('') }))) b: any) {
    const s = await own(id, me);
    if (s.status !== 'revision_requested') throw new BadRequestException('No revision has been requested');
    const files = await q('SELECT kind FROM files WHERE submission_id=$1 AND round=$2', [id, s.round + 1]);
    const kinds = new Set(files.map((f: any) => f.kind));
    if (!kinds.has('response_to_reviewers') || !kinds.has('revised_clean')) throw new BadRequestException('Upload a point-by-point response and a clean revised manuscript before submitting the revision.');
    await q(`UPDATE submissions SET status='revised', round=round+1, updated_at=now() WHERE id=$1`, [id]);
    await logEvent(id, me.id, 'revision_submitted', b.note || `Revision ${s.round + 1} submitted`);
    if (s.handling_editor_id) {
      const e = await one('SELECT email FROM users WHERE id=$1', [s.handling_editor_id]);
      if (e) await sendMail(e.email, `Revision received: ${s.code}`, [`The authors have submitted a revised version of "${s.title}".`], { href: `${config.siteUrl}/editor/submissions/${id}`, label: 'Open submission' });
    }
    return { ok: true };
  }

  @Post(':id/withdraw') @HttpCode(200)
  async withdraw(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ reason: z.string().trim().min(3).max(2000) }))) b: any) {
    const s = await own(id, me);
    if (['draft', 'accepted', 'rejected', 'withdrawn', 'published'].includes(s.status)) throw new BadRequestException('This manuscript cannot be withdrawn at its current stage');
    await q(`UPDATE submissions SET status='withdrawn', updated_at=now() WHERE id=$1`, [id]);
    await q(`UPDATE reviews SET status='cancelled' WHERE submission_id=$1 AND status IN ('invited','accepted')`, [id]);
    await logEvent(id, me.id, 'withdrawn', b.reason);
    return { ok: true };
  }
}

function pick(s: any) {
  const { submitter_id, handling_editor_id, editor_first, editor_last, ...rest } = s;
  return rest;
}
