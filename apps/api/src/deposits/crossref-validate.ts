import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { validateXML, type XMLFileInfo } from 'xmllint-wasm';

// Validates a Crossref deposit against the vendored 5.3.1 schema
// (packages/shared/schemas/crossref; imports rewritten to relative paths so
// nothing is fetched). libxml2 compiled to WebAssembly: no native build, no
// network. Returns the schema errors; empty means valid.

const SCHEMA_DIR = join(dirname(require.resolve('@agriome/shared/package.json')), 'schemas', 'crossref');
const MAIN = 'crossref5.3.1.xsd';

let files: XMLFileInfo[] | undefined;

function schemaFiles(): XMLFileInfo[] {
  if (files) return files;
  const all: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else all.push(join(d, e.name));
    }
  };
  walk(SCHEMA_DIR);
  files = all.map((f) => ({ fileName: relative(SCHEMA_DIR, f).split(sep).join('/'), contents: readFileSync(f, 'utf8') }));
  return files;
}

export async function validateCrossrefXml(xml: string): Promise<string[]> {
  const [main, ...rest] = [...schemaFiles()].sort((a, b) => (a.fileName === MAIN ? -1 : b.fileName === MAIN ? 1 : 0));
  const result = await validateXML({ xml: [{ fileName: 'deposit.xml', contents: xml }], schema: [main!], preload: rest, maxMemoryPages: 4096 });
  // The schema set imports MathML twice; libxml2 warns and skips the second.
  return result.valid ? [] : result.errors.map((e) => e.rawMessage).filter((m) => !/parser warning/.test(m));
}
