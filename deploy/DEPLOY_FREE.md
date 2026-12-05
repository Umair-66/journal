# Deploying for free: Vercel + Supabase + Brevo

The whole platform, with no server of your own and no card on file:

| Part | Where | Free tier |
|---|---|---|
| Web app (Next.js) | **Vercel** project `journal` (`journal-three-khaki.vercel.app`) | Hobby |
| Api | **Vercel** project `jbi-api`: serverless functions from `apps/api` | Hobby |
| Migrations | the `jbi-api` build, through Supabase's session pooler | |
| Scheduled jobs | **Vercel Cron**, daily, calling `/internal/cron` | Hobby: once a day |
| Postgres | **Supabase**, through its transaction pooler | Free project |
| Object storage | **Supabase Storage**, through its S3 protocol. Browsers upload straight to it. | Free project, 1 GB |
| Email | **Brevo** SMTP relay | 300 messages a day |

No Redis is needed on this path (`QUEUE_DRIVER=none`). No DNS is needed yet.

Other places the api can run:
- Render's free instance, which needs a card on file (step 4b), using Upstash for Redis (step 2).
- A Hugging Face Docker Space, which needs PRO.
- The self-hosted VPS (Caddy, MinIO, a separate worker, `docker-compose.prod.yml`), in [DEPLOY_VERCEL.md](DEPLOY_VERCEL.md). [Moving to a VPS](#moving-to-a-vps) at the end says what changes.

```
browser ── https ──▶ Vercel "journal"  (journal-three-khaki.vercel.app)
   │                   │  /api/*, /oai, server-side rendering
   │                   ▼
   │                 Vercel "jbi-api"  (one function per request; Cron daily → /internal/cron)
   │                   ├──▶ Supabase Postgres   (transaction pooler :6543, pool of 1, TLS)
   │                   ├──▶ Supabase Storage    (S3 protocol: reads, scrubbed writes, signed links)
   │                   └──▶ Brevo SMTP relay    (port 2525, STARTTLS, sent before the response)
   └── PUT (presigned) ──▶ Supabase Storage   (uploads go straight to storage: function bodies stop at 4.5 MB)
```

## 1. Supabase: database and storage

1. On [supabase.com](https://supabase.com), create a **New project**:
   - choose a strong **database password** and keep it;
   - set **Region** to *Southeast Asia (Singapore)*, next to Render's Singapore region.
2. **The database URL.**
   - Open **Connect** (top bar) → **Connection string** → **Session pooler** (not "Direct connection"). The direct connection is IPv6-only on the free plan, and Render cannot reach IPv6.
   - Copy it. It looks like `postgresql://postgres.<ref>:[YOUR-PASSWORD]@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres`.
   - Put your password in, and add `?sslmode=require&uselibpqcompat=true` at the end. This is `DATABASE_URL`.

   > `uselibpqcompat=true` gives `sslmode=require` its standard meaning: the connection is encrypted, but the certificate is not checked against a CA. Without it, node-postgres checks the certificate, Supabase's chain fails the check, and the api cannot connect.
3. **Storage buckets.** Under **Storage → New bucket**, create:
   - `jbi-private`, with **Public bucket** off (manuscripts and review files);
   - `jbi-public`, with **Public bucket** on (galleys and board photos, which Google Scholar must read without signing in).
4. **S3 access.** Under **Project Settings → Storage → S3 Connection**:
   - copy the **Endpoint** (`https://<ref>.storage.supabase.co/storage/v1/s3`) and the **Region** (`ap-southeast-1`);
   - under **S3 Access Keys → New access key**, copy the **Access key ID** and the **Secret access key**. The secret is shown once.
5. **The public bucket's address:** `https://<ref>.supabase.co/storage/v1/object/public/jbi-public`. This is `PUBLIC_FILES_URL`. `<ref>` is the project's reference, the subdomain in the project's URL.

## 2. Upstash: Redis (only for Render or a server)

Not needed on the Vercel path, where `QUEUE_DRIVER=none`.

1. On [upstash.com](https://upstash.com), go to **Redis → Create database**:
   - Region **ap-southeast-1 (Singapore)**;
   - TLS on (the default);
   - free plan.
2. On the database page, under **Connect** (the "Redis" / ioredis tab, not "REST"), copy the URL that starts with `rediss://default:…@….upstash.io:6379`. This is `REDIS_URL`.

## 3. Brevo: email

1. On [brevo.com](https://www.brevo.com), go to **Senders, domains & dedicated IPs → Senders → Add a sender**. Use the address mail should come from, and confirm it from the email Brevo sends. This is `MAIL_FROM`. A sender on your own domain is delivered far better than a Gmail address. When the domain exists, verify it under **Domains** (SPF, DKIM).
2. Go to **SMTP & API → SMTP**:
   - **SMTP login** is the login shown there (it ends in `@smtp-brevo.com`). This is `SMTP_USER`.
   - **Generate a new SMTP key**. This is `SMTP_PASS`. It is not the API key.
3. **Port: 2525.** Render's free instances block outbound SMTP on ports 25, 465 and 587. Brevo also listens on 2525 and offers STARTTLS there, and the api requires STARTTLS in production. (This was checked against `smtp-relay.brevo.com:2525`: it upgrades to TLS, then asks for the login.)

## 4. Vercel: the api as serverless functions (the free path)

`apps/api` runs as one Vercel function:
- **`apps/api/api/index.ts`** hands each request to the Nest application built in `dist/`. `src/serverless.ts` boots it once per function instance.
- **`apps/api/vercel.json`** does the rest:
  - it rewrites every path to that function (region Singapore, `sin1`; at most 60 s a request);
  - its build installs the workspace and builds the api with `@jbi/shared`;
  - its build also runs the database migrations through `MIGRATION_DATABASE_URL`;
  - its Cron calls `/internal/cron` every day at 03:00 UTC.

On a function the api differs from the server build in four ways:
- **Scheduled work:** `QUEUE_DRIVER=none`, so no Redis. Vercel Cron calls `GET /internal/cron` with `Authorization: Bearer <CRON_SECRET>`, and every job runs once, in turn. Hobby allows one run a day, so reminders and Crossref deposits run daily, not hourly.
- **Database:** `DATABASE_POOL_MAX=1`, through Supabase's transaction pooler on 6543. The api uses no named prepared statements and no session state, so the pooler is safe. Migrations need a real session, so the build runs them through the session pooler on 5432.
- **Uploads:** `UPLOADS_DIRECT=true`, because Vercel stops a function's request body at 4.5 MB.
  1. The web app asks `POST /uploads` for a presigned PUT URL.
  2. The browser puts the file straight into the private bucket.
  3. The web app calls the same upload endpoint with `{ upload_key, filename, … }`.
  4. The api reads the file back, checks that it is the caller's and within the size limit, scrubs `.docx` metadata, stores it, and deletes the staged copy, exactly as for a multipart upload.

  The scrubbing runs in memory, well inside the function's memory.
- **Mail:** sent with STARTTLS through Brevo on 2525, and awaited before the response, as it always is. A function may be frozen once it has answered.

### Create the project (in the dashboard)

The project must be created in the dashboard. A team token without the right to create projects is refused: `403 forbidden You don't have permission to create the project`.

1. **Add New → Project →** import **Umair-66/journal** (the same repository as the web app).
2. **Project name:** `jbi-api`. **Root Directory:** `apps/api`. **Framework Preset:** Other.
3. **Build and Output Settings:** leave every override off. `apps/api/vercel.json` sets them.
4. **Environment Variables**, for **Production only**:

| Variable | Value |
|---|---|
| `DATABASE_URL` | `postgresql://postgres.<ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?sslmode=require&uselibpqcompat=true` (the **transaction** pooler) |
| `MIGRATION_DATABASE_URL` | the same, on port **5432** (the session pooler); used only by the build |
| `DATABASE_POOL_MAX` | `1` |
| `QUEUE_DRIVER` | `none` |
| `CRON_SECRET` | 48 random characters: `node -e "console.log(require('crypto').randomBytes(36).toString('base64url'))"` |
| `UPLOADS_DIRECT` | `true` |
| `S3_*`, `PUBLIC_FILES_URL` | as in the table in step 4b below |
| `SMTP_*`, `MAIL_FROM` | as in the table in step 4b below |
| `MFA_ENCRYPTION_KEY`, `WEB_PROXY_SECRET` | as in the table in step 4b below (`WEB_PROXY_SECRET`: the web project's value) |
| `WEB_URL`, `API_CORS_ORIGIN` | `https://journal-three-khaki.vercel.app` |
| `PLATFORM_DOMAIN` | `journal-three-khaki.vercel.app` |
| `PLATFORM_HOSTS` | `<the api project's .vercel.app name>,journal-three-khaki.vercel.app` |
| `DEFAULT_JOURNAL`, `COOKIE_SAMESITE`, `DOMAIN_PROVIDER`, `DOI_PREFIX`, `CROSSREF_*` | as in the table in step 4b below |

Leave out `NODE_ENV` (Vercel sets it), `PORT`, `REDIS_URL` and `RUN_WORKER_IN_PROCESS`.

5. **Deploy.** The build log ends with the migrations (`20 migration file(s)…`).
6. **Settings → General:** set Node.js Version to **22.x**.
7. **Settings → Domains:** note the production name (for example `jbi-api.vercel.app`) and put it in `PLATFORM_HOSTS`, then redeploy.
8. **Settings → Cron Jobs** lists `/internal/cron`. To run it now, use **Run**.

In the **web** project (`journal`), set (Production):
- `API_URL` = the api project's address, for example `https://jbi-api.vercel.app`;
- `DIRECT_UPLOAD_ORIGIN` = `https://<ref>.storage.supabase.co` (the content security policy lets the browser PUT uploads there);
- `PUBLIC_FILES_URL` as in step 5.

Then redeploy the web project.

**Limits of this path:**
- **Requests:** at most 60 s each.
- **Request bodies:** at most 4.5 MB, which is why uploads go direct.
- **Scheduled jobs:** once a day.
- **Cold starts:** a request to an idle function waits 1–3 s while the application boots.
- **Rate limits:** they are counted per function instance, so a sign-in flood is slowed less than on a server.
- **Abandoned uploads:** a staged upload that is never sent to its endpoint stays in the private bucket under `journals/<journal>/uploads/`.

## 4b. Render: the api (alternative; needs a card)

> **Render needs a card on file.** Its API refuses to create even a free-plan service until the workspace has one: `402 Payment information is required to complete this request`. The free instance is not charged. Add the card at dashboard.render.com/billing first.

1. On [render.com](https://render.com), sign in with GitHub and choose **New → Web Service**.
2. **Source:** connect the GitHub repository **Umair-66/journal**, branch `main`.
3. **Settings:**
   - **Language / Runtime:** Docker.
   - **Root Directory:** leave empty.
   - **Dockerfile Path:** `./Dockerfile.api`.
   - **Docker Build Context Directory:** `.`
   - **Instance Type:** **Free**.
   - **Region:** **Singapore**. It cannot be changed later.
   - **Advanced → Health Check Path:** `/health`.
4. **Environment variables:** add every one in the table below.
5. **Deploy Web Service.**
   - The image builds in a few minutes.
   - On start the container runs every database migration (the first run creates the whole schema and JBI's journal), then starts the api with the scheduled jobs.
   - The logs show `20 migration file(s)… applied`, then `jobs started: …`, then `api listening`.
   - The service's address is shown at the top, for example `https://jbi-api.onrender.com`.

(Instead of steps 1–4 you can use **New → Blueprint**. It reads `render.yaml` from the repository, which sets the same service and asks for each value.)

Every push to `main` then redeploys the api by itself. A deploy whose migrations fail never starts, and the previous one keeps serving.

### Render environment variables

Generate the secrets on your machine. `WEB_PROXY_SECRET` must be the value **already in Vercel**; to see it, open Vercel → Project → Settings → Environment Variables → `WEB_PROXY_SECRET` → reveal.

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"   # MFA_ENCRYPTION_KEY
```

| Variable | Value | Where it comes from |
|---|---|---|
| `NODE_ENV` | `production` | |
| `RUN_WORKER_IN_PROCESS` | `true` | One service on the free plan: the api runs the scheduled jobs itself. |
| `DATABASE_URL` | `postgresql://postgres.<ref>:<password>@aws-0-ap-southeast-1.pooler.supabase.com:5432/postgres?sslmode=require&uselibpqcompat=true` | Supabase, step 1.2 |
| `REDIS_URL` | `rediss://default:<password>@<name>.upstash.io:6379` | Upstash, step 2 |
| `S3_ENDPOINT` | `https://<ref>.storage.supabase.co/storage/v1/s3` | Supabase, step 1.4 |
| `S3_REGION` | `ap-southeast-1` | Supabase, step 1.4 |
| `S3_ACCESS_KEY` | access key ID | Supabase, step 1.4 |
| `S3_SECRET_KEY` | secret access key | Supabase, step 1.4 |
| `S3_PRIVATE_BUCKET` | `jbi-private` | Supabase, step 1.3 |
| `S3_PUBLIC_BUCKET` | `jbi-public` | Supabase, step 1.3 |
| `S3_FORCE_PATH_STYLE` | `true` | Supabase's S3 endpoint is path-style. |
| `S3_SESSION_TOKEN` | *(empty)* | Only for the other way of signing in, if no S3 access key is made: `S3_ACCESS_KEY` = the project ref, `S3_SECRET_KEY` = the anon key, `S3_SESSION_TOKEN` = the service_role key (Project Settings → API). It is the project's master key, so access keys are better; switch when you can. |
| `PUBLIC_FILES_URL` | `https://<ref>.supabase.co/storage/v1/object/public/jbi-public` | Supabase, step 1.5 |
| `SMTP_HOST` | `smtp-relay.brevo.com` | |
| `SMTP_PORT` | `2525` | Not 587: Render free blocks it. |
| `SMTP_SECURE` | `false` | STARTTLS on 2525; the api requires it. |
| `SMTP_USER` | SMTP login (`…@smtp-brevo.com`) | Brevo, step 3.2 |
| `SMTP_PASS` | SMTP key | Brevo, step 3.2 |
| `MAIL_FROM` | the verified sender | Brevo, step 3.1 |
| `MFA_ENCRYPTION_KEY` | the generated value | Generated above. **Never change it** once staff have enrolled in two-factor sign-in: their authenticators would stop working. Keep a copy offline. |
| `WEB_PROXY_SECRET` | the value in Vercel | Vercel. It must match exactly. |
| `WEB_URL` | `https://journal-three-khaki.vercel.app` | The site's address, for links in emails. |
| `API_CORS_ORIGIN` | `https://journal-three-khaki.vercel.app` | The web app's origin (comma-separate more). |
| `PLATFORM_DOMAIN` | `journal-three-khaki.vercel.app` | Until the platform has a domain of its own. **Never** `vercel.app`: every `*.vercel.app` site would count as the platform's. |
| `PLATFORM_HOSTS` | `jbi-api.onrender.com,journal-three-khaki.vercel.app` | The api's own Render name and the site's name. Use your service's real name. |
| `DEFAULT_JOURNAL` | `jbi` | With no domain of its own, the site shows JBI. |
| `COOKIE_SAMESITE` | `none` | Always sent with `Secure`. `lax` would work too, since the browser reaches the api through the site's own `/api`. |
| `DOMAIN_PROVIDER` | `vercel` | Journals' own domains are recorded. Add `VERCEL_TOKEN` and `VERCEL_PROJECT_ID` later to have them attached to the Vercel project; until then the api logs a warning at start. |
| `DOI_PREFIX` | `10.XXXXX` | Keep the placeholder until Crossref assigns the prefix. |
| `CROSSREF_SANDBOX` | `true` | Sandbox only, until the real prefix and credentials exist. |
| `CROSSREF_USERNAME` / `CROSSREF_PASSWORD` | *(empty)* | Empty: deposits are refused as "not configured". |
| `CROSSREF_DEPOSITOR_EMAIL` | a monitored address | Where Crossref mails deposit results. |

Leave out `PORT`, which Render sets (10000) and the api listens on. Also leave out `STRIPE_*`: billing then runs in manual mode.

> **Publishing stays closed** until Crossref and a preservation service are configured, because production's publish gate requires both. Submission, review and editorial decisions all work.

### Alternative api host: a Hugging Face Docker Space (not free)

This was set up instead of Render, but has never run. Two findings stand in the way:

- **It needs Hugging Face PRO.** Creating the Space was refused: `402 Payment Required … Static Spaces are free for everyone, but hosting Gradio and Docker Spaces on free cpu-basic requires a PRO subscription.`
- **Spaces may block the api's outbound connections.** Hugging Face's forum reports outbound traffic only on ports 80, 443 and 8080, unless Hugging Face opens others on request. The api needs Postgres (5432), Redis (6379) and SMTP (2525). Only a running Space shows whether they are reachable: look for the migrations, then `jobs started`, in its logs.

What is ready in the repository:

| Piece | What it is |
|---|---|
| `deploy/hf-space/Dockerfile` | `Dockerfile.api`'s build, listening on `PORT=7860`, run as user 1000 (the node image's `node`), as Spaces require. |
| `deploy/hf-space/README.md` | The Space card, with front matter `sdk: docker`, `app_port: 7860`. |
| `.github/workflows/hf-space.yml` | On every push to `main`, builds the Space's context from committed files (`apps/api`, `packages/shared`, `packages/db`, the lockfile and those two files) and uploads it to `umair-2625/jbi-api`. It runs only when the repository variable `HF_SPACE_DEPLOY` is `true`, and it needs the repository secret `HF_TOKEN` (a write token). |

To use it, once you have PRO:
1. Create the Space `jbi-api`: Docker, public, hardware *CPU basic*.
2. Under **Settings → Variables and secrets**, add every variable in the table above as a **secret**, with these changes:
   - `PORT=7860` and `RUN_WORKER_IN_PROCESS=true`;
   - `PLATFORM_HOSTS=umair-2625-jbi-api.hf.space,journal-three-khaki.vercel.app`.
3. In GitHub, add the secret `HF_TOKEN` and the variable `HF_SPACE_DEPLOY=true`, then push to `main` (or run the workflow by hand).
4. The api is then at `https://umair-2625-jbi-api.hf.space`. Use that wherever this guide says `jbi-api.onrender.com`.

## 5. Vercel: point the web app at the api

In the web project (`journal`), under **Settings → Environment Variables (Production)**, set:

| Variable | New value |
|---|---|
| `API_URL` | the api's address: `https://jbi-api.vercel.app` (Vercel functions) or `https://jbi-api.onrender.com` (Render) |
| `DIRECT_UPLOAD_ORIGIN` | `https://<ref>.storage.supabase.co`: browsers upload there directly (needed on the Vercel path) |
| `PUBLIC_FILES_URL` | `https://<ref>.supabase.co/storage/v1/object/public/jbi-public` |
| `NEXT_PUBLIC_SITE_URL` | `https://journal-three-khaki.vercel.app` |
| `PLATFORM_DOMAIN` | `journal-three-khaki.vercel.app` |
| `PLATFORM_HOSTS` | `journal-three-khaki.vercel.app` (already set) |
| `WEB_PROXY_SECRET` | unchanged (the same value as on the api) |

Then **Deployments → ⋯ → Redeploy** the latest production deployment. Variables only take effect in a new build.

## 6. Once: JBI's address and the first accounts

1. **JBI's address.** In Supabase → **SQL Editor**, run once:

   ```sql
   UPDATE journals SET primary_domain = 'journal-three-khaki.vercel.app' WHERE slug = 'jbi';
   ```

   The migrations seed JBI on the placeholder `jbi.example`, and links in emails, DOIs and OAI identifiers follow the primary domain. Change it again, through the platform portal, when JBI has its own domain.
2. **The platform admin.** Render's free instances have no shell, so run the user script from your machine against the Supabase database. In the repository, at `d:\Journal`:

   ```sh
   DATABASE_URL='<the DATABASE_URL above>' pnpm --filter @jbi/api user:create \
     --email <address> --password '<long passphrase>' --given <given> --family <family> \
     --orcid <ORCID iD> --affiliation '<affiliation>' --country PK --role platform_admin
   ```

   In PowerShell, set the variable first: `$env:DATABASE_URL='<the DATABASE_URL above>'`, then run the same `pnpm --filter @jbi/api user:create …` line (with backticks, not backslashes, to continue it). The variable given here wins over the one in your local `.env`.

   For JBI's Journal Manager and Editor-in-Chief, run the same command with `--journal jbi --role journal_manager --role editor_in_chief`. Each signs in at `https://journal-three-khaki.vercel.app/login` and sets up two-factor sign-in.

## 7. Verify

```sh
API=https://jbi-api.vercel.app          # or https://jbi-api.onrender.com
WEB=https://journal-three-khaki.vercel.app

curl -s $API/health                     # Vercel: 1–3 s cold; Render: 30–60 s after a sleep
curl -s $API/health/ready               # {"status":"ok",…,"migration":20}
curl -s -o /dev/null -w '%{http_code}
' $API/internal/cron                           # 401 without the secret
curl -s -H "Authorization: Bearer $CRON_SECRET" $API/internal/cron                   # every job, "ok":true
curl -s -o /dev/null -w '%{http_code}
' -X POST $WEB/api/uploads -H 'content-type: application/json' -H 'x-jbi-csrf: 1' -d '{}'   # 401 signed out (direct uploads on)
curl -s $WEB/api/health                 # the same, through Vercel's proxy
curl -s $WEB/api/public/journal         # {"slug":"jbi","name":"Journal of Bioscience Integration",…}
curl -s $WEB/ | grep -o '<title>[^<]*'  # JBI's name, not "Journal platform"
curl -s "$WEB/oai?verb=Identify" | head -5

# CORS: the site's origin allowed with credentials, another not
curl -s -o /dev/null -D - -X OPTIONS $API/auth/login \
  -H "Origin: $WEB" -H 'Access-Control-Request-Method: POST' | grep -i '^access-control-allow'
curl -s -o /dev/null -D - -X OPTIONS $API/auth/login \
  -H 'Origin: https://evil.example' -H 'Access-Control-Request-Method: POST' | grep -ci '^access-control-allow-origin'   # 0

# The public bucket reads without signing in; the private one never
curl -s -o /dev/null -w '%{http_code}\n' 'https://<ref>.supabase.co/storage/v1/object/public/jbi-public/<a key you uploaded>'  # 200
```

In the browser:
1. Sign in as the platform admin and complete two-factor sign-in.
2. Register an author account. The verification email should arrive from `MAIL_FROM`; Brevo's **Transactional → Logs** shows it.
3. As the author, start a submission and upload a manuscript, then open it from the submission page. That exercises the presigned link to the private bucket.
4. In Render's **Logs**, look for `jobs started: …` after each start.

## Free-tier limits

- **Render (free web service): 512 MB RAM, 0.1 CPU, 750 instance hours a month.**
  - **It sleeps after 15 minutes without a request.** The next request wakes it, which takes 30–60 seconds, so the first page after a quiet spell is slow.
  - **No scheduled jobs run while it sleeps.** That covers review reminders, deposits, compliance checks, billing and domain checks; they catch up after it wakes.
  - 750 hours covers one service running all month (about 744 hours).
  - Outbound SMTP on 25, 465 and 587 is blocked, hence port 2525.
  - There is no shell.
- **Supabase (free project): 500 MB database, 1 GB storage.** **The project is paused after a week without activity.** Restore it from the dashboard; nothing is lost.
- **Upstash (free): 500K commands a month and 256 MB.** The idle job workers use roughly 300K a month: they wait 60 s between empty polls and check for stalled jobs every 5 minutes. Upstash's dashboard shows the count.
- **Brevo (free): 300 emails a day.** Brevo's branding is added to the messages.
- **Vercel Hobby:** for non-commercial use only. Move to Pro before the platform charges journals.

This is enough for setting up, a beta and a low-traffic start. It is not enough for production: there's no uptime guarantee, and it has cold starts, paused jobs and unverified database TLS.

## Moving to a VPS

The self-hosted path is unchanged: [DEPLOY_VERCEL.md](DEPLOY_VERCEL.md), with `docker-compose.prod.yml`, Caddy, MinIO and a separate worker. To move:

1. **Bring up the VPS** as in DEPLOY_VERCEL.md, steps 1–4, but don't create any users yet.
2. **Move the data:**
   - The database: `pg_dump --no-owner --no-acl "<Supabase DATABASE_URL>" | psql "<VPS DATABASE_URL>"`. Copy the session-pooler URL, without `uselibpqcompat`.
   - The files: copy both buckets from Supabase's S3 endpoint to MinIO, for example with `mc mirror` or `rclone sync`.
3. **Change the settings** (the VPS's `.env.production` is described in VPS_ENV.md):
   - `REDIS_URL=redis://redis:6379`. The worker container runs the jobs: compose sets `RUN_WORKER_IN_PROCESS` per service.
   - `S3_*` and `PUBLIC_FILES_URL` point to MinIO through `files.<domain>`.
   - `SMTP_PORT=587` (or keep 2525).
   - `COOKIE_SAMESITE=lax`.
   - `PLATFORM_DOMAIN`, `PLATFORM_HOSTS` and `API_CORS_ORIGIN` use the real domains.
4. **In Vercel:** `API_URL=https://api.<domain>`, and `PUBLIC_FILES_URL=https://files.<domain>/jbi-public`. Then redeploy.
5. **In GitHub:** add the VPS secrets, and the repository variable `DEPLOY_TO_VPS=true` (DEPLOY_VERCEL.md, step 7).
6. **Switch off the old services:** suspend the Render service, then delete it, and delete the Upstash database. Keep the Supabase project until the VPS has run for a while.
