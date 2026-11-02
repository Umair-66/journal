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
// plus the public files bucket for board photos.
export function contentSecurityPolicy(publicFilesUrl) {
  let files;
  try {
    files = publicFilesUrl ? ` ${new URL(publicFilesUrl).origin}` : '';
  } catch {
    files = '';
  }
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data:${files}`,
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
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
  // Security headers on every page. HSTS is added by Caddy in deployment.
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
            ? [{ key: 'Content-Security-Policy', value: contentSecurityPolicy(process.env.PUBLIC_FILES_URL) }]
            : []),
        ],
      },
    ];
  },
  // The browser talks to the api through this origin, so the session cookie
  // is first-party and the api never needs to be exposed separately.
  async rewrites() {
    return [
      { source: '/api/:path*', destination: `${process.env.API_URL}/:path*` },
      // OAI-PMH is served at agriome.org/oai, as harvesters expect.
      { source: '/oai', destination: `${process.env.API_URL}/oai` },
    ];
  },
};

export default nextConfig;
