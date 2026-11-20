# Picture Vault - project guide

Modern app to add, save and view pictures. Images are encrypted by the backend before being stored in PostgreSQL.

## Stack
Next.js (App Router, TS, Tailwind) - Node runtime route handlers - PostgreSQL (`pg`) - Jest - Playwright - Figma - Vercel.

## AI team (see `.claude/agents/`)
`project-owner`, `client`, `architect`, `ui-designer`, `automated-tester`, `technical-writer`, `security-engineer`, `seo-specialist`, `aeo-specialist`, `geo-specialist`.
Collaboration order and rules: `.claude/rules/workflow.md`. Delegate to a role by name, e.g. "use the architect agent to ...".

## Rules (see `.claude/rules/`)
workflow, architecture, security, frontend, testing, documentation, seo-aeo-geo.

## Commands
- `npm run dev` - dev server
- `npm run db:migrate` - apply SQL migrations
- `npm test` - Jest | `npm run test:e2e` - Playwright
