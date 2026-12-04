# Environment variables for the VPS (`.env.production`)

These are for everything on the VPS: the api, the jobs worker, the migration
runner, Caddy, Postgres, Redis and MinIO. Start from
`deploy/env.production.example`, which has every variable in this order:

```sh
cp deploy/env.production.example .env.production && chmod 600 .env.production
```

The api refuses to start if a value is missing or malformed, and names each
problem. `docker compose -f docker-compose.prod.yml --env-file .env.production logs api`
shows them. The web app's variables are in `VERCEL_ENV.md`.

`jbi-platform.example` stands for the platform's real domain throughout.

## Domains and hosts

| Variable | Example | What it is |
|---|---|---|
| `API_DOMAIN` | `api.jbi-platform.example` | The api's public name. Caddy obtains its certificate. Vercel's `API_URL` is `https://` + this. |
| `FILES_DOMAIN` | `files.jbi-platform.example` | Object storage, through Caddy: public galleys and signed links to private files. |
| `ACME_EMAIL` | `ops@…` | Let's Encrypt account address (certificate expiry warnings). |
| `PLATFORM_DOMAIN` | `jbi-platform.example` | The platform's own domain: `/platform` and `/start` are here, and each journal's default address is `<slug>.jbi-platform.example`. A journal cannot add an address under it. |
| `PLATFORM_HOSTS` | `api.jbi-platform.example,127.0.0.1,localhost,www.jbi-platform.example,jbi-web.vercel.app` | Hosts that are the platform, not a journal. They must include `API_DOMAIN`, `127.0.0.1` (where the containers' health checks ask), the `www` name and the Vercel production URL. The api answers 404 on any host that is neither a platform host nor a journal's domain. |
| `DEFAULT_JOURNAL` | *(empty)* | Empty in production: on a platform host, the journal must be named with `?journal=`. |
| `SERVER_IPS` | *(empty)* | Only for `DOMAIN_PROVIDER=caddy`: this server's public IPv4 addresses, which a journal's A record must point at. |

## The web app on Vercel

| Variable | Example | What it is |
|---|---|---|
| `WEB_PROXY_SECRET` | `openssl rand -hex 32` | **The same value as in Vercel.** At least 32 characters; the api refuses to start in production without it. A request that presents it may name the journal's host (`X-JBI-Host`) and the visitor's address (`X-JBI-Client-IP`). Without it, every request would look like it came from Vercel's servers: the api could not tell which journal was being asked for, and the rate limits would treat every visitor as one. Rotate it on both sides at once (see `DEPLOY_VERCEL.md`). |
| `DOMAIN_PROVIDER` | `vercel` | `vercel`: when a journal adds its own domain, the api adds it to the Vercel project. It then shows the journal's admin the TXT and A/CNAME records to create, and checks every 10 minutes until Vercel reports the domain verified and routed. `caddy`: the self-hosted layout (`deploy/self-hosted/`). |
| `VERCEL_TOKEN` | — | A Vercel access token (Account Settings → Tokens), scoped to the team that owns the project. Required with `DOMAIN_PROVIDER=vercel`. |
| `VERCEL_PROJECT_ID` | `prj_…` | Project → Settings → General → Project ID. Required with `DOMAIN_PROVIDER=vercel`. |
| `VERCEL_TEAM_ID` | `team_…` | Team → Settings → General → Team ID. Empty for a personal account. |
| `VERCEL_API_URL` | `https://api.vercel.com` | Changed only by tests. |

## Browser-facing settings

| Variable | Example | What it is |
|---|---|---|
| `WEB_URL` | `https://jbi-platform.example` | The platform's own pages, for links in emails. A journal's emails link to its own domain. |
| `API_CORS_ORIGIN` | `https://jbi-platform.example,https://www.jbi-platform.example,https://jbi-web.vercel.app` | The web app's origins, comma-separated. CORS (with credentials) also allows every `*.jbi-platform.example` and every journal's own domain, looked up per request. The CSRF check accepts these origins and the request's journal's own domains. |
| `COOKIE_SAMESITE` | `lax` | The session cookie's `SameSite`. **Keep `lax`.** The browser never calls the api's host directly: it calls `/api/*` on the journal's own domain, and the web app proxies the call. So the cookie is first-party on that domain, which is the only place server-side rendering can read it. `none` (always with `Secure`) only helps a browser calling `API_DOMAIN` directly, cross-site. Safari and Firefox block or partition such third-party cookies on journals' own domains, and server-side rendering would not see them. |
| `COOKIE_DOMAIN` | *(empty)* or `.jbi-platform.example` | Optional. A parent domain for the cookie, so one sign-in covers all `*.jbi-platform.example` journals. It is applied only when the request's host is under it, so a journal's own domain always gets a host-only cookie. Leave it empty unless you want that sharing: each journal's subdomain then shares one session. |

## Database, Redis

| Variable | Example | What it is |
|---|---|---|
| `POSTGRES_USER` / `POSTGRES_DB` | `jbi` | Created on the first start of the `postgres` volume. |
| `POSTGRES_PASSWORD` | `openssl rand -base64 32` | Set once. It is not read again after the volume exists. |
| `DATABASE_URL` | `postgres://jbi:<password, URL-encoded>@postgres:5432/jbi` | Encode `/`, `+` and `=` in the password (`%2F`, `%2B`, `%3D`). |
| `REDIS_URL` | `redis://redis:6379` | BullMQ (the worker's schedules) and the rate limits. |

## Object storage (MinIO, or any S3)

| Variable | Example | What it is |
|---|---|---|
| `S3_ENDPOINT` | `https://files.jbi-platform.example` | The same URL browsers use, so signed links work for both. Inside the compose network that name resolves to Caddy. |
| `S3_REGION` | `us-east-1` | Any value for MinIO. |
| `S3_ACCESS_KEY_ID` | `openssl rand -hex 12` | Also MinIO's root user. |
| `S3_SECRET_ACCESS_KEY` | `openssl rand -base64 32` | Also MinIO's root password. |
| `S3_FORCE_PATH_STYLE` | `true` | `true` for MinIO. |
| `S3_BUCKET_PRIVATE` | `jbi-private` | Manuscripts and review files. Never publicly readable; `minio-init` sets it to private. |
| `S3_BUCKET_PUBLIC` | `jbi-public` | Galleys and board photos. Anonymous reads, as Google Scholar requires. |
| `PUBLIC_FILES_URL` | `https://files.jbi-platform.example/jbi-public` | The public bucket as readers reach it. Galley links are built from it. The same value goes to Vercel (for the content security policy). |

## Email

| Variable | Example | What it is |
|---|---|---|
| `SMTP_ENABLED` | `true` | Must be `true` in production. |
| `SMTP_HOST` / `SMTP_PORT` | provider's / `587` | The relay. |
| `SMTP_SECURE` | `false` | `true` only for implicit TLS on port 465. On 587, STARTTLS is used. |
| `SMTP_USER` / `SMTP_PASSWORD` | provider's | The relay's credentials. |
| `MAIL_FROM` | `noreply@<a domain you control>` | The sender. The domain's SPF and DKIM records must name the provider, or mail lands in spam. |

## Crossref

| Variable | Example | What it is |
|---|---|---|
| `DOI_PREFIX` | `10.XXXXX` | Keep the placeholder until Crossref assigns the prefix (CLAUDE.md). The schema refuses to deposit it. |
| `CROSSREF_SANDBOX` | `true` / `false` | `false` only on the production server, with production credentials. Staging uses `true` and sandbox credentials. Test DOIs never go to Crossref production. |
| `CROSSREF_USERNAME` / `CROSSREF_PASSWORD` | — | Empty: deposits are refused as "not configured", and nothing is sent. |
| `CROSSREF_DEPOSITOR_NAME` | `Journal of Bioscience Integration` | Named in each deposit. |
| `CROSSREF_DEPOSITOR_EMAIL` | a monitored address | Where Crossref mails deposit results. |
| `PUBLISH_GATE_SKIP_DEPOSITS` | `false` | Must be `false` in production; the api refuses to start otherwise. |

## Stripe

| Variable | Example | What it is |
|---|---|---|
| `STRIPE_SECRET_KEY` | *(empty)* or `sk_live_…` | Empty: manual billing (the platform admin sets each journal's status). A live key is refused outside production. |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | Required with a key. The webhook endpoint is `https://api.jbi-platform.example/platform/billing/webhook`. |
| `STRIPE_API_URL` | `https://api.stripe.com` | Changed only by tests. |

## The api process

| Variable | Example | What it is |
|---|---|---|
| `NODE_ENV` | `production` | Turns on the production checks above, Secure cookies, and links on journals' own domains. |
| `API_PORT` | `4000` | Inside the container. Caddy proxies to it. |
| `MFA_ENCRYPTION_KEY` | 32 random bytes, base64 | Encrypts TOTP secrets at rest. **Never change it once staff have enrolled**: their authenticators would stop working. Keep a copy offline. |
| `JOBS_ENABLED` | `true` | The master switch for the scheduled jobs (`false` only in tests). |
| `RUN_WORKER_IN_PROCESS` | *(set by compose)* | Whether this process runs the job workers. `docker-compose.prod.yml` sets it per service: `false` for `api`, `true` for `worker`. One worker is enough. More do no harm: BullMQ runs each schedule once. |
| `RATE_LIMIT_ENABLED` | `true` | Cannot be `false` in production. |
