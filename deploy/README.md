# Deploying JBI to a VPS: the self-hosted layout

> **The default deployment is now the web app on Vercel and the rest on a VPS.**
> Follow [DEPLOY_VERCEL.md](DEPLOY_VERCEL.md) (with [VERCEL_ENV.md](VERCEL_ENV.md)
> and [VPS_ENV.md](VPS_ENV.md)). This page describes the older layout, with
> everything on one VPS and Caddy obtaining each journal domain's certificate
> on demand. It is kept for `DOMAIN_PROVIDER=caddy`. For it, `.env.production`
> also needs `DOMAIN_PROVIDER=caddy` and a `WEB_PROXY_SECRET` (the api requires
> one in production), plus `NEXT_PUBLIC_SITE_URL` and `API_URL=http://api:4000`
> for the web container.

The same steps serve production (`jbi.example`) and the beta
(`beta.jbi.example`); only `.env.production` differs. Production and beta
are separate servers (DELIVERY_PLAN Phase 7).

What runs: one Docker Compose project (`deploy/self-hosted/docker-compose.yml`).

- **Caddy** handles TLS, redirects HTTP to HTTPS and sends HSTS. It is the
  only service with published ports.
- **web** is Next.js and **api** is NestJS. Both run from one image built
  from the repository's `Dockerfile`.
- **migrate** is a one-shot job that runs before the api starts.
- **postgres**, **redis** and **minio** hold the data.

## 1. The server

- **Size:** Ubuntu 24.04 LTS, 2 vCPU, 4 GB RAM, 80 GB disk. The ceiling is
  30 concurrent users (REQUIREMENTS §6).
- **SSH:** log in as a sudo user with key-only SSH, never as root:

  ```sh
  sudo sed -i 's/^#\?PasswordAuthentication .*/PasswordAuthentication no/; s/^#\?PermitRootLogin .*/PermitRootLogin no/' /etc/ssh/sshd_config
  sudo systemctl restart ssh
  ```
- **Firewall:**

  ```sh
  sudo ufw allow OpenSSH && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp && sudo ufw allow 443/udp
  sudo ufw enable
  ```
- **Automatic security updates:**
  `sudo apt install -y unattended-upgrades && sudo dpkg-reconfigure -plow unattended-upgrades`
- **Docker Engine and the Compose plugin**, from Docker's apt repository
  (docs.docker.com/engine/install/ubuntu). Then
  `sudo usermod -aG docker $USER` and log in again.

## 2. DNS

Point these A (and AAAA, if the server has IPv6) records at the server
before starting. Caddy needs them to obtain certificates.

| Name | Points to |
| --- | --- |
| `jbi.example` | the server |
| `www.jbi.example` | the server (redirects to `jbi.example`) |
| `files.jbi.example` | the server (galleys and signed file links) |

For beta, use `beta.jbi.example` and `files.beta.jbi.example`.

## 3. Configuration

```sh
git clone <repository URL> /srv/jbi && cd /srv/jbi
cp deploy/env.production.example .env.production
chmod 600 .env.production
```

Fill in every `<…>` value in `.env.production`:

- **Secrets:** generate each with the command written next to it. Never
  reuse a development value.
- **Domains:** for beta, set `SITE_DOMAIN=beta.jbi.example`,
  `FILES_DOMAIN=files.beta.jbi.example`, and the matching
  `WEB_URL`/`API_CORS_ORIGIN`/`NEXT_PUBLIC_SITE_URL`/`S3_ENDPOINT`/`PUBLIC_FILES_URL`.
- **Crossref:** production uses `CROSSREF_SANDBOX=false` and the production
  credentials. Beta uses `CROSSREF_SANDBOX=true` and sandbox credentials
  only; test DOIs are never deposited to Crossref production (CLAUDE.md).
- **Real values:** the api refuses to start if any value is missing or
  malformed. ISSNs, the publisher's name and street address, and the contact
  email are not here. They are journal settings, entered in the admin portal
  (step 6).

## 4. Start

The Caddyfile has only been checked statically; validate it once on the
server before the first start:

```sh
docker run --rm --env-file .env.production \
  -v "$PWD/deploy/self-hosted/Caddyfile:/etc/caddy/Caddyfile:ro" caddy:2.10-alpine \
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
```

Then:

```sh
docker compose -f deploy/self-hosted/docker-compose.yml --env-file .env.production up -d --build
docker compose -f deploy/self-hosted/docker-compose.yml --env-file .env.production ps
```

`migrate` runs every pending migration and exits; `api` starts after it
succeeds. Check:

```sh
curl -sI http://jbi.example | head -3                  # 308 to https
curl -sI https://jbi.example | grep -i strict-transport # HSTS
curl -s https://jbi.example/api/health                  # {"status":"ok",...}
curl -s 'https://jbi.example/oai?verb=Identify' | head
```

## 5. The first Journal Manager

```sh
docker compose -f deploy/self-hosted/docker-compose.yml --env-file .env.production run --rm api \
  apps/api/node_modules/.bin/tsx apps/api/src/scripts/create-user.ts \
  --email <address> --password '<long passphrase>' --given <given> --family <family> \
  --orcid <ORCID iD> --affiliation '<affiliation>' --country PK \
  --role journal_manager --role editor_in_chief
```

They enrol in two-factor authentication at first sign-in. Every other user
is created from the admin portal.

## 6. Real values, then the preflight

Enter the following in Admin → Configuration → Settings:

- the ISSNs (online and print);
- the publisher's name, street address and city;
- the contact email;
- the funding source.

Then replace `DOI_PREFIX` in `.env.production` with the prefix Crossref
assigned, and restart the api. Before go-live, run:

```sh
docker compose -f deploy/self-hosted/docker-compose.yml --env-file .env.production run --rm api \
  apps/api/node_modules/.bin/tsx scripts/preflight.ts
```

It fails while any `0000-0000`, `10.XXXXX`, `[Publisher` or `[Street`
remains in the code, the database or the environment. `/admin/compliance`
must be green, apart from items checked by hand.

## 7. Backups

Run nightly from the host's crontab (`crontab -e`). This makes a local copy
(a database dump and both buckets) and keeps the last 14:

```cron
30 2 * * * cd /srv/jbi && set -a && . ./.env.production && set +a && \
  TOOLS_IN_DOCKER=1 DOCKER_NETWORK=jbi_default \
  DATABASE_URL="postgres://$POSTGRES_USER:$POSTGRES_PASSWORD@postgres:5432/$POSTGRES_DB" \
  S3_ENDPOINT=http://minio:9000 BACKUP_DIR=/srv/backups \
  bash scripts/backup.sh >> /var/log/jbi-backup.log 2>&1
```

**Then copy the backup off the server.** A backup on the same disk is not a
backup. Add a second line with whichever off-site target is chosen, for
example `rclone sync /srv/backups remote:jbi-backups` or `rsync -a
/srv/backups/ backup-host:/jbi/`. Check weekly that the copy landed
(Phase 8).

**Restore drill.** CI runs it on every build. Run it quarterly onto a fresh
VPS (Phase 8):

1. Install as in steps 1–4, with no data.
2. Copy a backup directory across.
3. Restore it:

   ```sh
   docker compose -f deploy/self-hosted/docker-compose.yml --env-file .env.production stop api web
   TOOLS_IN_DOCKER=1 DOCKER_NETWORK=jbi_default \
     DATABASE_URL=postgres://…@postgres:5432/<an empty database> S3_ENDPOINT=http://minio:9000 \
     bash scripts/restore.sh /path/to/jbi-<stamp>
   ```

4. Start everything again, and confirm the journal loads and an article page
   renders.

`scripts/restore-drill.sh` performs the same check automatically against a
scratch database.

## 8. Updating

```sh
cd /srv/jbi && git pull
docker compose -f deploy/self-hosted/docker-compose.yml --env-file .env.production up -d --build
```

Migrations run first, every time. They are additive (CLAUDE.md), so the old
api keeps working while the new one starts.

## Notes

- **Rate limits** count per client address. Caddy routes `/api` straight to
  the api, so the api sees the real address (`trust proxy` 1). Do not put
  another proxy in front without raising that number.
- **Next's image optimiser** is refused at Caddy (`/_next/image`). The site
  does not use it, and it has carried remote-code-execution advisories.
- **Logs:** `docker compose … logs -f api`. Caddy writes JSON access logs to
  stdout.
