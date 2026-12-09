# Adversarial design review: audio transcription P1 (docs/design-audio-p1.md)

Reviewer: Opus sub-agent, 9 Dec 2026. Branch `claude/audio-p1-1796848901` (HEAD 1e548c2). Read: CLAUDE.md, the design in full, `index.html`
(jobs engine 5730-6720, pickup 7118-7130, cache secret 5191, sync write 11095-11145, studio sync 15380-15390), `n8n/sth-workflow-v8-bundle.json`
(upload, quota and meter nodes), `n8n/tools/src/job8-read-request.js`, `job7-plan.js`, `job7-admit.lua`, `quota7-prep.js`, `quota7-evaluate.js`,
`job7-budget-reply.js`, `build.js` (`applyExtraOrigin`), `n8n/runbook-owner.md`, `privacy.html`, prior reviews. Nothing run against n8n, Upstash,
Drive or Gemini. One web check: the Gemini pricing page (through a fetch summariser, see F at the end).

Severity: BLOCKER = do not build P1b as written; MAJOR = fix or decide before release; MINOR = worth doing, not gating.

## BLOCKER

### B1. The server cannot verify what a chunk costs; every cost guard except the daily ceiling is client-side
Evidence: design 11 `Audio - Validate` checks only declared fields plus "first 4 bytes are a frame sync" and `bytes <= lenSec x 4,200`; `lenSec`,
`n`, `k` are client numbers. The per-run cap is app-only today (`runbook-owner.md:735` "cfg:mr_max_units is checked by the app, not by n8n"), as is
"one audio run per device" (5.4). JWT `sub` is the shared `'sth'` (`auth8-build-claims.js`), so there is no per-user meter. Quota is a pre-check only
(`quota7-evaluate.js`: blocks when `usage >= ratio x ceiling`, never reserves). Bulk jobs ignore their mode cap (`job7-admit.lua`, `isb` branch).
Failure: a token holder scripts `sth-job-start` with `k=0,n=1` chunks. Each is a 7.8 MB file (passes `bytes <= 1860 x 4200`) encoded at 8 kbps
MPEG-2.5 (valid frame sync): 2.2 h of real audio = 250k audio tokens, plus a forced 32k-token answer = about 520k units per call, declared as 31 min.
Two bulk slots run back to back: the bulk share (0.6 x 3.1M = 1.86M) is gone in 4 calls, about 10 minutes. For the rest of the UTC day every
J4 transcription, big run and audio run of every student gets `STH-QUOTA-430`, and the 2 global bulk slots were held throughout. Overshoot past
the ceiling is bounded (about 2 in-flight calls), so the bill is bounded; the availability loss is not.
Minimal fix (server, P1b): (1) `Audio - Validate` walks EVERY frame header: MPEG-2 Layer III, 16 kHz, mono, 32 kbps, 144 bytes, no gaps, no
trailing bytes, no ID3; `durationSec = frames x 0.036` must be <= 1860 and within 1 s of `lenSec` (wrong format, bitrate or size = `STH-INPUT-400`).
This makes cost a server fact: 32 x durationSec. (2) Reserve before admit: refuse when `used + 32 x dur x w + 8.33 x maxOut > bulk ceiling`.
(3) Per-`sid` counters in the admit EVAL: `aud:sid:<sid>:<day>` INCRBY verified seconds (cap `cfg:audio_sid_seconds`, default 4 h) and at most
1 running `audio_transcribe` per sid. (4) A mode cap of 1 for `audio_transcribe` that applies although it is bulk (see M1). Re-entering the
shared code mints a new sid, so (3) raises the bar but does not end it: the global cap and reservation do.

### B2. The audio meter weight is only right for one model, and nobody knows which model the live server is billed for
Evidence: design 6/F7 `w_audio = 1.0` for `gemini-3.5-flash-lite`; the v8 bundle calls `models/gemini-2.5-flash` 7 times and privacy.html:208/366
name it; F9 says that id was shut down on 1 Dec with auto-routing. I confirmed the pricing page lists 3.5-flash-lite at USD 0.30 for text and audio,
and that it has no gemini-2.5-flash section; I could not verify the auto-routing or how routed calls are billed. Old 2.5-flash audio was USD 1.00
(weight 3.33); 3.1-flash-lite 2.0; 3-flash-preview 3.33.
Failure: audio ships with `AUDIO_MODEL` = an alias or a model priced with an audio premium; `cfg:audio_weight` stays 1.0; units under-count audio by
2-3.3x, so a "USD 0.93 day" of mostly audio costs up to about USD 3. The R500/month cap is only enforced through this weight.
Fix: pin `AUDIO_MODEL` to an explicit id (never the retired alias); the meter reads `modelVersion` from the response and looks the audio weight up
in a server table; an unknown model counts at 3.34 (safe side); `cfg:audio_weight` may only raise it. Gate P1b on the owner's answer to Q1 plus one
look at Cloud Billing SKUs after the T-live run (the billed SKU, not the docs, is the evidence).

## MAJOR

### M1. Audio holds the global bulk slots, and every busy answer costs the student a full re-upload on mobile data
Evidence: `JOB_CAP_BULK = 2` global (`job8-read-request.js`); 429 comes from the admit Lua, which runs after `Job Start Endpoint` has received the
whole multipart body (`responseMode: onReceived`); client re-sends the full body per busy try, 6 tries (`index.html:5752`, `6266`).
Failure: two students each start a 3 h run: both bulk slots are taken for 30-60 min; a third student's J4 batch or audio chunk uploads 5 MB six times
(30 MB of prepaid data) and then fails with JOB-429. Design risk 8 names this but has no mitigation.
Fix: audio mode cap 1 even though bulk (one slot stays for J4/big runs); a cheap pre-flight before each chunk upload (extend `budget` with
`bulkFree`/`audioFree` from the running sets, 1 ZCOUNT each); while the tab is open, audio waits on the pre-flight instead of burning upload tries.

### M2. The File API path adds unmetered storage, a DoS and retention, for a benefit that does not exist
Evidence: design 5.3 "a retry would resend and re-bill the upload": Gemini bills tokens per `generateContent`, inline or file, so a cached pointer
saves no tokens; and the client re-sends the bytes to n8n on every attempt anyway (`create`, `index.html` `webhookRequest(... binaryFiles)`).
Uploads are not metered: a chunk that Gemini later refuses costs 0 units but leaves 12 MiB in the shared 20 GB project store for 48 h (F4), the same
store the PDF OCR path needs. The existing pointer key is client-supplied (`Redis GET Persistent Gemini File`: `body.scannedPdfDocs[0].contentHash`)
and the record is not tied to the bytes, so a hit can point at a different (PDF or longer) file. The PDF path also base64-copies binaries
(`Extract Scanned PDF Bytes`), which the design calls the memory risk.
Fix (recommended): inline `inline_data` base64 for audio (7.2 MB max chunk = 9.6 MB, under the 20 MB request cap of F3), straight from
`getBinaryDataBuffer`. Removes about 8 nodes, the ACTIVE wait, the pointer cache, the 48 h Google copy and the storage DoS. If the File API is kept:
store `{sha256 of bytes, dur, mime}` in the pointer, recompute sha256 server-side and require a match, refuse non-`audio/mpeg` records, and
`DELETE files/<name>` after a parsed answer.

### M3. The MP3 frame math is wrong for 16 kHz (and for every MPEG-2/2.5 source)
Evidence: design 4.2 "Frame = 1,152 samples = 72 ms at 16 kHz = 288 bytes". At 16, 22.05 and 24 kHz (MPEG-2) and 8-12 kHz (MPEG-2.5) a Layer III
frame is 576 samples: at 16 kHz 36 ms and 72 x 32000/16000 = 144 bytes, never padded. The sample measured (44.1 kHz, MPEG-1) hid this.
Failure: a probe that counts frames x 1152 reports a 22.05 kHz lecture podcast (common) as twice its length: estimate x2, false `AUD-413`, cut points
and resume offsets wrong. Bytes/s (4,000) and `t x 4000` seeking stay right.
Fix: samples per frame from the version bits (1152 for MPEG-1, 576 otherwise); fixtures at 16/22.05/24/8 kHz in suite 20; the server frame walk (B1).

### M4. Failed answers re-bill the same input; a silent chunk fails the run
Evidence: 5.5 `maxOutputTokens 32768`; 5.8 `STH-AUD-422` reasons `loop`, `too_big`, `empty` and retry with variant 1; engine `maxAttempts 2` plus
2 manual retries. Failure: a looping or truncated answer (finishReason MAX_TOKENS) costs 38k + 8.33 x 32,768 = about 311k units; four tries on one
chunk = 1.2M, two thirds of the bulk day. A 20 min break, a music segment or a silent recording returns no segments, is refused as `empty`, retried
and the run stops (and models often invent text on silence instead).
Fix: `maxOutputTokens = min(24000, 16 x lenSec)`; on MAX_TOKENS keep the parsed prefix up to the last complete segment and mark the rest as a gap;
on `loop`/`too_big` the client splits that piece in two halves (it has the frames) instead of resending the same input; `empty` is a valid answer
when the client's per-piece speech ratio (RMS, already computed for cut points) is low; the estimate shows the worst case of one retry.

### M5. Kill switch, rollback and a lost server send audio parts down the direct path
Evidence: v8 answers an unknown mode with route `reject` = `STH-JOB-503` (`job8-read-request.js`, `allowed` false); the client then sets
`serverOffUntil` and runs the member with `runSync` (`index.html:6254-6260`, `6576`); `looksAbsent` does the same (`onCreateError`).
Failure: owner rolls back to v8 (or `SET cfg:jobs_max_running 0`) mid-run: the next audio member goes to the direct webhook, gets `STH-INPUT-400
reason mode` (`route7-unknown.js`) and the run fails; for `JOBS_SERVER_OFF_MS` every other job of that tab also runs direct.
Fix: audio handler `canSend(g) = serverHas(9) && caps.audio && now >= serverOffUntil` (the engine already supports "held", `index.html:6534`), and a
kind flag that forbids the `syncing` fallback for its members (they wait, held). Fresh `hello` (no Redis) before each member.

### M6. Older clients delete the `audio` sync field
Evidence: `driveWriteSyncFile` writes a new object of known fields only (`index.html:11139-11141`). Any tab still running the pre-P1c page drops
`audio` on its next write. Failure: phone with an old tab writes, desktop then sees no `audio` field; if the audio merge is three-way like KB
("in the base, gone from the file = deleted elsewhere") it deletes local transcripts and their hidden files.
Fix: a small PR now (before P1c) that carries unknown top-level fields of the read file into every write; the audio merge treats a missing field
as "no information", deletes only on explicit tombstones, and the hidden `sth-audio-<id>.json` files are the source of truth (rebuild the list).

### M7. Today's budget fits one 3 h recording per day for all users together
Evidence: `cfg:daily_units 3100000` (`runbook-owner.md:404`), bulk ratio 0.6 = 1.86M; a 3 h estimate is 1.22M (design 6). Q4's "a 3.1M day fits
two 3 h recordings" ignores the bulk ratio. Failure: student 2 starts a 3 h file at 10:00 after student 1's run; the client estimate passes on a
stale `budget` (cached 60 s) or both confirm at once; run 2 stops with QUOTA-430 at part 4, partial and paid. Fix: owner decision in Q4 (raise the
ceiling, an audio share key, or a 90 min limit at launch); confirm screen shows the shared nature; B1 reservation makes the refusal exact.

### M8. Seams and timestamps lean on the model's clock
Evidence: 5.6 ownership by `absStart` from model timestamps; the 6 s lead-in is smaller than plausible drift late in a 20 min clip; 5.5 asks to
"transcribe all of it" and also "do not repeat these" lines. Failure: drift of +8 s at the end of chunk k puts its last sentence after B(k): dropped
by rule 3, while chunk k+1 omitted it as "already given": a lost sentence at every seam. Fix: drop the "do not repeat" line; align seams by text (match
chunk k+1's lead-in segments against chunk k's last segments, token Jaccard) and own by that match, timestamps as a tiebreak; T-live measures drift
at 10 vs 20 min and picks the chunk length.

### M9. Privacy, consent and terms gaps
Evidence: design 8/10. Gaps: (a) the tick-box does not name Google or the people recorded: use "I have the right to record this and to send it to
Google Gemini for transcription, and the people in it know or agreed where the law requires"; (b) children: an 18+ user may upload school
classroom recordings (teaching practice); POPIA s35 needs a competent person's consent: terms should exclude recordings of children unless that
consent exists; (c) special personal information (health, interviews for research): terms line "only if your ethics approval allows a third-party
AI service"; (d) `consent:true` is only the client's word: privacy must not present it as a server check; (e) `sth_jobs` `in:<jobId>` holds a copy
of each chunk until it ends (privacy.html:601 says "any files": name audio); (f) Upstash job results hold transcript text up to 72 h; (g) with
M2 inline there is no 48 h Google file copy: say so, or keep the 48 h row; (h) confirm n8n's binary data mode is memory, not filesystem, before
writing "does not keep audio". All of this is a new data category: observe the 14-day notice (Q2).

### M10. The v9 bundle can silently lose the custom domain origin
Evidence: `applyExtraOrigin` is a no-op unless `STH_EXTRA_ORIGIN` is set (`build.js:1347`); the committed v7/v8 bundles carry both origins only
because they were built with it (`runbook-owner.md:805`, "a plain build overwrites it"). Design 11 says origin handling is "unaffected".
Failure: v9 built plainly after 17 Dec: all 5 webhooks answer only github.io; the app on the new domain is dead after import.
Fix: build v9 only after PR #49 merges, `validate.js` fails v9 unless its origin list equals v8's committed list, expected count 5. Never release
audio on github.io: IndexedDB and the cache secret are per origin, recordings there would be stranded.

### M11. Send to Knowledge Bay bloats the shared sync file
Evidence: KB items sync with full `content` inside `sth-userdata-v1.json` (`kbItemsForDriveSync`), which every round reads and may write; there is
no size cap. A 3 h TXT with timestamps is about 150-250 KB; five of them add about 1 MB to every 5-minute pull on a phone.
Fix: the KB item for a transcript keeps `content` local and syncs `{audioId}`; other devices rebuild it from `sth-audio-<id>.json`; or a cap.

## MINOR
- m1 Engine delta is smaller than stated: `inputs(g, i)` already gets `i` (`index.html:6565`) and `gate: 0` already routes every member through it
  (gate check is at 6541, not 6535). Only `chain` is new; make it "member i waits for i-1 applied" (stitch saved), not merely `done`. Skip
  (`skipMember`) must leave a gap and hand over the last non-skipped speakers.
- m2 `groupStart` stores `in:<jobId>` with the chunk Blob in `sth_jobs` (`6572`): the "never duplicated" claim is false; count it in the 3x check.
- m3 `AUD-409` and resume of prepare under `navigator.locks`, or two tabs encode the same file.
- m4 Orphans: `prep:` pieces never resumed; a `rec` whose group was pruned after 7 days stays `running`; Safari's 7-day eviction ends resume. Add
  a reconcile on open and a storage meter.
- m5 Exports: SRT text and names must lose newlines and `-->`; DOCX must strip XML-illegal control characters; search highlight via text nodes;
  the `voice` tooltip via `title` property, not markup.
- m6 Spoken prompt injection reaches KB, tutor and Studio as "source of truth"; impact is low (no tools, DOMPurify on render). Label transcripts as
  quoted material in the KB item.
- m7 Validate `lang` to the list plus `und`; code-switching is normal; the hint can push the model to translate: keep "never translate" last.
- m8 Loop detector: repeated short turns ("yes", chants) are real; require long repeated n-grams.
- m9 Cancel does not stop the in-flight call: it is still billed; say so in the UI.
- m10 `thinkingBudget 0` may not apply to Gemini 3 models (`thinkingLevel`); unverified. Thinking tokens are output-priced and not in the estimate.
- m11 `decodeAudioData` may decode at the source rate first: 3 min of 44.1 kHz stereo float32 is 63 MB before resample. Spike (b) should measure;
  1 min windows on iOS.
- m12 One continuous lamejs encoder across pieces; a resume restarts it, so checkpoints should be piece-aligned. lamejs is unmaintained (2017):
  the hash pin is right. There is no CSP today; if one is added, `worker-src blob:` is needed.
- m13 The tutor fix waits for the audio notice (1 Jan) only because it shares the bundle; it needs no notice. Ship it in its own small import.
- F Gemini facts: pricing page confirmed (via summariser) 3.5-flash-lite 0.30 all input / 2.50 out, 3.1-flash-lite 0.25/0.50/1.50,
  2.5-flash-lite 0.10/0.30/0.40, 3-flash-preview 0.50/1.00/3.00; no 2.5-flash entry. NOT verified: the 1 Dec auto-routing, billing of routed calls,
  thinking control for 3.5-flash-lite, the inline cap (20 vs 100 MB), 32 tokens/s on Gemini 3 models (stated for the API generally).

## Design changes to accept
1. Server frame walk and duration as the cost basis; reservation check; per-sid audio seconds and 1 running per sid; audio mode cap 1 (B1, M1).
2. Explicit `AUDIO_MODEL`, weight from `modelVersion`, unknown = 3.34 (B2).
3. Inline audio instead of File API (or the File API hardening list) (M2).
4. 576-sample frames for MPEG-2/2.5; 144-byte output frames (M3).
5. Output cap from `lenSec`, prefix salvage, split-on-failure, `empty` valid on silence (M4).
6. `canSend` and no direct fallback for audio members (M5).
7. Unknown-field passthrough in the sync writer; tombstone-only deletes (M6).
8. Text-anchored seams; no "do not repeat" line (M8).
9. Consent text, children, special PI, retention rows (M9); notice observed.
10. Origin guard in `validate.js`; build v9 after PR #49 (M10). KB item by reference (M11).

## Build order changes
1. New P0 (tiny, before anything): sync-writer passthrough (M6) and the v9 origin guard in `validate.js` (M10).
2. P1a-0 also includes: the owner's model/billing answer and T-live (drift 10 vs 20 min, output tok/s, silence behaviour, isiXhosa/isiZulu
   quality) BEFORE P1a UI work; chunk length and `t_out` come from it.
3. P1b is designed and Opus-reviewed with B1/B2/M1/M2/M5 in it; P1b builds only after PR #49 is merged (17 Dec).
4. Tutor fix leaves the v9 bundle (own import, any day).
5. Notice PR after P1b passes e2e; release no earlier than 14 days later, on the new domain only.

## Summary
1. Two blockers: the server cannot verify chunk cost (duration, bitrate, run size are client claims), and the audio weight is unknown for the model really billed.
2. One scripted token holder can spend the day's bulk share in about 10 minutes and hold both global bulk slots.
3. A server-side frame walk makes duration, and so cost, a server fact; add reservation, per-sid limits and an audio cap of 1.
4. Inline audio is simpler and safer than the File API; the "re-bill" reason for the File API is wrong.
5. The 16 kHz frame math in the design is wrong (576 samples, 36 ms, 144 bytes).
6. Failed or looping answers re-bill whole chunks; silent chunks fail the run.
7. Rollback or kill switch pushes audio parts to the direct path; audio needs `canSend` and no direct fallback.
8. Older tabs drop the `audio` sync field; ship a passthrough first.
9. The budget fits one 3 h recording per day for all users; Q4 needs a real decision.
10. Build v9 after the 17 Dec domain merge with an origin guard; observe the 14-day notice; decouple the tutor fix.
