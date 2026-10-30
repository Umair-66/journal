import { Body, Controller, Get, NotFoundException, Param, Post, Query, Req, Res, ForbiddenException } from '@nestjs/common';
import { Request, Response } from 'express';
import * as fs from 'fs';
import { z } from 'zod';
import { q, one } from '../db/db';
import { Public, Zod, hasRole, userFromRequest } from '../common/auth';
import { filePath } from '../common/files';
import { sendMail } from '../common/mail';
import { config } from '../config';

export async function getSettings(): Promise<Record<string, any>> {
  const rows = await q<{ key: string; value: any }>('SELECT key,value FROM settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

const ARTICLE_COLS = `a.id,a.slug,a.title,a.abstract,a.keywords,a.article_type,a.subject_area,a.authors,a.volume,a.issue,a.pages,a.doi,a.license,a.access_status,
 to_char(a.received_at,'YYYY-MM-DD') received_at,to_char(a.accepted_at,'YYYY-MM-DD') accepted_at,to_char(a.published_at,'YYYY-MM-DD') published_at,a.pdf_file_id,a.status`;

const contactAttempts = new Map<string, number[]>();

@Public()
@Controller('public')
export class PublicController {
  @Get('settings')
  async settings() {
    const s = await getSettings();
    return { submissions_open: s.submissions_open, show_fees_page: s.show_fees_page, maintenance_notice: s.maintenance_notice, journal: s.journal };
  }

  @Get('articles')
  async articles(@Query() qs: any) {
    const where = [`a.status='published'`];
    const p: any[] = [];
    if (qs.q) { p.push(`%${String(qs.q).slice(0, 100)}%`); where.push(`(a.title ILIKE $${p.length} OR a.abstract ILIKE $${p.length} OR a.keywords ILIKE $${p.length} OR a.authors::text ILIKE $${p.length})`); }
    if (qs.type) { p.push(String(qs.type)); where.push(`a.article_type=$${p.length}`); }
    if (qs.area) { p.push(String(qs.area)); where.push(`a.subject_area=$${p.length}`); }
    if (qs.volume) { p.push(Number(qs.volume)); where.push(`a.volume=$${p.length}`); }
    if (qs.issue) { p.push(Number(qs.issue)); where.push(`a.issue=$${p.length}`); }
    const limit = Math.min(Number(qs.limit) || 20, 100);
    const page = Math.max(Number(qs.page) || 1, 1);
    const total = await one<{ n: string }>(`SELECT count(*) n FROM articles a WHERE ${where.join(' AND ')}`, p);
    const items = await q(`SELECT ${ARTICLE_COLS} FROM articles a WHERE ${where.join(' AND ')} ORDER BY a.published_at DESC, a.created_at DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}`, p);
    return { total: Number(total?.n || 0), page, limit, items };
  }

  @Get('issues')
  async issues() {
    return q(`SELECT volume, issue, count(*)::int n, to_char(max(published_at),'YYYY-MM-DD') last_published, extract(year from max(published_at))::int AS year
      FROM articles WHERE status='published' AND volume IS NOT NULL GROUP BY volume, issue ORDER BY volume DESC, issue DESC`);
  }

  @Get('articles/:slug')
  async article(@Param('slug') slug: string) {
    const a = await one(`SELECT ${ARTICLE_COLS},a.body,a.references_text,a.declarations FROM articles a WHERE a.slug=$1 AND a.status='published'`, [slug]);
    if (!a) throw new NotFoundException('Article not found');
    return a;
  }

  @Get('board')
  board() {
    return q(`SELECT id,role_group,name,affiliation,country,expertise,bio,profile_url,photo_file_id,ord FROM board_members WHERE visible ORDER BY ord, name`);
  }

  @Get('announcements')
  announcements(@Query('limit') limit?: string) {
    return q(`SELECT id,title,body,to_char(published_at,'YYYY-MM-DD') published_at FROM announcements WHERE visible ORDER BY published_at DESC LIMIT $1`, [Math.min(Number(limit) || 50, 100)]);
  }

  @Post('contact')
  async contact(@Req() req: Request, @Body(new Zod(z.object({
    name: z.string().trim().min(1).max(120), email: z.string().trim().email().max(200),
    topic: z.string().trim().min(1).max(100), message: z.string().trim().min(5).max(5000),
    website: z.string().max(0).optional(), // honeypot
  }))) b: any) {
    const now = Date.now();
    const list = (contactAttempts.get(req.ip || '') || []).filter((t) => now - t < 3600_000);
    if (list.length >= 5) throw new ForbiddenException('Too many messages. Please try again later.');
    list.push(now); contactAttempts.set(req.ip || '', list);
    await q('INSERT INTO contact_messages(name,email,topic,message) VALUES ($1,$2,$3,$4)', [b.name, b.email, b.topic, b.message]);
    if (config.smtp.editorialInbox) await sendMail(config.smtp.editorialInbox, `Website message: ${b.topic}`, [`From: ${b.name} <${b.email}>`, b.message]);
    return { ok: true };
  }
}

/** File download with permission checks. */
@Controller('files')
export class FilesController {
  @Public() @Get(':id')
  async download(@Param('id') id: string, @Req() req: Request, @Res() res: Response) {
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException();
    const f = await one(`SELECT f.*, s.submitter_id FROM files f LEFT JOIN submissions s ON s.id=f.submission_id WHERE f.id=$1`, [id]);
    if (!f) throw new NotFoundException('File not found');
    let ok = f.is_public;
    if (!ok) {
      const u = await userFromRequest(req);
      if (u) {
        if (hasRole(u, 'editor', 'admin') || f.uploader_id === u.id) ok = true;
        else if (f.submitter_id === u.id && f.kind !== 'review_attachment') ok = true;
        else if (f.submission_id && f.kind !== 'review_attachment' && hasRole(u, 'reviewer')) {
          ok = !!(await one(`SELECT 1 FROM reviews WHERE submission_id=$1 AND reviewer_id=$2 AND status IN ('accepted','completed')`, [f.submission_id, u.id]));
        }
      }
    }
    if (!ok) throw new NotFoundException('File not found');
    const p = filePath(f.stored_name);
    if (!fs.existsSync(p)) throw new NotFoundException('File is missing on the server');
    const inline = req.query.inline === '1' && (f.mime === 'application/pdf' || f.mime.startsWith('image/'));
    res.setHeader('Content-Type', f.mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.original_name)}`);
    fs.createReadStream(p).pipe(res);
  }
}
