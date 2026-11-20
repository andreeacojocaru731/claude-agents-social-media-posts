# ADR-0001: Next.js full-stack, Postgres bytea, AES-256-GCM

## Context
Need a modern UI + backend, local Postgres now, Vercel later. Vercel has no persistent disk and a ~4.5MB request body limit.

## Decision
- Next.js App Router; backend = Route Handlers (Node runtime). No separate Node service for now.
- Store encrypted image bytes in a Postgres `bytea` column (no filesystem).
- AES-256-GCM, random 12-byte IV per row, auth tag stored, key in `ENCRYPTION_KEY` env var, `key_version` column for rotation.
- Upload limit 4MB (fits Vercel limit).

## Consequences
+ Works identically locally and on Vercel; simple.
- Large files need object storage later (new ADR). Decryption happens per request (fine at this scale).
