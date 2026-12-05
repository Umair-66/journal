import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from '../next.config.mjs';

// SECURITY_REVIEW finding 3 (Phase 5): the web app's content security policy.
describe('contentSecurityPolicy', () => {
  it('pins every source to this site, allows images from the public files bucket, and forbids framing', () => {
    const csp = contentSecurityPolicy('https://files.agriome.org/jbi-public');
    const directives = Object.fromEntries(csp.split('; ').map((d) => [d.split(' ')[0], d.split(' ').slice(1).join(' ')]));
    expect(directives).toEqual({
      'default-src': "'self'",
      'script-src': "'self' 'unsafe-inline'",
      'style-src': "'self' 'unsafe-inline'",
      'img-src': "'self' data: https://files.agriome.org",
      'font-src': "'self'",
      'connect-src': "'self'",
      'object-src': "'none'",
      'base-uri': "'self'",
      'form-action': "'self'",
      'frame-ancestors': "'none'",
    });
  });

  it('lets the browser PUT direct uploads to the object store, and nowhere else', () => {
    const csp = contentSecurityPolicy('https://ref.supabase.co/storage/v1/object/public/jbi-public', 'https://ref.storage.supabase.co/storage/v1/s3');
    expect(csp).toContain("connect-src 'self' https://ref.storage.supabase.co;");
    expect(contentSecurityPolicy(undefined)).toContain("connect-src 'self';");
  });

  it('leaves the bucket out when the URL is missing or malformed', () => {
    expect(contentSecurityPolicy(undefined)).toContain("img-src 'self' data:;");
    expect(contentSecurityPolicy('not a url')).toContain("img-src 'self' data:;");
  });
});
