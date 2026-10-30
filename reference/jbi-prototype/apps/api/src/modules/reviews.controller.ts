import { BadRequestException, Body, Controller, Get, HttpCode, NotFoundException, Param, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { q, one } from '../db/db';
import { CurrentUser, Roles, SessionUser, Zod } from '../common/auth';
import { uploadOptions } from '../common/files';
import { sendMail } from '../common/mail';
import { config } from '../config';
import { filesOf, logEvent } from './workflow';

export const RECOMMENDATIONS = ['accept', 'minor_revision', 'major_revision', 'reject'];

async function mine(id: string, me: SessionUser) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException();
  const r = await one(`SELECT r.*, s.code, s.title, s.abstract, s.keywords, s.article_type, s.subject_area, s.status submission_status, s.handling_editor_id
    FROM reviews r JOIN submissions s ON s.id=r.submission_id WHERE r.id=$1 AND r.reviewer_id=$2`, [id, me.id]);
  if (!r) throw new NotFoundException('Review not found');
  return r;
}

@Roles('reviewer', 'editor', 'admin')
@Controller('reviews')
export class ReviewsController {
  @Get()
  list(@CurrentUser() me: SessionUser) {
    return q(`SELECT r.id, r.status, r.round, to_char(r.due_date,'YYYY-MM-DD') due_date, to_char(r.invited_at,'YYYY-MM-DD') invited_at,
      s.code, s.title, s.article_type, s.subject_area FROM reviews r JOIN submissions s ON s.id=r.submission_id
      WHERE r.reviewer_id=$1 AND r.status<>'cancelled' ORDER BY r.invited_at DESC`, [me.id]);
  }

  /** Single-anonymised: reviewers see the manuscript but not the author list. */
  @Get(':id')
  async get(@CurrentUser() me: SessionUser, @Param('id') id: string) {
    const r = await mine(id, me);
    const canSee = ['accepted', 'completed'].includes(r.status);
    const files = canSee ? (await filesOf(r.submission_id)).filter((f: any) => f.round <= r.round + 1) : [];
    return {
      id: r.id, status: r.status, round: r.round, due_date: r.due_date, recommendation: r.recommendation,
      comments_author: r.comments_author, comments_editor: r.comments_editor,
      submission: { code: r.code, title: r.title, abstract: r.abstract, keywords: r.keywords, article_type: r.article_type, subject_area: r.subject_area },
      files,
    };
  }

  @Post(':id/respond') @HttpCode(200)
  async respond(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ accept: z.boolean(), reason: z.string().max(1000).optional() }))) b: any) {
    const r = await mine(id, me);
    if (r.status !== 'invited') throw new BadRequestException('You have already responded to this invitation');
    await q(`UPDATE reviews SET status=$2, responded_at=now() WHERE id=$1`, [id, b.accept ? 'accepted' : 'declined']);
    await logEvent(r.submission_id, me.id, b.accept ? 'review_accepted' : 'review_declined', b.reason, true);
    if (r.submission_status === 'with_editor' && b.accept) await q(`UPDATE submissions SET status='under_review', updated_at=now() WHERE id=$1`, [r.submission_id]);
    if (r.handling_editor_id) {
      const e = await one('SELECT email FROM users WHERE id=$1', [r.handling_editor_id]);
      if (e) await sendMail(e.email, `Reviewer ${b.accept ? 'accepted' : 'declined'}: ${r.code}`, [`${me.first_name} ${me.last_name} has ${b.accept ? 'accepted' : 'declined'} the invitation to review "${r.title}".`, b.reason || '']);
    }
    return { ok: true };
  }

  @Post(':id/submit') @HttpCode(200)
  async submit(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({
    recommendation: z.enum(RECOMMENDATIONS as [string, ...string[]]),
    comments_author: z.string().trim().min(20, 'comments to the authors are required').max(30000),
    comments_editor: z.string().trim().max(10000).default(''),
  }))) b: any) {
    const r = await mine(id, me);
    if (r.status !== 'accepted') throw new BadRequestException('This review cannot be submitted');
    await q(`UPDATE reviews SET status='completed', recommendation=$2, comments_author=$3, comments_editor=$4, completed_at=now() WHERE id=$1`, [id, b.recommendation, b.comments_author, b.comments_editor]);
    await logEvent(r.submission_id, me.id, 'review_completed', `Recommendation: ${b.recommendation.replace('_', ' ')}`, true);
    if (r.handling_editor_id) {
      const e = await one('SELECT email FROM users WHERE id=$1', [r.handling_editor_id]);
      if (e) await sendMail(e.email, `Review completed: ${r.code}`, [`A review has been submitted for "${r.title}".`], { href: `${config.siteUrl}/editor/submissions/${r.submission_id}`, label: 'Read review' });
    }
    return { ok: true };
  }

  @Post(':id/files')
  @UseInterceptors(FilesInterceptor('files', 5, uploadOptions()))
  async attach(@CurrentUser() me: SessionUser, @Param('id') id: string, @UploadedFiles() files: Express.Multer.File[]) {
    const r = await mine(id, me);
    if (r.status !== 'accepted') throw new BadRequestException('Attachments can be added while the review is in progress');
    for (const f of files || []) {
      await q(`INSERT INTO files(submission_id,review_id,uploader_id,kind,original_name,stored_name,mime,size,round) VALUES ($1,$2,$3,'review_attachment',$4,$5,$6,$7,$8)`,
        [r.submission_id, id, me.id, f.originalname, f.filename, f.mimetype || 'application/octet-stream', f.size, r.round]);
    }
    return q(`SELECT id,original_name,size FROM files WHERE review_id=$1`, [id]);
  }
}
