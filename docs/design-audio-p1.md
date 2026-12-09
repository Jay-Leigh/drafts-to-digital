# Design: audio transcription, phase P1 (with the tutor fix, server v9)

Status: DESIGN ONLY (no code). Author: architect sub-agent, 9 Dec 2026. Baseline: branch `claude/audio-p1-1796848901` (main after v8 sources). Line numbers are for that `index.html`; re-locate by name.
Owner decisions (fixed, not reopened): timestamps and generic speakers (rename afterwards); up to 3 h; MP3/M4A/WAV/OGG/FLAC/AAC; auto-detect language with picker (English, Afrikaans, isiXhosa, isiZulu, Spanish, Portuguese, French, Hindi, Mandarin); chunks of about 20-30 min as background jobs with offsets and a "speakers so far" hand-over; audio stays on the device (IndexedDB), transcript text syncs by Drive sync; viewer with click-to-play and rename; exports TXT, SRT, DOCX; send to Knowledge Bay; consent tick-box and privacy line; counts against `cfg:daily_units` with an up-front estimate and confirm; no new quota system; MP4 video is P2 (hooks only). The tutor fix rides in the same v9 bundle.

## Summary (one page)
1. **One client path, one server mode.** The browser turns any supported file into a continuous mono 16 kHz **CBR MP3 at 32 kbps** (4,000 bytes/s: 3 h = 43 MB, 20 min = 4.8 MB), cut into pieces of 20 min at MP3 frame boundaries. Only that MP3 is ever sent, so the server accepts one MIME (`audio/mpeg`) and the Gemini side never sees a vendor format. The same file is the offline playback copy.
2. **Sequential chunk jobs.** One group (`kind: 'audio'`) of N members, one bulk job each, strictly in order (the speaker hand-over needs chunk k-1's answer). New job mode `audio_transcribe`, always bulk, deadline 600 s, one Gemini call per job.
3. **Upload through n8n to the Gemini File API** (same nodes as the PDF/J4 path, plus a processing wait), pointer cached under the per-device HMAC key. No inline base64.
4. **Units** use the existing meter with an audio weight: `units = audioTokens x w + 8.33 x (output + thinking)`, `audioTokens = 32 x seconds`. A 3 h recording is about 1.1 million units (about 35% of a USD 0.93 day). Shown up front with a confirm step, per-run cap by the app as for big runs.
5. **Storage.** Audio and chunk bytes: IndexedDB `sth_audio` on the uploading device only. Transcript: IndexedDB plus Drive sync (field `audio` in the user-data file plus hidden `sth-audio-<id>.json`, like study aids).
6. **Server v9** = v8 + `audio_transcribe` (about 14 new nodes, 5 changed), `hello v:9` with `caps.audio`, `budget` gains audio fields, tutor persona fix (promptVersion 3). One owner import; client gates on `serverHas(9)` and a release date.
7. **Blocker to raise now (not audio-specific).** `gemini-2.5-flash` (used by every node and named in privacy.html line 208) is listed as shut down on 1 Dec 2026 with auto-routing to `gemini-3.5-flash-lite` (see Facts, F9). Today is 9 Dec. The owner must confirm what the live n8n does and which model the app really uses before P1b is built.

---

## 1. Goal and non-goals
**Goal.** A student drops in a lecture, meeting or interview recording (up to 3 h) and gets a timestamped, speaker-labelled transcript in their own browser, that they can play along with, edit speaker names in, export, and use in Knowledge Bay, Study Studio and the tutor.

| In P1 | Not in P1 |
|---|---|
| MP3, M4A, WAV, OGG, FLAC, AAC files from the file picker | MP4/MOV/WebM video (P2: demux audio track; hooks in section 4) |
| Auto language or picked language, per-segment `lang` | Translation, summaries inside the transcript view, live recording from the microphone |
| Generic speakers A, B, C... rename and merge | Real speaker identification or voice fingerprints |
| Resume after reload; cancel; retry per chunk | Cross-device pickup of audio runs (rule in 5.8); syncing the audio itself |
| TXT, SRT, DOCX; send to Knowledge Bay | Time citations (`t=12:03`) in Study Studio (P3; needs `markers:'time'` in studio validators) |
| Estimate and confirm against `cfg:daily_units` | Per-user quotas, payments |

## 2. Facts relied on (checked 9 Dec 2026)
Pages were read through a fetch summariser (the `ai.google.dev/...` URLs redirect 301 to `aistudio.google.com/docs/...`). The builder must re-read F1, F2, F7, F9 before P1b.

| # | Fact | Status |
|---|---|---|
| F1 | Audio is 32 tokens per second (1 min = 1,920). 9.5 h max per prompt. Audio is downsampled to 16 Kbps and multi-channel is combined to one channel. | verified, https://ai.google.dev/gemini-api/docs/audio |
| F2 | Supported types include WAV, MP3, AIFF, AAC, OGG, FLAC, MPEG, M4A, L16, Opus, WebM (`audio/mp3`, `audio/mpeg`, ...). | verified, same URL |
| F3 | Inline audio: "maximum request size is 20 MB total (including prompts and all files)". The Files page says use the File API when the request exceeds 100 MB. The two pages disagree. | verified but conflicting; design uses the File API always |
| F4 | File API: 2 GB per file, 20 GB per project, files kept 48 hours. | verified, https://ai.google.dev/gemini-api/docs/files |
| F5 | Transcription with `MM:SS` timestamps and "Speaker 1/2" labels is the documented pattern; the page lists no supported languages. | verified; language quality for isiXhosa/isiZulu/Afrikaans is NOT documented, must be tested (section 14) |
| F6 | Price per 1M tokens, paid standard: `gemini-3.5-flash-lite` input 0.30 (text/image/video/audio), output 2.50; `gemini-3.1-flash-lite` input 0.25, audio 0.50, output 1.50; `gemini-2.5-flash-lite` input 0.10, audio 0.30, output 0.40; `gemini-3-flash-preview` input 0.50, audio 1.00, output 3.00; `gemini-3.6-flash` and `gemini-3.8-flash` input 0.75 and output 3.75 until 31 Dec 2026, then 1.50 and 7.50. | verified, https://ai.google.dev/gemini-api/docs/pricing (the 2.5 Flash section was not in the part of the page that was readable) |
| F7 | `gemini-3.5-flash-lite` has audio at the same price as text (0.30), so the existing meter (0.30/M input, 8.33 = 2.50/0.30) is exactly right for it with an audio weight of 1.0. For `gemini-3.1-flash-lite` the audio weight would be 2.0. | derived from F6 |
| F8 | n8n body limit in this stack: the client treats 15 MB as "the server's body limit" (`WEBHOOK_UPLOAD_LIMIT`, `index.html:4024`). n8n's default payload cap is 16 MiB. Cloud Run's own HTTP/1 request cap (32 MiB) was NOT re-checked here. | repo evidence; Cloud Run figure unverified |
| F9 | `gemini-2.5-flash`: shutdown 1 Dec 2026, "the endpoint automatically routes API requests to `gemini-3.5-flash-lite`"; `gemini-2.5-flash-lite` not deprecated; model list shows stable `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.6-flash`, `gemini-3.8-flash`. | verified, https://ai.google.dev/gemini-api/docs/deprecations and /models |
| F10 | Web platform: `AudioContext({sampleRate})` makes `decodeAudioData` resample to that rate; `AudioDecoder` (WebCodecs) support on Safari/Firefox-Android; `navigator.wakeLock` on iOS; IndexedDB Blob storage on iOS. | NOT verified here. The P1a spike (section 4.6) must probe each on a real iPhone and Android phone; feature-detect everything |

**Measured on the sample** (`sample-multilang.mp3`, ffprobe/ffmpeg here): 6:44.8, 4,536,359 bytes, VBR (frame sizes 208/261/313/365 bytes), 44.1 kHz stereo, ID3v2.3 tag plus a 500x500 PNG cover-art stream. 15,497 MPEG frames x 1,152 / 44,100 = 404.8 s, equal to the container duration. A `-c copy` slice of 120 s without tags has 4,595 frames = 120.0 s, but `ffprobe` reported 130.7 s for it (bitrate guess without a Xing header): **durations must come from frame counts, never from bitrate or `audio.duration` of a header-less slice.** Re-encode of the same clip to mono 16 kHz: 24 kbps = 1.21 MB, 32 kbps = 1.62 MB, 48 kbps = 2.43 MB (WAV 16-bit would be 12.9 MB). Extrapolation to 3 h: source at 90 kbps = 121 MB; WAV 44.1 kHz stereo = 1.9 GB; our CBR 32 kbps = 43.2 MB.

## 3. Architecture
```
 file picker --> [A. probe + consent + estimate] --> [B. prepare: windowed decode -> 16k mono -> MP3 CBR 32k -> pieces in IndexedDB]
      --> confirm --> jobs.createGroup(kind 'audio', n chunks, chain)
      --> per chunk: webhookRequest(multipart: payload + 1 MP3 file) -> sth-job-start -> n8n
            n8n: validate -> quota -> File API upload (cache gemini-file:<hmac>) -> wait ACTIVE -> generateContent(JSON schema) -> validate -> store result (<= 512 KB)
      --> poll/result/ack (existing) --> applyMember (stitch) --> done --> transcript record --> viewer / exports / Drive sync / Knowledge Bay
```
Reused unchanged: job admit/ack/claim/cancel, the `jobs` registry (`sth_jobs`), group engine (`createGroup`, `advanceGroups`, retries, busy back-off), `budget` op, quota/usage meter, `gemini-file:` cache, error banner/status, Drive sync plumbing. New: `audioPrep` (decode/encode), `audioStore` (`sth_audio`), `audio` view and group handler, one job mode and its nodes.

## 4. Client pipeline (prepare)
### 4.1 Why re-encode instead of slicing the original
Source bitrates are unbounded (WAV 1.4 Mbps, M4A 256 kbps, MP3 128-320 kbps stereo): a 25 min slice of 128 kbps stereo is 24 MB, over the 15 MB practical body limit (F8); a 20 min WAV slice is 200 MB. Gemini discards everything above 16 Kbps mono anyway (F1). So all files take one path and the server receives a small, uniform, seekable CBR file. Frame-slicing without re-encode is kept only as a later speed-up (P1d) for MP3 sources already at or below 48 kbps.

### 4.2 Stages (all bounded memory: at most one 3-minute window decoded at a time)
| Stage | API | Memory bound |
|---|---|---|
| Probe | `File` + `FileReader`/`blob.slice().arrayBuffer()`: MP3 (ID3v2 size, then frame-header scan, count frames), WAV (RIFF chunks), ADTS AAC (header scan), FLAC (STREAMINFO), M4A (`moov`/`mdhd`), OGG (last page granule). Gives duration, sample rate, channels, a container offset table every ~64 KB. Cover art and tags are skipped by parsing, never decoded. | 64 KB reads |
| Window | Cut the source into windows of about 3 min at frame/page/block boundaries (MP3 and ADTS: start 3 frames early as priming and drop that audio after decode, because of the MP3 bit reservoir; FLAC: STREAMINFO + whole frames; WAV: read PCM directly, no decoder; OGG: copy header pages + whole pages; M4A: see 4.3). | 3 min stereo at 16 kHz float32 = 23 MB |
| Decode | `new AudioContext({sampleRate: 16000})` then `decodeAudioData(window)`; this resamples in the browser. If the context ignores the rate, `OfflineAudioContext(1, n, 16000)` resample. WebCodecs `AudioDecoder` is a probed alternative (Chrome, maybe Safari 26). Never `decodeAudioData` on a whole file: 3 h stereo at 16 kHz float32 is about 1.4 GB. | per window |
| Downmix | average channels; if the two channels cancel (RMS of mid under 25% of RMS of the louder channel) use the louder channel instead | in place |
| Cut points | the nominal piece end (20:00 multiples) moves to the quietest 100 ms inside +-20 s (RMS scan of the window already decoded); the piece starts and ends on an MP3 frame | n/a |
| Encode | **lamejs** (pure JS MP3 encoder) in a Web Worker, mono 16 kHz, 32 kbps CBR, no ID3, no cover art. The script is fetched from jsDelivr at a pinned version, checked with `crypto.subtle.digest` against a constant SHA-256 and started as a Blob worker (workers cannot use SRI). Frame = 1,152 samples = 72 ms at 16 kHz = 288 bytes (+1 on padded frames). | one frame at a time |
| Store | pieces `seg:<id>:<k>` as `Blob`/ArrayBuffer in `sth_audio` (localforage, IndexedDB driver only, like `sth_jobs`), `navigator.storage.persist()` asked once, `navigator.storage.estimate()` checked before starting: need `3 x` the final size free (source window, pieces, playback copy) else `AUD-507` | one piece |

### 4.3 Format matrix and the real risk
| Format | Window slicing | Status |
|---|---|---|
| MP3, ADTS AAC, WAV, FLAC | own small parsers (about 150 lines each, byte-exact unit tests with ffmpeg fixtures) | P1a |
| M4A/AAC in MP4 | `mp4box.js` (pinned, hash-checked) to read the sample table, then `AudioDecoder` where supported, else rebuild a small fragmented MP4 per window for `decodeAudioData` | P1a spike decides |
| OGG Vorbis/Opus | page-aligned slices with the 3 header pages copied; granule positions are wrong but decoders usually ignore them (not verified) | P1a spike decides |
**Fallback if the spike fails for M4A/OGG on a browser:** whole-file `decodeAudioData` only when the estimated decoded size (`seconds x 16,000 x channels x 4`) is under 150 MB (about 20 min stereo), otherwise `AUD-415` "convert this file to MP3 first". This is open question Q3 because it changes what the owner promised.

### 4.4 Timing and resilience
- Encode speed is unmeasured (assume 15-30x real time in JS on a mid phone: 3 h in 6-12 min; desktop 3-5x faster). The spike measures it; if under 10x on the reference phone, P1d adds the WebCodecs Opus fast path for upload chunks.
- iOS suspends JavaScript in a background tab: request `navigator.wakeLock` (feature-detect), show "Keep this screen on while we prepare your recording (about N min)", checkpoint after every piece (`prep:<id> = {k, nextSrcOffset, fingerprint}`), and resume after reload by asking for the same file again (match size + SHA-256 of first and last 64 KB). Wrong file: refuse, offer start over.
- Progress: pieces done / total; cancel at any time (deletes pieces).
- Prepare runs in a Worker (decode on the main thread because `AudioContext` is not available in workers; pass `ArrayBuffer`s by transfer).

### 4.5 Tags and cover art (ID3)
Parsed to find the first audio frame and to prefill the title (`TIT2`, else file name); never uploaded. Output MP3 has no tags. The title is the only tag text kept, shown as editable. Mentioned in privacy as "the tag text is not sent".

### 4.6 P1a spike (first two days of the build, before any UI)
Real iPhone Safari and Android Chrome, the sample plus a synthetic 3 h file: (a) `AudioContext({sampleRate:16000})` honoured; (b) peak memory of a 3 min window; (c) lamejs speed; (d) `decodeAudioData` on frame-sliced MP3 and ADTS windows, on M4A and OGG windows; (e) 43 MB Blob in IndexedDB write/read; (f) wake lock; (g) `<audio>` playback of a 43 MB Blob URL with seeking. Output: a table in the PR body, and the F10 row filled in.

## 5. Chunking, upload and job model
### 5.1 Chunk geometry
Piece k covers `[B(k-1), B(k))`, nominal 20 min (min 5 min for the last piece; a last piece shorter than 5 min is merged into the previous one, so no chunk is over 30 min). Upload chunk k = last **6 s** of piece k-1 (lead-in) + piece k + first **6 s** of piece k+1 (tail), cut at frame boundaries. Size at 32 kbps: 20 min = 4.8 MB, 30 min = 7.2 MB, plus 48 KB. Hard client and server limit: 12 MiB (leaves room under F8 for the JSON fields and multipart overhead) and 1,860 s. 3 h = 9 chunks, 38,400 audio tokens each, expected output 8-12k tokens (see 7), within the 600 s job deadline and the 280 s call timeout.
The 20 min target (not 30) keeps one chunk's JSON answer well under the 512 KB result limit and the output-token cap, and loses less if a chunk fails.

### 5.2 Request shape (multipart, same as PDFs/J4: `webhookRequest` with `binaryFiles`)
Field `payload` JSON: `{mode:'audio_transcribe', v:1, requestId, audio:{recId, k, n, startSec, lenSec, leadSec, tailSec, bytes, sha256, lang:'auto'|'en'|'af'|'xh'|'zu'|'es'|'pt'|'fr'|'hi'|'zh', consent:true}, speakersSoFar:[{id, voice}], tail:[{speaker, text}], promptVersion?}`; file field `audio` (`audio/mpeg`). Field `job` is the usual head with `bulk:true` implied by the mode.
`consent:true` is required by the server (a request without it gets `STH-INPUT-400`, reason `consent`); the client sets it only after the tick-box. It is not stored.

### 5.3 Who uploads, inline vs File API
n8n uploads (the Gemini key lives only there). Decision: **File API for every chunk**, never inline: inline would build a base64 JSON of about 6.5 MB inside n8n memory per chunk (the load tests show memory is the scarce resource), and a retry would resend and re-bill the upload. With the File API a retry of the same chunk reuses the stored pointer.
Cache key: `gemini-file:` + `HMAC(deviceSecret, sha256(chunk bytes))` (the existing per-device key function, `index.html:5191`; same 47 h expiry; Google deletes at 48 h, F4). A cache hit skips upload; stale pointer (Gemini 403/404 on the file) falls back to a fresh upload once. n8n sets the display name to `audio-<k>` (no file names to Google). After upload, poll `GET files/<name>` until `state: ACTIVE` (audio is processed asynchronously; a Wait node loop, max 6 tries x 5 s, else `STH-AI-504`).
Rejected: browser-to-Google resumable upload with a URL minted by n8n (keeps bytes off Cloud Run, but CORS and abuse limits unverified; revisit as P1d if Cloud Run egress or memory is the bottleneck).

### 5.4 Group and members (client)
`jobs.createGroup({kind:'audio', mode:'audio_transcribe', bulk:true, maxParallel:1, maxAttempts:2, gate:0, members:[{inputsLazy:true} x n], ref:{recId, n, lang, startedAt, durationMs}})`.
Engine deltas (small, tested in suite 04): (1) a `chain` flag: member i waits for every member < i to be done (today `gate` waits only for the first `gate` members, `index.html:6535`); (2) the kind's `inputs(g, i)` is called for each member (today `inputs(g)` only for the reduce step) and returns `{payload, files:[Blob slice]}`, so the 43 MB is never duplicated into `gin:`; (3) `JOBS_BUSY_BULK_S` gets an `audio_transcribe` entry like transcribe (60/120/180 s, 6 tries). One audio run at a time per device (`AUD-409`, like `STUDIO_MR_BUSY`).

### 5.5 Prompt (server-held, per chunk)
System: transcribe faithfully, verbatim, no summarising, no translating, keep the original language of each segment, ignore music and noise, mark unintelligible speech as `[inaudible]`, never invent text. Timestamps in whole seconds from the start of THIS clip. Speaker ids are single capital letters A..L; reuse an id for the same voice as in the list given below; add the next unused letter for a new voice. Segments are one speaker turn or at most about 30 s. If a language is given, expect it but still return each segment's real language. User part: language hint, the `speakersSoFar` list, the last 2-3 transcript lines of the previous chunk ("do not repeat these"), and `The clip begins ${leadSec} s before new material and ends ${tailSec} s after it; transcribe all of it`.
`generationConfig`: `temperature 0`, `maxOutputTokens 32768`, thinking off or minimal (`thinkingBudget 0` on models that allow it), `responseMimeType application/json` with `responseSchema`:
```
{ segments: [{ start:int, end:int, speaker:string, text:string, lang:string }], speakers: [{ id:string, voice:string }], lastSpeechSec:int }
```
`voice` is a short description (at most 120 chars: pitch, accent, role such as "host") to carry the hand-over; it is shown nowhere except as a tooltip.

### 5.6 Offsets, overlap and seams (client `audioStitch`, pure function, unit-tested)
Let `S = startSec` of the clip's audio start (= piece start - lead). For a segment: `absStart = S + start`. Rules, in order:
1. Drop a segment whose `start < 0`, `start >= lenSec + 2`, `end < start`, or whose `end - start > 600`.
2. Clamp `end` to `lenSec`; if `lastSpeechSec > lenSec + 3` the chunk's timestamps are flagged `drift` (kept, banner later).
3. Ownership: chunk k keeps segments with `absStart` in `[B(k-1), B(k))` (first chunk from 0, last to the end). The lead-in and tail are context only.
4. Seam dedupe: if the first kept segment of chunk k and the last kept of chunk k-1 have `|absStart delta| <= 4 s` and a normalised-text similarity of 0.8 or more (token Jaccard), keep the longer one; otherwise keep both.
5. A segment that straddles B(k) is kept by chunk k (its tail was in the clip), and chunk k+1's copy (it starts in the lead-in) is dropped by rule 3.
Because boundaries sit at quiet points (4.2) and lead/tail are 6 s each, a sentence cut in two is rare; a duplicated or lost sentence at a seam is the accepted worst case, called out in the risk list.
Timestamps are the model's and drift: expect a few seconds of error that is not cumulative (each chunk restarts at 0). The player starts 1.5 s before the segment start.

### 5.7 Speaker hand-over and reconciliation
The client keeps `speakers: [{id, voice, firstSeen}]` in the run record. After each chunk: ids in the answer that the client has never seen are added as new (letters in order); an id listed with a different `voice` than before is left alone (the model may have refined it) but the first description is kept for the next hand-over. Hand-over sent to chunk k+1: all speakers (max 12) plus the last 3 kept segments. If a chunk introduces 3 or more new speakers beyond the previous count, or more than 12 appear, the transcript gets a banner "Speaker labels may drift after mm:ss; use Merge speakers". The viewer offers rename (A -> "Dr Naidoo"), merge (all of B becomes A), and "label this segment" (single segment change). Real voice matching is not attempted.

### 5.8 Retries, cancel, reload, pickup
- Retry: engine default (2 attempts per member, busy back-off, `STUDIO_MR_RETRIES`-style cap of 2 manual retries with a cost warning). A chunk that fails with `STH-AUD-422` (unusable JSON, `loop` = the same text repeated over 4 times) retries with `variant 1` (temperature 0.3 and a "no repeated lines" line). `STH-AI-451/452` (blocked) leaves a marked gap `[blocked by safety filters: mm:ss-mm:ss]` and the run goes on (the J4 `soften` pattern).
- Cancel: group cancel sends `cancel` for the running member; finished chunks are kept as a partial transcript (they were paid for), marked "partial: 4 of 9 parts". "Resume" re-runs only missing chunks (pieces are still on the device).
- Reload mid-job: group record, member job ids and `sth_audio` pieces are in IndexedDB; the leader tab polls as for other bulk jobs; `inputs(g, i)` re-reads the piece. If prepare was interrupted, the recording shows "Prepared 5 of 9: pick the file again to continue".
- Pickup rule (cross-device, `sth-jobs-v1.json`): **audio runs are never listed** (like map-reduce and multi-batch groups, `index.html:6906`): the bytes exist only on this device, there are several chained members, and the answer needs the run's speaker state. A device that lost the run shows the transcript from Drive sync after finish. Unchanged code path: `pickup.eligible` returns false for kind `audio`.
- Server restart loses running jobs: existing "lost after deadline + 60 s, start again" logic applies; the cached file pointer makes the re-run cheap.

## 6. Units, estimate and confirm
**Formula (client, shown before anything is sent):**
```
audioTokens = 32 x seconds
outTokens   = seconds x t_out          t_out = 8 (Latin-script, high-resource); 14 for isiXhosa, isiZulu, Hindi, Mandarin, auto
units       = round( 1.15 x ( audioTokens x w_audio + 8.33 x outTokens ) )   // 15% margin
```
`w_audio` is 1.0 for `gemini-3.5-flash-lite` (F7), 2.0 for `gemini-3.1-flash-lite`. `t_out` = about 2.5 words/s x 1.4 tokens/word plus about 3 tokens/s of JSON per 10 s segment (start, end, speaker, lang), then rounded up; it is a guess until the spike measures real answers (section 14, test T-live).
Examples at `w_audio` 1, `t_out` 8: 20 min = 38,400 + 8.33 x 9,600 = 118k (x1.15 = 136k, about USD 0.04); 3 h = 345,600 + 8.33 x 86,400 = 1.065M (x1.15 = 1.22M, about USD 0.37, R6.60 at R18).
**Where the numbers come from.** Constants ship in the client with defaults; the server `budget` op (one Upstash read, cached 60 s as now) returns `audioWeight` (from optional `cfg:audio_weight`, default 1.0, clamped 0.5..4) and `audioOutTps` (optional `cfg:audio_out_tps`, default 8, clamped 4..30) so the owner can retune without an import, plus the existing `ceiling`, `used`, `remaining`, `bulkRemaining`, `mrMaxUnits`.
**Confirm screen** (the map-reduce consent pattern, `STUDIO_MR_CONSENT_MS` 30 min): "3:00:00, 9 parts, about 1.2 million units. Today's room: X (after other work). About N minutes to prepare on this device and about M minutes on the server." Refused before sending when the estimate is above `bulkRemaining` ("today's budget is not enough: try tomorrow or a shorter recording") or above `mrMaxUnits` (shares the big-run cap, default 2,000,000, see Q4).
**Server metering.** The existing meter adds actual usage after each answer. v9 reads `usageMetadata.promptTokensDetails` and weights the `AUDIO` modality tokens by `audioWeight`, text by 1; if details are missing it weights the whole prompt as audio (safe side). Per-chunk `STH-QUOTA-430` (reason `bulk`) stops the run; the finished chunks stay.

## 7. Stitching, storage and sync
### 7.1 IndexedDB (`sth_audio`, IndexedDB driver only; separate from `sth_jobs`, `sth_studio`)
| Store key | Content | Notes |
|---|---|---|
| `rec:<id>` | `{v:1, id, title, fileName, durationMs, lang, createdAt, status:'preparing'|'ready'|'running'|'done'|'partial'|'failed', consentAt, nChunks, bytes, fingerprint, speakers:[{id, name}], runGroup}` | consent time kept locally, not synced |
| `seg:<id>:<k>` | the MP3 piece Blob | the playback copy is the concatenation of pieces |
| `tx:<id>` | the transcript `{v:1, segs:[[startMs, endMs, spkIdx, text, langIdx]], langs:[...], gaps:[[startMs,endMs,reason]], drift:[chunk numbers]}` | edited text and renames live here |
| `prep:<id>` | prepare checkpoint | deleted when ready |
Deleting a recording removes `rec`, `seg`, `tx`, `prep`, its group inputs and (if connected) the Drive file with a tombstone.
Disk: 43 MB for 3 h plus about 0.5 MB transcript. Safari can evict site data after 7 days without use; the transcript is also on Drive when sync is on, the audio is not (documented in the UI: "If your browser clears its storage, the recording is gone; the transcript stays in Drive").

### 7.2 Drive sync (text only)
Pattern of study aids (`STUDIO_SYNC_*`, `index.html:15380`): field `audio` (version 1) in `sth-userdata-v1.json` holds a summary per recording `{id, title, durationMs, lang, updated, nSpeakers, bytes}`, max 100, plus `deleted:[{id, at}]` (tombstones, TTL 90 days); the body is a hidden appData file `sth-audio-<id>.json` (transcript + speaker names, no audio, no file name beyond the title), at most 900 KB (the 1 MiB `STUDIO_FILE_MAX_BYTES` style limit; 3 h is about 1,100 segments, about 250-500 KB; if over, compact by dropping per-segment `lang` and finally truncate nothing: refuse to sync with a note). Merge: last-writer-wins per recording by `updated` (renames and text edits are one record), deletion beats an older copy, same three-way rules as C1 for the list. A device without the audio shows the transcript with click-to-play disabled ("The recording is on your other device").
Privacy row: the transcript text is the user's data like History; the file is named by random id.

## 8. UI/UX flow
New sidebar item and Home card "Audio" (route `#audio`), under Study tools. Screens:
1. **Start**: drop zone ("MP3, M4A, WAV, OGG, FLAC or AAC, up to 3 hours"), language picker (default "Detect automatically"), the tick-box "I have permission to record and process this audio" (required, unchecked every time), the one-line privacy note "The audio is sent to Google Gemini to be transcribed. It is not kept on our server; the recording stays on this device."
2. **Preparing** (after file chosen and probe done): "Getting your recording ready on this device (about N min). Keep this screen on." progress by piece, Cancel. Duration over 3 h gives `AUD-413` before any work; unreadable file `AUD-415`.
3. **Confirm**: the estimate (section 6), buttons "Start transcription" / "Cancel".
4. **Running**: row in the jobs tray and a card on `#audio`: "Transcribing part 4 of 9 (mm:ss)"; you can leave; "Sent. You can close the app: it carries on on the server for the part in progress; the next parts start when you open the app" (honest: chunks are chained from the browser; unlike single jobs, closing the app pauses the chain after the current chunk. Stated in the UI and in the estimate screen).
5. **Viewer** (`#audio/<id>`): top: title (editable), duration, language(s), speaker chips (rename, merge, colour); player bar (play/pause, speed 0.75-2x, seek, current segment highlight); body: virtualised list of segments (time button, speaker chip, text editable inline); search box; drift/blocked-gap banners; menu: Export (TXT, SRT, DOCX), Send to Knowledge Bay, Delete recording (audio and transcript), "Delete audio, keep transcript".
6. **List** (Audio home): cards (title, duration, status, "audio on this device" or "transcript only").
Mobile (320-430 px): single column, sticky mini-player at the bottom, segments full width, chips wrap, no horizontal scroll (suite 06 widths). Tap a time or a segment: seek and play. Autoscroll follows playback unless the user scrolled.
Errors (new codes in `ERRORS`, banner/status system as J1): `AUD-413` too long, `AUD-415` cannot read this file on this browser, `AUD-507` not enough storage on this device, `AUD-409` another audio run is going, `AUD-499` preparing was interrupted (resume), server `STH-AUD-413` (chunk too big, bug), `STH-AUD-422` unusable answer (reasons `parse`, `schema`, `loop`, `empty`, `too_big`), plus the existing `STH-AI-*`, `STH-QUOTA-430`, `STH-JOB-*`.

## 9. Viewer behaviour and exports
- Click-to-play: `<audio>` from `URL.createObjectURL(new Blob(pieces))`; because the copy is CBR with exact frames, `currentTime` maps to bytes (`t x 4000`) and seeking is accurate even without a Xing header (the header-less VBR duration problem measured in section 2 cannot occur). Highlight by binary search on segment starts at `timeupdate` (4 Hz). Revoke the URL on leave. If playback fails (Safari autoplay rules) show "Tap play".
- Editing: segment text, speaker per segment, speaker names, merge; undo for the last edit; saves to `tx:<id>` after 800 ms idle and sets `updated`.
- **TXT**: `[hh:mm:ss] Name: text` per segment (timestamps optional checkbox), blank line between speaker changes. **SRT**: cues of at most 7 s and 2 lines of 42 chars, long segments split at sentence ends with times divided in proportion to characters, `Name: ` prefix on speaker change, UTF-8 with BOM-less LF. **DOCX**: minimal OOXML written with the already loaded JSZip (`index.html:23`): title, a small info line (duration, language, date), then paragraphs `[hh:mm:ss] Name` bold plus text; no new library. All three via the existing download helper. Text goes through `textContent` or XML-escaped strings only (the model output is untrusted).
- **Send to Knowledge Bay**: creates one KB item (`type` like other text docs, name "<title> (transcript)", `content` = TXT form with timestamps, `audioId` to allow "update"), so flashcards, quiz, mind map, infographic, slides and the tutor use it. Study Studio sees plain text, `markers:'none'`: no server Studio change in P1. Re-sending replaces the item. Size: 3 h is about 45k tokens, far under `cfg:studio_max_tokens` 400,000.

## 10. Privacy, terms and consent deltas (list only; full text is for the notice PR)
Privacy (`privacy.html`):
1. Data list: audio recordings you choose, sent in parts (mono, compressed copies of about 20 min) through the app's server to Google Gemini; the server forwards them and does not keep audio; the transcript is returned to the browser.
2. Where it goes / how long (table rows): Gemini file storage keeps each part up to 48 hours (Google deletes), the pointer in Upstash 47 hours under the per-device hashed key (extend the existing `gemini-file:` row to "PDF pages and audio parts").
3. New browser storage list: IndexedDB database `sth_audio` (recording copy, transcript, checkpoints), and any new localStorage key (none planned; if the viewer remembers speed or last tab, name it).
4. Drive sync row: the transcript text and speaker names (not the audio) in `sth-audio-<id>.json` and the `audio` field of the user-data file; deleted ids 90 days.
5. Background jobs row: job results of this mode (transcript parts, at most 512 KB) are stored on the server for up to 72 hours or until collected, as for other modes; no audio is stored in the job.
6. Voices and other people: audio can contain other people's voices and personal information; you confirm you have permission; speakers are labelled A, B, ... only.
7. Model name line (privacy line 208) updated for the real model (F9).
8. Tag text and cover art in the file are not sent.
Terms (`terms.html`): you must have the right and any needed consent to record and process the audio; no recordings made unlawfully; not for secretly recorded calls; transcripts may contain errors (names, numbers, languages with less support) and are not a legal record; limits (3 hours, daily limit); the 14-day notice sentence for future changes stays.
Consent UI: the tick-box on every new recording (never remembered), `consentAt` kept on the local record, `consent:true` in the request. `TERMS_VERSION` bump at release (see section 13).

## 11. Server changes for v9 (`buildV9(v8)` in `n8n/tools/build.js`; v1..v8 stay byte-identical)
| Area | Change |
|---|---|
| Version | `SERVER_V = 9` in `job8-read-request.js` copy (`job9-read-request.js`); `hello` adds `caps.audio = {maxSeconds:10800, chunkMaxSeconds:1860, chunkMaxBytes:12582912, tokensPerSec:32, mime:['audio/mpeg'], langs:[...]}`; mode `audio_transcribe` in `JOB_MODES` `{deadlineS:600, cap:1, bulk:true}` and in the `modes` list. |
| Webhook | none new. Audio uses `sth-job-start` (multipart already accepted) and `sth-job`. Check the Job Start webhook and `Normalize Multipart Body` accept an `audio` binary field next to `pdfFile`. |
| `Audio - Validate` (Code) | strict: mode, `v`, `consent === true`, `k < n <= 12`, `lenSec` 1..1860, `leadSec`/`tailSec` 0..8, `startSec` integer, `lang` in the list, file present with mime exactly `audio/mpeg`, bytes 1..12 MiB, the first 4 bytes are an MP3 frame sync or `ID3`, `bytes <= lenSec x 4,200` (rejects mis-sized or wrong-format uploads), `speakersSoFar` at most 12 entries, ids `^[A-L]$`, voice <= 120 chars, `tail` at most 3 lines <= 300 chars. Fixed reply `STH-INPUT-400` with a `reason`. |
| Quota | add `audio_transcribe` to `GEMINI_MODES` and `BULK_JOB_MODES` in `quota7-prep.js` (new `quota9-prep.js`); the evaluate/exceeded nodes are reused. |
| Cache + upload | three copies of the proven pattern (Redis GET `gemini-file:<key>`, resolve, init upload, upload bytes, check status, set pointer) with `X-Goog-Upload-Header-Content-Type: audio/mpeg` (today hard-coded `application/pdf`), display name `audio-<k>`, plus a Wait + status loop until `ACTIVE`. Timeouts 60 s as v7. |
| `Audio - Build Request` | prompt and schema of 5.5; model constant `AUDIO_MODEL` (decided by Q1); `thinkingBudget` per model rules. |
| `Call Gemini (Audio, job)` | HTTP node, timeout 280 s, no retry inside (the app retries, so repeats are visible and metered, as in v7). |
| `Audio - Parse` (Code) | JSON parse, schema check, clamp counts (segments <= 1,500, text <= 2,000 chars, speakers <= 12), integer seconds, `end >= start`, loop detector, result size under 512 KB else `STH-AUD-422` `too_big`; returns `{segments, speakers, lastSpeechSec, usage}` (no transcript text in logs; execution saving stays off). |
| Meter | `Studio - Add Usage`-style node weights AUDIO tokens (section 6); `Job - Budget Reply` adds `audioWeight`, `audioOutTps`; `Job - Budget Read` MGET gains the two optional keys. |
| Errors | new `STH-AUD-413/422` mapped in the job error outcome node; `STH-AI-*` as before. |
| Tutor fix | section 12. |
| Limits | job cap stays 4, bulk 2, reserve 2. Upstash: about 46 commands per job (as other bulk modes) plus 2 for the file pointer; a 3 h run is about 450 commands. |
Counts for `validate.js`: expected new/changed node counts are fixed in `validate.js` as for v8 (about 14 new, 5 changed; the builder sets the real figure); every new Gemini/Upload node has the 60 s upload timeout and no retry; no node stores audio or transcript in Redis except the 72 h job result.
`STH_EXTRA_ORIGIN` handling is unaffected (no new webhook).

## 12. Tutor fix (same bundle, promptVersion 3)
Cause: `SERVER_TUTOR_PROMPT` says "the friend who already aced this course", so with no attached context the model invents a course (economics). Edit in `src/tutor-persona.js` by `buildV9` `mustReplace` on the first paragraph (base text is promptVersion 1; v3 builder made it 2 through `mustReplace`; v9 replaces both the paragraph and the two version strings `const TUTOR_PROMPT_VERSION = 2;` and `(promptVersion 2)`). The studio paragraph, `OUTPUT LENGTH LIMITS`, and "Grounding rules" stay. The words `chill upperclassman` must stay (asserted by `t-other.js:323,330`).
Exact new first paragraph (replaces the paragraph from "You are a chill upperclassman tutor" to "Keep replies focused and tight."):
```
You are a chill upperclassman tutor — the friend a few years ahead who is happy to walk someone through whatever they are studying. Warm, grounded, a little playful. Use clear analogies, break ideas into small chunks, and check in with short prompts like "does that click?" or "want me to zoom in on anything?". Avoid stiff academic tone and avoid cheerleader-style hype. Celebrate progress gently. You do not know which course, subject or level the student is on until they tell you or attach material: never assume one, and never pick a subject or an example field (such as economics) on your own. When the student has attached reference material, treat it as the source of truth — quote small bits rather than invent facts. When nothing is attached and the message does not name a subject, ask what they are studying (course, topic, level) and what they are stuck on, in one or two short questions, before teaching anything. If a general question stands on its own (for example "what is a p-value?"), answer it briefly and then ask which course it is for. If context is missing, ask before guessing. Keep replies focused and tight.
```
Header comment becomes `(promptVersion 3)`; `TUTOR_PROMPT_VERSION = 3`. Tests: `t-other.js` asserts `/chill upperclassman/`, no `this course`, no `economics`, contains `never assume`, version 3 in the request metadata; a v9 e2e: a fresh chat "hi, can you help me?" with no attachments produces a Gemini request whose system instruction has the new text (fake Gemini; the real wording test is a manual 3-prompt check by the owner after import: "hi", "explain this", "what is a p-value").

## 13. Rollout
1. Gate: client enables Audio only when `serverHas(9)` AND `Date.now() >= AUDIO_RELEASE_MS`; with v8 on the server the Audio route shows "Coming soon" (no tick-box, nothing sent). After a rollback to v8 the gate closes by itself (hello).
2. Order: P1a client merged dark (release date in the future, tests on the fake server) and P1b built; owner imports `sth-workflow-v9-bundle.json` when no job is running (runbook step 24, copy of step 23: re-select `STH JWT`, `Gemini API Key` on the audio nodes, `Upstash Redis REST`, settings 6/6b, publish); tests 24.1 hello v 9, 24.2 forged token refused (mandatory, as 23.5), 24.3 audio part refused on the direct path, 24.4 `budget` with audio fields, 24.5 one real 1-minute clip (about USD 0.01), 24.6 tutor fresh-chat check. Rollback to `sth-workflow-v8-bundle.json` is clean (hello 8 closes the gate; stored audio results expire in 72 h; tokens unaffected).
3. Load test (runbook section 22 pattern): one 3 h run (9 chunks) next to 2 tutor questions and a J4 batch; memory of the n8n instance stays under its limit with 4.8-7 MB uploads. Only then consider job cap 5.
4. Notice: new data category (audio to Gemini) and new browser storage need privacy/terms edits; the 14-day rule for future changes applies. Plan: announce when the notice PR merges, release on or after 14 days later; the owner waived twice before (Q2). Release after the 17 Dec domain move: do the domain work first (origin lists, OAuth client, `STH_EXTRA_ORIGIN`), then notice, then import v9 so only one origin set needs re-checking. Earliest honest dates: notice 18 Dec, release 1 Jan 2027 (or 18 Dec if the owner waives).
5. `TERMS_VERSION` bump and `AUDIO_RELEASE_MS` set in the notice PR; a README/runbook key table row for `cfg:audio_weight`, `cfg:audio_out_tps`.

## 14. Test plan (lean mode: one combined Sonnet pass per PR, Opus design review for the server and storage, no Opus diff reviews of routine PRs)
Fixture audio is generated, never downloaded: `tests/fixtures/audio/gen.sh` uses ffmpeg `sine`/`anullsrc` plus a speech-like amplitude pattern to make: 10 s mono WAV, 90 s stereo MP3 VBR with ID3 and cover art (like the sample), 25 min silent+tone MP3 (for chunk counts; about 3 MB), M4A, OGG, FLAC, ADTS fixtures, a corrupt file, a 2 min CBR file. A "3 h" case is simulated by a pure function test on frame tables (no 3 h file).
| Suite | Covers | Fakes |
|---|---|---|
| `20-audio-pure` (Node, no browser) | MP3/ADTS/WAV/FLAC parsers and frame counts vs ffprobe, slice boundaries, CBR byte math, `audioStitch` offsets/ownership/dedupe, speaker reconcile, estimate formula and caps, SRT/TXT builders, Drive record size | fixtures |
| `21-audio-journeys` (Playwright) | gate off/on (`hello` v8 vs v9, date), consent required, estimate/confirm, 5-chunk run on the fake server, reload mid-run and resume, cancel keeps partial, failed chunk retry with variant, blocked chunk gap, busy 429 back-off, one run at a time, storage-full, wrong file on resume, viewer play/seek/highlight (a stub `HTMLMediaElement`), rename/merge, exports open, send to KB creates an item, XSS strings stay text, 320/390/1280 no horizontal scroll | `fake-n8n.js` gets mode `audio_transcribe` (answers built from the posted `audio` field length, scripted failures, drift, loop, hand-over echo), `fake-audio.js` (replaces `AudioContext.decodeAudioData`, lamejs worker and wake lock with deterministic stubs; the real encoder is covered by the Node test and the manual device spike) |
| `22-audio-sync` | two devices, one fake Drive: transcript syncs, audio does not, rename wins by `updated`, tombstone, 900 KB cap | `fake-google.js` |
| existing | 04 (new `chain`, `inputs(g,i)`), 05 (J4 unchanged), 18 (audio never listed in pickup), 07 (storage keys named in privacy), 06 | none |
| n8n `t-v9.js` | Validate (every refusal), meter weighting, parse/clamp/loop, hello 9, budget fields, cache key use, tutor text and version, v8 bytes unchanged | Gemini/Upstash fakes already in `n8n/tools/tests/lib`; Lua on real Redis as now |
| n8n e2e `run-audio.js` | multipart upload of a 5 MB MP3 through real n8n 2.29.7 with the mocked Gemini File API (init/upload/status/ACTIVE wait), cache hit on retry, 12 MiB+1 refused, forged token refused | `e2e/mock.js` extended |
| T-live (owner-approved, once, about USD 1) | the real clip `sample-multilang.mp3` (6:45): measure real output tokens per second (calibrates `t_out`), timestamp drift, language labels, speaker hand-over with a 2-chunk split, and quality per language on short clips of isiXhosa/isiZulu/Afrikaans | real Gemini, owner key |
No real Google in CI. The device spike (4.6) and T-live are the only real-world checks; the owner's final test is on an iPhone and an Android phone with a 20+ min file.

## 15. Phases (small PRs; each draft, one per step)
| PR | Content | Gate |
|---|---|---|
| P1a-0 | the device spike (4.6) and the model/quality decision (Q1); no product code, doc results appended here | owner reads table |
| P1a | `audioPrep` (probe, windows, decode, lamejs worker, pieces), `sth_audio`, consent + estimate + confirm UI, group kind `audio` with the engine deltas, viewer with player (rename/merge), all against the fake server; dark behind the release date | suites 04, 20, 21 |
| P1b | server v9: `audio_transcribe` nodes, hello 9, budget fields, meter, tutor fix, bundle, runbook step 24, `t-v9`, e2e; Opus design review of the server (jobs, security) | `validate.js`, `t-v9`, e2e |
| P1c | exports (TXT/SRT/DOCX), Knowledge Bay send, Drive sync (`audio` field + hidden file), History/list entries | suites 21, 22 |
| P1n | notice PR: privacy/terms, `TERMS_VERSION`, `AUDIO_RELEASE_MS`, consent text | suite 07 |
| P1d (optional) | pipeline overlap (upload chunk 1 while encoding chunk 2), WebCodecs Opus fast path, MP3 passthrough | after owner feedback |
P1a and P1b are independent and can be built in parallel (one agent each; they meet at the fake/real `hello` and request shape in sections 5.2 and 11).

## 16. What could break (checklist for the reviewer)
- Existing group engine: `chain` and `inputs(g,i)` must not change map-reduce or J4 behaviour (suites 04, 05, 09, 10 stay green).
- `kbItems` merge and the sync file: a new `audio` field must survive older clients that ignore it (they drop unknown fields on write? verify with suite 15 pattern before P1c).
- `Normalize Multipart Body` and the job start webhook with a differently named binary field; n8n memory with 7 MB binaries x 2 bulk jobs.
- Existing `gemini-file:` records have `mimeType application/pdf` assumptions in `Build Gemini Parts`; audio needs its own parts builder.
- Quota: the meter's modality weighting must not change the weights of existing modes (v7 tests).
- Tutor `Grounding rules` and `promptVersion` are read by tests and the client's analytics of version; check nothing keys on `2`.
- iOS Safari: background suspension, Blob in IndexedDB, `AudioContext` sample rate, `<audio>` of Blob URLs, 43 MB memory spikes (spike 4.6).
- Privacy page lists every browser key; a new key not named fails suite 07 warnings.

## 17. Risks (ranked)
1. **Model change forced by F9.** Every node still says `gemini-2.5-flash`; the alias may already route to `gemini-3.5-flash-lite` (price and behaviour changes, privacy text names the old model, tests assert the id). Audio quality per language is unknown on any model.
2. **On-device decode/encode on iPhone and mid Android** for 3 h (time, memory, suspension, M4A/OGG windowing). Mitigations: windows, checkpoints, wake lock, spike first, format fallback.
3. **Timestamp and speaker accuracy** (model-dependent): drift of seconds, labels swapping across chunks, duplicated or lost lines at seams. Mitigations: 20 min chunks, lead/tail, ownership rule, hand-over, merge/rename tools, honest banners.
4. **Cost surprise.** A 3 h run is about 35% of a USD 0.93 day and the estimate is a guess until T-live; a loop answer repeated by a retry bills twice. Mitigations: 15% margin, per-run cap, loop detector, 2-retry cap with warning, bulk ceiling.
5. **Chained chunks need the browser open**: closing the app pauses the run after the current chunk (unlike single jobs). Users will expect "set and forget" for 3 h. Mitigations: clear copy, resumes on open, leader-tab polling, no server-side chaining in P1 (it would need a server queue that stores audio or file pointers).
6. Storage: 43 MB per recording on a phone, Safari eviction after 7 days of non-use, no audio sync (accepted by the owner).
7. Privacy exposure: third-party voices, children's voices (the 18+ audience rule covers the user, not the recording), lawful-recording duty sits with the user (consent tick-box, terms).
8. Server memory/slots: two users' audio chunks can take both bulk slots for hours and starve J4/big runs (busy 429 back-off exists; job cap 5 only after a load test).
9. Unverified web facts F8 (Cloud Run 32 MiB) and F10.

## 18. Open questions for the owner (only the real ones)
1. **Model (F9).** What does the live workflow actually call today, and may audio use `gemini-3.5-flash-lite` (0.30 / 2.50, same as the current meter) or a stronger model (`gemini-3.6-flash` 0.75 / 3.75 until 31 Dec, then 1.50 / 7.50, 2.5x to 3x the cost)? Needs about USD 1 of T-live tests on your Xhosa/Zulu/Afrikaans clips to decide; also decide whether the privacy model line is updated now.
2. **Notice.** Observe the 14-day notice (announce about 18 Dec, release about 1 Jan 2027) or waive it as on 26 and 27 Nov? Audio is a new data category (voices), so I recommend observing it.
3. **Format floor.** If the device spike shows M4A or OGG cannot be windowed safely on iPhone Safari, is "convert to MP3 first" acceptable for those two formats above about 20 minutes?
4. **Per-recording cost cap.** Reuse `cfg:mr_max_units` (2,000,000, a 3 h file is about 1.2 M) or a separate `cfg:audio_max_units`; and should `cfg:daily_units` be raised before launch (a 3.1 M day fits two 3 h recordings)?
5. **Retention of the on-device recording.** Keep the playback copy until the user deletes it (my default, with a storage meter in the list), or delete it automatically after 30 days and keep only the transcript?

Hooks for P2 (MP4/MOV/WebM video): the probe stage already abstracts the container (a `demuxAudio(file)` returning an audio track as ADTS/Opus frames feeds the same windows); the consent text says "recording" not "audio file"; `rec.source` field reserved (`'audio'|'video'`); the viewer has no assumptions on a video element.
