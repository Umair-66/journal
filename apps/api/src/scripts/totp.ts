// Development aid for demos: prints the current TOTP code for a user who has
// enrolled in MFA, so a demo can run without an authenticator app.
// Refuses to run when NODE_ENV=production.
//
//   pnpm --filter @agriome/api totp -- --email editor@example.org
import { parseArgs } from 'node:util';
import { authenticator } from 'otplib';
import pg from 'pg';
import { decryptSecret } from '../auth/crypto';
import { loadRootEnvFile } from '../config';

async function main(): Promise<void> {
  loadRootEnvFile();
  if (process.env.NODE_ENV === 'production') throw new Error('Not available in production');
  const { values } = parseArgs({ options: { email: { type: 'string' } } });
  if (!values.email) throw new Error('--email is required');

  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const row = (
      await client.query<{ mfa_secret: string | null }>('SELECT mfa_secret FROM users WHERE email = $1', [
        values.email.toLowerCase(),
      ])
    ).rows[0];
    if (!row?.mfa_secret) throw new Error('That user has not started MFA enrolment');
    const secret = decryptSecret(row.mfa_secret, process.env.MFA_ENCRYPTION_KEY!);
    console.log(authenticator.generate(secret));
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
