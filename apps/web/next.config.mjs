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
