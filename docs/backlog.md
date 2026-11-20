# Backlog (owner: project-owner)

Definition of done (applies to every story, see `.claude/rules/workflow.md`): a story is "done" only when automated tests pass (unit and e2e against a real database), no critical/high security findings are open (security-engineer diff review), docs and changelog are updated, the client has reviewed it and the PO has accepted it.

Status as of 2026-11-20: Jest 78 pass. Playwright 50 pass (desktop and mobile) against the dedicated test database `picture_vault_test` (run from a scratch copy). Typecheck clean, `next build` passes. Security review of the gallery change found nothing critical/high in the diff; SEC-14, 15, 16, 19 are closed/fixed, SEC-08/09/18 reduced. Open highs: SEC-01 (no authentication), SEC-02 (SVG cleaning DoS), SEC-03 (no rate limits). The earlier note "e2e not run against a real database" is obsolete. No story is "done" yet; US-2 is accepted with conditions (see decision below).

Status update 2026-11-20 (later): typecheck clean, `next build` passes, Jest 132 pass, Playwright 108 pass (desktop and mobile) plus the owner-page pass (`E2E_OWNER=1`) 6 pass, against the dedicated test database. US-7, US-8, US-9, US-13 are done. US-17 is ACCEPTED WITH CONDITIONS for local use (see its decision). Open highs unchanged: SEC-01, SEC-02, SEC-03; they still block any public or shared deployment.

Priority order of open work (top = first):
1. Close US-17 for local use: US-18 (security-engineer re-verifies SEC-29 and reconciles `docs/security/findings.md`, incl. SEC-31), commit migration 005 together with the code (SEC-22 condition). Small, do now.
2. Client re-review of US-2 as a whole (recorded here), which closes US-2 for local use under the written risk acceptance below.
3. Small polish and docs: US-19 (three client wording changes), US-24 (docs/deployment.md and the Command Prompt form of the owner command), US-22 (SEC-20 owner e2e hardening), US-21 (held-lock 55P03 test).
4. US-10, US-11, US-12 (should), US-14 (could).
5. Before anything hosted or shared: US-6 (SEC-01, SEC-23), US-15 (SEC-02), US-16 (SEC-03), US-23 (SEC-06 TLS fix, needed so a hosted database can finish the US-17 rollout), US-20 (SEC-30 / SEC-10 Host and Origin check). When US-6 ships, uniqueness becomes per user (see US-17).
6. Open question to the user, no work until answered: Q-1 multi-file upload (see end of file).

### US-1 Upload a picture   [priority: must]  [status: doing]
As a user I want to upload a picture with an optional title so that I can keep it safe.
Acceptance criteria:
- Given I pick a JPEG, PNG, WebP, GIF or SVG picture within the size limits When I submit Then it appears in my gallery.
- Given I pick an SVG larger than 2MB When I submit Then I see an error and nothing is saved.
- Given I pick any file larger than 4MB When I submit Then I see an error and nothing is saved.
- Given I pick a file that is not JPEG, PNG, WebP, GIF or SVG When I submit Then I see "Only JPEG, PNG, WebP, GIF or SVG pictures are allowed." and nothing is saved.
- Given the upload form When I read the hint text Then it says the allowed types are JPEG, PNG, WebP, GIF or SVG, up to 4MB.
Out of scope: user accounts, albums.

### US-2 See my pictures   [priority: must]  [status: doing - accepted with conditions]
As a user I want to see all my pictures in a grid so that I can browse them.
Acceptance criteria:
- Given no pictures When I open the app Then I see an empty state inviting me to upload.
- Given pictures exist When I open the app Then I see them newest first.
- Given I uploaded an SVG (with or without width/height) When I open the gallery Then it is shown in the grid like any other picture, at a sensible size.
Paging:
- Given more pictures than one page (default 24) When I open the app Then I see the newest page and a "Load more" button, and a loading skeleton while the first page loads.
- Given I press "Load more" When the next page arrives Then it is appended after the pictures already shown, in newest-first order, with no duplicates or gaps.
- Given the last page was loaded When I look at the gallery Then "Load more" is no longer offered.
- Given "Load more" fails When I look at the gallery Then I see an error and can retry without losing the pictures already shown.
- Given the first page fails to load When I open the app Then I see an error state (retry: see US-10).
Viewer:
- Given a picture in the grid When I click or press Enter on it Then a viewer opens showing the full picture with its title.
- Given the viewer is open When I press Escape or the close button Then it closes and focus returns to the tile I opened.
- Given the viewer is open When I use the keyboard Then focus stays inside it until it is closed.
Delete (from gallery or viewer):
- Given a picture When I delete it (after confirming, see US-7) Then it disappears from the grid at once and is no longer stored; reloading does not bring it back.
- Given the delete fails When I look at the gallery Then the picture is still shown and I see an error.
Security: SEC-14 (no paging) closed by keyset pagination (ADR-0003). SEC-01, SEC-02, SEC-03 remain open and are tracked in US-6, US-15, US-16.
Out of scope: thumbnails (US-11), next/previous in the viewer (US-12), search, albums, multi-select.

#### PO decision on US-2 (2026-11-20): ACCEPT WITH CONDITIONS (not closed)
Checked against the criteria: empty state MET, newest first MET, paging MET (e2e), viewer MET (e2e), delete MET (e2e). SVG sensible size is met in code but is not proven by an e2e test, so that criterion is only partly met (US-13).
Checked against the done definition:
- Tests pass: yes (Jest 78, Playwright 50, real test DB, typecheck, build).
- Security: nothing critical/high in this diff. But SEC-01, SEC-02, SEC-03 are open highs in the app as a whole, so the rule "no open critical/high" is NOT satisfied. These do not come from this story, so they do not make the gallery work itself defective.
- Docs: updated by the technical-writer; backlog reconciled in this change.
- Client: APPROVE WITH CHANGES. The client will not accept without delete confirmation, and says the page text "safely stored and encrypted" is misleading with no login.
Decision:
- For local / private use (one person, own machine, not reachable from the internet): ACCEPTED. SEC-01/02/03 do not block this, because the attacker they describe needs network access. This acceptance is for use only; it is not a release.
- For any public or shared deployment: REJECTED. SEC-01/02/03 block it (workflow: high findings block release). Until US-6 exists, the deployment must be gated (Vercel Deployment Protection or basic auth), as the security-engineer advised.
- The story stays `doing` and cannot become `done` until the must-do conditions below are met and the client re-reviews. Because SEC-01/02/03 are open, the story reaches `done` only together with US-6, US-15 and US-16, or when the PO records an explicit, written risk acceptance for local-only use.
Must-do before closing US-2: US-7 (delete confirmation), US-8 (honest wording), US-9 (distinguishable labels and date), US-13 (SVG gallery e2e), plus the criteria above staying green. US-10, US-11, US-12, US-14 are not required to close US-2.

#### PO update on US-2 conditions (2026-11-20, after US-17)
- US-7, US-8, US-9, US-13: DONE (see each story). Tests pass (Jest 132, Playwright 108 + 6 owner), no critical/high finding comes from them, docs updated.
- Remaining condition 1: the client has to re-review US-2 as a whole (delete confirmation, wording, labels, SVG sizes) and the result is recorded here. The client's APPROVE on US-17 does not cover this. Not yet recorded.
- Remaining condition 2 (SEC-01/02/03): I decide here, in writing, a PO RISK ACCEPTANCE FOR LOCAL-ONLY USE. Accepted for one person on their own machine, not reachable from the internet and not on a shared network (the owner-session command binds to 127.0.0.1). It is NOT an acceptance for any public or shared deployment; there SEC-01/02/03 (and SEC-06, SEC-23, SEC-30) still block, and US-2 is rejected for that use. The acceptance ends the moment the app is put on a network others can reach, or when US-6/15/16 ship (then it is replaced by the normal rule).
- Result: once condition 1 is recorded, US-2 becomes `done (local use only)`. It is never `done` for public use before US-6, US-15 and US-16.

### US-3 Delete a picture   [priority: should]  [status: doing]
As a user I want to delete a picture so that I can remove what I no longer want.
Acceptance criteria:
- Given a picture of any supported type, including SVG, When I delete it Then it disappears from the gallery and is no longer stored.
Note: gallery behaviour is covered under US-2; confirmation is US-7.

### US-4 Data is encrypted at rest   [priority: must]  [status: doing]
As a user I want my pictures and titles stored encrypted so that nobody reading the database can see them.
Acceptance criteria:
- Given a picture of any supported type, including SVG, is saved Then the database holds only unreadable (encrypted) content for the picture and its title.
- Given an SVG is saved Then the stored data does not contain readable SVG text.
- Given pictures saved before SVG support existed When I open the gallery Then they still display correctly.
Open security: SEC-07, SEC-08 (AAD), SEC-11 (key rotation) are medium/low and still open.

### US-5 Upload SVG pictures   [priority: should]  [status: doing]
As a user I want to upload SVG logos and illustrations so that they stay sharp at any size and take little space.
Acceptance criteria:
- Given a valid SVG up to 2MB When I submit Then it appears in my gallery and looks the same as the original (shapes, colours, proportions).
- Given an SVG containing scripts, event handlers, embedded web pages, or links to external content When I submit Then that content is removed (the picture is still saved) or the file is rejected, and nothing from it ever runs or loads.
- Given an SVG that contains a DTD or entity declarations When I submit Then it is rejected, nothing is saved, and I see "This SVG can't be used. Please export it as a plain SVG (no scripts or DTD)."
- Given a file that is not really an SVG (for example HTML or a compressed .svgz) When I submit Then it is rejected and nothing is saved.
- Given a saved SVG When I open its picture address directly in the browser Then the file is downloaded and nothing is rendered or run on the site.
- Given a saved SVG When I view it in the gallery or viewer Then it displays correctly and without any script running.
- Given a large, simple SVG When it is saved Then it uses noticeably less storage than the uploaded file.
Out of scope: SVG animation, embedded raster images or external fonts inside SVGs, compressed SVG (.svgz), editing SVGs, converting SVG to other formats.
Open security: SEC-02 (high), SEC-05, SEC-12, SEC-13. The criterion "nothing ever loads" is not fully met while SEC-05 is open (see US-15 for the DoS part).

## Follow-ups from the US-2 review

### US-7 Confirm before deleting   [priority: must]  [status: done (2026-11-20, PO accepted on e2e evidence; client re-check inside the US-2 re-review)]
As a user I want to be asked before a picture is deleted so that I do not lose a picture by a misclick or a keypress.
Acceptance criteria:
- Given a picture When I press its Delete button Then nothing is deleted yet and I am asked to confirm, with the picture's title (or a clear fallback) named in the question.
- Given the confirmation is shown When I choose Cancel, press Escape, or click outside Then the picture is kept and focus returns to the Delete button.
- Given the confirmation is shown When I confirm Then the picture is deleted as in US-2.
- Given the confirmation is shown When I use only the keyboard Then I can reach, confirm and cancel it, and focus stays inside it.
- Given a touch device When I press Delete Then the confirmation buttons are easy to hit (at least 44px).
Out of scope: undo / trash bin (later, would need soft delete and a retention rule that fits "no longer stored").

### US-8 Honest security wording   [priority: must]  [status: done for now (2026-11-20); must be re-checked when US-6 ships]
As a user I want the page to say only what is true so that I do not believe my pictures are protected from people who can open the app.
Acceptance criteria:
- Given the app has no login When I read any text on the page Then it does not say or imply my pictures are "safe", "private" or "protected" from other people; it may say they are encrypted in the database, and says what that means in plain words (for example "stored encrypted in the database").
- Given login exists (US-6) When I read the page text Then the wording is reviewed again and matches what is true.
- Given the wording changes When docs/SEO copy and `docs/seo/entity-facts.md` (if present) mention safety Then they are consistent with the page.
Note: this can be dropped or rewritten when US-6 ships, but it is a must now because the current text is misleading.

### US-9 Distinguishable pictures (labels and date)   [priority: must]  [status: done (2026-11-20, PO accepted on e2e evidence; client re-check inside the US-2 re-review)]
As a user, including one who uses a screen reader, I want each picture to be told apart from others so that I know which one I am opening or deleting.
Acceptance criteria:
- Given several pictures without a title When a screen reader reads their buttons Then each name is unique (for example "Untitled picture, added 14 Nov 2026 10:32") instead of the same label repeated.
- Given a picture with a title When I look at its tile Then I see the title and the date it was added.
- Given an untitled picture When I look at its tile Then I see a clear "Untitled" text and the date.
- Given the viewer is open When I read it Then it shows the title and the date.
- Given two pictures uploaded in the same minute Then their accessible names are still different (add time to the second, or a position such as "3 of 12").
- Given the tile, Delete and viewer controls When checked for WCAG AA Then every one has a unique accessible name, and the date text has enough contrast in light and dark mode.
Out of scope: editing the title after upload.

### US-10 Retry when the first page fails   [priority: should]  [status: todo]
As a user I want a "Try again" button when the gallery cannot load so that I do not have to reload the page.
Acceptance criteria:
- Given the first page request fails When the gallery shows its error state Then I see a generic message and a "Try again" button.
- Given I press "Try again" When the request succeeds Then the gallery (or empty state) is shown and the error is gone.
- Given I press "Try again" When it fails again Then I still see the error and the button.
- Given the error state When read by a screen reader Then it is announced and the button is keyboard reachable. The message is the same style as the "Load more" error.

### US-11 Thumbnails in the grid   [priority: should]  [status: todo]
As a user I want the grid to load small previews so that the gallery is quick and does not use my mobile data on full-size images.
Acceptance criteria:
- Given a gallery page of 24 pictures, each up to 4MB When I open it on a mobile connection Then grid tiles load previews, not the originals, and the page meets LCP < 2.5s on mobile (performance budget).
- Given I open a picture in the viewer Then the full image is loaded.
- Given a picture saved before thumbnails existed When I open the gallery Then it still shows (preview made on demand or full image as fallback) and no data is lost.
- Given a thumbnail is stored Then it is encrypted like the picture (US-4) and never sent to the database as plaintext.
- Given an SVG Then it keeps its own sharp rendering and is not converted to a raster preview without the PO's agreement.
- Given a picture is deleted Then its thumbnail is deleted too.
Note: needs an ADR from the architect (image processing, storage cost, Vercel limits) and a security review (decoding images is a new attack surface). Moved out of "Later".

### US-12 Next / previous in the viewer   [priority: should]  [status: todo]
As a user I want to move to the next or previous picture inside the viewer so that I can browse without closing it each time.
Acceptance criteria:
- Given the viewer is open on a picture that has neighbours When I press Next / Previous (buttons or arrow keys) Then the neighbouring picture in grid order is shown, with its title and date.
- Given the viewer is on the first loaded picture Then Previous is disabled; on the last loaded picture with no more pages Then Next is disabled.
- Given the viewer is on the last loaded picture and more pages exist When I press Next Then the next page is loaded and the first new picture is shown (error and retry as for "Load more").
- Given I delete the picture shown in the viewer (after confirming) Then the viewer moves to a neighbour, or closes if none remain.
- Given a touch device Then I can swipe, and the buttons are at least 44px.
- Given keyboard-only use Then the controls are reachable, have unique names, and the current position ("3 of 12") is announced.

### US-13 Prove SVG display in the gallery (e2e)   [priority: must]  [status: done (2026-11-20, in the 108-test Playwright run, desktop and mobile)]
As the product owner I want an automated test showing SVGs display in the grid at a sensible size so that the US-2 SVG criterion is proven, not assumed.
Acceptance criteria:
- Given an SVG with width and height, and one without, uploaded through the app When the gallery opens Then both tiles show a rendered picture (non-zero size, within the tile bounds, not stretched) on desktop and mobile.
- Given an SVG with a very large declared width/height (for example 10000 x 10000) Then the tile is still within the grid size.
- Given the test runs Then it uses the test database, cleans only what it created, and has no fixed waits.
- Test name mirrors the criterion ("US-2: shows an SVG at a sensible size").
Hand-off: automated-tester.

### US-14 Gallery polish   [priority: could]  [status: todo]
As a user I want small conveniences so that the gallery feels finished.
Acceptance criteria:
- Given my deletion succeeded Then I see a short confirmation that is also announced to screen readers.
- Given a slow image Then the tile shows a placeholder until the image arrives, with no layout jump (CLS < 0.1).
Out of scope: undo, sorting options, search.

## Release blockers (security)

### US-6 Sign in so only I see my pictures   [priority: must for any public release]  [status: todo]
As a user I want to sign in so that only I can see, upload and delete my pictures (SEC-01).
Acceptance criteria:
- Given I am not signed in When I open the app or call any `/api/pictures` address Then I get a sign-in page or a 401, and no picture ID, title or image is returned.
- Given I am signed in When I open the gallery Then I see only my pictures.
- Given another user's picture address When I request it Then I get "not found" (same answer as for a picture that does not exist).
- Given I delete or upload Then it affects only my account.
- Given a state-changing request from another site Then it is refused (SEC-10).
- Given the sign-in page When I read the wording Then it matches US-8.
Interim (until this ships): any shared or public deployment must be gated with Vercel Deployment Protection or basic auth. Method of authentication is for the architect to choose.
Out of scope: social sign-in, password reset, roles, sharing.

### US-15 Uploads cannot stall the server   [priority: must for any public release]  [status: todo]
As the owner I want SVG processing to be bounded so that one upload cannot freeze or exhaust the server (SEC-02).
Acceptance criteria:
- Given the hostile samples measured by the security-engineer (2MB single path, one element with ~230k attributes, 2MB style block) When uploaded Then each is rejected or finished within about 2 seconds, with a generic error, and the server stays responsive to other requests.
- Given a normal logo-sized SVG Then it is still accepted and looks the same (US-5).
- Given a Jest test with the slow samples Then it fails if processing exceeds the limit.

### US-16 Limits against abuse   [priority: must for any public release]  [status: todo]
As the owner I want rate limits and a storage budget so that scripted uploads cannot fill the database or exhaust the service (SEC-03).
Acceptance criteria:
- Given a client sends uploads faster than the limit When the limit is passed Then it gets "429 Too many requests" with a generic message, and normal use is not affected.
- Given the total stored size reaches the budget When anyone uploads Then the upload is refused with a clear message and nothing is saved.
- Given the limits Then they are documented as configuration (names only, no secret values).

## Data quality

### US-17 No duplicate pictures   [priority: should]  [status: doing - accepted with conditions for local use (2026-11-20); rejected for public/shared use]

#### PO decision on US-17 (2026-11-20): ACCEPT WITH CONDITIONS (not yet `done`)
Checked against the criteria: rejecting a duplicate with the agreed wording, "Show it", same bytes with another title, parallel uploads (exactly one stored), delete then re-upload, SVG sanitised-equal, the 409 contract, secrecy of hash and key, and the backfill (reports groups, deletes nothing, repeatable, says whether the rule is on) are covered by Jest 132 and Playwright 108 + 6 owner tests, and were proven for real: migrations 001-005 and the backfill on throwaway databases (deferred with exit 2, resolve, idempotent, fresh database has the rule at once); the owner's own dev database was migrated and backfilled (4 pictures fingerprinted, unique index present); a real re-upload of an existing picture showed the notice and stored nothing. Two real bugs found by tests were fixed (owner page gate, stale "Show it" data). The "Several files at once" and "Per user" criteria are deferred by design and do not count. Criteria: MET.
Checked against the done definition:
- Tests pass: yes.
- Security: implementation review found no critical/high/medium; SEC-22, 24, 25, 26, 27, 28 closed. But (a) SEC-29 was fixed in code after the review and is not yet re-verified by the security-engineer, and `findings.md` still lists SEC-29 and SEC-31 as open (SEC-31's README content now exists); (b) SEC-30 (low), SEC-20 (reduced), SEC-23 (latent until US-6) are open; (c) SEC-01/02/03 are open highs for the app as a whole, not caused by this story.
- Docs: README, CHANGELOG and `docs/api/pictures.md` written by the technical-writer (commands verified by reading only). `docs/deployment.md` and a Command Prompt form of the owner command are missing.
- Client: APPROVE, no required changes; three optional wording changes (US-19).
Decision:
- Local / private use (one person, own machine, owner database local): ACCEPTED, as for US-2. The rule is already on in the owner's database.
- Public or shared deployment: REJECTED. SEC-01/02/03 block it (as for US-2). In addition, a hosted database cannot finish the rollout today: the backfill refuses non-local hosts until the SEC-06 TLS fix (US-23) exists, SEC-23 must be fixed with US-6, and SEC-30 matters when a session runs against production data.
- Why not `done` yet: the workflow wants no open findings that belong to the change and a reconciled security record. SEC-29 must be re-verified and `findings.md` brought in line with reality (US-18). The 55P03 held-lock test is not done; it does not block local use (the guard and timeouts were verified on throwaway databases) but it must exist before a hosted rollout (US-21).
Must-do before US-17 can be called `done` (local use):
1. US-18 complete: security-engineer re-verifies SEC-29, closes it or says why not, and `findings.md` totals and SEC-31 are corrected.
2. Migration 005 and the code that writes `content_hash` go into one commit (SEC-22 condition; everything is untracked now), so the rule cannot be applied without the code.
3. Client re-check at acceptance recorded here (already APPROVE; keep the entry current if US-19 changes the wording).
4. The README/CHANGELOG state clearly that the rule is only on after migration 005 (already written; the technical-writer confirms after US-19/US-24 changes).
Not required for `done` but required before public/hosted use: US-6, US-15, US-16, US-20, US-21, US-23, US-24, and SEC-23 handled as part of US-6.
As a user I want the app to refuse a picture I have already stored so that my gallery does not fill with the same file twice and I am told clearly why.
Decision (user, 2026-11-20): a duplicate upload is rejected with a clear message. It is not silently answered with the existing picture.
Definition: a duplicate is a byte-identical file. For SVG, identical after sanitisation (US-5). The title does not count. Near-duplicates (resized or re-saved copies) are not duplicates.
Client validation: approved with changes, changes applied (date 2026-11-20).
Agreed direction (the architect details it in an ADR; not fixed here): detection uses a keyed hash, never a plain hash, so that someone with database access cannot confirm that a known file is stored. The database itself enforces uniqueness, so two simultaneous uploads cannot both succeed. Existing pictures need a one-off check before the rule can apply.
What you can expect (plain words, also the basis for the wording shown to users):
- Only exact copies are caught: the very same file, uploaded again.
- A picture that was resized, cropped, edited or re-saved is a different file and is saved as a new picture.
- The message never promises more than that (it does not say "we check for similar pictures").
When the rule is on (important):
- The uniqueness rule is NOT enforced until the old duplicates are resolved by the owner and the unique index (migration) is applied. Until then, duplicate uploads can still be saved.
- The owner is told that it is on in two places: the release notes / README step that says when to apply the migration, and the final output of the backfill script (for example "No duplicates left. You can now apply the uniqueness migration" or "N groups still need your decision; the rule is not on yet").
Open question for the user: is uploading several files at once wanted? The upload form takes ONE file at a time today (no `multiple` attribute in `components/UploadForm.tsx`). Multi-file upload is NOT part of this story; if wanted it becomes its own story.
Acceptance criteria:
Rejecting a duplicate:
- Given a picture is already stored When I upload the same file again Then the upload is rejected, nothing new is stored (no new row, and the existing picture is unchanged), and I see an error message next to the upload form.
- Given the duplicate error is shown Then it is announced to screen readers (role="alert"), is keyboard reachable if it contains an action, and has enough contrast in light and dark mode (WCAG AA).
- Wording (exact, user-facing). Anything the user sees uses "already in your gallery" and never the words "duplicate", "rejected", "conflict" or "409":
  - Same title, or no title: "You already have this picture in your gallery. Nothing was added." followed by a [Show it] button.
  - Different title (stored title is "A"): "You already have this picture, saved as “A”. Nothing was changed." followed by a [Show it] button. The existing picture keeps its current title.
- Given the message is shown Then it does not blame the user, does not say "failed", and does not claim the file was saved.
- Given the message is shown Then "Show it" is styled as a button, is keyboard reachable, and has a touch target of at least 44px (height and width).
- Given I choose "Show it" Then the existing picture opens directly in the viewer, even if it is far down the gallery or on a page not yet loaded (the page may look the picture up by its id), and it does not matter where it is in the list.
- Given the viewer was opened with "Show it" When I close the viewer Then I am back where I was (same scroll position, and focus returns to the "Show it" button or the upload form).
- Given the duplicate message is shown When I pick a different file or change the form Then the message is cleared.
- Given a different-title duplicate When the page shows the stored title "A" Then the page looks the title up itself from the existing id (through the normal decrypting read path); the API response does not carry it.
Not a duplicate:
- Given a picture that is not stored yet When I upload it Then it is saved and appears in the gallery as in US-1, with no duplicate message.
- Given two different pictures that look similar (different bytes) When I upload both Then both are stored.
Same bytes, different title:
- Given a picture is stored with title "A" When I upload the same file with title "B" or with no title Then it is rejected as a duplicate and the stored title stays "A".
Simultaneous uploads:
- Given the same new file is sent twice at the same moment (two parallel requests) When both finish Then exactly one picture is stored; one request succeeds and the other gets the duplicate answer; no server error is shown to the user.
Delete and re-upload:
- Given a stored picture When I delete it (US-2/US-7) Then I can upload the same file again and it is saved.
- Given a duplicate was rejected When I delete the original and upload the file again Then it is saved.
SVG:
- Given two SVG files that differ only in content that sanitisation removes or normalises to the same output (for example a script element, an event handler, or an external link that US-5 strips) When I upload both Then the second is rejected as a duplicate of the first.
- Given two SVG files whose sanitised output differs Then both are stored.
API contract (documented by the architect in `docs/api/`, checked by tests):
- Given a duplicate upload When the API answers Then the status is 409, the body has only an error code (for example "duplicate") and the id of the existing picture (a generic message may accompany it), and nothing else about it: no title, no hash, no size. The user-facing wording above is built by the page, not taken from the API body.
- Given any other error (validation, size, type, SVG) Then its status and message are unchanged from US-1/US-5.
- Given the existing id in a 409 When it is used Then it refers to a picture that exists now (not a deleted one).
Secrecy:
- Given any request, response, log line or error message Then the content hash and the key it is made with never appear in it, and the key is not stored in the database.
- Given someone who can read the whole database Then the stored hash values cannot be matched to a known file without the application secret (the hash is keyed).
- Given the hash is stored Then it is only the fingerprint; the picture and title stay encrypted as in US-4.
Existing pictures (one-off backfill):
- Given pictures saved before this story When the backfill runs Then it computes the fingerprint for each one and reports every group of pre-existing duplicates (ids and count per group, no picture content and no titles in the report or logs).
- Given the report lists groups Then the owner can open the pictures of each group and look at them side by side, not just read ids. For example: the script output lists each group with ids and a link/path per picture, or a simple owner-only page or route shows each group. Viewing goes through the existing decrypting image route, never straight from the database, and the report or logs hold no keys, no plaintext and no titles. Whether this is a script listing or a page is for the architect to decide; if it is a page, it is not public, is `noindex`, and is not linked from the gallery.
- Given pre-existing duplicates are found Then nothing is deleted or merged automatically; the owner decides (deleting through the normal delete, US-3/US-7), and the uniqueness rule is applied only after the owner has resolved them (or the report is empty).
- Given the backfill finishes Then its final output states clearly whether the uniqueness rule can now be switched on (migration applied) or is still waiting for the owner, as described in "When the rule is on".
- Given the backfill is run twice Then the result is the same and it changes no pictures.
- Given there are no duplicates Then the backfill completes and the uniqueness rule can be applied.
Several files at once (deferred, not built in this story):
- Given multi-file upload is ever added When several files are chosen Then non-duplicates are saved, and duplicates are reported by name with a count (for example "2 of 10 pictures were already in your gallery and were skipped"). Not tested now, because the form takes one file at a time.
Per user (when US-6 ships):
- Given login exists When two different users upload the same file Then both are stored. A duplicate is only a file the same user already has. The 409 only ever returns the id of the caller's own picture, never another user's.
Test requirements (automated-tester, from the criteria above; names mirror them, for example "US-17: rejects a duplicate upload"):
- Jest: fingerprint is stable for the same bytes, differs for different bytes, differs when the key differs, and is not a plain hash of the bytes; SVG variants that sanitise to the same output give the same fingerprint; service maps a unique-violation to the duplicate result; secrets never appear in logs or error bodies; backfill reports duplicates, deletes nothing and is repeatable.
- Playwright (dedicated test database from `.env.test`, desktop and mobile): upload then upload again shows the role="alert" message and the gallery still has one picture; same bytes with a different title is rejected; "Show it" opens the existing picture in the viewer (including one far down the gallery or not yet loaded) and closing the viewer returns the user to where they were; the exact wording for same-title/untitled and different-title cases (and none of the words "duplicate", "rejected", "conflict", "409" visible); "Show it" has a touch target of at least 44px; delete then re-upload succeeds; a non-duplicate still uploads; two parallel uploads of one file store exactly one (checked in the database or via the list API); the 409 body matches the contract. Tests clean up only what they created and use no fixed waits.
Out of scope: near-duplicate or perceptual detection (resized, re-compressed or re-saved copies), merging or auto-deleting existing duplicates, a "replace the existing picture" option, duplicate warnings across users, a bulk "find duplicates" screen for everyday users, multi-file upload (separate story if wanted), and a "merge" or "keep this one" action in the owner view of old duplicates.
Hand-off checklist (workflow.md order):
- [x] client: validated the story from the user's view (approved with changes, changes applied 2026-11-20). [ ] client re-check at acceptance (wording, "Show it" behaviour, same-bytes-different-title rule, owner view of old duplicates).
- [ ] architect: ADR (keyed hash derived from `ENCRYPTION_KEY`, key separation from the encryption key, unique index, concurrency, SVG fingerprint point in the pipeline, per-user change with US-6), migration `db/migrations/004_*.sql` (content_hash column, backfill-then-index order, key_version interplay), API contract in `docs/api/`.
- [ ] security-engineer: threat model in `docs/security/` (hash oracle and known-file confirmation, key derivation, timing, 409 information leak, backfill report handling, log hygiene).
- [ ] ui-designer: the two agreed messages and the "Show it" button (44px target), states, tokens, accessibility (for the PO and client to approve).
- [ ] Implementation (main session).
- [ ] automated-tester: Jest and Playwright from the criteria above.
- [ ] security-engineer: review of the diff; no critical/high findings open from this change.
- [ ] client: review the result; project-owner accepts or rejects.
- [ ] technical-writer: README, `docs/`, API doc, backfill run instructions (verified commands only), CHANGELOG; env var names only, no values.
Note: SEO/AEO/GEO not needed (no public page changes). The backfill and the migration need an owner decision step before the unique index is created; the story is not done until that step is recorded here.

## Follow-ups from the US-17 review (2026-11-20)

### US-18 Re-verify SEC-29 and reconcile the findings record   [priority: must]  [status: todo]   (security-engineer)
As the owner I want the security record to match the code so that I know what is really open.
Acceptance criteria:
- Given SEC-29 (`?host=` bypass, `--env-file` not overriding shell variables) was fixed in code When the security-engineer re-tests it Then `?host=` and `hostaddr` and several hosts are refused, the printed target is the host `pg` would use, and an already-set `DATABASE_URL`/`ENCRYPTION_KEY` either loses to the chosen env file or is refused; the result (closed, or still open and why) is written in `docs/security/findings.md`.
- Given the technical-writer has written the US-17 README content When `findings.md` is read Then SEC-31 is closed, or lists only what is still missing (for example the stale lines in ADR-0004 and `docs/api/pictures.md`).
- Given the findings table When totals are read Then they match the table (open/closed counts after the change).
- Given SEC-06 When read Then it still states that the shared TLS helper must use the parsed host (links US-23).
Hand-off: security-engineer. Out of scope: new features.

### US-19 Three small wording and notice changes from the client   [priority: could]  [status: todo]
As a user I want the duplicate notice and the owner page to be as clear as possible.
Acceptance criteria:
- Given the duplicate notice is shown When I look at it Then it stands out a little more than now (a stronger card: clearer border or background), still WCAG AA in light and dark mode, still `role="alert"`, still without the words "duplicate", "rejected", "conflict", "409".
- Given the upload form When I read the hint text Then a line under the form says "The same picture can only be added once." and the existing hint on types and size is unchanged.
- Given the owner page finds no groups When I read the empty state Then it says "No exact copies found. You are all set." instead of "Every picture in your gallery is different. You are all set."
- Given these changes When tests run Then the Jest and Playwright tests that name the old text are updated to the new text (not deleted), all still pass, and the client re-checks the wording.
Hand-off: ui-designer (notice), implementation, automated-tester, client. Out of scope: other copy.

### US-20 Host and Origin check (SEC-30, linked to SEC-10)   [priority: should for local session, must for any public release]  [status: todo]
As the owner I want requests from other sites or unexpected host names refused so that a website open in my browser cannot upload to or read from my local server, especially during an owner session that uses the real database and key.
Acceptance criteria:
- Given the server runs (at least when the owner session is on, better always in dev) When a request arrives with a Host that is not `localhost:<port>` or `127.0.0.1:<port>` Then it is refused with a generic error and nothing is read or written.
- Given a state-changing request (POST, DELETE) When its Origin or Sec-Fetch-Site is not the app itself Then it is refused with a generic error and nothing is stored or deleted.
- Given normal use from the app's own page When I upload, delete or load more Then everything works as before (existing Jest and Playwright tests stay green).
- Given the e2e test server When tests run Then a cross-origin POST and a request with a wrong Host are refused.
- Given the README When the owner session is described Then it also says to use a separate browser profile and to stop the server afterwards (technical-writer).
Link: this is also the SEC-10 fix; US-6 must keep it. Hand-off: architect (where the check lives), automated-tester, security-engineer review.

### US-21 Test that migration 005 fails fast when the table is busy   [priority: should]  [status: todo]
As the owner I want proof that the migration gives up quickly instead of blocking the app so that rollout cannot cause an outage.
Acceptance criteria:
- Given another session holds a lock on `pictures` When migration 005 runs Then it fails with SQLSTATE 55P03 within about 5 seconds, prints the "table was busy" hint, does not apply the index, and exits non-zero (not the deferred exit 2).
- Given the lock is released When the migration is run again Then it applies (or is deferred only because of real duplicates).
- Given the test When it runs Then it uses a throwaway or dedicated test database, releases its lock in a `finally`, and has no fixed waits beyond the timeout under test.
Hand-off: automated-tester. Needed before any hosted rollout; not required for US-17 local `done`.

### US-22 Safer owner e2e cleanup (SEC-20)   [priority: should]  [status: todo]
As the owner I want e2e tests that can only touch what they created so that a wrong environment can never lose real pictures.
Acceptance criteria:
- Given the owner e2e tests When they clean up Then they delete only the ids they created, not all rows.
- Given the tests start When the database is checked Then a marker proves it is the dedicated test database (not just a name containing "test") and they refuse to run otherwise.
- Given a test fails in the middle When `afterEach` runs Then the unique index is re-created first, in a `finally`, before anything that can throw, so the next run cannot pass for the wrong reason.
- Given these changes Then no test is deleted or weakened and Jest/Playwright stay green.
Hand-off: automated-tester; security-engineer confirms SEC-20 can be closed.

### US-23 Hosted databases can finish the rollout (SEC-06)   [priority: must for any hosted use]  [status: todo]
As the owner I want a verified TLS connection to a hosted database so that its password and data cannot be read or changed on the way, and so the backfill and migration can be used there.
Acceptance criteria:
- Given a non-local database host When the app, `migrate.mjs` or the backfill connects Then the certificate is verified; there is one shared helper for all three.
- Given a `DATABASE_URL` with `?host=`, `hostaddr` or several hosts, or a host name that only contains "localhost" Then the helper decides "local" from the host `pg` really uses (parsed with `pg-connection-string`) and refuses or verifies accordingly (links SEC-29).
- Given a hosted database When the backfill runs Then it no longer refuses on host alone, but still prints the target, needs `--yes`, and the rest of US-17 "Existing pictures" holds.
- Given Jest When it runs Then the helper is tested with the tricky URLs above.
Hand-off: architect, security-engineer review.

### US-24 Deployment guide and Command Prompt owner command   [priority: should]  [status: todo]
As the owner I want a deployment guide and the owner-session command for every shell I use so that I follow the safe steps.
Acceptance criteria:
- Given `docs/deployment.md` When I read it Then it covers the rollout order (code first, then migration 005, also on fresh environments), the rollback snippet, exit code 2 and the line "US-17 uniqueness rule is NOT on", one distinct `ENCRYPTION_KEY` per environment (Vercel: Sensitive), Postgres logging advice (`log_statement = none`, parameter length 0), the gating needed until US-6 (Deployment Protection or basic auth), and that `OWNER_TOOLS_ENABLED` is never set on Vercel. Env var names only, no values.
- Given the owner-session section of the README When I use Windows Command Prompt Then it shows the Command Prompt form (for example `set OWNER_TOOLS_ENABLED=1` then `npm run dev -- -H 127.0.0.1`, and how to clear the variable afterwards) next to bash and PowerShell, and keeps `-H 127.0.0.1`.
- Given any command in these docs Then it was run or checked against `package.json` (documentation rule); the Command Prompt form is actually run once on Windows.
- Given the stale lines (`docs/adr/0004-duplicate-detection.md` about `db/pending/`, `docs/api/pictures.md:87` about `Cache-Control`) Then they are corrected (architect for the ADR, technical-writer for the API doc).
Hand-off: technical-writer, architect.

## Open questions to the user

### Q-1 Is uploading several files at once wanted?   [status: open]
The upload form takes one file at a time. Multi-file upload is not part of US-17 and nothing is planned until the user answers. If yes: it becomes its own story, using the already written deferred criterion (non-duplicates saved, duplicates reported by count, for example "2 of 10 pictures were already in your gallery and were skipped"), plus limits for total size and count (links US-16).

### Later
Albums, undo / trash bin for delete, search, external object storage for >4MB files, key rotation (SEC-11), AES-GCM AAD (SEC-08), nonce-based `script-src` (SEC-09).
