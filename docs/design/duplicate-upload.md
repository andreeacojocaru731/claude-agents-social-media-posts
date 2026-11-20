# Design spec: US-17 "No duplicate pictures" (upload notice, PictureViewer, owner page)

Status: proposed, for PO and client approval. Sources: `docs/backlog.md` US-17, `docs/adr/0004-duplicate-detection.md` (section 9 and "Owner view"), `docs/design/tokens.md`, `app/globals.css`, `components/UploadForm.tsx`, `components/PictureCard.tsx`.
Figma: the file in `docs/design/tokens.md` is still "link TBD" and no Figma file exists, so no Figma file was created. This document is the spec only. Frames should be drawn from it once the Figma file exists. No application code was changed.

All colours below are existing tokens (`bg-surface`, `text-fg`, `text-muted`, `border-line`, `accent`, `danger`). No new token is needed. Tailwind class names are given as guidance for implementation.

---

## 1. Notice under the upload form

### 1.1 Purpose and tone
This is information, not a failure. The user did nothing wrong and nothing is lost. So: neutral surface, accent used only as a thin marker, no `danger` colour, no "failed", no warning triangle. An "info" circle icon (decorative, `aria-hidden="true"`) is allowed.

Words that must never appear in anything the user sees in this notice: duplicate, rejected, conflict, error, 409, failed. Also never "saved" as a claim for the new upload, and never "similar".

### 1.2 Exact messages
| Case | Text (exact) | Action |
|---|---|---|
| Stored title is empty, or equals the submitted title after trimming | `You already have this picture in your gallery. Nothing was added.` | [Show it] |
| Stored title "A" is non-empty and differs from the submitted title after trimming (including a submitted empty title) | `You already have this picture, saved as “A”. Nothing was changed.` | [Show it] |
| Title lookup (`GET /api/pictures/{id}`) failed for a reason other than 404 | Use the first message (ADR section 9). [Show it] stays. | [Show it] |
| "Show it" gets 404 (the picture was deleted in the meantime) | `That picture is no longer in your gallery. You can add it now.` | none (see 1.7) |
| "Show it" fails for another reason (network, 500) | `We could not open that picture. Please try again.` | [Show it] stays |

Typography: curly quotes “ ” exactly as written. The title is rendered as a text node (React escapes it), never as HTML. A long title (max 120 characters) wraps (`break-words`), no truncation, so the sentence stays readable and is announced in full. An empty stored title never uses the second message.

### 1.3 Layout (mobile-first)
Position: directly under the button row of the form, above the file-type hint line, inside the form card. The existing `data-testid="upload-error"` paragraph stays as is. The notice and the upload error are mutually exclusive (setting one clears the other).

```
Mobile (default, < 640px)                 Desktop (sm and up)
+--------------------------------+        +--------------------------------------------------+
| (i) You already have this      |        | (i) You already have this picture in your        |
|     picture in your gallery.   |        |     gallery. Nothing was added.      [ Show it ] |
|     Nothing was added.         |        +--------------------------------------------------+
|     [ Show it ]                |
+--------------------------------+
```

- Container: `mt-4 flex flex-col gap-3 rounded-2xl border border-line bg-bg p-4 sm:flex-row sm:items-center sm:justify-between`. Left accent bar 4px: `border-l-4 border-l-accent`.
- Background `bg-bg` (not `bg-surface`) so the notice reads as inset inside the white form card in light mode, and in dark mode. Both pairings are checked below.
- Text: `text-sm text-fg`, line height 1.5, one paragraph element. Icon 20px, `text-accent`, `shrink-0`, aligned to the first line.
- Spacing scale used: 12 (gap), 16 (padding), 16 (margin-top). Radius 16px (card token).
- Mobile: button is below the text, left aligned with the text (not under the icon), natural width. Desktop: button on the right, text on the left, vertically centred.
- Appearance motion: none required. If a fade is added, wrap it in `motion-reduce:transition-none`.

### 1.4 "Show it" button
- Element: `<button type="button">`, visible label `Show it`. Do not add an `aria-label` that changes the name (label in name rule).
- Style: secondary outline, so it does not compete with the primary "Add picture": `min-h-11 min-w-11 rounded-full border-2 border-accent bg-transparent px-5 font-medium text-fg hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2`.
- Touch target: at least 44 x 44 px (`min-h-11 min-w-11`). With the label and `px-5` the width is about 90px. Never rely on the text size for this.
- Why outline and not the filled accent style: white text on `#6366F1` is 4.47:1, just under the 4.5:1 AA threshold for normal text (see 1.8). Using `text-fg` on the notice background avoids that problem for this new control.
- States: default, hover (`bg-surface`), focus-visible (ring, 2px accent, offset 2px; ring contrast is non-text so 3:1 applies, see 1.8), active (`opacity-80`), loading while the title/picture is fetched (label stays `Show it`, `aria-busy="true"`, `disabled`, `opacity-60`, no text change so the accessible name stays stable), disabled never otherwise.

### 1.5 Accessibility and focus behaviour
- The notice element is `<div role="alert" data-testid="duplicate-notice">` containing the sentence in a `<p>` and the button. `role="alert"` is assertive and atomic, so the whole sentence is read, then the button is discoverable by Tab. Do not add `aria-live` on top of `role="alert"`.
- The element is mounted when the 409 arrives (not hidden/shown with `hidden`), so assistive tech announces the insertion. The `min-h-5` placeholder pattern used by `upload-error` is not needed.
- Focus does NOT move to the notice when it appears. After the user pressed "Add picture", focus stays on that button (it is re-enabled after the request). Reason: moving focus would skip the announcement context and trap people who want to retry.
- Keyboard order (DOM order, no positive tabindex): Picture file input, Title input, Add picture, Show it, (page continues: gallery cards). The notice sits after the button row in the DOM, so "Show it" is the next Tab stop after "Add picture".
- Show it pressed: fetch metadata (if not yet fetched), open `PictureViewer` (section 2). Focus moves into the viewer, onto its Close button. On close, focus returns to "Show it" (see section 2 for the fallback). The notice stays visible while and after the viewer is open (it is only cleared by the rules in 1.6).
- Screen reader name check: the visible label "Show it" is the accessible name. The context comes from the preceding sentence, which is read as part of the alert.
- Zoom and reflow: at 320px width and 200% zoom the text wraps, the button stays fully visible, nothing scrolls horizontally.
- Reduced motion: no required animation.

### 1.6 When the notice clears
The notice is removed (the element unmounts) when any of these happens:
- the file input `change` event fires (including choosing a different file or clearing the selection);
- the title input `input` event fires (any edit);
- a new submit starts (the request is made again);
- an upload succeeds.
It is not cleared by closing the viewer, by scrolling, or by a timer (it never auto-dismisses, a timed alert is an accessibility failure). There is no close "x" button, because the two clearing actions above cover it. Focus handling when it clears: if the notice contained the focused element ("Show it"), focus moves to the input that triggered the clear. This only happens when the user edits an input, so focus is already there.

### 1.7 404 wording and "no dead end"
If "Show it" (or the metadata lookup) returns 404, the picture was deleted after the 409. Behaviour:
1. Replace the notice content with `That picture is no longer in your gallery. You can add it now.` (same `role="alert"` container, `data-testid="duplicate-notice"`, with `data-state="gone"`; no [Show it] button, because there is nothing to show).
2. The file and title inputs keep their values, so the user can press "Add picture" again, and it is now stored. This is the way out; the text says it plainly.
3. Focus: the "Show it" button was just removed, so focus moves to the "Add picture" button (it is the logical next action). Use a programmatic `.focus()` on that button; announce comes from the alert.
4. The gallery refreshes (`router.refresh()`) so the removed picture does not remain as a ghost.
The text is plain, honest, and blames nobody. It does not say "error" or "not found".

### 1.8 Contrast check (WCAG 2.1 AA)
Computed from the token hex values (relative luminance, ratio rounded down to 2 decimals). Text needs 4.5:1, non-text UI (borders, focus ring, icon) 3:1.

| Pair | Light | Ratio | Dark | Ratio | Result |
|---|---|---|---|---|---|
| Notice text `fg` on notice bg (`bg`) | #0F172A on #FAFAFA | about 17.1 | #E5E7EB on #0B0F1A | about 15.5 | pass |
| "Show it" label `fg` on notice bg | #0F172A on #FAFAFA | about 17.1 | #E5E7EB on #0B0F1A | about 15.5 | pass |
| Hover bg `surface` under label | #0F172A on #FFFFFF | about 17.9 | #E5E7EB on #121826 | about 14.3 | pass |
| Accent border / icon / focus ring on notice bg | #6366F1 on #FAFAFA | about 4.3 | #818CF8 on #0B0F1A | about 6.6 | pass (needs 3:1) |
| Accent focus ring on `surface` | #6366F1 on #FFFFFF | about 4.5 | #818CF8 on #121826 | about 6.0 | pass (needs 3:1) |

Finding to hand to implementation and the PO: the existing primary button style (`bg-accent` with `text-accent-fg` #FFFFFF) is about 4.47:1 in light mode, a hair under 4.5:1 for normal-weight 16px text. This is existing behaviour (also on "Add picture"), not new in this story. Suggested fix, to be agreed: darken the light-mode `accent` to `#4F46E5` (about 6.3:1 with white) in `tokens.md` and `globals.css`. Not applied here (tokens are the PO's/Figma's call). The new notice avoids the issue by not using filled accent for text.

### 1.9 States for this view
The upload form's own states remain as is; US-17 adds these:
| State | What the user sees |
|---|---|
| Default | Form, no notice. |
| Loading | "Add picture" shows `Saving…` and is disabled (existing). While "Show it" fetches: the button is `aria-busy` and disabled. |
| Duplicate (notice) | Section 1.2, first two rows. Gallery unchanged, form inputs keep their values. |
| Different stored title | Second row. Existing picture keeps its title. |
| Error | Generic errors unchanged (`upload-error`, `text-danger`). Show-it failure and 404 per 1.2 and 1.7. |
| Success | A new picture is saved: no notice, form resets, gallery refreshes (existing US-1 behaviour). |
| Empty | Gallery empty state unchanged (US-1). |

---

## 2. Reusable `PictureViewer`

Extract the viewer dialog from `PictureCard` (the block with `data-testid="viewer"`) into `components/PictureViewer.tsx` (`"use client"`). `PictureCard` and the notice both use it. The delete confirmation stays in `PictureCard`; the viewer only views.

### 2.1 Props
```ts
type PictureViewerProps = {
  picture: Pick<PictureDto, "id" | "title" | "createdAt">; // same shape as a list item
  label: string;                       // accessible name, e.g. labelFor(p, position) or title / "Untitled picture"
  onClose: () => void;                 // called on Close, Escape and backdrop click
  returnFocusRef?: React.RefObject<HTMLElement | null>; // where focus goes after close
};
```
- Image source is derived inside: `/api/pictures/${picture.id}/image` (decrypting route, never the DB).
- The viewer does not render anything when not mounted. The parent decides by mounting it: `{open && <PictureViewer ... />}`.
- Alt text: the image uses `alt={label}` (as today). The date uses `formatAdded` and `<time dateTime>`.
- Opened from `PictureCard`: `returnFocusRef` is the open button (`openerRef`). Opened from the notice: it is the "Show it" button ref.

### 2.2 Markup and look (unchanged visual from the current viewer)
- Backdrop: `fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4`.
- Panel: `max-h-full max-w-3xl`. Image `max-h-[80vh] rounded-2xl bg-surface object-contain`. Under it: title (`Untitled` fallback), `<time>` date in `text-white/80`, and the Close button `min-h-11 rounded-full bg-white/15 px-5 text-white hover:bg-white/25` with `data-testid="viewer-close"`.
- Contrast: white on black/80 is far above 4.5:1; `text-white/80` (about 12:1 on a dark backdrop) passes. The Close button label is white on a mostly black overlay: pass. The backdrop works the same in light and dark mode.
- `data-testid="viewer"` stays on the dialog, `viewer-date` on the time, `viewer-close` on the button, so existing e2e tests keep working.

### 2.3 Accessibility behaviour
- `role="dialog"`, `aria-modal="true"`, `aria-label={label}`. (If a visible heading is added later, switch to `aria-labelledby`.)
- Mount: focus moves to the Close button (`autoFocus` is fine, or a ref focus in an effect).
- Focus trap: Close is the only focusable element, so Tab and Shift+Tab keep focus on Close (call `preventDefault` on Tab and re-focus it). If more controls are added later, the trap cycles first to last. Background content is not reachable (`aria-modal`; optionally mark the rest of the page `inert` while open).
- Escape closes. The listener is on `document` and removed on unmount. If a delete confirmation is open above the viewer, Escape closes the confirmation first (it stops propagation; the viewer is not stacked with it today because delete closes the viewer).
- Backdrop click closes (click on the backdrop element only; clicks inside the panel call `stopPropagation`, as now).
- On close (any of the three ways): call `onClose()`, then focus `returnFocusRef.current`. Fallback when that element is no longer in the document: focus the upload form's file input (`data-testid="file-input"`) when opened from the notice, otherwise the gallery list heading. Never leave focus on `<body>`.
- Scroll position preserved: opening the viewer does not navigate, does not change the URL and does not scroll. Lock background scrolling with `overflow: hidden` on `<html>` while open (do not use the `position: fixed; top: -scrollY` trick). Read `window.scrollY` on open and, on close, restore it with `window.scrollTo(0, saved)` only if it differs (defence). Remove the lock in the effect cleanup (also on unmount from a route change).
- Reduced motion: no animation required. If a fade is added, honour `motion-reduce`.
- The image load: show the same `bg-surface` placeholder behind the image; if the image fails to load, show text `This picture could not be loaded.` (`role="status"`) in place of the image, and keep Close working.
- A picture opened by "Show it" that was not on a loaded gallery page works the same, because it only needs the id and the metadata.

### 2.4 States
Default (image + details), loading (placeholder box with `aspect-square` until the image loads), error (the text above), success is the default. Empty is not applicable.

---

## 3. Owner page `/owner/duplicates`

Owner tool for resolving old identical pictures (ADR-0004, "Owner view"). Server Component, `force-dynamic`, `notFound()` unless the owner flag is on, `robots: noindex, nofollow`, not linked from the gallery. The visible wording uses "identical" and does not use "duplicate" (consistency with the user-facing rule, even though the URL does). Layout works on mobile, but the primary use is a laptop.

### 3.1 Page structure
```
[Owner tool banner]
h1  Identical pictures
p   Pictures that are the exact same file. Nothing is deleted unless you delete it.
Group 1 of 3  ·  2 pictures
[ tile ][ tile ]   (side by side)
Group 2 of 3  ·  3 pictures
[ tile ][ tile ][ tile ]
```
- Single `<h1>`. Each group is a `<section aria-labelledby="group-N">` with an `<h2 id="group-N">` "Group N of M" and a count `N pictures`.
- Page container `mx-auto max-w-5xl px-4 py-6 sm:px-6`.

### 3.2 Owner-tool banner (always visible)
- Placement: top of the page, above the `h1`, full width, not dismissible. Markup: `<div role="note" data-testid="owner-banner">`.
- Text (exact): `Owner tool. This page is for the person who runs this app. It is not part of the public gallery.`
- Style: `rounded-2xl border border-line border-l-4 border-l-accent bg-surface p-4 text-sm text-fg`, an "info" icon `aria-hidden`. Contrast as in 1.8 (fg on surface about 17.9 light, 14.3 dark).
- Not `role="alert"` (static, not an interruption).

### 3.3 Group layout
- Group card: `rounded-3xl border border-line bg-surface p-4 sm:p-6`. Spacing between groups 24.
- Tiles grid inside: `grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-3` (so pictures are side by side from two columns up; groups larger than 3 wrap to the next row. A group is never horizontally scrolled).
- Tile (an `<li>` in a `<ul>`): `rounded-2xl border border-line bg-bg overflow-hidden`.
  - Thumbnail: `<img src="/api/pictures/{id}/image" alt="Picture {n} of {count} in group {g}" loading="lazy">`, `aspect-square w-full object-contain bg-surface`. `object-contain` (not cover) so the owner can compare the whole image. The image is a link-free `<img>` for the first version; opening it larger uses `PictureViewer` via a `button` wrapping the image (`aria-label="Open picture n of count in group g"`, `data-testid="owner-open"`).
  - Details (`p-3`, `text-sm`): Added: `<time dateTime>` formatted with `formatAdded`; Type label (`JPEG`, `PNG`, `WebP`, `GIF`, `SVG`) as a small pill `rounded-full border border-line px-2 text-xs`; Size (`1.2 MB` / `340 KB`) in `text-muted`. Titles are not shown (the story's report holds none, and the list query returns none).
  - Delete button: `min-h-11 min-w-11 rounded-full px-3 text-sm text-danger border border-line hover:bg-surface focus-visible:ring-2 focus-visible:ring-danger`, label `Delete`, `aria-label="Delete picture n of count in group g"`, `data-testid="owner-delete"`. Danger text on `bg` (#E11D48 on #FAFAFA about 4.6; dark #FB7185 on #0B0F1A about 7.6) passes (the existing delete button uses the same).
- Order: by date added, oldest first (the same order as the backfill report, so group and picture numbers match the script output). The oldest tile is not labelled "original"; there is no "keep this one" action (out of scope).

### 3.4 Delete (reuses US-7)
- "Delete" opens the same confirmation as the gallery (`role="alertdialog"`, `aria-modal`, Cancel focused first, Tab trapped between Cancel and Delete, Escape cancels, backdrop click cancels unless busy). Implementation note: extract that block from `PictureCard` into a shared `ConfirmDelete` component, the same way as the viewer, so the two pages cannot drift. Title line for an untitled picture: `Delete this picture?` (the owner page does not know the title; it must not decrypt titles).
- Same text as US-7 for the body: `This permanently removes the picture. It cannot be undone.`
- Calls `DELETE /api/pictures/{id}`, same as today (404 counts as already gone).
- Success: the tile is removed in place, the group header updates (`1 picture left`), `role="status"` text says `Picture deleted.` (`data-testid="owner-delete-status"`, polite). Focus moves to the next tile's Delete button, or to the group heading if the group has no more tiles. The page does `router.refresh()`.
- If a group is down to one picture, it stays on screen until the next page load, with a calm line in the group header: `Only one copy left. Nothing more to do for this group.` (`data-testid="owner-group-done"`). The group is gone from the list after a reload.
- Failure: inline under the tile, `role="alert"`, `text-danger`, `Could not delete the picture. Please try again.` (same as the gallery), focus back on that tile's Delete button.

### 3.5 Warning before deleting the last remaining picture of a group
When the tile being deleted is the only one left in its group (the others were already deleted in this visit), the confirmation changes so the owner cannot wipe a picture by accident:
- Title: `Delete the last copy of this picture?`
- Body (replaces the standard body): `This is the only copy left. Deleting it removes the picture from your gallery completely. This cannot be undone.`
- The confirm button label is `Delete last copy` (still `bg-danger` with white text; contrast white on #E11D48 is about 4.7 and white on dark-mode #FB7185 is only about 2.7, so in dark mode use dark text on the danger button, `text-accent-fg`-style #0B0F1A, about 7.4; note the existing gallery confirm button has this dark-mode contrast issue, see open questions).
- Cancel stays the default focus (the safe action).
- `data-testid="owner-delete-last-warning"` on the extra warning paragraph/title wrapper.
- A group of 2 or more shown pictures uses the standard confirmation.

### 3.6 States
| State | Content |
|---|---|
| Default | Banner, h1, intro, groups (3.3). |
| Empty | Banner, h1, then a centred card: heading (h2) `No identical pictures found`, text `Every picture in your gallery is different. You are all set.` `data-testid="owner-empty"`. No dead end: a text link `Back to the gallery` (min 44px target). |
| Loading | `app/owner/duplicates/loading.tsx`: banner (static), h1, and 2 skeleton group cards (`animate-pulse motion-reduce:animate-none`, `bg-line` blocks, `aria-hidden`), with a visually hidden `Loading identical pictures…` in `role="status"`. `data-testid="owner-loading"`. |
| Error | `error.tsx` (client): in the same page shell, `role="alert"`, text `We could not load this page. Please try again.` (no details, no ids), button `Try again` (min 44px, calls `reset`). `data-testid="owner-error"`. |
| Success | After a delete: `Picture deleted.` status and updated group header (3.4). When the last group is resolved and the page reloads, the empty state shows. |
| Not enabled | The route is `notFound()`: the normal app 404 page, nothing about the owner tool is revealed. |

### 3.7 noindex and visibility
- `export const metadata = { robots: { index: false, follow: false }, title: "Identical pictures" }`.
- Response headers: `X-Robots-Tag: noindex, nofollow` via `/owner/:path*` in `next.config.ts` (ADR).
- Not in the sitemap, not linked from the gallery or any public page, covered by `robots.ts` disallow.

### 3.8 Keyboard and tap targets
- Tab order: banner (no stop), per group: tile 1 open-picture button, tile 1 Delete, tile 2 open button, tile 2 Delete, and so on, then the next group. All visible focus rings use the 2px ring from the tokens.
- Every interactive element is at least 44 x 44 px, including `Try again` and `Back to the gallery`.
- The viewer from this page is the same `PictureViewer` (returns focus to the tile's open button).

---

## 4. `data-testid` list for e2e

Existing and kept: `upload-form`, `file-input`, `title-input`, `upload-button`, `upload-error`, `picture-card`, `open-picture`, `picture-title`, `picture-date`, `delete-button`, `delete-error`, `delete-confirm`, `delete-cancel`, `delete-confirm-button`, `viewer`, `viewer-date`, `viewer-close`.

New:
| Test id | Element |
|---|---|
| `duplicate-notice` | The `role="alert"` container (same id for the 404 and fetch-failure variants; `data-state` = `same` / `different-title` / `gone` / `show-failed`) |
| `duplicate-message` | The `<p>` with the sentence (assert exact text here) |
| `duplicate-show` | The "Show it" button |
| `viewer` / `viewer-close` | Reused; `viewer` is rendered by `PictureViewer` in both places |
| `owner-banner` | Owner-tool banner |
| `owner-group` | Each group `<section>` (add `data-group-size`) |
| `owner-group-done` | "Only one copy left" line |
| `owner-picture` | Each tile (`<li>`) |
| `owner-open` | Button that opens the viewer from a tile |
| `owner-type` | Type label pill |
| `owner-size` | Size text |
| `owner-date` | The `<time>` in a tile |
| `owner-delete` | Per-tile Delete button |
| `owner-delete-last-warning` | Extra warning shown when deleting the last remaining picture |
| `owner-delete-status` | `Picture deleted.` status |
| `owner-delete-error` | Inline delete failure |
| `owner-empty` | Empty state |
| `owner-loading` | Loading skeleton |
| `owner-error` | Error state |
| `owner-retry` | `Try again` button |
The confirmation reuses `delete-confirm`, `delete-cancel` and `delete-confirm-button`.

Checks the tests can make from this spec: exact text via `duplicate-message`; none of `duplicate|rejected|conflict|error|409|failed` (case-insensitive) in the notice text; bounding box of `duplicate-show` at least 44 x 44 on desktop and mobile; `role=alert` present; focus on `duplicate-show` after the viewer closes; the notice is gone after `fill` on `title-input` or `setInputFiles`.

---

## 5. Summary
- Notice: neutral inset card with accent bar, the two exact messages, outline "Show it" button (44px), `role="alert"`, no focus steal, clears on file/title change, 404 gives plain text and points to "Add picture".
- `PictureViewer`: props `picture`, `label`, `onClose`, `returnFocusRef`; dialog semantics, Escape, backdrop, focus trap on Close, no navigation so scroll is preserved.
- Owner page: banner, groups side by side with thumbnail, date, type, size, per-picture Delete via the shared US-7 confirmation, last-copy warning, empty/loading/error states, noindex.
- No Figma frames were created (Figma file link is TBD).

## 6. Open design questions
1. Light-mode accent contrast: white on #6366F1 is about 4.47:1 (under AA for normal text). Suggest darkening light accent to #4F46E5. PO to decide, and the token change needs to go into `tokens.md` and `globals.css`.
2. Dark-mode danger button (existing delete confirmation): white text on #FB7185 is about 2.7:1, below AA. Suggest dark text (#0B0F1A) on the danger button in dark mode. Affects the existing US-7 dialog, so it is a fix to the existing UI, not only this story.
3. Size on the owner page: ADR says the group query returns "ids, dates and types only". Showing size needs `size_bytes` (not secret) added to `listDuplicateGroups`. The architect should confirm. Without it, drop the size line.
4. Should the owner page offer per-picture Delete at all? ADR marks it "optional, PO to decide". This spec assumes yes (the owner needs it to resolve groups). If no, remove 3.4 and 3.5.
5. Shared `ConfirmDelete` extraction (like the viewer) is recommended so the owner page reuses US-7 exactly. It is an implementation change in `PictureCard`; the main session decides.
6. Message rule when the stored title differs only by letter case or spaces ("a" vs "A", trailing space). This spec compares after trimming and case-sensitively, as in the ADR. PO to confirm.
7. 404 wording `That picture is no longer in your gallery. You can add it now.` needs PO and client approval (the ADR leaves the wording to the designer and PO).
8. Optional: a "Show it" for several pictures at once is not designed (multi-file upload is out of scope).
