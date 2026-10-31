# Journal of Bioscience Integration (JBI) — project documents

Drop this folder's contents into the repository root. Claude Code reads
`CLAUDE.md` first; it points at the other two.

| File | Role |
| --- | --- |
| `REQUIREMENTS.md` | What is being built. Every line tagged [STATED], [DRAFTED], [REQUIRED] or [OPEN]. |
| `DELIVERY_PLAN.md` | How and in what order. Eight phases, entry and exit gates, tracking table. |
| `001_initial_schema.sql` | The Postgres schema. Goes to `packages/db/migrations/`. |

Suggested layout:

```
jbi/
├── CLAUDE.md               ← next step; tells Claude Code how to use the two docs
├── REQUIREMENTS.md
├── DELIVERY_PLAN.md
├── apps/
│   ├── web/                Next.js
│   └── api/                NestJS
└── packages/
    ├── shared/             types, validators
    └── db/
        └── migrations/
            └── 001_initial_schema.sql
```

Keep `DELIVERY_PLAN.md` and the live doc in sync by hand: the doc is
where you tick status; the file is what Claude Code reads. Update the
file's tracking table when a phase gate is signed.
