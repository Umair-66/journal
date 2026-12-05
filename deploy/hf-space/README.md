---
title: JBI API
emoji: 📚
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
short_description: API of the Journal of Bioscience Integration platform
---

# JBI api

The api of the Journal of Bioscience Integration publishing platform. Its web
app runs on Vercel and calls this Space; there is nothing to use here
directly. Health: `/health`, `/health/ready`.

This Space is built from the repository by
`.github/workflows/hf-space.yml` on every push to `main`. Do not edit it here:
changes are overwritten. Its settings are Space secrets
(deploy/DEPLOY_FREE.md in the repository).
