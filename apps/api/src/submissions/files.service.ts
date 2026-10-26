import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AUTHOR_FILE_RULES,
  type ApiEnv,
  type FileKind,
  type SubmissionFileView,
} from '@agriome/shared';
import { AuditService } from '../audit/audit.service';
import { actingRole, type AuthContext } from '../auth/auth-context';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';
import { OBJECT_STORAGE, type ObjectStorage, SIGNED_URL_TTL_SECONDS } from '../storage/storage.service';
import { AccessService, type SubmissionRow } from './access.service';
import { InvalidDocxError, scrubDocx, type ScrubReport } from './scrubber';

const CONTENT_TYPES: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  txt: 'text/plain',
  zip: 'application/zip',
};

// The file must be what its extension claims. Text formats have no magic.
const MAGIC: Record<string, Buffer[]> = {
  docx: [Buffer.from('504b0304', 'hex')],
  xlsx: [Buffer.from('504b0304', 'hex')],
  zip: [Buffer.from('504b0304', 'hex')],
  pdf: [Buffer.from('%PDF')],
  png: [Buffer.from('89504e47', 'hex')],
  jpg: [Buffer.from('ffd8ff', 'hex')],
  jpeg: [Buffer.from('ffd8ff', 'hex')],
  tif: [Buffer.from('49492a00', 'hex'), Buffer.from('4d4d002a', 'hex')],
  tiff: [Buffer.from('49492a00', 'hex'), Buffer.from('4d4d002a', 'hex')],
};

export interface FileRow {
  id: string;
  public_id: string;
  submission_id: string;
  round_id: string | null;
  round_number: number | null;
  kind: FileKind;
  original_name: string;
  storage_key: string;
  mime_type: string;
  size_bytes: string;
  sha256: string;
  metadata_scrubbed_at: Date | null;
  scrub_report: (ScrubReport & { cleared_by?: string }) | null;
  uploaded_by: string;
  uploaded_at: Date;
}

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

@Injectable()
export class FilesService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly access: AccessService,
  ) {}

  // An author's upload. Every .docx is scrubbed before it is stored; the
  // stored bytes are what reviewers would receive, and their SHA-256 is what
  // is recorded. The unscrubbed original is never stored.
  async uploadByAuthor(
    auth: AuthContext,
    submission: SubmissionRow,
    kind: FileKind,
    file: UploadedFile | undefined,
  ): Promise<SubmissionFileView> {
    this.access.assertWritable(submission);
    if (!file) throw new BadRequestException('No file attached');
    const rule = AUTHOR_FILE_RULES[kind];
    if (!rule) throw new ForbiddenException(`Authors cannot upload ${kind} files`);
    if (!rule.stages.includes(submission.stage)) {
      throw new ConflictException(`A ${kind} file cannot be uploaded while the submission is ${submission.stage}`);
    }

    const name = file.originalname.normalize('NFC').replace(/[\\/\0]/g, '_').slice(0, 255);
    const extension = name.includes('.') ? name.split('.').pop()!.toLowerCase() : '';
    if (!rule.extensions.includes(extension)) {
      throw new UnprocessableEntityException(`${rule.label}: allowed types are ${rule.extensions.join(', ')}`);
    }
    const magic = MAGIC[extension];
    if (magic && !magic.some((m) => file.buffer.subarray(0, m.length).equals(m))) {
      throw new UnprocessableEntityException(`The file's contents are not a valid .${extension}`);
    }

    let body = file.buffer;
    let report: ScrubReport | null = null;
    if (extension === 'docx') {
      try {
        ({ output: body, report } = await scrubDocx(file.buffer));
      } catch (error) {
        if (error instanceof InvalidDocxError) throw new UnprocessableEntityException(error.message);
        throw error;
      }
    }
    const scrubbed = report !== null && report.residual_risks.length === 0;
    const sha256 = createHash('sha256').update(body).digest('hex');
    const publicId = randomUUID();
    const key = `submissions/${submission.id}/${publicId}.${extension}`;

    return this.db.tx(async (q) => {
      if (rule.single) {
        const existing = await this.db.one(
          `SELECT 1 FROM submission_files
            WHERE submission_id = $1 AND kind = $2 AND round_id IS NULL`,
          [submission.id, kind],
          q,
        );
        if (existing) throw new ConflictException(`Remove the existing ${kind} file before uploading another`);
      }
      await this.storage.put(this.env.S3_BUCKET_PRIVATE, key, body, CONTENT_TYPES[extension]!);
      const { rows } = await q.query<FileRow>(
        `INSERT INTO submission_files
           (public_id, submission_id, kind, original_name, storage_key, mime_type, size_bytes, sha256,
            metadata_scrubbed_at, scrub_report, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *, NULL::int AS round_number`,
        [
          publicId,
          submission.id,
          kind,
          name,
          key,
          CONTENT_TYPES[extension],
          body.length,
          sha256,
          scrubbed ? new Date() : null,
          report ? JSON.stringify(report) : null,
          auth.user.id,
        ],
      );
      await this.audit.record(
        {
          actorId: auth.user.id,
          actorRole: actingRole(auth, ['author']),
          action: 'file.uploaded',
          subjectType: 'submission',
          subjectId: submission.id,
          payload: {
            file_id: publicId,
            kind,
            sha256,
            size_bytes: body.length,
            scrubbed,
            removed_parts: report?.removed_parts ?? [],
            residual_risks: report?.residual_risks ?? [],
          },
          meta: auth.meta,
        },
        q,
      );
      return toFileView(rows[0]!);
    });
  }

  // A production file from staff: a copyedited manuscript (.docx) or a proof
  // (.pdf). Production follows acceptance, when the paper is no longer
  // anonymous, so these are not scrubbed — and never released to reviewers
  // (not a reviewer file kind). Attached to the final review round.
  async uploadProduction(
    auth: AuthContext,
    submission: SubmissionRow,
    kind: 'copyedited' | 'proof',
    file: UploadedFile | undefined,
    q: Queryable,
  ): Promise<FileRow> {
    if (!file) throw new BadRequestException('No file attached');
    const extension = kind === 'copyedited' ? 'docx' : 'pdf';
    const name = file.originalname.normalize('NFC').replace(/[\\/\0]/g, '_').slice(0, 255);
    if (!name.toLowerCase().endsWith(`.${extension}`)) {
      throw new UnprocessableEntityException(`A ${kind === 'copyedited' ? 'copyedited manuscript' : 'proof'} must be a .${extension} file`);
    }
    if (!MAGIC[extension]!.some((m) => file.buffer.subarray(0, m.length).equals(m))) {
      throw new UnprocessableEntityException(`The file's contents are not a valid .${extension}`);
    }
    const sha256 = createHash('sha256').update(file.buffer).digest('hex');
    const publicId = randomUUID();
    const key = `submissions/${submission.id}/${publicId}.${extension}`;
    await this.storage.put(this.env.S3_BUCKET_PRIVATE, key, file.buffer, CONTENT_TYPES[extension]!);
    const { rows } = await q.query<FileRow>(
      `INSERT INTO submission_files
         (public_id, submission_id, round_id, kind, original_name, storage_key, mime_type, size_bytes, sha256, uploaded_by)
       VALUES ($1, $2, (SELECT id FROM submission_rounds WHERE submission_id = $2 AND round_number = $3),
               $4, $5, $6, $7, $8, $9, $10)
       RETURNING *, $3::int AS round_number`,
      [publicId, submission.id, submission.current_round, kind, name, key, CONTENT_TYPES[extension], file.buffer.length, sha256, auth.user.id],
    );
    return rows[0]!;
  }

  async byId(id: string, q: Queryable = this.db): Promise<FileRow> {
    const row = await this.db.one<FileRow>('SELECT *, NULL::int AS round_number FROM submission_files WHERE id = $1', [id], q);
    if (!row) throw new NotFoundException('No such file');
    return row;
  }

  // Copies a private file into the public bucket (galleys).
  async publishCopy(file: FileRow, publicKey: string): Promise<void> {
    const body = await this.storage.get(this.env.S3_BUCKET_PRIVATE, file.storage_key);
    await this.storage.put(this.env.S3_BUCKET_PUBLIC, publicKey, body, file.mime_type);
  }

  // Authors may withdraw a file only before it has been attached to a round.
  async deleteByAuthor(auth: AuthContext, submission: SubmissionRow, publicId: string): Promise<void> {
    this.access.assertWritable(submission);
    await this.db.tx(async (q) => {
      const file = await this.byPublicId(submission.id, publicId, q);
      if (file.round_id !== null) throw new ConflictException('This file is part of the record and cannot be removed');
      await q.query('DELETE FROM submission_files WHERE id = $1', [file.id]);
      await this.audit.record(
        {
          actorId: auth.user.id,
          actorRole: actingRole(auth, ['author']),
          action: 'file.removed',
          subjectType: 'submission',
          subjectId: submission.id,
          payload: { file_id: publicId, kind: file.kind, sha256: file.sha256 },
          meta: auth.meta,
        },
        q,
      );
    });
  }

  async byPublicId(submissionId: string, publicId: string, q: Queryable = this.db): Promise<FileRow> {
    const row = await this.db.one<FileRow>(
      `SELECT f.*, r.round_number FROM submission_files f
         LEFT JOIN submission_rounds r ON r.id = f.round_id
        WHERE f.submission_id = $1 AND f.public_id = $2`,
      [submissionId, publicId],
      q,
    );
    if (!row) throw new NotFoundException('No such file');
    return row;
  }

  async list(submissionId: string, q: Queryable = this.db): Promise<FileRow[]> {
    const { rows } = await q.query<FileRow>(
      `SELECT f.*, r.round_number FROM submission_files f
         LEFT JOIN submission_rounds r ON r.id = f.round_id
        WHERE f.submission_id = $1 ORDER BY f.uploaded_at, f.id`,
      [submissionId],
    );
    return rows;
  }

  async signedUrl(file: FileRow, downloadName = file.original_name): Promise<{ url: string; expires_in: number }> {
    return {
      url: await this.storage.signedGetUrl(this.env.S3_BUCKET_PRIVATE, file.storage_key, downloadName),
      expires_in: SIGNED_URL_TTL_SECONDS,
    };
  }
}

export function toFileView(row: FileRow): SubmissionFileView {
  return {
    id: row.public_id,
    kind: row.kind,
    original_name: row.original_name,
    size_bytes: Number(row.size_bytes),
    sha256: row.sha256,
    uploaded_at: row.uploaded_at.toISOString(),
    round_number: row.round_number,
    scrubbed: row.metadata_scrubbed_at !== null,
  };
}
