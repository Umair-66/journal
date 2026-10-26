import { describe, expect, it } from 'vitest';
import { renderMarkdown } from './markdown';

describe('renderMarkdown', () => {
  it('renders headings, lists, emphasis and links', () => {
    const html = renderMarkdown('## Title\n\n- **one**\n- [two](/policies/fees)');
    expect(html).toContain('<h2>Title</h2>');
    expect(html).toContain('<strong>one</strong>');
    expect(html).toContain('<a href="/policies/fees">two</a>');
  });

  it('escapes raw HTML instead of rendering it', () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\nok <img src=x onerror=alert(1)>');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;script&gt;');
  });

  it('neutralises javascript: and protocol-relative links, and drops images', () => {
    const html = renderMarkdown('[a](javascript:alert(1)) [b](//evil.example) ![c](https://x/y.png)');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('//evil.example');
    expect(html).not.toContain('<img');
  });

  it('marks external links noopener', () => {
    expect(renderMarkdown('[x](https://doi.org/10.1/x)')).toContain('rel="noopener noreferrer"');
  });
});
