# Zyx Academy

**Live:** [zyxacademy.com](https://zyxacademy.com)

AI learning platform for structured course content, assessments, spaced-repetition study, analytics, and a retrieval-backed tutor.

## Features

- Structured course materials and progress tracking
- Assessments, question banks, scoring, and review flows
- Spaced-repetition flashcards
- AI tutor with retrieval and vector search
- Canonical content pipeline
- Admin authoring, validation, staging, and review
- Low-cost serverless deployment

## Stack

`Next.js 16` `React` `TypeScript` `Bun 1.4.5` `Oxlint` `Drizzle ORM` `Neon PostgreSQL` `Better Auth` `Gemini` `Neon Object Storage` `Vectorize` `Cloud Tasks`

## Architecture

```text
Students / Admins
       │
       ▼
   Next.js App
       │
       ├─ Learning and assessments
       ├─ Admin authoring
       ├─ AI tutor / RAG
       └─ API layer
              │
              ├─ Neon PostgreSQL
              ├─ Neon Object Storage
              ├─ Cloudflare Vectorize
              ├─ Gemini / Cloudflare AI Gateway
              └─ Google Cloud Tasks + Neon Functions
```

The main source is private. Public authoring tooling is available in [`soezyxstt/zyx-authoring-mcp`](https://github.com/soezyxstt/zyx-authoring-mcp).

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Features](docs/features.md)
- [Database schema](docs/DB_SCHEMA.md)
- [Development](docs/DEVELOPMENT.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Operations](docs/operations/)

## Development

```bash
bun install
cp .env.example .env.local
bun run dev
```

Create feature branches from `staging`. Before opening a pull request, run:

```bash
bun run lint
bun run build
git diff --check
```

See [AGENTS.md](AGENTS.md) for repository conventions.
