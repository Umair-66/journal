# Journal of Bioscience Integration — website and manuscript platform

The full journal website plus an online submission and peer-review system:

- **Public site:** journal home, aims and scope, editorial board, policies, articles with search, article pages with Google Scholar citation tags, issues, contact form.
- **Authors:** register, submit in six steps with file uploads, track status, read decisions and reviewer comments, upload revisions, withdraw.
- **Reviewers:** accept or decline invitations, download the manuscript (author names hidden), submit a recommendation and comments.
- **Editors:** queue of manuscripts, assign handling editor, invite registered or new reviewers by email, record decisions with letter templates, publish accepted articles and upload the final PDF, internal notes and full history.
- **Admin:** users (roles, suspend or reinstate, password links), articles (add, edit, suspend), editorial board (add, edit, photo, order, hide), announcements, contact messages, site switches (submissions open, fees page, site-wide notice), journal information (ISSN, publisher, email), activity log.

```
apps/api   NestJS API (TypeScript, PostgreSQL via pg, SQL migrations in apps/api/migrations)
apps/web   Next.js 14 website (App Router)
deploy/    Caddyfile (automatic HTTPS), backup.sh, restore.sh
docker-compose.yml   PostgreSQL + API + website + Caddy
```

---

## 1. What you need to buy

| Item | Recommendation | Approx. cost |
|---|---|---|
| Domain | A `.org` domain from Cloudflare Registrar (sells at cost, free DNS) | about US$8.50 first year, about US$11 per year to renew |
| Server | One Linux VPS (Ubuntu 24.04), e.g. Contabo Cloud VPS 10 | about €4.40 to €5.50 per month |
| Email sending | An SMTP service for system emails (Brevo has a free tier) | free to start |

Without an email service the site still works, but password resets, reviewer invitations and decision letters are not emailed. The admin can still create password links by hand under **Admin → Users → Reset link**.

## 2. Point the domain at the server

In your domain's DNS settings, create two records:

| Type | Name | Value |
|---|---|---|
| A | `@` | your server's IP address |
| A | `www` | your server's IP address |

If you use Cloudflare DNS, set both records to **DNS only** (grey cloud) for the first start so the HTTPS certificate can be issued.

## 3. Install on the server

```bash
# On the VPS, as root
apt update && apt install -y docker.io docker-compose-v2 git
mkdir -p /opt/jbi && cd /opt/jbi
# Upload this folder here (scp, git clone or SFTP), then:
nano .env            # set DOMAIN=yourdomain.org; check ADMIN_EMAIL; add SMTP details if you have them
docker compose up -d --build
docker compose logs -f api   # wait for "[api] listening on 4000", then press Ctrl+C
```

Open `https://yourdomain.org`. Caddy obtains the HTTPS certificate automatically on the first visit, which can take up to a minute.

Firewall: allow ports 22, 80 and 443 only (`ufw allow 22,80,443/tcp && ufw enable`).

## 4. First login

Go to **Sign in** and use `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`. The admin account is created only on the very first start, so changing these values later does not change the account.

1. **Account settings → Change password.** Choose your own password.
2. **Admin overview → Journal information.** Enter the ISSN, publisher, editorial email, publishing model and frequency as they are confirmed.
3. **Editorial board.** The board from the content guide is preloaded. Add affiliations, photos and new members, or untick *Visible* until an appointment is confirmed.
4. **Users → Add user.** Create accounts for Dr Zaid Chachar and other editors with the **Editor** role. Each one receives a link to set a password; the link is also shown on screen.
5. **Admin overview.** Turn *Accept new submissions* on or off, and hide the fees page until charges are confirmed.

## 5. Everyday use

- **Authors** register at `/register` and submit at `/submit`.
- **Editors** work from **Editorial workspace**: open a manuscript → assign an editor → invite reviewers → record a decision → when accepted, check the metadata and click **Publish article** → upload the final PDF.
- **New reviewers** can be invited by email from the manuscript page. An account is created for them automatically.

## 6. Backups

```bash
crontab -e
# add this line:
30 2 * * * /opt/jbi/deploy/backup.sh >> /var/log/jbi-backup.log 2>&1
```

This keeps 14 days of database and file backups in `/opt/jbi-backups`. Copy that folder off the server regularly, for example with `rclone` to Google Drive.
To restore: `./deploy/restore.sh /opt/jbi-backups/db_YYYY-MM-DD_HHMM.dump /opt/jbi-backups/uploads_YYYY-MM-DD_HHMM.tgz`

## 7. Updating the site

```bash
cd /opt/jbi
# replace the changed files, then
docker compose up -d --build
```

Database migrations run automatically when the API starts.

## 8. Local development

```bash
# PostgreSQL running locally
cd apps/api && npm install && npm run build
DATABASE_URL=postgres://postgres@localhost:5432/jbi JWT_SECRET=dev-secret-change-me UPLOAD_DIR=./uploads \
ADMIN_EMAIL=admin@test.local ADMIN_PASSWORD=LocalAdminPass123 node dist/main.js
cd ../web && npm install && API_INTERNAL_URL=http://localhost:4000 npm run dev
```

## Security notes

- Passwords are stored as bcrypt hashes. Sessions use an HTTP-only, secure, SameSite cookie.
- State-changing requests require a custom header, which blocks cross-site request forgery. Login, registration and contact forms are rate-limited.
- Uploaded files are stored outside the web root with random names. Only accepted file types can be uploaded, and every download checks permissions: reviewers see only manuscripts they accepted, and never author identities or other reviewers' attachments.
- Suspended accounts are signed out immediately. Suspended articles disappear from the public site.
- Keep `.env` private. It holds the database password, session secret and first admin password.
