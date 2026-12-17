# Audio transcription legal text: what was applied

Branch `claude/audio-legal`. Source: `docs/legal-audio-p1-draft.md` (sections 2 and 3) on `claude/audio-p1-1796848901`, design-audio-p1 v2, design-audio-v9-server v2. Drafting support, not legal advice.

## Framing (owner, 17 Dec)
The notice period is waived for audio. The text is written in the present tense as a feature of the service. There is no `#upcoming` box, no in-app banner, no `index.html` change. `TERMS_VERSION` is NOT changed and the meta lines ("Effective 10 December 2026") are NOT changed: suite 07 ties them together.

**Release-day step (the only one):** the owner bumps `TERMS_VERSION` in `index.html` and the "Effective / Last updated" meta line in both pages to the same new date (this forces re-acceptance). Merge only after the n8n retention test and the outside legal check below.

## Files changed
- `privacy.html`: In short bullet; new `<h3 id="audio">Audio transcription</h3>` (steps, other people's voices, children and sensitive recordings, limits, retention in one place); two data-table rows plus a per-sign-in counter row; section 3 paragraph; section 4 appdata note; section 5 paragraphs (Gemini, Cloud Run, Upstash, Drive, jsDelivr libraries); section 8 delete bullet; section 14 Redis rows, browser storage (`sth_audio`, audio parts in `sth_jobs`), Drive paragraph; edits to existing sentences (files row, pickup list, background answer, History expiry, direct fallback, "keeps running after you close", server deletion bullet, hidden Drive data bullet, "handwriting transcription" naming).
- `terms.html`: In short bullet; section 2 feature list; section 7 Recordings; section 8 audio accuracy paragraph; section 9 three prohibited uses; section 10 Audio transcription availability paragraph; section 11 data removal.
- `tests/suites/07-legal.js`: new test (anchor `#audio`, links, no upcoming box, VERIFY/OWNER markers present, no "not kept / never stored / not stored / deleted immediately / keeps no ..." in any audio/recording/transcript sentence, retention wording and 24 hours present). The existing "notice banner removed" assertion still holds.

## Retention wording used (owner decision 3)
"Processed temporarily and deleted automatically" for the audio part on the server; finished transcript part at most 24 h on Upstash (or until collected), state note at most 72 h; playback copy and transcript on the device until deleted; Google logs prompts for a limited, unstated time. No sentence says audio is "not kept" or deleted immediately.

## Markers left in the text
- `<!-- VERIFY: n8n local test -->`: privacy in-short, `#audio` (server step), data row 1, terms section 10. Remove when the n8n binary-mode / `kill -9` / memory checks pass (design v9 section 5).
- `<!-- OWNER: outside legal check before merge -->`: the South African recording-law sentence, in privacy `#audio` and terms section 7 (kept as drafted, no statutes cited).
- `<!-- VERIFY: payload carries no fileName or title -->`, `<!-- VERIFY: confirm no audio entry is written to sth-jobs-v1.json -->`, `<!-- VERIFY: counter lifetime / sign-in id in the v9 build -->` (twice), `<!-- VERIFY: final list of pinned libraries ... -->`, `<!-- VERIFY: suite 07 key scan after the P1a client build -->`.

## The 16 flagged inconsistencies
1. Model name: already fixed on main (privacy names `gemini-3.5-flash-lite`). Audio text uses the same. Resolved.
2. "Server keeps no files" depends on n8n binary mode: audio text says "processed temporarily and deleted automatically" + VERIFY. Existing sentences about other features untouched.
3. Per-sign-in counter vs "not linked to anyone": new row says it is filed under a random sign-in id, linked to a sign-in but not a name; the existing "not linked" sentence stays for service-wide counters. Resolved.
4. "Keeps running after you close the app": exception for audio added in the background paragraphs, `#audio` Limits and terms section 10. Resolved.
5. "Sent directly" fallback: exception for audio added in both privacy places and terms 10 (audio waits). Resolved.
6. Pickup list: "audio transcription" added to the not-collected list; VERIFY that no audio entry is written to `sth-jobs-v1.json`.
7. File name sent to Google: audio text says no file name is sent, with VERIFY (existing PDF wording unchanged).
8. No 48 h Gemini copy for audio: stated in section 5 paragraph.
9. History 30 days vs transcripts: "audio transcripts do not expire" added next to the History expiry sentence.
10. Safari eviction: covered in `#audio`; section 8 sentence unchanged.
11. Consent record location: `#audio` says the tick is kept on the device and the server does not check it.
12. Section 3 blanket acceptance of special personal information: NOT changed, owner question (a).
13. No conflict.
14. Naming: "handwriting transcription" used in the background sentences and `#audio`; the app UI still says "Transcribe" until the client PR renames it (owner question (b)).
15. Sync-file unknown-field passthrough (M6) must merge before the client writes `audio`: release dependency, no text change.
16. Dates: version bump at release forces re-acceptance (release-day step above).

## Questions for the owner
a. Tighten privacy section 3 so the "you accept processing" sentence does not read as blanket consent for children's, health or research recordings (item 12)?
b. The old tool's UI label: rename "Transcribe" to "Handwriting transcription" in the client at the same release (item 14)? Terms already say "Handwriting transcription".
c. Section 4's Limited Use wording and the "Sync file in your Google Drive" data row were not edited (new rows and section 14 cover audio); say if you want the sentence added there too.
d. Outside check of the recording-law sentence (the OWNER marker) before merge.
e. Facts the VERIFY markers depend on: n8n binary mode and deletion, the payload file name, the audio counter name and lifetime (design says 2 days), the final pinned-library list, no audio entry in `sth-jobs-v1.json`.

Suite 07 warns "privacy.html names sth_audio, which the page does not contain": expected until the audio client (P1a) merges.

## Owner answers (17 Dec 2026)
1. Privacy section 3 and the Children and sensitive recordings paragraph tightened: processing is only as described and never replaces consent the law requires; the user stays responsible. Applied.
2. Rename the app's "Transcribe" button and labels to "Handwriting transcription" at the audio release (client change, separate small PR at release; the legal text already uses the new name). Open.
3. The Drive sync row now names audio transcripts (separate hidden file per recording; the recording itself is not synced). Applied.
4. Outside legal check of the recording-law sentence: owner confirmed it will be done; merge waits for it.

## Addendum, legal PR 2 (17 Dec 2026): device-storage list and server retention
Branch `claude/audio-legal-2`. Drafting support, not legal advice. `TERMS_VERSION` and the Effective dates are NOT changed (release step).

### Changed
- `privacy.html` (browser storage, section 14): names `sth_flag_audio` (a "1" switch for pre-release preview, no content, never sent) and lists the `sth_audio` key prefixes `rec:` record, `seg:` converted pieces (playback copy), `res:` raw answer per part, `tx:` transcript, `prep:` conversion-in-progress marker, `day` seconds sent today. States what Delete copy (pieces only, transcript stays) and Delete (record, pieces, raw answers, transcript, marker) remove; `day` holds no content and is replaced daily. Clears the suite 07 warning.
- Server retention (`privacy.html` in short, data-table row, `#audio` step 3; `terms.html` section 10), from `docs/findings-n8n-local-audio.md` section 4: a temporary copy is kept while the job runs and deleted automatically, normally within about 15 minutes after the job ends (measured 13 to 14.5 min locally); after a server crash it can stay until the server's temporary storage is cleaned, no time promised. No "not kept / never stored" wording. 24 h result and 72 h state note were already present and are unchanged.
- `tests/suites/07-legal.js`: the VERIFY-marker assertion now expects the Cloud Run marker; the retention regex expects "deletes it/that copy automatically, normally within about 15 minutes".

### Markers
- REMOVED: `VERIFY: n8n local test` (4 places: privacy in short, data row, `#audio` server step; terms section 10): the local findings settle the n8n behaviour. REPLACED by the kept marker below.
- REMOVED: `VERIFY: suite 07 key scan after the P1a client build`: P1a is on main, the scan passes, every key is named.
- KEPT (new text): `VERIFY: Cloud Run /tmp type and CPU throttling not yet checked` (privacy x3, terms x1). Owner `gcloud` access is not available, so the 15 minutes is a local figure; if `/tmp` is RAM or CPU is throttled between requests the time may be longer.
- KEPT: `OWNER: outside legal check before merge` (privacy `#audio`, terms section 7); `VERIFY: payload carries no fileName or title`; `VERIFY: confirm no audio entry is written to sth-jobs-v1.json`; `VERIFY: counter lifetime ...` (two places); `VERIFY: final list of pinned libraries ...`.

### For the owner
- "About 15 minutes" rests on the local run only. If you prefer not to state a number until Cloud Run is checked, change it to "temporarily" (one phrase in four places; update the test regex).
- Findings M5 (unauthenticated uploads leave temp files that n8n never deletes) is a security finding, not described in the legal text. If you decide to promise a bound for orphaned files, it needs the front gate and cleanup first.

## Owner decision, 17 Dec 2026 (late)
"About 15 minutes" kept. The error-reports paragraph of privacy.html no longer says files and text "are not kept there": it says no record of requests is saved, nothing is kept as stored data, and a temporary copy may be held while processing (deleted automatically, normally within about 15 minutes; after a crash until cleaned). Applies to every upload feature, not only audio.

## Addendum, legal PR 3 (17 Dec 2026): Drive sync and exports of audio transcripts (PR #65, branch `audio-p1c`)
Branch `claude/audio-legal-3`. Drafting support, not legal advice. `TERMS_VERSION` and the Effective dates are NOT changed; `index.html` untouched; `terms.html` unchanged (its text names neither the Drive fields nor the exports, and its in-short and section 7/10 wording stays true). No new markers; all new sentences are statements of what the P1c code does and carry none. Existing `OWNER` and `VERIFY` markers are untouched.

Sentences added or changed in `privacy.html` (all without a marker):
1. Data table, audio "Where it goes": summary fields now include "time of the last change"; the hidden file's contents (title, language, length, typed speaker names, every line with time, speaker, text and optional language); title = file name without its ending, at most 120 characters; the recording or playback copy, original file name, permission-box time and raw answers are not synced; Knowledge Bay items sync like any other.
2. Data table, "How long": "Delete audio, keep transcript" does not change Drive; Knowledge Bay items stay when the recording is deleted.
3. `#audio` "In your Google Drive": same field list; speaker names at most 40 characters; the "never synced" list; sync is automatic when Google sync is on and the feature is available; deleting removes the Drive file and the recording from every syncing device, id kept 90 days; "Delete audio, keep transcript" does not touch Drive; over about 900 KB stays on the device with a note; placeholder entry on another device filled when opened.
4. `#audio` Knowledge Bay: replaced "stays on the device where you created it; other devices rebuild it from the hidden transcript file" (no longer true) with: syncs with its full text like any item and stays after the recording or transcript is deleted.
5. `#audio` new "Downloads" item: text, Markdown or Word, made on the device, not sent to us.
6. Section 8 recordings and transcripts: Delete copy does not touch Drive; Knowledge Bay items stay until you delete them.
7. Section 14 `sth_audio`: new key `sync` (deleted ids with time, 90 days); extra fields on `rec:` (last change, Drive file id, size last synced, too-big-to-sync mark, placeholder mark); placeholder entry filled with the transcript text when opened on another device; no new localStorage key.
8. Section 14 sync-file paragraph: the `audio` summary now says "time of the last change".

Tests: `tests/suites/07-legal.js` gains five assertions (Drive file, 40 characters, 900 KB, 90 days, never-synced list, downloads, `sync` key and no new local-storage key, Knowledge Bay stays); the "no not-kept claim" check is unchanged.

For the owner: (a) "stays in Knowledge Bay if you later delete the recording" describes the code as the brief states it; confirm it is intended, since a user may expect deleting a transcript to remove copies made from it. (b) "Sync is automatic whenever the feature is available to you" assumes the audio flag gate until release. (c) Deleted-id sentence says "removed from every device that syncs": a device that stays offline for over 90 days could keep it.

### Owner decisions on the P1c legal text (17 Dec 2026)
1. Knowledge Bay items stay after the transcript or recording is deleted: kept, as stated.
2. "Available to you" gate wording kept.
3. Offline caveat added: a device offline for more than 90 days may keep its copy until deleted there.
