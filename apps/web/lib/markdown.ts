import { Marked } from 'marked';

// Markdown for policy and site pages, which Journal Managers edit in the
// admin portal. Raw HTML is escaped, links are limited to http(s), mailto,
// site-relative and fragment URLs, and images are dropped — so a page edit
// cannot inject script or tracking.

function escape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const SAFE_HREF = /^(https?:\/\/|mailto:|\/(?!\/)|#)/i;

const marked = new Marked({
  gfm: true,
  renderer: {
    html({ text }) {
      return escape(text);
    },
    link({ href, title, tokens }) {
      const target = SAFE_HREF.test(href) ? href : '#';
      const external = /^https?:\/\//i.test(target);
      return `<a href="${escape(target)}"${title ? ` title="${escape(title)}"` : ''}${
        external ? ' rel="noopener noreferrer"' : ''
      }>${this.parser.parseInline(tokens)}</a>`;
    },
    image() {
      return '';
    },
  },
});

export function renderMarkdown(source: string): string {
  return marked.parse(source, { async: false });
}
