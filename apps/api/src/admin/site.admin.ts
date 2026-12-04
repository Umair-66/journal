import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UnprocessableEntityException,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  announcementCreateSchema,
  announcementUpdateSchema,
  boardMemberCreateSchema,
  boardMemberUpdateSchema,
  boardOrderSchema,
  contactHandledSchema,
  justified,
  ROLE_ADMIN_ROLES,
  type ApiEnv,
} from '@jbi/shared';
import type { z } from 'zod';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { RateLimit } from '../common/rate-limit';
import { ZodPipe } from '../common/zod.pipe';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { journalKey, OBJECT_STORAGE, publicFileUrl, type ObjectStorage } from '../storage/storage.service';
import type { UploadedFile as Upload } from '../submissions/files.service';
import { AdminAudit } from './admin-audit';

const uuid = new ParseUUIDPipe({ version: '4' });

// Board photos: small images in the public bucket.
const PHOTO_MAX_BYTES = 2 * 1024 * 1024;
const PHOTO_TYPES: Record<string, { magic: Buffer; contentType: string }> = {
  png: { magic: Buffer.from('89504e47', 'hex'), contentType: 'image/png' },
  jpg: { magic: Buffer.from('ffd8ff', 'hex'), contentType: 'image/jpeg' },
  jpeg: { magic: Buffer.from('ffd8ff', 'hex'), contentType: 'image/jpeg' },
};

// "SET a = $3, b = $4" from the defined fields of a patch, after the id ($1)
// and the journal ($2). Keys come from a zod schema, never from the request
// directly.
function setClause(fields: Record<string, unknown>): { sql: string; values: unknown[] } {
  const entries = Object.entries(fields).filter(([, v]) => v !== undefined);
  if (entries.length === 0) throw new BadRequestException('Nothing to change');
  return { sql: entries.map(([k], i) => `${k} = $${i + 3}`).join(', '), values: entries.map(([, v]) => v) };
}

// The site content the prototype manages from its admin panel (Phase 1R):
// the editorial board, announcements and the contact inbox. Site admins and
// Journal Managers only; every change justified and audited (D-120).
@Injectable()
export class AdminSiteService {
  constructor(
    private readonly db: Database,
    private readonly log: AdminAudit,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private async audited<T>(
    auth: AuthContext,
    e: { action: string; subjectType: string; subjectId: string; justification: string; payload?: Record<string, unknown> },
    fn: (q: Queryable) => Promise<T>,
  ): Promise<T> {
    return this.db.tx(async (q) => {
      const result = await fn(q);
      await this.log.record(auth, e, q);
      return result;
    });
  }

  // ------------------------------------------------------------ board

  photoUrl(key: string | null): string | null {
    return key ? publicFileUrl(this.env.PUBLIC_FILES_URL, key) : null;
  }

  async board(journalId: string) {
    const { rows } = await this.db.query<{ photo_key: string | null }>('SELECT * FROM board_members WHERE journal_id = $1 ORDER BY ord, name', [
      journalId,
    ]);
    return rows.map((r) => ({ ...r, photo_url: this.photoUrl(r.photo_key) }));
  }

  async addMember(auth: AuthContext, body: z.output<typeof boardMemberCreateSchema>) {
    const { justification, ...m } = body;
    const id = randomUUID();
    await this.audited(auth, { action: 'admin.board_member_added', subjectType: 'board_member', subjectId: id, justification, payload: { ...m } }, async (q) => {
      await q.query(
        `INSERT INTO board_members (journal_id, id, role_group, name, degrees, affiliation, country, orcid, expertise, bio, profile_url, ord, visible)
         VALUES ($13, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [id, m.role_group, m.name, m.degrees, m.affiliation, m.country, m.orcid, m.expertise, m.bio, m.profile_url, m.ord, m.visible, auth.journalId],
      );
    });
    return { id };
  }

  private async member(journalId: string, id: string, q: Queryable = this.db) {
    const row = await this.db.one<Record<string, unknown> & { photo_key: string | null }>(
      'SELECT * FROM board_members WHERE id = $1 AND journal_id = $2',
      [id, journalId],
      q,
    );
    if (!row) throw new NotFoundException('No such board member');
    return row;
  }

  // Edits, including showing or hiding: `visible` changes are audited with the
  // rest, and the justification records that consent is on file.
  async updateMember(auth: AuthContext, id: string, body: z.output<typeof boardMemberUpdateSchema>) {
    const { justification, ...m } = body;
    const before = await this.member(auth.journalId, id);
    const set = setClause(m);
    const action = m.visible === true && !before.visible ? 'admin.board_member_shown' : m.visible === false && before.visible ? 'admin.board_member_hidden' : 'admin.board_member_updated';
    await this.audited(auth, { action, subjectType: 'board_member', subjectId: id, justification, payload: { before, changes: m } }, async (q) => {
      await q.query(`UPDATE board_members SET ${set.sql} WHERE id = $1 AND journal_id = $2`, [id, auth.journalId, ...set.values]);
    });
  }

  async removeMember(auth: AuthContext, id: string, justification: string) {
    const before = await this.member(auth.journalId, id);
    await this.audited(auth, { action: 'admin.board_member_removed', subjectType: 'board_member', subjectId: id, justification, payload: { before } }, async (q) => {
      await q.query('DELETE FROM board_members WHERE id = $1 AND journal_id = $2', [id, auth.journalId]);
    });
  }

  // Every member listed once, in the new order.
  async reorder(auth: AuthContext, body: z.output<typeof boardOrderSchema>) {
    await this.audited(auth, { action: 'admin.board_reordered', subjectType: 'board', subjectId: 'board', justification: body.justification, payload: { ids: body.ids } }, async (q) => {
      const { rows } = await q.query<{ id: string }>('SELECT id FROM board_members WHERE journal_id = $1', [auth.journalId]);
      const all = new Set(rows.map((r) => r.id));
      if (body.ids.length !== all.size || new Set(body.ids).size !== body.ids.length || body.ids.some((i) => !all.has(i))) {
        throw new UnprocessableEntityException('List every board member exactly once');
      }
      for (const [i, id] of body.ids.entries()) {
        await q.query('UPDATE board_members SET ord = $2 WHERE id = $1 AND journal_id = $3', [id, i + 1, auth.journalId]);
      }
    });
  }

  async photo(auth: AuthContext, id: string, file: Upload | undefined, justification: string) {
    if (!file) throw new BadRequestException('No file attached');
    if (file.size > PHOTO_MAX_BYTES) throw new UnprocessableEntityException('A photo may be at most 2 MB');
    const extension = file.originalname.includes('.') ? file.originalname.split('.').pop()!.toLowerCase() : '';
    const type = PHOTO_TYPES[extension];
    if (!type) throw new UnprocessableEntityException('A photo must be .png or .jpg');
    if (!file.buffer.subarray(0, type.magic.length).equals(type.magic)) {
      throw new UnprocessableEntityException(`The file's contents are not a valid .${extension}`);
    }
    await this.member(auth.journalId, id);
    const key = journalKey(auth.journalId, `board/${randomUUID()}.${extension === 'jpeg' ? 'jpg' : extension}`);
    await this.storage.put(this.env.S3_BUCKET_PUBLIC, key, file.buffer, type.contentType);
    await this.audited(auth, { action: 'admin.board_photo_uploaded', subjectType: 'board_member', subjectId: id, justification, payload: { photo_key: key, bytes: file.size } }, async (q) => {
      await q.query('UPDATE board_members SET photo_key = $2 WHERE id = $1 AND journal_id = $3', [id, key, auth.journalId]);
    });
    return { photo_url: this.photoUrl(key) };
  }

  // ---------------------------------------------------- announcements

  async announcements(journalId: string) {
    const { rows } = await this.db.query(
      `SELECT id, title, body_markdown, published_on::text AS published_on, visible, created_at, updated_at
         FROM announcements WHERE journal_id = $1 ORDER BY published_on DESC, created_at DESC`,
      [journalId],
    );
    return rows;
  }

  async addAnnouncement(auth: AuthContext, body: z.output<typeof announcementCreateSchema>) {
    const { justification, ...a } = body;
    const id = randomUUID();
    await this.audited(auth, { action: 'admin.announcement_added', subjectType: 'announcement', subjectId: id, justification, payload: { title: a.title, visible: a.visible } }, async (q) => {
      await q.query(
        `INSERT INTO announcements (journal_id, id, title, body_markdown, published_on, visible, created_by)
         VALUES ($7, $1, $2, $3, coalesce($4::date, current_date), $5, $6)`,
        [id, a.title, a.body_markdown, a.published_on ?? null, a.visible, auth.user.id, auth.journalId],
      );
    });
    return { id };
  }

  async updateAnnouncement(auth: AuthContext, id: string, body: z.output<typeof announcementUpdateSchema>) {
    const { justification, ...a } = body;
    const before = await this.db.one(
      'SELECT title, body_markdown, published_on::text, visible FROM announcements WHERE id = $1 AND journal_id = $2',
      [id, auth.journalId],
    );
    if (!before) throw new NotFoundException('No such announcement');
    const set = setClause(a);
    await this.audited(auth, { action: 'admin.announcement_updated', subjectType: 'announcement', subjectId: id, justification, payload: { before, changes: a } }, async (q) => {
      await q.query(`UPDATE announcements SET ${set.sql} WHERE id = $1 AND journal_id = $2`, [id, auth.journalId, ...set.values]);
    });
  }

  async removeAnnouncement(auth: AuthContext, id: string, justification: string) {
    const before = await this.db.one(
      'SELECT title, body_markdown, published_on::text, visible FROM announcements WHERE id = $1 AND journal_id = $2',
      [id, auth.journalId],
    );
    if (!before) throw new NotFoundException('No such announcement');
    await this.audited(auth, { action: 'admin.announcement_removed', subjectType: 'announcement', subjectId: id, justification, payload: { before } }, async (q) => {
      await q.query('DELETE FROM announcements WHERE id = $1 AND journal_id = $2', [id, auth.journalId]);
    });
  }

  // ---------------------------------------------------------- contact

  async messages(journalId: string, status: string | undefined) {
    const { rows } = await this.db.query(
      `SELECT m.id, m.name, m.email, m.topic, m.message, m.handled, m.handled_at, m.created_at,
              u.given_name || ' ' || u.family_name AS handled_by
         FROM contact_messages m LEFT JOIN users u ON u.id = m.handled_by
        WHERE m.journal_id = $2 AND ($1::text IS NULL OR ($1 = 'open' AND NOT m.handled) OR ($1 = 'handled' AND m.handled))
        ORDER BY m.created_at DESC LIMIT 300`,
      [status === 'open' || status === 'handled' ? status : null, journalId],
    );
    return rows;
  }

  async markHandled(auth: AuthContext, id: string, body: z.output<typeof contactHandledSchema>) {
    const before = await this.db.one('SELECT handled FROM contact_messages WHERE id = $1 AND journal_id = $2', [id, auth.journalId]);
    if (!before) throw new NotFoundException('No such message');
    await this.audited(
      auth,
      { action: body.handled ? 'admin.contact_handled' : 'admin.contact_reopened', subjectType: 'contact_message', subjectId: id, justification: body.justification },
      async (q) => {
        await q.query(
          `UPDATE contact_messages SET handled = $2, handled_at = CASE WHEN $2 THEN now() END, handled_by = CASE WHEN $2 THEN $3::uuid END
            WHERE id = $1 AND journal_id = $4`,
          [id, body.handled, auth.user.id, auth.journalId],
        );
      },
    );
  }
}

@Controller('admin/board')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminBoardController {
  constructor(private readonly site: AdminSiteService) {}

  @Get()
  list(@Auth() auth: AuthContext) {
    return this.site.board(auth.journalId);
  }

  @Post()
  add(@Auth() auth: AuthContext, @Body(new ZodPipe(boardMemberCreateSchema)) body: z.output<typeof boardMemberCreateSchema>) {
    return this.site.addMember(auth, body);
  }

  @Put('order')
  @HttpCode(204)
  reorder(@Auth() auth: AuthContext, @Body(new ZodPipe(boardOrderSchema)) body: z.output<typeof boardOrderSchema>) {
    return this.site.reorder(auth, body);
  }

  @Patch(':id')
  @HttpCode(204)
  update(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(boardMemberUpdateSchema)) body: z.output<typeof boardMemberUpdateSchema>) {
    return this.site.updateMember(auth, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.site.removeMember(auth, id, body.justification);
  }

  @Post(':id/photo')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } }))
  @RateLimit('upload')
  photo(
    @Auth() auth: AuthContext,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Upload | undefined,
    @Body(new ZodPipe(justified)) body: z.output<typeof justified>,
  ) {
    return this.site.photo(auth, id, file, body.justification);
  }
}

@Controller('admin/announcements')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminAnnouncementsController {
  constructor(private readonly site: AdminSiteService) {}

  @Get()
  list(@Auth() auth: AuthContext) {
    return this.site.announcements(auth.journalId);
  }

  @Post()
  add(@Auth() auth: AuthContext, @Body(new ZodPipe(announcementCreateSchema)) body: z.output<typeof announcementCreateSchema>) {
    return this.site.addAnnouncement(auth, body);
  }

  @Patch(':id')
  @HttpCode(204)
  update(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(announcementUpdateSchema)) body: z.output<typeof announcementUpdateSchema>) {
    return this.site.updateAnnouncement(auth, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(justified)) body: z.output<typeof justified>) {
    return this.site.removeAnnouncement(auth, id, body.justification);
  }
}

@Controller('admin/messages')
@Roles(...ROLE_ADMIN_ROLES)
export class AdminMessagesController {
  constructor(private readonly site: AdminSiteService) {}

  @Get()
  list(@Auth() auth: AuthContext, @Query('status') status?: string) {
    return this.site.messages(auth.journalId, status);
  }

  @Post(':id/handled')
  @HttpCode(204)
  handled(@Auth() auth: AuthContext, @Param('id', uuid) id: string, @Body(new ZodPipe(contactHandledSchema)) body: z.output<typeof contactHandledSchema>) {
    return this.site.markHandled(auth, id, body);
  }
}
