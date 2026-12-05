import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { validateXML, type XMLFileInfo } from 'xmllint-wasm';

// Validates a Crossref deposit against the vendored 5.3.1 schema
// (packages/shared/schemas/crossref; imports rewritten to relative paths so
// nothing is fetched). libxml2 compiled to WebAssembly: no native build, no
// network. Returns the schema errors; empty means valid.

// A serverless bundle cannot reach @jbi/shared through pnpm's symlinked
// node_modules, so apps/api/vercel.json copies the schemas next to the
// build (dist/crossref-schemas); everywhere else they are read in place.
const BUNDLED_SCHEMAS = join(__dirname, '..', 'crossref-schemas');
const SCHEMA_DIR = existsSync(BUNDLED_SCHEMAS) ? BUNDLED_SCHEMAS : join(dirname(require.resolve('@jbi/shared/package.json')), 'schemas', 'crossref');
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
