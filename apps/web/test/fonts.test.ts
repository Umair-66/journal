import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The fonts are self-hosted (app/layout.tsx, next/font/local): next/font/google
// fetches from Google at build time, and that failed the Vercel build.
const WEB = resolve(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) return ['node_modules', '.next', 'test', 'e2e', 'walk'].includes(e.name) ? [] : sourceFiles(p);
    return /\.(ts|tsx|mjs)$/.test(e.name) ? [p] : [];
  });
}

describe('fonts', () => {
  it('never loads from Google: no next/font/google anywhere in the app', () => {
    const offenders = sourceFiles(WEB).filter((f) => readFileSync(f, 'utf8').includes('next/font/google'));
    expect(offenders).toEqual([]);
  });

  it('ships each font the layout names as a real woff2, with its licence', () => {
    const layout = readFileSync(resolve(WEB, 'app/layout.tsx'), 'utf8');
    const paths = [...layout.matchAll(/path: '([^']+\.woff2)'/g)].map((m) => resolve(WEB, 'app', m[1]!));
    expect(paths).toHaveLength(2);
    for (const p of paths) {
      expect(existsSync(p), p).toBe(true);
      expect(readFileSync(p).subarray(0, 4).toString('latin1'), p).toBe('wOF2');
    }
    for (const licence of ['OFL-Literata.txt', 'OFL-IBMPlexSans.txt']) {
      expect(readFileSync(resolve(WEB, 'public/fonts', licence), 'utf8')).toContain('SIL Open Font License');
    }
  });

  it('keeps the CSS variables the stylesheet uses, with display: swap', () => {
    const layout = readFileSync(resolve(WEB, 'app/layout.tsx'), 'utf8');
    expect(layout).toContain("variable: '--font-literata'");
    expect(layout).toContain("variable: '--font-plex'");
    expect(layout.match(/display: 'swap'/g)).toHaveLength(2);
    const css = readFileSync(resolve(WEB, 'app/globals.css'), 'utf8');
    expect(css).toContain('var(--font-literata)');
    expect(css).toContain('var(--font-plex)');
  });
});
