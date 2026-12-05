import nextEnv from '@next/env';
import { fileURLToPath } from 'node:url';

// One .env at the repo root serves the api, the web app and the db runner.
// forceReload: Next has already loaded (and cached) env for apps/web by the
// time this file runs; without it this call is a silent no-op.
nextEnv.loadEnvConfig(
  fileURLToPath(new URL('../../', import.meta.url)),
  process.env.NODE_ENV !== 'production',
  console,
  true,
);

// Content security policy (SECURITY_REVIEW finding 3), production builds
// only: `next dev` needs eval for fast refresh. Next's App Router bootstraps
// with inline scripts, so script-src keeps 'unsafe-inline' until a
// nonce-based policy replaces it; everything else is pinned to this site,
// plus the public files bucket for board photos, and the object store's
// origin for direct uploads (DIRECT_UPLOAD_ORIGIN: the browser PUTs files
// there itself, lib/client-api.ts).
export function contentSecurityPolicy(publicFilesUrl, directUploadOrigin) {
  const origin = (url) => {
    try {
      return url ? ` ${new URL(url).origin}` : '';
    } catch {
      return '';
    }
  };
  const files = origin(publicFilesUrl);
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data:${files}`,
    "font-src 'self'",
    `connect-src 'self'${origin(directUploadOrigin)}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

// A production deployment on Vercel (VERCEL_ENV=production) must have every
// variable deploy/VERCEL_ENV.md lists. Without them the build still passes
// and every page fails at request time — without WEB_PROXY_SECRET the api
// cannot tell which journal is asked for. Failing the build instead keeps
// the previous deployment live. Local and CI builds are not Vercel's and
// are not checked.
export function vercelEnvProblems(env) {
  const problems = [];
  const url = (name, { https = true } = {}) => {
    const value = env[name];
    if (!value) return problems.push(`${name} is not set`);
    let parsed;
    try {
      parsed = new URL(value);
    } catch {
      return problems.push(`${name} is not a URL: ${value}`);
    }
    if (https && parsed.protocol !== 'https:') problems.push(`${name} must be https: ${value}`);
    if (/^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(parsed.hostname)) problems.push(`${name} points at this machine: ${value}`);
  };
  url('API_URL');
  url('NEXT_PUBLIC_SITE_URL');
  url('PUBLIC_FILES_URL');
  if (!env.PLATFORM_DOMAIN || env.PLATFORM_DOMAIN === 'localhost') problems.push('PLATFORM_DOMAIN is not set to the platform’s domain');
  const secret = env.WEB_PROXY_SECRET ?? '';
  if (secret.length < 32) problems.push('WEB_PROXY_SECRET is not set, or shorter than 32 characters (the same value as on the VPS)');
  if (secret.includes(',')) problems.push('WEB_PROXY_SECRET holds a list: the web app sends one secret (only the api takes several while rotating)');
  return problems;
}

if (process.env.VERCEL_ENV === 'production') {
  const problems = vercelEnvProblems(process.env);
  if (problems.length) {
    throw new Error(`The Vercel production environment is incomplete (deploy/VERCEL_ENV.md):\n  - ${problems.join('\n  - ')}`);
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Linting runs once, from the repo root, in CI.
  eslint: { ignoreDuringBuilds: true },
  // Next 15 streams metadata into <body> for clients it believes run
  // JavaScript, Googlebot included. Google Scholar reads citation_* tags from
  // <head> only, so every client gets blocking metadata in <head>.
  htmlLimitedBots: /.*/,
  // Security headers on every page. HSTS without includeSubDomains: a
  // journal's own domain may have subdomains this platform does not serve.
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
          ...(process.env.NODE_ENV === 'production'
            ? [
                { key: 'Content-Security-Policy', value: contentSecurityPolicy(process.env.PUBLIC_FILES_URL, process.env.DIRECT_UPLOAD_ORIGIN) },
                { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
              ]
            : []),
        ],
      },
    ];
  }
  // The browser's /api/* and /oai are proxied to the api by middleware.ts
  // (with the journal host and visitor address the api needs), not here.
};

export default nextConfig;
