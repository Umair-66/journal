import { createHash } from 'node:crypto';
import JSZip from 'jszip';

// Document-property parts that carry identity: dc:creator, cp:lastModifiedBy
// (core), Company and Manager (app), and arbitrary custom properties that
// document-management systems fill with names (custom).
const PROPERTY_PARTS = ['docProps/core.xml', 'docProps/app.xml', 'docProps/custom.xml'];

export interface ScrubReport {
  method: 'docx_properties_removed';
  removed_parts: string[];
  content_types_entries_removed: number;
  relationships_removed: number;
  original_sha256: string;
  // Identity the scrubber found but does not remove. If any are present the
  // file is NOT marked scrubbed; an editor must review it and clear it.
  residual_risks: string[];
}

export class InvalidDocxError extends Error {}

// Strips document properties from a .docx: deletes the property parts,
// removes their [Content_Types].xml overrides and their package relationships
// (leaving a relationship to a missing part makes Word report the file as
// corrupt), and re-zips. Comments and tracked changes also carry author
// names; those are reported, not rewritten.
export async function scrubDocx(input: Buffer): Promise<{ output: Buffer; report: ScrubReport }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch {
    throw new InvalidDocxError('The file is not a valid .docx document');
  }
  const document = zip.file('word/document.xml');
  if (!document || !zip.file('[Content_Types].xml')) {
    throw new InvalidDocxError('The file is not a valid .docx document');
  }

  const removed: string[] = [];
  for (const part of PROPERTY_PARTS) {
    if (zip.file(part)) {
      zip.remove(part);
      removed.push(part);
    }
  }

  const partNames = PROPERTY_PARTS.map((p) => p.replace('docProps/', '')).join('|');
  let contentTypesRemoved = 0;
  const contentTypes = await zip.file('[Content_Types].xml')!.async('string');
  const overridePattern = new RegExp(
    `<Override\\b[^>]*PartName="/docProps/(?:${partNames.replace(/\./g, '\\.')})"[^>]*/>`,
    'g',
  );
  zip.file(
    '[Content_Types].xml',
    contentTypes.replace(overridePattern, () => {
      contentTypesRemoved++;
      return '';
    }),
  );

  let relationshipsRemoved = 0;
  const rels = zip.file('_rels/.rels');
  if (rels) {
    const relPattern = new RegExp(
      `<Relationship\\b[^>]*Target="/?docProps/(?:${partNames.replace(/\./g, '\\.')})"[^>]*/>`,
      'g',
    );
    zip.file(
      '_rels/.rels',
      (await rels.async('string')).replace(relPattern, () => {
        relationshipsRemoved++;
        return '';
      }),
    );
  }

  const residual: string[] = [];
  if (zip.file('word/comments.xml')) residual.push('comments (word/comments.xml) carry author names');
  if (zip.file('word/people.xml')) residual.push('word/people.xml lists people who edited the document');
  const body = await document.async('string');
  if (/<w:(ins|del)\b/.test(body)) residual.push('tracked changes carry author names');
  else if (/\bw:author="/.test(body)) residual.push('the document body carries w:author attributes');

  const output = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  return {
    output,
    report: {
      method: 'docx_properties_removed',
      removed_parts: removed,
      content_types_entries_removed: contentTypesRemoved,
      relationships_removed: relationshipsRemoved,
      original_sha256: createHash('sha256').update(input).digest('hex'),
      residual_risks: residual,
    },
  };
}
