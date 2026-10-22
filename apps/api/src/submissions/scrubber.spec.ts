import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { allDocxText, makeDocx } from '../../test/docx';
import { InvalidDocxError, scrubDocx } from './scrubber';

describe('scrubDocx', () => {
  it('removes every trace of the author from the document properties', async () => {
    const input = await makeDocx({ author: 'Dr Zainab Qureshi', company: 'Qureshi Lab' });
    expect(await allDocxText(input)).toContain('Zainab Qureshi');

    const { output, report } = await scrubDocx(input);
    const text = await allDocxText(output);
    expect(text).not.toContain('Zainab Qureshi');
    expect(text).not.toContain('Qureshi Lab');
    expect(report.removed_parts).toEqual(['docProps/core.xml', 'docProps/app.xml', 'docProps/custom.xml']);
    expect(report.residual_risks).toEqual([]);
  });

  it('drops the content-type overrides and relationships, leaving a valid package', async () => {
    const { output, report } = await scrubDocx(await makeDocx());
    const zip = await JSZip.loadAsync(output);
    const contentTypes = await zip.file('[Content_Types].xml')!.async('string');
    const rels = await zip.file('_rels/.rels')!.async('string');

    expect(contentTypes).not.toContain('docProps');
    expect(rels).not.toContain('docProps');
    expect(contentTypes).toContain('/word/document.xml');
    expect(rels).toContain('word/document.xml');
    expect(report.content_types_entries_removed).toBe(3);
    expect(report.relationships_removed).toBe(3);
    expect(await zip.file('word/document.xml')!.async('string')).toContain('drought on wheat');
  });

  it('records the hash of the original upload', async () => {
    const input = await makeDocx();
    const { report } = await scrubDocx(input);
    expect(report.original_sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('flags comments and tracked changes it does not remove', async () => {
    const { report } = await scrubDocx(await makeDocx({ comments: true, trackedChanges: true }));
    expect(report.residual_risks).toEqual([
      'comments (word/comments.xml) carry author names',
      'tracked changes carry author names',
    ]);
  });

  it('is idempotent on an already-clean file', async () => {
    const once = await scrubDocx(await makeDocx());
    const twice = await scrubDocx(once.output);
    expect(twice.report.removed_parts).toEqual([]);
    expect(twice.report.residual_risks).toEqual([]);
  });

  it('rejects something that is not a docx', async () => {
    await expect(scrubDocx(Buffer.from('not a zip'))).rejects.toBeInstanceOf(InvalidDocxError);
    const zip = new JSZip();
    zip.file('hello.txt', 'hi');
    await expect(scrubDocx(await zip.generateAsync({ type: 'nodebuffer' }))).rejects.toBeInstanceOf(
      InvalidDocxError,
    );
  });
});
