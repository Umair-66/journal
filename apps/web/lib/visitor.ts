// The visitor as the web app sees them: the host they asked for (as Vercel
// passes it, X-Forwarded-Host, or the Host header locally), without the
// port, and their address. Shared by middleware.ts and lib/tenant.ts.

export function visitorHost(headers: Headers): string {
  const raw = headers.get('x-forwarded-host') ?? headers.get('host') ?? '';
  return raw.split(',')[0]!.trim().split(':')[0]!.toLowerCase();
}

export function visitorIp(headers: Headers): string | null {
  return headers.get('x-real-ip') ?? headers.get('x-forwarded-for')?.split(',')[0]!.trim() ?? null;
}
