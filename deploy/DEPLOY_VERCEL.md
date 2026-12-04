# Deploying: web app on Vercel, everything else on one VPS

Step by step, in order. `jbi-platform.example` stands for the platform's
real domain, `203.0.113.10` for the VPS's IPv4 address, and `jbi.example`
is JBI's own domain. Variables are explained in [VERCEL_ENV.md](VERCEL_ENV.md)
(web app) and [VPS_ENV.md](VPS_ENV.md) (VPS).

```
browser ──https──▶ Vercel (Next.js, SSR)  ── /api/*, /oai proxied ──┐
  journal.org, *.jbi-platform.example        server-side fetches ───┤
                                                                      ▼
                                   VPS: Caddy ─ api.jbi-platform.example ─▶ api
                                              ─ files.jbi-platform.example ─▶ MinIO
                                        worker (jobs), postgres, redis, minio
```

The browser only ever talks to the journal's own domain on Vercel, which
proxies `/api/*` and `/oai` to the api. The session cookie is therefore
first-party on each journal's domain, where server-side rendering reads it.

## 0. Before you start

- **Vercel:** a **Pro** team. Hobby is for non-commercial use, and it allows only 50 domains per project.
- **VPS:** Ubuntu 24.04 LTS, 2 vCPU, 4 GB RAM, 80 GB disk, with a public IPv4 address.
- **DNS:** access to the platform domain's DNS, and to `jbi.example`'s.
- **GitHub:** admin rights on the repository, to add secrets and an environment.

## 1. The VPS: first boot

As root, once:

```sh
adduser --disabled-password --gecos '' deploy
usermod -aG sudo deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
# your own key, for you to log in:
echo '<your ssh public key>' >> /home/deploy/.ssh/authorized_keys
chown deploy:deploy /home/deploy/.ssh/authorized_keys && chmod 600 /home/deploy/.ssh/authorized_keys
```

As `deploy`:

```sh
# SSH: keys only, no root
sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
sudo systemctl restart ssh

# Firewall: SSH, HTTP (for the redirect and Let's Encrypt), HTTPS (TCP and QUIC)
sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
sudo ufw --force enable

# Security updates
sudo apt update && sudo apt install -y unattended-upgrades git curl
sudo dpkg-reconfigure -plow unattended-upgrades

# Docker Engine and the Compose plugin (docs.docker.com/engine/install/ubuntu)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker deploy
exit   # log in again so the docker group applies
```

**A read-only deploy key**, so the server can fetch the repository:

```sh
ssh-keygen -t ed25519 -N '' -f ~/.ssh/github_deploy -C 'jbi vps (read-only)'
cat ~/.ssh/github_deploy.pub
```

Add the printed key in GitHub under **Settings → Deploy keys → Add deploy key**. Leave "Allow write access" off. Then:

```sh
cat >> ~/.ssh/config <<'EOF'
Host github.com
  IdentityFile ~/.ssh/github_deploy
  IdentitiesOnly yes
EOF
sudo install -d -o deploy -g deploy /srv/jbi
git clone git@github.com:<owner>/<repo>.git /srv/jbi
cd /srv/jbi
cp deploy/env.production.example .env.production && chmod 600 .env.production
```

Fill in `.env.production` (every `<…>`; see [VPS_ENV.md](VPS_ENV.md)). Generate the secrets:

```sh
openssl rand -hex 32        # WEB_PROXY_SECRET: keep it, it goes to Vercel too
openssl rand -base64 32     # POSTGRES_PASSWORD (URL-encode it inside DATABASE_URL)
openssl rand -hex 12        # S3_ACCESS_KEY_ID
openssl rand -base64 32     # S3_SECRET_ACCESS_KEY
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MFA_ENCRYPTION_KEY
#   or: docker run --rm node:22-alpine node -e "…same…"
```

Leave `VERCEL_TOKEN` and `VERCEL_PROJECT_ID` until step 3. The api will not start in production without them. Set `PLATFORM_HOSTS` and `API_CORS_ORIGIN` with the project's `*.vercel.app` name once you know it, also in step 3.

## 2. DNS

Create these records at the platform domain's DNS provider.

| Name | Type | Value | For |
|---|---|---|---|
| `api.jbi-platform.example` | A | `203.0.113.10` | the api (Caddy, Let's Encrypt) |
| `files.jbi-platform.example` | A | `203.0.113.10` | object storage (galleys, signed links) |
| `jbi-platform.example` | A | `76.76.21.21`, or the value Vercel shows in step 3 | the platform's own pages, on Vercel |
| `www.jbi-platform.example` | CNAME | the project's CNAME, as Vercel shows it (e.g. `cname.vercel-dns.com`) | redirects to the apex |
| `*.jbi-platform.example` | CNAME | the value Vercel shows for the wildcard (e.g. `cname.vercel-dns-0.com`) | every journal's default address `<slug>.jbi-platform.example` |
| `_acme-challenge.jbi-platform.example` | NS | `ns1.vercel-dns.com` and `ns2.vercel-dns.com` (two records) | lets Vercel issue and renew the wildcard certificate |

Notes:
- **Explicit names win over the wildcard.** `api` and `files` stay on the VPS even with `*` pointing at Vercel.
- **The wildcard certificate.** Vercel needs DNS challenges for a wildcard. Either delegate `_acme-challenge` as in the table, keeping your DNS provider, or move the whole domain to Vercel's nameservers and create the `api` and `files` A records in Vercel DNS instead. Use one way or the other, not both.
- **AAAA records.** If the VPS has IPv6, add AAAA records for `api` and `files` too.
- **CAA records.** If the domain has them, they must allow `letsencrypt.org`, which both Caddy and Vercel use.
- **`jbi.example`** (JBI's own domain) and every journal's own domain point at Vercel, not the VPS. Their exact records appear in each journal's admin page once the api has added them to Vercel (step 6).

## 3. Vercel: import the project

1. **Add New → Project →** import the GitHub repository.
2. **Framework Preset:** Next.js (detected).
3. **Root Directory:** `apps/web`. Leave "Include files outside the root directory in the Build Step" on (the default). The web app imports `packages/shared`.
4. **Build and Output Settings:** leave every override **off**. `apps/web/vercel.json` sets them:
   - install: `cd ../.. && pnpm install --frozen-lockfile` (the whole workspace, from the root lockfile);
   - build: `cd ../.. && pnpm --filter @jbi/web... build` (`@jbi/shared` first, then the web app);
   - output: `.next`, server-rendered. There is no static export: Google Scholar reads the `citation_*` tags from the server's HTML.
5. **Environment Variables**, for **Production only**, so previews cannot reach the production api (see [VERCEL_ENV.md](VERCEL_ENV.md)):

   ```
   API_URL=https://api.jbi-platform.example
   WEB_PROXY_SECRET=<the same value as on the VPS>
   NEXT_PUBLIC_SITE_URL=https://jbi-platform.example
   PLATFORM_DOMAIN=jbi-platform.example
   PLATFORM_HOSTS=www.jbi-platform.example,<project>.vercel.app
   PUBLIC_FILES_URL=https://files.jbi-platform.example/jbi-public
   ENABLE_EXPERIMENTAL_COREPACK=1
   ```
6. **Deploy.** The first build finishes, but the site cannot work until the api is up (step 4).
7. **Settings → General:** set Node.js Version to **22.x**. Copy the **Project ID** (`prj_…`), and from the team settings the **Team ID** (`team_…`).
8. **Settings → Functions → Function Region:** choose the region nearest the VPS. Every page makes several calls to the api, so the distance counts.
9. **Settings → Domains:** add
   - `jbi-platform.example`,
   - `www.jbi-platform.example` (set to redirect to `jbi-platform.example`),
   - `*.jbi-platform.example`.

   Use the values Vercel shows for the records in step 2.
10. **Account Settings → Tokens → Create**, scoped to the team, no expiry or a long one. This is `VERCEL_TOKEN`.

Back on the VPS, finish `.env.production`:

```sh
VERCEL_TOKEN=<token>
VERCEL_PROJECT_ID=prj_…
VERCEL_TEAM_ID=team_…            # empty for a personal account
PLATFORM_HOSTS=api.jbi-platform.example,127.0.0.1,localhost,www.jbi-platform.example,<project>.vercel.app
API_CORS_ORIGIN=https://jbi-platform.example,https://www.jbi-platform.example,https://<project>.vercel.app
```

## 4. The first deploy, and the first migration

Validate the Caddyfile once. It has only been checked statically, because Docker could not start containers on the machine where it was written:

```sh
cd /srv/jbi
docker run --rm --env-file .env.production -v "$PWD/deploy/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2.10-alpine caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

Then deploy. `deploy.sh` builds the image, starts Postgres, Redis and MinIO, runs **every migration** (the first run creates the whole schema and JBI's journal), starts the api and the worker, and waits for `/health/ready` both inside the container and through Caddy over TLS:

```sh
deploy/deploy.sh origin/main
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

To run the migrations by hand at any time (`migrate` exits when done):

```sh
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate
```

The first certificate for `api.` and `files.` takes a few seconds once DNS resolves. If `deploy.sh` times out on the TLS check, check DNS for `api.jbi-platform.example` and run it again.

## 5. The platform admin, and JBI's first Journal Manager

The platform admin (holds no journal role). They enrol in two-factor authentication at their first sign-in at `https://jbi-platform.example/login`:

```sh
cd /srv/jbi
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm --no-deps api \
  apps/api/node_modules/.bin/tsx apps/api/src/scripts/create-user.ts \
  --email <address> --password '<long passphrase>' --given <given> --family <family> \
  --orcid <ORCID iD> --affiliation '<affiliation>' --country PK \
  --role platform_admin
```

JBI's Journal Manager and Editor-in-Chief (the same command with `--journal jbi --role journal_manager --role editor_in_chief`) sign in at `https://jbi.example/login` once step 6 is done. Everyone else is invited from the admin portal.

## 6. Journals' own domains (JBI's `jbi.example` first)

- **New domains.** When a journal's admin adds a domain (Admin → Plan and domains), the api adds it to the Vercel project. The page then shows the records to create: a **TXT** record proving the domain is theirs, when Vercel asks for one, and an **A** record (apex) or **CNAME** (subdomain) pointing it at Vercel. The worker checks every 10 minutes until Vercel reports it verified and routed. **Verify** checks at once.
- **JBI's real domain.** The migrations seed JBI on **`jbi.example`**, a reserved name that never resolves (migration 020). Elsewhere in this guide, `jbi.example` stands for JBI's real domain.
  1. Sign in as the platform admin and open **Platform → Journals → jbi → Domains**.
  2. **Add a domain**, giving JBI's real domain. The api adds it to the Vercel project.
  3. Create the records the page shows at the domain's DNS provider. Typically these are A `@` → `76.76.21.21` and CNAME `www` → the project's CNAME, plus a TXT record if Vercel asks for one.
  4. Press **Verify**, or wait: the worker checks every 10 minutes.
  5. Once it shows **verified**, use **Make primary**, then **Remove** `jbi.example`.

  Add the `www.` name the same way if readers use it. Until then, the worker also tries `jbi.example` with Vercel; it stays unverified, which is harmless.
- **Do this before go-live.** Links, DOIs' resource URLs and OAI identifiers (`oai:<domain>:<slug>`) all follow the primary domain. `scripts/preflight.ts` fails while an open journal's primary domain is still a reserved name.
- **Until DNS is moved.** The real domain keeps serving whatever it serves now until its A record points at Vercel.

## 7. GitHub Actions: deploy on every push to main

On the VPS, a key that CI uses to log in as `deploy`:

```sh
ssh-keygen -t ed25519 -N '' -f ~/ci_deploy -C 'github actions → jbi vps'
cat ~/ci_deploy.pub >> ~/.ssh/authorized_keys
cat ~/ci_deploy          # the private key: paste it into VPS_SSH_KEY, then:
rm ~/ci_deploy ~/ci_deploy.pub
ssh-keyscan -t ed25519 api.jbi-platform.example   # the line for VPS_KNOWN_HOSTS (scan the same name you put in VPS_HOST)
```

In GitHub, go to **Settings → Environments → New environment** and name it `production`. Optionally, add yourself as a required reviewer, so that every deploy waits for your approval. In that environment, add these secrets:

| Secret | Value |
|---|---|
| `VPS_HOST` | `api.jbi-platform.example` (or the IP) |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | the private key printed above |
| `VPS_KNOWN_HOSTS` | the `ssh-keyscan` line. Optional, but without it CI trusts whatever key the host presents on each run. |

If the repository is not at `/srv/jbi`, set the variable `VPS_PATH` there too.

Then turn the deploy on: **Settings → Secrets and variables → Actions → Variables → New repository variable**, with `DEPLOY_TO_VPS` set to `true`. Without it the deploy job is skipped, which is right for the free layout (`DEPLOY_FREE.md`), where Render deploys the api.

From then on, every push to `main` runs typecheck, lint, the full test suite, the web build, the migration dry-run and the restore drill. When all of them pass, CI runs `deploy/deploy.sh <commit>` on the VPS over SSH. Vercel builds and deploys the web app from the same push by itself.

**The order matters.** Vercel goes live within minutes of the push. The api follows after CI, about 10 to 15 minutes later. During that gap, the new web app talks to the old api. Make api changes backward-compatible (add before you remove), or land the api change in an earlier push than the web change that uses it. To make the web app wait for the api instead, do both of these:
- turn off **Settings → Git → "Automatically deploy production on push"**;
- create a **Deploy Hook**, and add a `curl -X POST <hook URL>` step after `deploy.sh` in the `deploy` job.

## 8. Verify

```sh
D=jbi-platform.example

# The api, through Caddy
curl -sI http://api.$D/health | head -1                   # 308 → https
curl -s  https://api.$D/health/ready                       # {"status":"ok",…,"migration":19}
curl -sI https://api.$D/health | grep -i strict-transport  # HSTS
curl -s -o /dev/null -w '%{http_code}\n' https://api.$D/public/journal -H 'X-JBI-Host: jbi.example'
#   → 404: without the secret the api ignores X-JBI-Host (and names no journal on its own host)

# The web app on Vercel, and its proxy to the api
curl -s  https://$D/api/health                             # {"status":"ok",…} through Vercel
curl -sI https://$D/ | grep -iE 'strict-transport|content-security'
curl -s  https://jbi.example/api/public/journal            # {"slug":"jbi",…}
curl -s 'https://jbi.example/oai?verb=Identify' | head -5  # OAI-PMH through the proxy
curl -s  https://jbi.example/articles/<published slug> | grep -c 'name="citation_'   # >0: SSR tags in the HTML

# A journal's default subdomain (the wildcard)
curl -s  https://<slug>.$D/api/public/journal              # that journal, not JBI

# CORS: journals' domains allowed with credentials, others not
curl -s -o /dev/null -D - -X OPTIONS https://api.$D/auth/login \
  -H 'Origin: https://jbi.example' -H 'Access-Control-Request-Method: POST' | grep -i access-control-allow
curl -s -o /dev/null -D - -X OPTIONS https://api.$D/auth/login \
  -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST' | grep -ci access-control-allow-origin   # 0

# Object storage: the public bucket reads anonymously, the private one never
#   (a galley's URL is on its article page, "PDF"; the bucket itself cannot be listed)
curl -s -o /dev/null -w '%{http_code}\n' '<galley URL from an article page>'   # 200, no signature
curl -s -o /dev/null -w '%{http_code}\n' https://files.$D/jbi-private/anything  # 403

# The containers, and the worker's schedules
docker compose -f docker-compose.prod.yml --env-file .env.production ps
docker compose -f docker-compose.prod.yml --env-file .env.production logs worker | grep 'jobs started'
```

In the browser:
- sign in at `https://jbi.example/login` and complete two-factor authentication;
- open a submission's file;
- check that `/admin/billing` lists the domains with their state.

## 9. Roll back

**The api side (VPS).**
- **Automatic.** If the new release never passes `/health/ready`, `deploy.sh` starts the previous image again and exits 1. CI shows the failure.
- **By hand, to any earlier commit:**

  ```sh
  cd /srv/jbi && deploy/deploy.sh <earlier commit sha>
  ```

- **Instantly, to an image still on the server** (the five newest are kept). See them with `docker image ls jbi`, then:

  ```sh
  JBI_VERSION=<12-character tag> docker compose -f docker-compose.prod.yml --env-file .env.production \
    up -d --no-build --no-deps api worker
  echo <full sha> > .deploy/current
  ```

- **Migrations are never rolled back.** They are additive, so an older release runs on the newer schema. That is why a rollback starts api and worker with `--no-deps`: the older build's migrate step would refuse a schema it does not fully know. Restoring data is a backup restore (`scripts/restore-drill.sh` shows the procedure).

**The web app (Vercel).**
- Go to **Deployments**, open the last good production deployment, and choose **⋯ → Instant Rollback** (or run `vercel rollback <deployment URL>`).
- Afterwards, Vercel stops promoting new pushes to production automatically; the project shows a banner while this is so. Promote a deployment, or undo the rollback, once the fix is in.

**Both.** If a web change needs an api change, roll back the web app first, then the api.

## 10. Rotating `WEB_PROXY_SECRET` without downtime

The api accepts several secrets, comma-separated:

1. On the VPS, set `WEB_PROXY_SECRET=<new>,<old>` in `.env.production` and run `deploy/deploy.sh`.
2. In Vercel, set `WEB_PROXY_SECRET=<new>` and redeploy (Deployments → ⋯ → Redeploy).
3. On the VPS, set `WEB_PROXY_SECRET=<new>` and run `deploy/deploy.sh`.

## The older layout

Everything on the VPS, with Caddy issuing journals' certificates on demand (`DOMAIN_PROVIDER=caddy`), is kept in `deploy/self-hosted/` and described in [README.md](README.md).
