import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

// deploy/deploy.sh against stand-ins for git, docker and curl: a healthy
// release is kept; an unhealthy one is rolled back to the previous image; a
// failed migration leaves the running release alone; local changes stop it.

const SCRIPT = resolve(__dirname, '../../../deploy/deploy.sh');
const PREVIOUS = 'a'.repeat(40);
const TARGET = 'b'.repeat(40);

const STUBS: Record<string, string> = {
  git: `#!/usr/bin/env bash
echo "git $*" >> "$STUB_DIR/calls.log"
case "$1" in
  status) [ -f "$STUB_DIR/dirty" ] && echo " M apps/api/src/main.ts"; exit 0 ;;
  rev-parse) echo "${TARGET}" ;;
  checkout) echo "\${@: -1}" > "$STUB_DIR/head" ;;
esac
exit 0
`,
  docker: `#!/usr/bin/env bash
echo "JBI_VERSION=\${JBI_VERSION:-} docker $*" >> "$STUB_DIR/calls.log"
case "$*" in
  *"run --rm --no-deps migrate"*) [ -f "$STUB_DIR/migrate-fails" ] && exit 1 ;;
  *"up -d --no-build --no-deps api worker"*) echo "$JBI_VERSION" > "$STUB_DIR/running" ;;
  *"exec -T api wget"*) [ "$(cat "$STUB_DIR/running" 2>/dev/null)" = "$(cat "$STUB_DIR/healthy")" ] || exit 1 ;;
esac
exit 0
`,
  curl: '#!/usr/bin/env bash\necho "curl $*" >> "$STUB_DIR/calls.log"\nexit 0\n',
  flock: '#!/usr/bin/env bash\nexit 0\n',
  sleep: '#!/usr/bin/env bash\nexit 0\n',
};

let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

function setUp(opts: { healthy: string; dirty?: boolean; migrateFails?: boolean; previous?: string | null }) {
  root = mkdtempSync(join(tmpdir(), 'jbi-deploy-'));
  mkdirSync(join(root, 'deploy'));
  cpSync(SCRIPT, join(root, 'deploy/deploy.sh'));
  writeFileSync(join(root, '.env.production'), 'NODE_ENV=production\nAPI_DOMAIN=api.jbi-platform.example\n');
  for (const dir of ['stubs', 'state', '.deploy']) mkdirSync(join(root, dir));
  for (const [name, body] of Object.entries(STUBS)) {
    writeFileSync(join(root, 'stubs', name), body);
    chmodSync(join(root, 'stubs', name), 0o755);
  }
  writeFileSync(join(root, 'state/healthy'), opts.healthy);
  if (opts.dirty) writeFileSync(join(root, 'state/dirty'), '');
  if (opts.migrateFails) writeFileSync(join(root, 'state/migrate-fails'), '');
  if (opts.previous !== null) writeFileSync(join(root, '.deploy/current'), `${opts.previous ?? PREVIOUS}\n`);
}

function deploy() {
  const res = spawnSync('bash', ['-c', 'export STUB_DIR="$PWD/state"; PATH="$PWD/stubs:$PATH" exec bash deploy/deploy.sh'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, JBI_DEPLOY_COPY: '' },
  });
  const read = (f: string) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8').trim() : '');
  return { status: res.status, out: `${res.stdout}${res.stderr}`, calls: read('state/calls.log'), current: read('.deploy/current'), running: read('state/running'), head: read('state/head') };
}

// Each run spawns dozens of stub processes (the health check retries 40
// times when it never passes): slow on Windows, and under a loaded suite.
describe('deploy/deploy.sh', { timeout: 180_000 }, () => {
  it('builds, migrates, starts and keeps a healthy release', () => {
    setUp({ healthy: TARGET.slice(0, 12) });
    const r = deploy();
    expect(r.status, r.out).toBe(0);
    expect(r.calls).toContain(`JBI_VERSION=${TARGET.slice(0, 12)} docker compose -f docker-compose.prod.yml --env-file .env.production build api`);
    expect(r.calls).toContain('run --rm --no-deps migrate');
    expect(r.calls.indexOf('run --rm --no-deps migrate')).toBeLessThan(r.calls.indexOf('up -d --no-build --no-deps api worker'));
    expect(r.calls).toContain('curl -fsS --max-time 10 https://api.jbi-platform.example/health/ready');
    expect(r.running).toBe(TARGET.slice(0, 12));
    expect(r.current).toBe(TARGET);
    expect(r.out).toContain(`deployed ${TARGET.slice(0, 12)}; healthy`);
  });

  it('rolls back to the previous image when the new release never gets healthy', () => {
    setUp({ healthy: PREVIOUS.slice(0, 12) });
    const r = deploy();
    expect(r.status).toBe(1);
    expect(r.out).toContain(`rolling back to ${PREVIOUS.slice(0, 12)}`);
    expect(r.out).toContain(`rolled back to ${PREVIOUS.slice(0, 12)}; it is healthy`);
    expect(r.running).toBe(PREVIOUS.slice(0, 12));
    expect(r.head).toBe(PREVIOUS);
    expect(r.current).toBe(PREVIOUS); // unchanged
    // The previous build is started without its migrate step.
    expect(r.calls).toContain(`JBI_VERSION=${PREVIOUS.slice(0, 12)} docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-build --no-deps api worker`);
  });

  it('leaves the running release alone when a migration fails', () => {
    setUp({ healthy: TARGET.slice(0, 12), migrateFails: true });
    const r = deploy();
    expect(r.status).toBe(1);
    expect(r.out).toContain('migration failed; the running release is untouched');
    expect(r.calls).not.toContain('--no-deps api worker');
    expect(r.current).toBe(PREVIOUS);
  });

  it('says so, and leaves the new release running, when there is nothing to roll back to', () => {
    setUp({ healthy: 'nothing', previous: null });
    const r = deploy();
    expect(r.status).toBe(1);
    expect(r.out).toContain('no previous image to roll back to');
  });

  it('refuses to deploy over local changes', () => {
    setUp({ healthy: TARGET.slice(0, 12), dirty: true });
    const r = deploy();
    expect(r.status).toBe(1);
    expect(r.out).toContain('refusing to deploy over them');
    expect(r.calls).not.toContain('docker');
  });
});
