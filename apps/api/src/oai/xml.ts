// Minimal XML writing for OAI-PMH responses: escaping and element building.
// No dependency — the output is small and its shape fixed by the spec.

export function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Characters not allowed in XML 1.0 — matching them is the point.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}

export type Attrs = Record<string, string | number | undefined>;

export function el(name: string, attrs: Attrs = {}, children: string | string[] = ''): string {
  const a = Object.entries(attrs)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => ` ${k}="${esc(String(v))}"`)
    .join('');
  const body = Array.isArray(children) ? children.join('') : children;
  return body === '' ? `<${name}${a}/>` : `<${name}${a}>${body}</${name}>`;
}

// A text element; the text is escaped.
export function text(name: string, value: string | number, attrs: Attrs = {}): string {
  return el(name, attrs, esc(String(value)));
}
