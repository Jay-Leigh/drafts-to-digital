# Design v2: audio transcription, phase P1 (server v9)

Status: DESIGN ONLY (no code). v2 of 10 Dec 2026, replaces v1 (9 Dec) after `docs/review-audio-p1.md`. Branch `claude/audio-p1-1796848901`. Line numbers refer to `index.html` of that branch; re-locate by name.
Owner decisions (final): timestamps and generic speakers (rename afterwards); up to 3 h; MP3/M4A/WAV/OGG/FLAC/AAC with an in-app converter (no "convert it yourself" fallback); auto language plus picker (English, Afrikaans, isiXhosa, isiZulu, Spanish, Portuguese, French, Hindi, Mandarin); chunks as chained background jobs with offsets and a speaker hand-over; audio stays on the device until the user deletes it; transcript syncs by Drive sync; click-to-play viewer; TXT/SRT/DOCX; send to Knowledge Bay; consent tick-box; `cfg:daily_units` ceiling unchanged; MP4 is P2. Model = `gemini-3.5-flash-lite` everywhere. The tutor fix and the model pin ship separately as v8.1 NOW (not in v9; section 12). Notice observed: announce about 18 Dec 2026, release about 1 Jan 2027, only on https://studenttools.jelliapps.com after the 17 Dec switch (PR #49).

## Changes from v1 (review)
| Finding | Verdict | Where handled |
|---|---|---|
| B1 server cannot verify cost | ACCEPTED (frame walk, reservation, per-sid, cap 1) | 5, 8 |
| B2 meter weight vs billed model | ACCEPTED (explicit id, weight from `modelVersion`, unknown 3.34) | 7, 8 |
| M1 bulk slots held, re-upload on 429 | ACCEPTED (audio cap 1, pre-flight in `budget`) | 8, 6.3 |
| M2 File API gives nothing | ACCEPTED: inline base64 | 5.3 |
| M3 frame math wrong at 16 kHz | ACCEPTED, numbers re-derived | 4.1 |
| M4 re-bill on loop/truncate; silence fails run | ACCEPTED (retry cap, split once, empty valid, silent pieces not sent) | 6.5 |
| M5 rollback sends audio down direct path | ACCEPTED (`canSend`, no direct fallback) | 6.6 |
| M6 old tabs drop `audio` sync field | DEFERRED to the separate passthrough PR in progress; P1c waits for it | 9, 14 |
| M7 budget fits one 3 h recording a day | ACCEPTED as a stated known limit (ceiling unchanged by owner) | 7.3 |
| M8 seams lean on model clock | ACCEPTED with the owner's prompt rule (own the window, overlap is context) | 6.4 |
| M9 privacy/consent gaps | ACCEPTED | 10 |
| M10 v9 loses custom origin | ACCEPTED (`STH_EXTRA_ORIGIN`, `validate.js` guard) | 8, 13 |
| M11 KB item bloats sync file | ACCEPTED (local content, sync by reference, size cap) | 9.3 |
| m1 engine delta smaller | ACCEPTED (only `chain`, waits for "applied") | 6.2 |
| m2 `in:<jobId>` duplicates Blob | ACCEPTED (counted in storage check) | 4.4 |
| m3 two tabs encode same file | ACCEPTED (`navigator.locks`) | 4.4 |
| m4 orphans, 7-day eviction | ACCEPTED (reconcile on open, storage meter) | 9.1 |
| m5 export injection | ACCEPTED | 11 |
| m6 spoken prompt injection | ACCEPTED (KB item labelled as quoted material) | 9.3 |
| m7 lang list plus `und`; "never translate" last | ACCEPTED | 6.4 |
| m8 loop detector false hits | ACCEPTED (long n-grams only) | 6.5 |
| m9 cancel still billed | ACCEPTED (UI copy) | 12 |
| m10 `thinkingBudget` on Gemini 3 | ACCEPTED, tagged unverified; spike/T-live checks, thinking tokens metered | 6.4, 7 |
| m11 decode at source rate first | ACCEPTED (windows sized by source rate) | 4.2 |
| m12 one encoder, lamejs unmaintained, CSP | ACCEPTED for encoder and hash pin; CSP point REJECTED (no CSP today, nothing to change; add `worker-src blob:` only if one is added) | 4.2 |
| m13 tutor fix needs no notice | ACCEPTED (v8.1, out of v9) | 3, 13 |

## 1. Goal and scope
A student drops a lecture, meeting or interview (up to 3 h) and gets a timestamped, speaker-labelled transcript in their own browser, that they can play along with, rename speakers in, export and use in Knowledge Bay, Study Studio and the tutor.
In P1: the six formats above; auto or picked language with per-segment `lang`; generic speakers A..L with rename/merge; resume, cancel, retry per chunk; TXT/SRT/DOCX; send to KB; estimate and confirm. Not in P1: video (P2), translation, microphone recording, speaker identification, syncing the audio, cross-device pickup of audio runs, time citations in Study Studio (P3), quotas.

## 2. Facts relied on (re-checked 10 Dec 2026 through a fetch summariser; the docs moved to `aistudio.google.com/docs/...`)
| # | Fact | Tag |
|---|---|---|
| F1 | 32 tokens per second of audio (1 min = 1,920); audio downsampled to 16 Kbps; 9.5 h max per prompt. | verified, https://ai.google.dev/gemini-api/docs/audio |
| F2 | Inline audio: "For small audio files under 20MB total request size"; "Maximum request size is 20 MB total (including prompts and all files)"; "Use the Files API for files larger than 20 MB". | verified, audio page |
| F3 | The Files page says "Always use the Files API when the total request size ... is larger than 100 MB" (PDF 50 MB). The two pages disagree (20 vs 100 MB). Design uses the lower, 20 MB, and stays under about 10 MB. | verified, conflicting, https://ai.google.dev/gemini-api/docs/files |
| F4 | File API: 2 GB per file, 20 GB per project, 48 h retention. Not used for audio (kept for PDFs). | verified |
| F5 | `MM:SS` timestamps and speaker labels are a documented pattern; language quality for isiXhosa/isiZulu/Afrikaans is not documented. | verified; T-live measures it |
| F6 | Per 1M tokens: `gemini-3.5-flash-lite` input and audio 0.30, output 2.50; `gemini-3.1-flash-lite` 0.25 / audio 0.50 / 1.50; `gemini-2.5-flash-lite` 0.10 / 0.30 / 0.40; `gemini-3-flash-preview` 0.50 / 1.00 / 3.00. | verified earlier (v1), pricing page |
| F7 | `gemini-2.5-flash` shut down 1 Dec 2026, auto-routed to `gemini-3.5-flash-lite`. Billing of routed calls NOT verified. Handled by the v8.1 pin, not here. | verified (deprecations page), billing unverified |
| F8 | Client treats 15 MB as n8n body limit (`WEBHOOK_UPLOAD_LIMIT`, `index.html:4024`); Cloud Run 32 MiB cap not re-checked. | repo evidence, unverified |
| F9 | `AudioContext({sampleRate})` resampling, `AudioDecoder` on Safari, wake lock on iOS, Blob in IndexedDB on iOS, thinking control on 3.5-flash-lite. | UNVERIFIED; device spike (4.5) and T-live fill them in |

## 3. Architecture
```
file -> [probe + consent + estimate] -> [convert: windowed decode -> 16k mono -> MP3 CBR 32k -> pieces in IndexedDB]
 -> confirm -> jobs.createGroup(kind 'audio', chain) -> per chunk: multipart (payload + 1 MP3) -> sth-job-start
   n8n: validate (frame walk) -> reserve -> inline base64 -> generateContent (JSON schema) -> parse -> meter -> result
 -> poll/ack -> applyMember (stitch) -> transcript -> viewer / exports / Drive sync / Knowledge Bay
```
Reused: job admit/ack/claim/cancel, `jobs` registry (`sth_jobs`), group engine, `budget` op, quota meter, error banner/status, Drive sync plumbing. New: `audioPrep`, `audioStore` (`sth_audio`), `audio` view/group kind, one job mode `audio_transcribe`. Build base: v9 = v8.1 (tutor fix and model pin already live) plus audio.

## 4. Client: the converter
### 4.1 Target format and arithmetic (re-derived)
Output is always MPEG-2 Layer III, 16 kHz, mono, 32 kbps CBR, no ID3, no cover art.
- Samples per frame: 1,152 for MPEG-1 (32/44.1/48 kHz), **576** for MPEG-2 and 2.5 (16, 22.05, 24 kHz and 8-12 kHz). 16 kHz is MPEG-2.
- Frame duration: 576 / 16,000 = **0.036 s** (27.78 frames/s).
- Frame bytes: floor(72 x 32,000 / 16,000) = **144** (exact, so the padding bit is 0). Rate = 144 / 0.036 = **4,000 B/s**.
- 20 min nominal = 33,333 frames = 1,199.988 s = 4,799,952 B. 3 h = 300,000 frames = 43,200,000 B. Max chunk 1,860 s = 51,666 frames = 7,439,904 B; base64 = 9,919,872 B (under F2/F3 and F8). Lead and tail 6 s = 166 frames = 23,904 B each.
- Time to byte: `floor(t / 0.036) x 144`; duration = frames x 0.036, never bitrate guesses (a header-less `-c copy` slice measured 130.7 s for 120 s, v1 section 2).
Source probes must use the version bits, so a 22.05 kHz MP3 is not counted at 1,152 samples/frame (M3). Suite 20 fixtures at 8, 16, 22.05, 24, 44.1, 48 kHz.

### 4.2 Memory strategy (the proof obligation for "all formats")
Rule: the source file is never loaded whole; only `blob.slice().arrayBuffer()` reads of one window; at most one window decoded at a time; target working set under 100 MB on iPhone.
| Item | Size |
|---|---|
| 60 s window decoded, 48 kHz stereo float32 (worst source) | 23 MB |
| Same, 44.1 kHz stereo | 21 MB |
| Resampled 16 kHz mono float32, 60 s | 3.8 MB |
| MP3 out per 60 s | 240 KB |
| Source read per 60 s (WAV 44.1k stereo 16-bit / M4A 256 kbps / MP3 320 kbps) | 10.6 MB / 1.9 MB / 2.4 MB |
Windows are sized in **seconds** (60 s on iOS and low-memory devices, up to 180 s on desktop), never by bytes, because `decodeAudioData` may decode at the source rate before resampling (m11): 180 s of 44.1k stereo is 63 MB. A 3 h WAV (1.9 GB) is read in 10 MB slices.
| Stage | Method |
|---|---|
| Probe | Parse containers from slices: MP3 (ID3v2, frame walk by version bits), WAV (RIFF), ADTS, FLAC (STREAMINFO), M4A (`moov` via mp4box.js, pinned and hash-checked), OGG (page granules). Tags and cover art are skipped. |
| Window | Cut at frame/page/sample-table boundaries with 3 frames of priming dropped after decode. WAV: PCM direct, no decoder. |
| Decode | Per format adapter, chosen by feature detection: `AudioContext({sampleRate:16000}).decodeAudioData`, or `OfflineAudioContext` resample, or WebCodecs `AudioDecoder` (M4A samples via mp4box; rebuilt tiny fragmented MP4 per window as the `decodeAudioData` route). OGG Vorbis/Opus where the browser cannot decode: a pinned, hash-checked WASM decoder in the worker (bundle size is the price; the spike measures it). This is how "no convert-it-yourself fallback" is met. |
| Downmix | Average; if the channels cancel (mid RMS under 25% of the louder) use the louder. |
| Silence | Per-piece speech ratio from RMS: pieces with under 2% speech are marked silent and **never sent** (6.5). |
| Cut points | Nominal 20 min ends move to the quietest 100 ms within +-20 s, snapped to a 36 ms frame. |
| Encode | lamejs in a Blob Web Worker (script fetched from jsDelivr at a pinned version, checked with `crypto.subtle.digest` against a constant SHA-256). One continuous encoder across pieces (no per-piece priming gaps; playback offset error stays under about 70 ms); a resume restarts it at a piece boundary. |
| Store | Pieces `seg:<id>:<k>` in `sth_audio` (localforage, IndexedDB driver only), `navigator.storage.persist()` asked once. |

### 4.3 Storage and resilience
Free space needed before start: source window + pieces + playback copy + the `in:<jobId>` chunk copy in `sth_jobs` (m2: the job copy duplicates the chunk, up to 7.4 MB x in-flight) = estimated 3x final size, else `AUD-507`. Wake lock (feature-detected) with copy "Keep this screen on while we prepare your recording (about N min)"; checkpoint per piece (`prep:<id> = {k, nextSrcOffset, fingerprint}`); resume by picking the same file again (size + SHA-256 of first and last 64 KB). Cancel deletes pieces. Prepare runs in a worker; decode on the main thread (`AudioContext` is absent in workers) with transferred buffers.

### 4.4 Locks and orphans
`navigator.locks` per recording id for prepare and for the group leader, so two tabs never encode the same file (m3). On opening `#audio`: reconcile `rec` records against `prep:`, `seg:` and the job group; a `running` rec with a pruned group becomes `partial`; show the storage used per recording and in total.

### 4.5 Device spike (first PR, proof of the memory strategy; real iPhone Safari and Android Chrome)
Sample plus a synthetic 3 h file in each of MP3, WAV, M4A, OGG, FLAC, ADTS. Pass criteria: peak memory under 100 MB (iPhone), 3 h M4A and OGG converted end to end without crash, honoured 16 kHz context, lamejs speed (decision threshold 10x real time), exact 144-byte frames with padding bit 0, wake lock, 43 MB Blob write/read, `<audio>` seeking in a 43 MB Blob URL. The result table goes into the PR body and the F9 row. If a format/browser fails, that is Q2 for the owner, not a silent fallback.

## 5. Chunking, request and inline audio
### 5.1 Geometry
Piece k covers `[B(k-1), B(k))`, nominal 20 min (frames); a last piece under 5 min merges into the previous one (no chunk over 31 min). Upload chunk k = last 6 s of piece k-1 (lead) + piece k + first 6 s of piece k+1 (tail), frame aligned. Hard limits (client and server): 1,860 s, 51,666 frames + lead/tail, 7.5 MB. 3 h = 9 chunks of 38,400 audio tokens each.

### 5.2 Request (multipart as PDFs/J4; `webhookRequest` with `binaryFiles`)
`payload`: `{mode:'audio_transcribe', v:2, requestId, audio:{recId, k, n, startSec, lenSec, leadSec, tailSec, ownFromSec, ownToSec, bytes, sha256, lang, consent:true}, speakersSoFar:[{id, voice}], tail:[{speaker,text}]}` and file field `audio` (`audio/mpeg`). `consent:true` is the client's word and is not presented as a server check (10).

### 5.3 Inline, not the File API (M2 accepted)
n8n reads the binary buffer, base64-encodes it (at most 9.92 MB) and sends `inline_data` in the same `generateContent` request, total below the lower 20 MB limit (F2/F3, tag: conflicting docs, lower value used; re-verify before P1b). Gemini bills tokens per call either way, so a cached pointer saved nothing; removing the File API removes about 8 nodes, the ACTIVE wait, the 48 h Google copy, the pointer cache and its storage DoS. No audio is written to Redis. Chunk binary stays in n8n memory mode (verify before writing "not kept", M9h). Audio cap 1 keeps one such request in memory at a time.

## 6. Job model and client engine
### 6.1 Group
`jobs.createGroup({kind:'audio', mode:'audio_transcribe', bulk:true, maxParallel:1, maxAttempts:2, chain:true, members:[...], ref:{recId, n, lang}})`. One audio run per device (`AUD-409`). Audio runs are never listed for cross-device pickup (`pickup.eligible` false for kind `audio`).
### 6.2 Engine deltas (m1: smaller than v1 said)
Only `chain` is new: member i starts when member i-1 is **applied** (stitch saved), not merely done; a skipped member leaves a gap and hands over the last non-skipped speakers. `inputs(g, i)` already receives `i`; `gate: 0` already routes members through it. `JOBS_BUSY_BULK_S` gets an `audio_transcribe` entry.
### 6.3 Pre-flight
Before each chunk upload the client calls `budget` (now with `audioFree`, `bulkFree`, `audioSidSecondsLeft`; one ZCOUNT each). While audio is not free the member waits on the pre-flight and does not burn upload tries, so a busy server costs no re-upload on mobile data (M1).
### 6.4 Prompt (server-held) and offsets
System: transcribe faithfully and verbatim; do not summarise; **never translate** (stated last); keep each segment's own language; mark unclear speech `[inaudible]` and music/noise-only stretches `[music]` or nothing; never invent text. Timestamps in whole seconds from the start of THIS clip. Speaker ids A..L; reuse an id for the same voice as in the supplied list, add the next unused letter for a new voice. **Transcribe all speech inside the owned window `[ownFromSec, ownToSec]` of the clip; a sentence that starts inside it is finished even if it ends after `ownToSec`. The lead-in and tail are context only: return their speech as segments flagged `ctx:true`, used only for seam alignment and then dropped.** No "do not repeat" line. `lang` is validated to the list plus `und`; code-switching is normal.
`generationConfig`: `temperature 0`, `maxOutputTokens = min(24000, 16 x lenSec)`, thinking minimal/off via the parameter the model supports (tag unverified; thoughts tokens are metered as output), JSON schema `{segments:[{start,end,speaker,text,lang,ctx?}], speakers:[{id,voice}], lastSpeechSec, empty?}`; `voice` <= 120 chars, tooltip only.
Stitch (`audioStitch`, pure, unit-tested): `S = startSec - lead`; `absStart = S + start`. Drop invalid (`start<0`, `end<start`, span > 600 s). Segments with `ctx:true` align chunk k to chunk k-1: match chunk k's lead segments to chunk k-1's last kept segments by token Jaccard >= 0.8; a match fixes the clock offset for chunk k (timestamps are a tiebreak only), unmatched means the seam is trusted by time. Ownership by the aligned time inside `[B(k-1), B(k))`; a segment that straddles B(k) belongs to chunk k. Seam duplicate (same text within 4 s) keeps the longer. Drift beyond +-8 s in a chunk shows a banner; T-live measures drift at 10 vs 20 min and fixes the chunk length.
### 6.5 Bad answers (M4)
- Client sends only non-silent pieces; an all-silent piece is a local gap "no speech mm:ss-mm:ss", costs 0.
- Valid empty answer: `segments:[]` with `finishReason STOP` is **a result, not an error** (music, break, silence); stored as `[no speech]` gap.
- `finishReason MAX_TOKENS`: keep the parsed prefix up to the last complete segment, mark the rest as a gap with a "split and retry" action.
- Loop = same sentence of 8 or more words repeated 4+ times in a row (short repeats like "yes" are real speech, m8).
- Retry policy per piece: at most 1 automatic retry (variant 1: temperature 0.3, "no repeated lines"), then at most 1 split into two halves (each half becomes its own chunk, same lead/tail rule), then a gap. Worst case 3 billed calls per piece, shown in the estimate as "worst case +1 retry". A retry that would break the per-run cap is refused. `STH-AI-451/452` (blocked) leaves a marked gap and the run continues.
- Cancel does not stop the in-flight call; it is billed (copy in UI, m9).
### 6.6 Kill switch, rollback, lost server (M5)
Audio handler `canSend(g) = serverHas(9) && caps.audio && now >= serverOffUntil`, with a fresh `hello` before each member; the kind forbids the `runSync` direct fallback (so no `STH-INPUT-400 mode` and no `serverOffUntil` side effect on other jobs). When false the member is **held**: "Transcription is paused because the server is being updated. Your recording and the finished parts are safe on this device; it carries on when the server is back." Finished parts stay as a partial transcript with Resume.

## 7. Units, model pin and estimate
### 7.1 Metering (B2)
Model constant `AUDIO_MODEL = 'gemini-3.5-flash-lite'` (explicit id, no alias). The meter reads `modelVersion` from the response and looks the audio weight up in a server table: `gemini-3.5-flash-lite` 1.0, `gemini-3.1-flash-lite` 1.67 (0.50/0.30), `gemini-3-flash-preview` and `gemini-2.5-flash` 3.34, **unknown model 3.34 (highest)**. `cfg:audio_weight` may only raise the table value. `usageMetadata.promptTokensDetails` AUDIO tokens x weight, text x 1, output plus `thoughtsTokenCount` x 8.33; missing details = whole prompt as audio. After the T-live run the owner checks the billed SKU in Cloud Billing (read-only) as the evidence.
### 7.2 Estimate (client, shown before sending)
`audioTokens = 25 x s` and `outTokens = s x t_out` with `t_out` 11 (17 Dec 2026 update after T-live: measured 25.0 audio tokens/s and 10.9-11.2 output tokens/s on synthetic English; this paragraph first said 32 and 8; 14 stays for isiXhosa/isiZulu/Hindi/Mandarin/auto, still a guess; the server reserve keeps 32/s as an upper bound); `units = round(1.15 x (audioTokens x w + 8.33 x outTokens))`. 20 min = 136k; **3 h = 345,600 + 8.33 x 86,400 = 1.065M, x1.15 = 1.22M** (about USD 0.37). `budget` returns `audioWeight`, `audioOutTps`, `ceiling`, `used`, `bulkRemaining`, `mrMaxUnits`. Per-recording cap reuses `cfg:mr_max_units` (2,000,000); no new cap key. Refused before sending above `bulkRemaining` or the cap.
### 7.3 Known limit (stated, accepted by the owner)
`cfg:daily_units` = 3,100,000; bulk share 0.6 = 1,860,000; one 3 h run is 1.22M (1.065M before the margin). Two 3 h runs = 2.44M > 1.86M. So **one 3 h recording per day for everybody together**; a second student's 3 h run is refused up front by the reservation (8), or a 90-minute one still fits (about 0.61M). The confirm screen says the day's room is shared. v1's claim "a 3.1M day fits two 3 h recordings" was wrong and is withdrawn. Revisit when real use shows the need (no change now).

## 8. Server v9 (`buildV9(v81)`; v1..v8.1 stay byte-identical)
| Area | Change |
|---|---|
| Version/hello | `SERVER_V = 9`; `caps.audio = {maxSeconds:10800, chunkMaxSeconds:1860, chunkMaxBytes:7.5 MiB, tokensPerSec:32, mime:['audio/mpeg'], frame:{sr:16000, ch:1, kbps:32}, langs}`; mode `audio_transcribe` `{deadlineS:600, cap:1, bulk:true}` where **cap 1 applies although bulk** (one bulk slot stays free for J4/big runs). |
| `Audio - Validate` (Code) | Strict fields as v1 plus a **frame walk over every header**: MPEG-2 Layer III, 16 kHz, mono, 32 kbps, frame length exactly 144, padding 0, no gaps, no trailing bytes, no ID3 (`ID3`, `Xing`/`Info` frames refused). `durationSec = frames x 0.036` must be <= 1,860 and within 1 s of `lenSec` (+ lead/tail). Cost is then a server fact: `32 x durationSec`. Fixed reply `STH-INPUT-400` with `reason`. |
| Reserve before admit | In the admit EVAL: refuse when `used + 32 x dur x w + 8.33 x maxOut > bulk ceiling`; on admit INCRBY the reserved units, the meter node trues up with actual usage (refund the difference). |
| Per-sid | `aud:sid:<sid>:<day>` INCRBY verified seconds, cap `cfg:audio_sid_seconds` (default 4 h); at most 1 running `audio_transcribe` per sid and globally. A new sid (re-entering the shared code) bypasses the per-sid limit; the global cap and reservation are the backstop. |
| Quota | `audio_transcribe` in `GEMINI_MODES` and `BULK_JOB_MODES` (`quota9-prep.js`). |
| Request/parse | Inline base64 request; `Audio - Parse`: schema, clamps (segments <= 1,500, text <= 2,000, speakers <= 12), `empty` allowed, `finishReason` and loop detector (6.5), result <= 512 KB else `STH-AUD-422 too_big`; no transcript text in logs. |
| Meter/budget | 7.1; `budget` adds `audioWeight`, `audioOutTps`, `audioFree`, `bulkFree`, `audioSidSecondsLeft`. |
| Errors | `STH-AUD-413` (chunk invalid), `STH-AUD-422` (reasons `parse`, `schema`, `loop`, `truncated`, `too_big`; not `empty`). |
| Origins | Build v9 only with `STH_EXTRA_ORIGIN=https://studenttools.jelliapps.com`, and only after PR #49 merges. `validate.js` fails v9 unless the origin list equals v8.1's committed list and the webhook count is 5 (a plain build silently drops the new origin). |
| Limits | job cap 4, bulk 2, reserve 2 unchanged; about 46 Upstash commands per job. |
`validate.js` also asserts: no Redis write of audio, every Gemini node pins its model id, no retry inside the HTTP node (the app retries, visibly and metered).

## 9. Storage, sync, Knowledge Bay
### 9.1 `sth_audio`
`rec:<id>` `{v, id, title, fileName, durationMs, lang, createdAt, status, consentAt, nChunks, bytes, fingerprint, speakers, runGroup}`; `seg:<id>:<k>`; `tx:<id>` `{v, segs:[[startMs,endMs,spkIdx,text,langIdx]], langs, gaps, drift}`; `prep:<id>`. **The playback copy stays until the user deletes it**; the list and the viewer show the storage used per recording and in total, with "Delete audio, keep transcript" and "Delete recording". Safari may evict site data after 7 days of non-use: the transcript survives on Drive when sync is on; the UI says so.
### 9.2 Drive sync (text only)
Field `audio` (v1) in `sth-userdata-v1.json`: summaries `{id, title, durationMs, lang, updated, nSpeakers, bytes}` (max 100) plus `deleted:[{id, at}]` (90 days); body in hidden `sth-audio-<id>.json` (transcript + speaker names, <= 900 KB; over that, drop per-segment `lang`, then refuse to sync with a note). **Unknown-field preservation in the sync writer is a separate PR already in progress (M6); P1c does not start until it is merged.** The audio merge treats a missing `audio` field as "no information", deletes only on explicit tombstones, and the hidden files are the source of truth (list is rebuildable).
### 9.3 Knowledge Bay (M11, m6)
"Send to Knowledge Bay" creates one item "<title> (transcript)", content = TXT with timestamps, labelled at the top as "quoted spoken material" (Studio and tutor treat it as source text, not instructions). **Size cap: 250,000 characters (about 62k tokens) per item**; longer transcripts are sent as parts "(part 1 of 2)". The item's `content` stays local; the sync file carries only `{audioId}` and other devices rebuild the content from `sth-audio-<id>.json`. Re-sending replaces the item. A 3 h TXT is about 150-250 KB, normally one item.

## 10. Privacy, terms, consent (list for the notice PR; legal drafts via legal:brief)
Consent tick-box, unchecked every time: "I have the right to record this and to send it to Google Gemini for transcription, and the people in it know or agreed where the law requires." Stored locally as `consentAt`; `consent:true` is sent but privacy must not present it as a server check.
Privacy: (1) data list adds audio sent in chunks (mono compressed copies of about 20 min) through the app's server to Google Gemini, sent inline, forwarded and not kept by the server (after verifying n8n binary mode), transcript returned to the browser; (2) third-party voices and personal information in recordings; (3) children: school or teaching-practice recordings need a competent person's consent under POPIA; (4) special personal information (health, research interviews): only if your ethics approval allows a third-party AI service; (5) browser storage list: IndexedDB `sth_audio` (recording copy, transcript, checkpoints) and "files" in `sth_jobs` named as including audio chunks (`in:<jobId>`, privacy.html:601); (6) Upstash copies: job results with transcript text up to 72 h or until collected, per-sid counters; (7) Drive sync row: transcript and speaker names, not audio, deleted ids 90 days; (8) tag text and cover art are not sent; (9) model line: `gemini-3.5-flash-lite` (the v8.1 pin makes privacy.html:208/366 correct); (10) no 48 h Google file copy for audio (inline).
Terms: you need the right and any consent to record and process; no unlawfully or secretly recorded calls; no recordings of children without the required consent; transcripts can contain errors and are not a legal record; limits (3 hours, daily limit shared by all users); the 14-day rule for future changes stays. `TERMS_VERSION` bumps in the release PR.

## 11. UI and exports
Route `#audio` (sidebar and Home card). Screens: Start (drop zone, language, consent, one-line privacy note), Preparing (progress per piece, wake-lock copy, Cancel), Confirm (estimate, "the day's room is shared by all students", worst case +1 retry), Running (jobs tray card "Transcribing part 4 of 9"), Viewer, List.
**Chained runs need the browser open** (accepted). UI copy on Confirm and Running: "Keep this page open. The part being transcribed finishes on the server even if you close it, but the next parts only start when you open the app again. Cancelling does not stop the part in progress; it is still charged." Mobile 320-430 px single column, sticky mini-player.
Viewer: title, speaker chips (rename, merge, label one segment), player bar (0.75-2x), virtualised segment list with inline edit, search, banners (drift, gaps, partial). Click-to-play from `URL.createObjectURL(new Blob(pieces))`; CBR frames make byte seek exact; highlight by binary search at 4 Hz; start 1.5 s early.
Exports (existing download helper; model output is untrusted): TXT `[hh:mm:ss] Name: text`; SRT cues <= 7 s and 2 x 42 chars, names and text lose newlines and `-->`; DOCX via the loaded JSZip with XML-illegal control characters stripped; search highlight via text nodes; the `voice` tooltip via the `title` property.
Errors: `AUD-413` too long, `AUD-415` cannot convert this file on this browser (only after the spike pass criteria fail, Q2), `AUD-507` storage, `AUD-409` another audio run, `AUD-499` prepare interrupted, plus server `STH-AUD-*`, `STH-AI-*`, `STH-QUOTA-430`, `STH-JOB-*`.

## 12. Out of scope here (reference only): v8.1
The tutor persona fix (promptVersion 3, text in v1 section 12 of this file's history) and the model pin (`gemini-3.5-flash-lite` explicit in every node, privacy line corrected) ship now as `sth-workflow-v8.1-bundle.json`, one owner re-import, no 14-day notice needed for the tutor fix. v9 is built on v8.1 and carries none of it.

## 13. Rollout
1. Gate: Audio is enabled only when `serverHas(9)` AND `Date.now() >= AUDIO_RELEASE_MS` (1 Jan 2027) AND `location.origin === 'https://studenttools.jelliapps.com'`. On github.io the route shows "Audio is only available on the new address" (IndexedDB and the cache secret are per origin; recordings there would be stranded).
2. Import `sth-workflow-v9-bundle.json` when no job is running (runbook step 24: re-select credentials, settings, publish): 24.1 hello v 9; 24.2 forged token refused (mandatory); 24.3 audio part refused on the direct path; 24.4 `budget` fields; 24.5 a wrong-format MP3 refused by the frame walk; 24.6 one real 1-minute clip (about USD 0.01); 24.7 origins list shows both. Rollback to v8.1 is clean (hello 8 closes the gate; held members wait, 6.6).
3. Load test (runbook section 22): one 3 h run next to tutor questions and a J4 batch.
4. Notice: announce about 18 Dec 2026 (notice PR merges, features dark), release about 1 Jan 2027. The 14-day rule is observed, not waived.

## 14. Tests (lean mode: one combined Sonnet pass per PR; Opus design review of the server and storage only)
Fixtures generated with ffmpeg (`tests/fixtures/audio/gen.sh`): 10 s WAV, 90 s stereo MP3 with ID3 and cover art, 25 min tone MP3, M4A, OGG, FLAC, ADTS, sample rates 8..48 kHz, corrupt, wrong-bitrate and padded-frame MP3s; "3 h" is a frame-table test.
| Suite | Covers |
|---|---|
| `20-audio-pure` | parsers vs ffprobe, 576/1152 frame counts, byte math, `audioStitch` (ctx alignment, ownership, drift), speaker reconcile, estimate, TXT/SRT builders |
| `21-audio-journeys` | gate (version, date, origin), consent, confirm, 5-chunk run, reload, cancel keeps partial, retry then split, empty answer, silent piece skipped, rollback holds (no direct path), busy pre-flight, storage-full, wrong file on resume, viewer, exports, KB parts, XSS stays text, widths |
| `22-audio-sync` | transcript syncs, audio does not, rename by `updated`, tombstone, 900 KB, missing field is not a delete |
| n8n `t-v9.js` | frame walk (every refusal), reservation, per-sid caps, model weight table incl. unknown 3.34, parse/clamp/loop/MAX_TOKENS, hello/budget, v8.1 bytes unchanged, origin guard |
| e2e `run-audio.js` | multipart 5 MB MP3 through real n8n with mocked Gemini (inline), oversize refused, forged token refused |
| T-live (owner approved, about USD 1, once) | `sample-multilang.mp3` (6:45) split in 2: real output tok/s (calibrates `t_out`), drift at 10 vs 20 min, silence behaviour, isiXhosa/isiZulu/Afrikaans quality, thinking control, inline limit, billed SKU |
Existing 04, 05, 18, 06, 07 stay green.

## 15. Build order
| Step | Content | Waits for |
|---|---|---|
| A. M6 sync passthrough | in progress, separate PR | nothing (blocks P1c only) |
| B. v8.1 | tutor fix + model pin, bundle, runbook note, import now | nothing |
| C. P1-spike | device spike (4.5) plus T-live with owner approval; table in PR body; fixes chunk length, `t_out`, thinking param, lamejs/wasm choices | owner OK for T-live; spike alone runs now |
| D. P1a | `audioPrep`, `sth_audio`, consent/estimate/confirm, group kind and `chain`, `canSend`, viewer, all on the fake server, dark | C results for format adapters; parallel with E |
| E. P1b | server v9 (frame walk, reserve, per-sid, inline, meter, budget fields), `t-v9`, e2e, Opus design review | PR #49 (17 Dec) and B imported; parallel with D |
| F. P1n | privacy/terms/consent text (legal:brief), notice announcement; `TERMS_VERSION` + `AUDIO_RELEASE_MS` set in the release PR | PR #49; text can be drafted now, merge about 18 Dec |
| G. P1c | exports, KB send, Drive sync | A merged, D |
| H. Release | import v9 (no job running), tests 24.x, load test, flip date on 1 Jan 2027 | E, F, G, 14 days after F |
| I. P1d optional | upload overlap, WebCodecs fast path, MP3 passthrough | owner feedback |
Parallel groups: A, B, C can start today; D and E in parallel after C (E also after #49); F drafting in parallel with D/E.

## 16. What could break
Engine `chain` must not change map-reduce or J4 (suites 04, 05, 09, 10); `Normalize Multipart Body` with an `audio` field; n8n memory with 10 MB base64 (audio cap 1); metering weights of existing modes unchanged (v7 tests); iOS background suspension and Blob storage (spike); privacy lists every browser key (suite 07); lamejs emitting padded or Xing frames would be refused by the server (spike checks it first).

## 17. Risks (ranked)
1. On-device conversion of 3 h M4A/OGG on iPhone (memory, time, suspension, WASM decoder size). 2. Transcript quality and timestamp drift for isiXhosa/isiZulu/Afrikaans (unmeasured until T-live). 3. Cost: estimate is a guess until T-live; one 3 h recording a day for everyone (7.3). 4. Chained runs need the browser open. 5. Privacy exposure from third-party and children's voices (user duty, consent, terms). 6. Unverified facts: F3 (20 vs 100 MB), F7 billing, F8 Cloud Run, F9.

## 18. Open questions for the owner (real ones only)
1. **T-live and billing check.** Approve one real run of about USD 1 on `sample-multilang.mp3` plus short isiXhosa/isiZulu/Afrikaans clips, and a read-only look at Cloud Billing SKUs afterwards (GCP is read-only without your OK)?
2. **If the device spike fails.** Should it show that some format on iPhone Safari (for example 3 h OGG) cannot be converted within memory, which is acceptable: limit that format on that browser to a shorter length (for example 60 min) with a clear message, or hold the release until a fix?
3. **Legal wording.** Approve that the privacy/terms drafts (children and special-information exclusions, consent tick-box text) are prepared via legal:brief for your review before the 18 Dec announcement?

Hooks for P2 (MP4/MOV/WebM): the probe abstracts the container (`demuxAudio(file)` feeds the same windows); consent copy says "recording"; `rec.source` reserved.

## T-live data point 1 (owner-run in AI Studio, 10 Dec 2026, gemini-3.5-flash-lite)
Input 36,456 tokens, output 2,826 tokens, total 39,282; AI Studio cost estimate USD 0.010937 input + 0.007065 output = USD 0.018002. Clip length not recorded: 36,456 / 32 tokens per second = about 1,139 s, so about 19 min (inference). This confirms the 32 tokens per second audio rate and the USD 0.30 / 2.50 per million prices for this model. Output was about 2.5 tokens per second of audio, against the design's guess (about 6.5), so the guess is conservative by about 2.6x on this one sample; a 3 h run extrapolates to about USD 0.17, not 0.37. One sample only: keep the 15% margin and the guess until more clips are measured (language, speech density, JSON structure may differ from the AI Studio prompt). Owner also reports (manual test) that the model transcribed all required languages acceptably.
