// Types for next.config.mjs, which the CSP test imports (allowJs is off).
import type { NextConfig } from 'next';

export function contentSecurityPolicy(publicFilesUrl: string | undefined, directUploadOrigin?: string): string;
export function vercelEnvProblems(env: Record<string, string | undefined>): string[];
declare const nextConfig: NextConfig;
export default nextConfig;
