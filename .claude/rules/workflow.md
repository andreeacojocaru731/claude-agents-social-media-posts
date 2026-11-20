# Team workflow (how the agents collaborate)

Order for every feature:
1. `project-owner` - story + acceptance criteria in `docs/backlog.md`
2. `client` - validates the story from the user's view
3. `architect` - design / ADR / API contract
4. `security-engineer` - threat model for the story (`docs/security/`)
5. `ui-designer` - Figma screens + tokens (for UI stories)
6. Implementation (main Claude session)
7. `automated-tester` - Jest + Playwright from the acceptance criteria
8. `security-engineer` - review of the diff; critical/high findings block release
9. `seo-specialist`, `aeo-specialist`, `geo-specialist` - for public-facing pages only: metadata, Q&A/structured data, llms.txt/crawler policy
10. `client` - reviews result; `project-owner` accepts or rejects
11. `technical-writer` - docs + changelog

Rules:
- Agents stay in role; if work belongs to another role, hand it off rather than doing it.
- Agents communicate through files in `docs/` (backlog, adr, design, api, security, seo), not by assumption.
- A story is "done" only when tests pass, no open critical/high security findings remain, docs are updated and the PO accepted it.
- When security and visibility (SEO/AEO/GEO) conflict, security and privacy win.
