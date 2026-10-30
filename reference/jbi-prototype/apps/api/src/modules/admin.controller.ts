import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { z } from 'zod';
import { q, one } from '../db/db';
import { CurrentUser, Roles, SessionUser, Zod } from '../common/auth';
import { uploadOptions } from '../common/files';
import { sendMail } from '../common/mail';
import { config } from '../config';
import { getSettings } from './public.controller';
import { ArticleDto, uniqueSlug } from './editor.controller';
import { audit } from './workflow';

const ROLES = ['author', 'reviewer', 'editor', 'admin'] as const;
const BoardDto = z.object({
  role_group: z.string().trim().min(2).max(120), name: z.string().trim().min(2).max(200),
  affiliation: z.string().trim().max(400).default(''), country: z.string().trim().max(80).default(''),
  expertise: z.string().trim().max(600).default(''), bio: z.string().trim().max(4000).default(''),
  profile_url: z.string().trim().max(400).url().or(z.literal('')).default(''),
  ord: z.coerce.number().int().default(0), visible: z.boolean().default(true),
});
const AnnDto = z.object({ title: z.string().trim().min(3).max(300), body: z.string().trim().min(3).max(10000), published_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), visible: z.boolean().default(true) });
const nul = (v: any) => (v === '' || v === undefined ? null : v);

@Roles('admin')
@Controller('admin')
export class AdminController {
  @Get('overview')
  async overview() {
    const one_ = async (sql: string) => Number((await one<{ n: string }>(sql))?.n || 0);
    return {
      users: await one_(`SELECT count(*) n FROM users`),
      suspended: await one_(`SELECT count(*) n FROM users WHERE status='suspended'`),
      submissions: await one_(`SELECT count(*) n FROM submissions WHERE status<>'draft'`),
      articles: await one_(`SELECT count(*) n FROM articles WHERE status='published'`),
      unread_messages: await one_(`SELECT count(*) n FROM contact_messages WHERE NOT handled`),
      settings: await getSettings(),
    };
  }

  // ---- settings
  @Put('settings') @HttpCode(200)
  async settings(@CurrentUser() me: SessionUser, @Body(new Zod(z.object({
    submissions_open: z.boolean().optional(), show_fees_page: z.boolean().optional(), maintenance_notice: z.string().max(500).optional(),
    journal: z.record(z.union([z.string().max(300), z.number()])).optional(),
  }))) b: any) {
    for (const [k, v] of Object.entries(b)) {
      if (v === undefined) continue;
      await q('INSERT INTO settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]);
    }
    await audit(me.id, 'settings.update', Object.keys(b).join(','));
    return getSettings();
  }

  // ---- users
  @Get('users')
  users(@Query('q') search = '', @Query('role') role = '') {
    return q(`SELECT id,email,title,first_name,last_name,affiliation,country,orcid,roles,status,email_verified,to_char(created_at,'YYYY-MM-DD') created_at,
        to_char(last_login_at,'YYYY-MM-DD') last_login_at,
        (SELECT count(*) FROM submissions s WHERE s.submitter_id=u.id AND s.status<>'draft')::int submissions
      FROM users u WHERE ($1='' OR first_name||' '||last_name||' '||email ILIKE '%'||$1||'%') AND ($2='' OR $2=ANY(roles))
      ORDER BY created_at DESC LIMIT 500`, [search, role]);
  }

  @Post('users') @HttpCode(200)
  async createUser(@CurrentUser() me: SessionUser, @Body(new Zod(z.object({
    first_name: z.string().trim().min(1), last_name: z.string().trim().min(1), email: z.string().trim().toLowerCase().email(),
    affiliation: z.string().trim().default(''), roles: z.array(z.enum(ROLES)).min(1),
  }))) b: any) {
    if (await one('SELECT 1 FROM users WHERE email=$1', [b.email])) throw new BadRequestException('A user with this email already exists. Edit their roles instead.');
    const u = await one(`INSERT INTO users(email,password_hash,first_name,last_name,affiliation,roles,email_verified) VALUES ($1,$2,$3,$4,$5,$6,true) RETURNING id`,
      [b.email, await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10), b.first_name, b.last_name, b.affiliation || null, Array.from(new Set([...b.roles, 'author']))]);
    const raw = crypto.randomBytes(32).toString('base64url');
    await q(`INSERT INTO tokens(user_id,kind,token_hash,expires_at) VALUES ($1,'reset',$2, now() + interval '14 days')`, [u.id, crypto.createHash('sha256').update(raw).digest('hex')]);
    const link = `${config.siteUrl}/reset-password?token=${raw}`;
    await sendMail(b.email, 'Your account has been created', [`Dear ${b.first_name},`, `An account has been created for you on the ${config.journalName} website with the role(s): ${b.roles.join(', ')}. Use the link below to set your password. It is valid for 14 days.`], { href: link, label: 'Set your password' });
    await audit(me.id, 'user.create', b.email);
    return { id: u.id, setup_link: link };
  }

  @Put('users/:id') @HttpCode(200)
  async updateUser(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ roles: z.array(z.enum(ROLES)).optional(), status: z.enum(['active', 'suspended']).optional() }))) b: any) {
    if (id === me.id && (b.status === 'suspended' || (b.roles && !b.roles.includes('admin')))) throw new BadRequestException('You cannot suspend yourself or remove your own admin role');
    const u = await one('SELECT id,roles,status FROM users WHERE id=$1', [id]);
    if (!u) throw new NotFoundException('User not found');
    if (b.roles && u.roles.includes('admin') && !b.roles.includes('admin')) {
      const admins = await one<{ n: string }>(`SELECT count(*) n FROM users WHERE 'admin'=ANY(roles) AND status='active'`);
      if (Number(admins!.n) <= 1) throw new BadRequestException('At least one active administrator is required');
    }
    await q('UPDATE users SET roles=coalesce($2,roles), status=coalesce($3,status) WHERE id=$1', [id, b.roles ? Array.from(new Set(b.roles)) : null, b.status || null]);
    await audit(me.id, 'user.update', `${id} ${JSON.stringify(b)}`);
    return { ok: true };
  }

  @Post('users/:id/reset-link') @HttpCode(200)
  async resetLink(@CurrentUser() me: SessionUser, @Param('id') id: string) {
    const u = await one('SELECT id,email,first_name FROM users WHERE id=$1', [id]);
    if (!u) throw new NotFoundException('User not found');
    const raw = crypto.randomBytes(32).toString('base64url');
    await q(`INSERT INTO tokens(user_id,kind,token_hash,expires_at) VALUES ($1,'reset',$2, now() + interval '2 days')`, [u.id, crypto.createHash('sha256').update(raw).digest('hex')]);
    const link = `${config.siteUrl}/reset-password?token=${raw}`;
    await sendMail(u.email, 'Reset your password', [`Dear ${u.first_name},`, 'An administrator issued a password reset link for your account. It is valid for 2 days.'], { href: link, label: 'Choose a new password' });
    await audit(me.id, 'user.reset_link', u.email);
    return { link };
  }

  // ---- articles
  @Get('articles')
  articles() {
    return q(`SELECT id,slug,title,article_type,volume,issue,status,to_char(published_at,'YYYY-MM-DD') published_at,pdf_file_id,submission_id FROM articles ORDER BY published_at DESC, created_at DESC`);
  }
  @Get('articles/:id')
  async article(@Param('id') id: string) {
    const a = await one(`SELECT *, to_char(received_at,'YYYY-MM-DD') received_at, to_char(accepted_at,'YYYY-MM-DD') accepted_at, to_char(published_at,'YYYY-MM-DD') published_at FROM articles WHERE id=$1`, [id]);
    if (!a) throw new NotFoundException();
    return a;
  }
  @Post('articles') @HttpCode(200)
  async createArticle(@CurrentUser() me: SessionUser, @Body(new Zod(ArticleDto)) b: z.infer<typeof ArticleDto>) {
    const slug = await uniqueSlug(b.title);
    const a = await one(`INSERT INTO articles(slug,title,abstract,keywords,article_type,subject_area,authors,volume,issue,pages,doi,license,access_status,received_at,accepted_at,published_at,body,references_text,declarations)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,coalesce($16::date,current_date),$17,$18,$19) RETURNING id,slug`,
      [slug, b.title, b.abstract, b.keywords, b.article_type, b.subject_area, JSON.stringify(b.authors), b.volume ?? null, b.issue ?? null, b.pages, b.doi, b.license, b.access_status, nul(b.received_at), nul(b.accepted_at), nul(b.published_at), b.body, b.references_text, b.declarations]);
    await audit(me.id, 'article.create', a.id);
    return a;
  }
  @Put('articles/:id') @HttpCode(200)
  async updateArticle(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(ArticleDto)) b: z.infer<typeof ArticleDto>) {
    const a = await one(`UPDATE articles SET title=$2,abstract=$3,keywords=$4,article_type=$5,subject_area=$6,authors=$7,volume=$8,issue=$9,pages=$10,doi=$11,license=$12,access_status=$13,
      received_at=$14,accepted_at=$15,published_at=coalesce($16::date,published_at),body=$17,references_text=$18,declarations=$19 WHERE id=$1 RETURNING id,slug`,
      [id, b.title, b.abstract, b.keywords, b.article_type, b.subject_area, JSON.stringify(b.authors), b.volume ?? null, b.issue ?? null, b.pages, b.doi, b.license, b.access_status, nul(b.received_at), nul(b.accepted_at), nul(b.published_at), b.body, b.references_text, b.declarations]);
    if (!a) throw new NotFoundException();
    await audit(me.id, 'article.update', id);
    return a;
  }
  @Put('articles/:id/status') @HttpCode(200)
  async articleStatus(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(z.object({ status: z.enum(['published', 'suspended']) }))) b: any) {
    const a = await one('UPDATE articles SET status=$2 WHERE id=$1 RETURNING id', [id, b.status]);
    if (!a) throw new NotFoundException();
    await audit(me.id, `article.${b.status}`, id);
    return { ok: true };
  }

  // ---- editorial board
  @Get('board')
  board() { return q('SELECT * FROM board_members ORDER BY ord, name'); }
  @Post('board') @HttpCode(200)
  async addBoard(@CurrentUser() me: SessionUser, @Body(new Zod(BoardDto)) b: any) {
    const r = await one(`INSERT INTO board_members(role_group,name,affiliation,country,expertise,bio,profile_url,ord,visible) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [b.role_group, b.name, b.affiliation, b.country, b.expertise, b.bio, b.profile_url, b.ord, b.visible]);
    await audit(me.id, 'board.add', b.name);
    return r;
  }
  @Put('board/:id') @HttpCode(200)
  async editBoard(@CurrentUser() me: SessionUser, @Param('id') id: string, @Body(new Zod(BoardDto)) b: any) {
    const r = await one(`UPDATE board_members SET role_group=$2,name=$3,affiliation=$4,country=$5,expertise=$6,bio=$7,profile_url=$8,ord=$9,visible=$10 WHERE id=$1 RETURNING id`,
      [id, b.role_group, b.name, b.affiliation, b.country, b.expertise, b.bio, b.profile_url, b.ord, b.visible]);
    if (!r) throw new NotFoundException();
    await audit(me.id, 'board.edit', b.name);
    return r;
  }
  @Delete('board/:id')
  async delBoard(@CurrentUser() me: SessionUser, @Param('id') id: string) {
    await q('DELETE FROM board_members WHERE id=$1', [id]);
    await audit(me.id, 'board.delete', id);
    return { ok: true };
  }
  @Post('board/:id/photo')
  @UseInterceptors(FileInterceptor('file', uploadOptions(true)))
  async boardPhoto(@CurrentUser() me: SessionUser, @Param('id') id: string, @UploadedFile() f: Express.Multer.File) {
    if (!f) throw new BadRequestException('Choose a JPG or PNG image');
    const file = await one(`INSERT INTO files(uploader_id,kind,original_name,stored_name,mime,size,is_public) VALUES ($1,'board_photo',$2,$3,$4,$5,true) RETURNING id`,
      [me.id, f.originalname, f.filename, f.mimetype, f.size]);
    await q('UPDATE board_members SET photo_file_id=$2 WHERE id=$1', [id, file.id]);
    return { photo_file_id: file.id };
  }

  // ---- announcements
  @Get('announcements')
  anns() { return q(`SELECT id,title,body,visible,to_char(published_at,'YYYY-MM-DD') published_at FROM announcements ORDER BY published_at DESC`); }
  @Post('announcements') @HttpCode(200)
  async addAnn(@CurrentUser() me: SessionUser, @Body(new Zod(AnnDto)) b: any) {
    const r = await one(`INSERT INTO announcements(title,body,published_at,visible) VALUES ($1,$2,coalesce($3::date,current_date),$4) RETURNING id`, [b.title, b.body, b.published_at || null, b.visible]);
    await audit(me.id, 'announcement.add', b.title);
    return r;
  }
  @Put('announcements/:id') @HttpCode(200)
  async editAnn(@Param('id') id: string, @Body(new Zod(AnnDto)) b: any) {
    await q(`UPDATE announcements SET title=$2,body=$3,published_at=coalesce($4::date,published_at),visible=$5 WHERE id=$1`, [id, b.title, b.body, b.published_at || null, b.visible]);
    return { ok: true };
  }
  @Delete('announcements/:id')
  async delAnn(@Param('id') id: string) { await q('DELETE FROM announcements WHERE id=$1', [id]); return { ok: true }; }

  // ---- messages & audit
  @Get('messages')
  messages() { return q(`SELECT id,name,email,topic,message,handled,to_char(created_at,'YYYY-MM-DD HH24:MI') created_at FROM contact_messages ORDER BY created_at DESC LIMIT 300`); }
  @Put('messages/:id') @HttpCode(200)
  async handled(@Param('id') id: string, @Body(new Zod(z.object({ handled: z.boolean() }))) b: any) { await q('UPDATE contact_messages SET handled=$2 WHERE id=$1', [id, b.handled]); return { ok: true }; }
  @Get('audit')
  auditLog() { return q(`SELECT a.action,a.target,to_char(a.created_at,'YYYY-MM-DD HH24:MI') created_at,u.email actor FROM audit_log a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 300`); }
}
