import { NotFoundException } from '@nestjs/common';
import { q, one } from '../db/db';
import { config } from '../config';

export const ARTICLE_TYPES = [
  'Original Research Article', 'Review Article', 'Systematic Review and Meta-Analysis', 'Short Communication', 'Brief Report',
  'Methods and Technical Report', 'Data and Protocol Article', 'Perspective and Commentary', 'Case Report and Case Series', 'Editorial',
];
export const SUBJECT_AREAS = [
  'Agricultural and Plant Sciences', 'Molecular Biology, Biochemistry, and Genetics', 'Biotechnology and Biological Engineering',
  'Microbiology and Infectious Diseases', 'Environmental Science and Biological Sustainability',
  'Artificial Intelligence, Bioinformatics, and Computational Biology', 'Biomedical Science and Molecular Diagnostics',
  'Public Health and Environmental Surveillance', 'Integrative and Translational Bioscience',
];
export const CHECKLIST_KEYS = ['scope', 'approved', 'original', 'complete', 'ethics', 'funding', 'contributions', 'permissions', 'corresponding'];

export const DECISIONS: Record<string, { status: string; label: string }> = {
  accept: { status: 'accepted', label: 'Accept' },
  minor_revision: { status: 'revision_requested', label: 'Minor revision' },
  major_revision: { status: 'revision_requested', label: 'Major revision' },
  reject: { status: 'rejected', label: 'Reject' },
  desk_reject: { status: 'rejected', label: 'Reject without external review' },
};

export async function logEvent(submissionId: string | null, actorId: string | null, kind: string, note?: string, internal = false) {
  await q('INSERT INTO events(submission_id,actor_id,kind,note,internal) VALUES ($1,$2,$3,$4,$5)', [submissionId, actorId, kind, note || null, internal]);
}
export async function audit(actorId: string, action: string, target?: string) {
  await q('INSERT INTO audit_log(actor_id,action,target) VALUES ($1,$2,$3)', [actorId, action, target || null]);
}

export async function nextCode() {
  const r = await one<{ n: string }>(`SELECT nextval('submission_seq') n`);
  return `${config.journalCode}-${new Date().getFullYear()}-${String(r!.n).padStart(4, '0')}`;
}

export async function loadSubmission(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new NotFoundException('Submission not found');
  const s = await one(`SELECT s.*, u.email submitter_email, u.first_name submitter_first, u.last_name submitter_last,
      e.first_name editor_first, e.last_name editor_last
    FROM submissions s JOIN users u ON u.id=s.submitter_id LEFT JOIN users e ON e.id=s.handling_editor_id WHERE s.id=$1`, [id]);
  if (!s) throw new NotFoundException('Submission not found');
  return s;
}
export const authorsOf = (id: string) => q('SELECT id,ord,name,email,affiliation,orcid,is_corresponding FROM submission_authors WHERE submission_id=$1 ORDER BY ord', [id]);
export const filesOf = (id: string, includeReview = false) =>
  q(`SELECT id,kind,original_name,mime,size::int AS size,round,created_at FROM files WHERE submission_id=$1 ${includeReview ? '' : "AND kind<>'review_attachment'"} ORDER BY round, created_at`, [id]);

export function slugify(title: string) {
  return title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
}
