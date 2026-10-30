import { migrate, pool } from './db';
import { seed } from './seed';

(async () => {
  await migrate();
  await seed();
  await pool.end();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
