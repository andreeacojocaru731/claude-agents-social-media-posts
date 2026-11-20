# Frontend rules
- Next.js App Router, TypeScript strict, Tailwind CSS. Server Components by default; `"use client"` only for interactivity.
- Mobile-first, dark-mode aware, WCAG AA. Every image needs alt text; every interactive element is keyboard reachable.
- Provide empty / loading / error states for each data view.
- Add `data-testid` on elements used by e2e tests.
- Design tokens come from `docs/design/tokens.md` (Figma) and live as CSS variables in `app/globals.css`.
