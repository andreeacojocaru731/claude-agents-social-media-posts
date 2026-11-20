# Architecture rules
- Layers: `app/` (UI + route handlers, thin) -> `lib/services` (business logic) -> `lib/db` (SQL) ; `lib/crypto` is a standalone module.
- Route handlers only: parse/validate input, call a service, map to HTTP response.
- Server-only code (db, crypto, env secrets) must import `server-only` and never be imported by client components.
- All SQL is parameterised (`$1`, `$2`). No string-built queries.
- Schema changes go through numbered SQL files in `db/migrations/`.
- Must run on Vercel: no writing to local disk, stateless handlers, `runtime = "nodejs"` for routes using `pg`/`crypto`.
- Validate every input with zod. Limit upload size and allowed MIME types.
