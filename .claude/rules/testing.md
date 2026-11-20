# Testing rules
- Jest for unit tests (`npm test`), Playwright for e2e (`npm run test:e2e`).
- Test names mirror acceptance criteria ("US-1: shows empty state when no pictures").
- Crypto module needs: roundtrip, tamper detection (modified ciphertext/tag fails), unique IV per call, wrong key fails.
- E2E uses a dedicated test database (`DATABASE_URL` from `.env.test`) and cleans up after itself.
- No flaky waits: use Playwright web-first assertions.
- Do not lower coverage or delete a failing test to get green.
