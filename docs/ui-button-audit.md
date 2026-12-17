# UI button audit (owner request: "make it a button, no link style buttons, apply globally")

Rule: an element that does something (not a page change) is a real button. Links are for navigation only.
One shared class, `.btn-secondary-sm` (outline pill, 36 px high, 44 px under 768 px width or on touch, hover, active, `:focus-visible` ring, `.is-danger` variant in `#9b2226`, `.hidden`/`[hidden]` honoured). Primary actions keep their primary style.
Guard: `tests/suites/29-ui-buttons.js` (no visible `button`/`[role=button]` is underlined text on a transparent, borderless box; `+ Add a source` has a border; probes for states that need a server answer).

## Changed (22 controls)

| # | Where | Control | Old look | New look |
|---|---|---|---|---|
| 1 | Study Studio, Sources panel header | `+ Add a source` (`#studioAddBtn`) | 13 px underlined green text (`.studio-link`, removed) | `btn-secondary-sm`; header now wraps (`flex-wrap`), title left, button right |
| 2-3 | Sidebar sync area | `Sign out` (`#btnSyncSignOutLink`), `We're moving: back up first` (`#btnMoveBackup`) | 12 px grey underlined text (`.sync-link-btn`) | `btn-secondary-sm`, full width of the sidebar block, text wraps |
| 4 | Tutor, error message | `Copy details` (JS-built) | underlined green inline text | `btn-secondary-sm` (32 px on desktop to sit in the 11.5 px note line, 44 px on touch) |
| 5-14 | Modals: Knowledge Bay picker Close/Cancel, Tutor attach Close/Cancel, Export picker Close, References KB attach Close/Cancel, Move modal Close, Scrape preview Discard, Knowledge Bay reader Copy text | `.btn-nav` used outside `.view-header`, where it has no style: plain text | `btn-secondary-sm` |
| 15 | Handwriting / Template / Reviewer | `Clear All` | 14 px grey text, red on hover | `btn-secondary-sm is-danger` (destructive colour kept) |
| 16 | Tool progress | `Start Over` | grey text | `btn-secondary-sm` (still right aligned) |
| 17 | Tool error | `Start Fresh` | grey text | `btn-secondary-sm` |
| 18-22 | Link / YouTube panels Cancel (2), Export picker `Back`, Move modal `Close`, Move modal `Copy` | `.refs-panel-btn.ghost`: transparent text, no border | white with a border (still next to the primary of the same family; 44 px on touch; focus ring added) |

Changed assertions in existing suites: none (no suite selected the removed classes `studio-link`, `sync-link-btn` look or `btn-nav` in modals; ids and text are unchanged). 26-ui-tutor-studio only checks that `#studioAddBtn` is a BUTTON.

## Left as they are (and why)

- **Navigation links**: sidebar `nav-link`s, home `mode-card`s, `View all →` (to #tutor), privacy/terms links in the sign-in gate, consent text and sidebar footer, `Open` / `Report a problem` anchors in Study Studio rows and jobs tray (`href` navigation; the jobs tray ones already render as pills), `← Back` / `← Study aids` anchors (already `studio-btn ghost` pills), the "New address" link in the move modal (external site), legal-page links. Inline links in paragraphs and legal text.
- **Already buttons** (border or filled background): `studio-btn` family, primary tailwind buttons, `jobs-row-actions`, `status-banner-retry`, `move-banner-btn`, `error-copy-btn`, `hist-clear-btn`, `history-chip`, `toast-action-btn`, `tutor-nudge-btn`, `kb-quick-pick`, `kb-url-btn`, `confirm-btn-cancel/ok`, `export-picker-option`, `refs-adder-btn`, `sync-btn`.
- **Icon-only or glyph controls** (no text to read as a link): close `✕` buttons (`#scrapePreviewClose`, `#kbReaderClose`, `studio-close`, toast/banner/nudge closes), hamburger, rail/collapse, lightbox arrows, `kb-row-peek`, `kb-delete`, `rm-btn`, `tutor-chip-x`, `history-entry-del`.
- **Tabs, menu items and list rows**: `studio-tab` (segmented control), `studio-menu-list` items (Regenerate, Delete in a menu), `.tutor-menu button`, `.bm-item`, `.aud-seg` (transcript segment rows), `studio-source-main` rows. These are menu/tab/list patterns with their own hover and selected states, not text links.
- **`msg-action-btn`** (Copy / Retry under a tutor message): icon plus label toolbar with a hover chip. Kept; if the owner wants these bordered too, the class can be swapped for `btn-secondary-sm` in one place (JS-built).
- **"browse" in drop zones** (`<span class="underline">` inside the drop zone button/div): a hint inside a bigger bordered drop target, not a separate control.
- `audio-spike.html`: developer spike page, not shipped navigation; its buttons are not underlined text.
- `privacy.html`, `terms.html`: no action controls (only links).
- PDF tool (P3, other branch): not on this branch. The guard visits `#pdf` automatically when `#viewPdf` exists, so that branch is checked once merged; its builder should use `btn-secondary-sm`.

## Not verified here

Real phones and other browsers (only Chromium at 320/390/1280); the coarse-pointer rule is covered by the width rule only (Playwright runs with a fine pointer). `Copy details` in a real chat error was checked through a probe with the same classes, not a live error.
