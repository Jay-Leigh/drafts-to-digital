# Roadmap plans, from 17 Dec 2026

Status: PLAN. Prepared but flexible: each plan has steps, gates, "adjust if" triggers and rollback. Owner decides at every gate. Raise blockers before proceeding.
Roles: O = owner, C = Claude orchestrator, B = Sonnet builder, R = Opus reviewer (design review only, high-risk areas), H = Haiku mechanical.
Rules in force: GCP/n8n/Drive read-only unless approved; secrets redacted; owner merges and imports n8n; import n8n only when no job is running; one draft PR per step; lean tests (one combined Sonnet pass per PR).

## A. Audio transcription (P1)

Inputs: docs/design-audio-p1.md (v2), design-audio-v9-server.md (v2), review-audio-p1.md, review-audio-v9-server.md, legal-audio-p1-draft.md.
Facts now (17 Dec): n8n saves NO production executions (failed and successful both "Do not save"); manual editor runs DO save, so never test with real audio there. Binary mode on server disk, memory, HTTP/2, volumes: unknown (project not visible to owner); verify on a local n8n. Timeout Workflow is on with 0:0:0, meaning unknown, check locally.

### A0. Gates before release (all must be true)
1. S1+S2 tests green. 2. P1a works on iPhone Safari and Android Chrome at 20 min, 1 h, 3 h (spike reports). 3. Local n8n test passes (A4). 4. Opus pass findings fixed (A5). 5. T-live passes (A7). 6. Legal text live 14 days before release. 7. Owner has a go on the load test.
If a gate fails: release date moves, nothing else. No partial public release.

### A1. S1 + S2 pure server parts (B, running on branch claude/audio-v9-s1s2)
Done when: t-v9-audio.js and t-v9-redis.js pass, the 16-row matrix is real, no change to v8 bundles or index.html.
C review: read the report, spot-check the Xing refusal and the settle marker, list deviations from the design, update the design doc if the builder found it wrong.
Adjust if: builder reports design ambiguity, fix the doc first (C), then the code.

### A2. Spike reports (O)
Run audio-spike.html on iPhone Safari and Android Chrome: MP3 and M4A at 20 min, 1 h, 3 h; send "Copy report".
Decide per format: ok / shorter limit / unsupported (written in the P1a limits table).
Adjust if: a phone cannot decode 3 h of any format, set that format's cap to what the report supports and say so in the UI text.

### A3. Legal and announcement (18 Dec; C drafts, O approves, outside check of the recording-law sentence)
Steps: (1) align draft to 24 h result retention and no "audio is not kept" sentence; (2) PR with privacy and terms text, banner, TERMS_VERSION bump, effective date 14 days later; (3) O gets the outside check of the South African recording-law sentence BEFORE merge; (4) O merges; banner live.
Adjust if: outside check changes the consent sentence, change the draft and the consent tick-box text together. If the 14-day rule would be missed, move the release date, not the notice.

### A4. Local n8n check (B or C; needs the same n8n version as production)
Run n8n 2.29 locally with the production env style (note: production env unknown, so test BOTH default filesystem binary mode and `N8N_DEFAULT_BINARY_DATA_MODE=memory`).
Measure: (a) after a normal audio job, is the binary folder empty; (b) after kill -9 mid-job, are orphans left, how long; (c) memory per 20 min chunk and per 3 chunks; (d) is the JWT checked before the multipart body is read; (e) what Timeout 0:0:0 does; (f) max body accepted vs N8N_PAYLOAD_SIZE_MAX.
Outputs: facts section appended to design-audio-v9-server.md, privacy wording decision.
Adjust if: orphans persist, add a cleanup step in the workflow and an owner cron/runbook item and use "deleted automatically within N hours" wording.

### A5. P1a client (B; after A1 and A2)
Scope: file pick, consent tick-box, decode in bounded windows, 16 kHz mono, lamejs CBR MP3 32 kbps, ~20 min chunks at the quietest point with 6 s lead and tail, chained job group audio_transcribe (browser stays open), progress/cancel, IndexedDB sth_audio playback copy until the user deletes it, transcript to Knowledge Bay (cap 250k chars), format converter module for M4A and OGG.
Tests: fake server in the test harness, one combined pass.
Done when: a 3 h file works end to end on the fake server on desktop, plus the phone matrix from A2.
Adjust if: memory kills the tab on a phone, lower the window size, then lower the per-format length cap.

### A6. S3 / P1b server v9 (B; after PR #49 merged (done), v8.1 live (done), S1, S2)
Scope: buildV9 in n8n/tools/build.js, audio nodes, wiring, hello v9, audiobudget, validate.js, e2e, M5/M6 measurements. Bundle sth-workflow-v9-bundle.json built with STH_EXTRA_ORIGIN.
Gate: validate.js passes, five webhooks carry both origins, all prior suites still pass.
Opus pass (R): one run on the reserve/settle matrix and n8n internals, with the code and A4 facts in front of it. Findings fixed before A8.

### A7. T-live (needs a working GEMINI_API_KEY_FC in a NEW session; O sets the variable, never pastes)
Tests: lie.mp3 cut to 60 s (billing basis, walked samples vs container duration); 20 min real chunk; audio/mpeg accepted by gemini-3.5-flash-lite; modelVersion strings; output tokens per second on dense speech; thinking field default.
Adjust if: model rejects audio/mpeg, fall back to gemini-2.5-flash-lite and re-weight audioUnits; if tokens per second are higher, update weights table and daily caps.

### A8. Runbook step 24 and privacy facts (B/H; after A4 and A6)
Runbook: import order, no job running, forged-token test, load test, repair step (single ZREM), rollback (re-import v8 bundle, set sth_flag_jobs and audio flag off).
Privacy facts final wording from A4.

### A9. P1c exports and sync (B; parallel to A6)
Exports for transcripts (txt, docx, md), Knowledge Bay save, Drive sync field `audio` plus hidden sth-audio-<id>.json using the carry-unknown rules (256 KiB total, 64 KiB per value).
Adjust if: sync size is exceeded for 3 h transcripts, store transcript in the hidden file only and keep a pointer in the main file.

### A10. Release (O, about 1 Jan 2027)
Order: O imports v9 bundle with no job running; runbook step 24 checks; forged-token test (mandatory); load test; O merges client PR; TERMS_VERSION already bumped at A3; announce done. Watch daily_units and `aud:rvz` for 3 days.
Rollback: re-import v8 bundle; set the audio switch off; client hides the feature when hello version < 9.

## B. PDF tool

Inputs: research note (scratchpad, summarised here). Libraries: @cantoo/pdf-lib 2.11.1 (MIT, jsDelivr only) for writing, pdfjs-dist 6.5.438 for previews; SRI computed at build time. Out of scope: cryptographic or advanced signatures, OCR, text editing, server storage, XFA, Word conversion. Nothing leaves the device.

### B0. Common rules
Own page section like Study Studio, no n8n, no new Drive scope. No in-app poll (owner decision 17 Dec 2026); the research ranking was inferred (no student survey exists), so build P3 first and let the owner decide P3b/P4 from feedback.
Memory: soft warning ~50 MB, hard stop ~150 MB; measure on a mid-range Android and an iPhone before fixing the numbers.
Test PDF set: Afrikaans/isiZulu text, locked file, 80 MB scan, XFA form, 300-page file, rotated pages, phone-camera scan.
Fallback if the fork regresses: pdf-lib 1.17.1 (cdnjs and jsDelivr).

### B1. P3 organise and merge (about 2 PRs)
PR-1 shell and loading: drag/drop and picker (multiple), PDF.js lazy low-scale thumbnails (free canvases), password prompt for locked PDFs, iOS canvas limits (16,777,216 px), size warnings, "nothing leaves your device" note, minimum iOS version decision (test the legacy PDF.js build).
PR-2 operations and output: reorder (drag plus move buttons for touch and accessibility), rotate, delete, extract selected, split by ranges or every N, merge PDFs plus images to PDF, undo, download with size before and after.
Gates: the test PDF set passes on desktop Chrome, iPhone Safari, Android Chrome; no network request carries file bytes (assert in a test).
Adjust if: the fork's bundle misses fontkit or fails on iOS, switch writing to pdf-lib 1.17.1 for P3 (no fonts needed for organise).

### B2. P3b reduce size (1 PR; owner decides after P3 feedback)
Re-render pages to JPEG at chosen quality (low/medium/high) with a live size estimate and a "text becomes pictures" warning; portal limits shown (CPUT 2 MB, UFS 2 MB, DUT 7 MB, Unisa 20 MB; check yearly).
Adjust if: little demand after P3, defer. If a phone runs out of memory, process page by page with a progress bar and a page cap.

### B3. P4 fill and sign (2 PRs; after B1)
PR-1 fill: AcroForm text, checkbox, radio, dropdown with a Latin font by default; embedded Unicode font only when needed (Tshivenda etc.); regenerate appearances; "type text anywhere" on non-form PDFs; flatten option.
PR-2 sign: draw, type (script font embedded), upload image; place, resize, rotate; optional date stamp; signature saved on device only if the user opts in; disclaimer (research note section 3) and exclusion list; no "certified" wording.
Legal: legal:brief for the disclaimer; check ECTA s1, s13 on SAFLII before publish; owner approves wording; effective with a TERMS_VERSION bump if terms change (14-day rule).
Adjust if: custom-font form appearance renders badly outside Acrobat, limit fill to Latin fonts and say so.

### B4. Release (each PR)
Features ship behind the normal flow; privacy/terms updated if device storage list changes (signature image); notice 14 days before the terms bump.

## C. Known follow-ups (small PRs; batch 3-4 per PR; H/B; one combined test pass)
| # | Item | Likely cause and fix | Test |
| C1 | Escape does not close the result modal | add keydown handler shared by all modals, focus return | suite: open modal, Escape closes, focus back |
| C2 | 401 after export does not re-auth | export path misses the renew/re-auth hook used by jobs | suite: forged 401 on export then renew then retry once |
| C3 | Error-report scrubber mangles ".docx or PDF" | scrubber regex eats file-type words; narrow it to emails, tokens, ids | unit: scrub strings table |
| C4 | Stale test s1a G5 (placeholder text) | update expected text | the suite itself |
| C5 | Tutor New chat and Knowledge Bay saves fail with all storage blocked | wrap storage access, fall back to memory, show a notice | suite with blocked storage |
| C6 | No sign-out control when sync shows "Re-connect Google" | add Sign out beside the reconnect action | suite: click, state cleared |
| C7 | iOS Safari may block opening the exported Doc tab | open on user gesture or offer a download link fallback | manual iPhone test (O) |
| C8 | Suite 15 "with the silent renewal" timing flake | replace fixed waits with state polling | run 10 times, 10 pass |
| C9 | Remove leftover github.io redirect URIs in the OAuth client (O, optional) | none | sign-in test |
| C10 | n8n: later drop the old origin from the bundles after a quiet period (3 months) | rebuild without STH_EXTRA_ORIGIN old side | preflight on both origins |
Order: C1+C3+C4 (tiny) first; then C2+C6; then C5; C7 and C8 whenever a phone/time is free.

## D. Timeline (target, adjust at each gate)
- 17 Dec: switch done, Google brand verification approved.
- 18 Dec: audio legal PR and announcement (after the outside check).
- 18-24 Dec: S1+S2 review, P1a build, spike reports in, C-batch 1.
- 28 Dec - 1 Jan: S3 build, local n8n test, Opus pass, T-live (needs a key in a new session).
- about 1 Jan: audio release if all A0 gates pass; otherwise slip, no partial release.
- Jan: PDF P3 (B1), then P3b, then P4 with the legal review; C-batches in gaps.
