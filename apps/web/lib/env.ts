import { webEnvSchema, type WebEnv } from '@agriome/shared';

export function webEnv(): WebEnv {
  return webEnvSchema.parse({
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL,
    API_URL: process.env.API_URL,
  });
}
