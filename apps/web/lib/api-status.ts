import { healthResponseSchema } from '@agriome/shared';

export type ApiStatus = 'ok' | 'unreachable';

export async function apiStatus(apiUrl: string): Promise<ApiStatus> {
  try {
    const response = await fetch(new URL('/health', apiUrl), {
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) return 'unreachable';
    return healthResponseSchema.safeParse(await response.json()).success
      ? 'ok'
      : 'unreachable';
  } catch {
    return 'unreachable';
  }
}
