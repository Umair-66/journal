# Environment variables for apps/web on Vercel

Set these in the Vercel project under **Settings → Environment Variables**,
for the **Production** environment. Read *Preview deployments* at the end
before setting any for Preview.

The examples use `jbi-platform.example` as the platform's domain. Replace it
with the real one.

| Variable | Required | Example | What it is |
|---|---|---|---|
| `API_URL` | yes | `https://api.jbi-platform.example` | The api on the VPS. Server-side rendering calls it directly, and the browser's `/api/*` and `/oai` requests are proxied to it by `middleware.ts`. It is never sent to the browser. No trailing slash. |
| `WEB_PROXY_SECRET` | yes | output of `openssl rand -hex 32` | Shared with the api (the same value in `.env.production` on the VPS). The web app sends it with every call to the api. It proves that the request came from this web app, so the api trusts the journal host (`X-JBI-Host`) and the visitor's address (`X-JBI-Client-IP`) sent with it. Without it, every request would look like it came from Vercel's servers, and the rate limits would treat all visitors as one. |
| `NEXT_PUBLIC_SITE_URL` | yes | `https://jbi-platform.example` | The platform's own public URL. It is baked into the build, and used as the fallback canonical address when the api cannot name the journal's own. |
| `PLATFORM_DOMAIN` | yes | `jbi-platform.example` | The platform's own domain. Same value as the api's. On this host (and on `PLATFORM_HOSTS`), a journal is chosen with `?journal=<slug>`. Journals' default addresses are `<slug>.jbi-platform.example`. |
| `PLATFORM_HOSTS` | yes | `www.jbi-platform.example,journal-three-khaki.vercel.app` | Other hosts that serve the platform rather than one journal, comma-separated: the `www` name and the project's production `*.vercel.app` URL. Even when this leaves them out, the web app treats the project's own `*.vercel.app` names as the platform: Vercel provides them as `VERCEL_PROJECT_PRODUCTION_URL` and `VERCEL_URL`. The api's `PLATFORM_HOSTS` must contain the same names, plus its own `api.` name, or the api answers 404 on them. |
| `PUBLIC_FILES_URL` | yes | `https://files.jbi-platform.example/jbi-public` | The public bucket as readers reach it: the same value as the api's. The web app needs only its origin, for the `img-src` of the content security policy (board photos). Galley links come from the api, which builds them from its own `PUBLIC_FILES_URL`. |
| `ENABLE_EXPERIMENTAL_COREPACK` | recommended | `1` | Makes Vercel use the exact pnpm that `packageManager` in the root `package.json` names (pnpm 10.34.6), the same as CI and the Docker image. |

Vercel sets `NODE_ENV=production` itself. Do not set it.

**A production build checks these variables.** It fails, naming each problem, when any of `API_URL`, `NEXT_PUBLIC_SITE_URL`, `PUBLIC_FILES_URL`, `PLATFORM_DOMAIN` or `WEB_PROXY_SECRET` is:
- missing;
- not https;
- pointing at `localhost`;
- too short (`WEB_PROXY_SECRET`, under 32 characters).

The previous deployment stays live (`vercelEnvProblems` in `apps/web/next.config.mjs`).

## What the web app does *not* need

- **`NEXT_PUBLIC_API_URL`:** there isn't one. The browser never calls the api's host. It calls `/api/*` on the journal's own domain, and the middleware proxies the call. So the session cookie is first-party on each journal's domain, and server-side rendering, which runs on that domain, can read it.
- **Database, Redis, S3 credentials, SMTP, Crossref and Stripe:** these live only on the VPS (see `VPS_ENV.md`).

## Preview deployments

**Set every variable above for Production only.** A preview deployment (other branches, pull requests) then has no `API_URL`, so it cannot reach the production api; its build may fail, which is harmless. If the production variables were also set for Preview, a preview would show and change production data.

There is no Ignored Build Step. One that was meant to skip previews (`[ "$VERCEL_ENV" != "production" ]`) skipped production builds too, so every deployment was canceled.

To turn previews on later:
- stand up a staging api with its own database;
- set Preview's `API_URL` to it, with a different `WEB_PROXY_SECRET`;
- add the preview hosts to that api's `PLATFORM_HOSTS`.

Or turn previews off in Project → Settings → Git.
