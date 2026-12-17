# Design: audio server v9 (`audio_transcribe`), P1b, v2

Status: DESIGN ONLY, no production code. 10 Dec 2026, branch `claude/audio-p1-1796848901`. v2 replaces v1 after `docs/review-audio-v9-server.md` (Sonnet, proven findings). Builds on `docs/design-audio-p1.md` v2 and `docs/review-audio-p1.md`. Tags: **V** verified (source named), **U** unverified, **R** repo evidence, **P** proven today by script. The two Lua sketches in section 3 ran on a throwaway Redis 7 (28 checks, all pass; scripts: scratchpad `v2/admit.lua settle.lua t.js`, to be copied into S2 as the first tests). No n8n, Upstash, GCP or Gemini was touched.
Owner decisions (final, 10 Dec): per-sid audio seconds a day **14,400** (4 h); audio results kept on Upstash **24 h**; read-only Cloud Run/n8n checks are done by the owner (output pending), so the privacy claim "audio is not kept" stays **UNWRITTEN** until section 5 is verified.

## Changes from v1 (review)
| ID | Verdict | Where / why |
|---|---|---|
| B1 settle skips cancelled/stale/replayed | ACCEPTED | 3.3: `HSETNX sd<attempt>` marker before any state logic, error workflow included, key id:attempt. Matrix 8. |
| B2 lying Xing/Info/VBRI frame | ACCEPTED | 2: refuse the three tags, duration only from walked frames, T-live item with `lie.mp3` (8). |
| M1 counter leaks, negative, rollover | ACCEPTED | 3.2: ZSET of live reservations with expiry, integer formatting, no raw DEL repair, runbook 9.6. |
| M2 error path charges R for pre-Gemini failures | ACCEPTED | 3.4: charge only if `gem=1`; sid/day/R carried in `sth:jobx`. |
| M3 j4-settle under-meters audio | ACCEPTED | 3.4: audio weight, heaviest default on billed 5xx/timeout/missing usage. |
| M4 slot + free sids = DoS | ACCEPTED in part | 3.5: stated as the real control; cancel does NOT free the slot (reversed in the S3 review, H1: a cancelled call still runs); recId limit dropped as control. REJECTED: 20 s minimum clip and `aud:gap` (the ledger already bounds in-flight spend; they add client complexity for fairness only); DEFERRED to the owner if starvation is seen in the load test. |
| M5 no bound before ADMIT | ACCEPTED | 1: test, env var, Cloud Run fence, fallback. |
| M6 memory and orphan binaries | ACCEPTED | 5: measured in e2e, `kill -9` check, no "not kept" before it. |
| M7 unset ceiling | ACCEPTED | 3.1 Lua: `budget` fail closed; runbook asserts the key. |
| m1 rv by id not attempt; lost unmetered | ACCEPTED | member and marker keyed id:attempt; lost attempt charged R once at the retry's admit (matrix 5, 11). A lost job that is never retried stays unmetered (bounded by R, needs an instance death; alarm). |
| m2 alarm after store double-charges, mutes mails | ACCEPTED | marker makes it a no-op; alarms go to a counter plus one digest line. |
| m3 settle fallbacks | ACCEPTED | 3.4 (prefix match, whole prompt at audio weight). |
| m4 maxOut, thinking | DEFERRED | T-live measures tokens/s at 20 and 31 min; explicit thinking level set after it (S3). |
| m5 total-cap double count | ACCEPTED | audio cap counts key `run:audio` only; total and bulk count `run:bulk` only; never a sum. |
| m6 wiring gaps | ACCEPTED | section 8 changed-node list (Status Reply `RETRY_MS`, reasons stored in `rej`, `_job` IF after rule 14, `sid` from `$('Job Start Endpoint')`). |
| m7 TTL split | ACCEPTED | settle takes two TTLs (ARGV 6 record 72 h, ARGV 12 result 24 h); test. |
| m8 counter cost | ACCEPTED | one `HINCRBY aud:n` per settle, nothing written for rejected junk, `aud:try` dropped. |

## 0. Decisions in one table
| Topic | Decision |
|---|---|
| Transport | Existing `sth-job-start` multipart: `payload` (JSON), `job` (envelope), file `audio`. Same JWT webhook, no new webhook (5, origins unchanged). |
| Direct path | `student-tools-v2` with `audio_transcribe` = `STH-INPUT-400 job_only`. |
| Chaining | Client-driven, one chunk = one job (`attempt` 1..3). Server keeps per-chunk accounting only. |
| Cost basis | Frames the server walked, never container fields, never client seconds. Reserve at ADMIT from `audio.sec`; Validate must confirm it. |
| Accounting | Reservation ledger (ZSET) + settle marker; one atomic Lua per call; the old Meter nodes are not used for audio. |
| Caps | audio running 1 globally (`cfg:audio_max_running` 1..2), one of 2 bulk slots, one of 4 total; job cap 4 until the load test. Per sid 14,400 s a day. |
| Rollback | Re-import the committed v8.1 file; hello says v 8, no `caps.audio`, client holds. |

## 1. Request shape and size limits
`job` = `{v:1,op:'create',id,key,attempt,mode:'audio_transcribe',audio:{sec}}` (`sec` int 1..1872). `payload` = `{mode,v:3,audio:{recId,k,n,split,startSec,lenSec,leadSec,tailSec,lang,consent:true},speakersSoFar<=12,tail<=4x300}`, JSON <= 16 KB, unknown fields dropped. File `audio` = MP3 (lead + piece + tail). **lamejs finding (client):** each encoded piece is 2-3 frames (about 70-108 ms) longer than its source, so no server rule may assume exact offsets: see tolerance in section 2.
| Hop | Limit | Our chunk | Tag |
|---|---|---|---|
| Browser -> Cloud Run | 32 MiB HTTP/1; "no limit" on a h2 server | <= 52,010 frames x 144 = 7,489,440 B (advertised 52,000 = 7,488,000) | V cloud.google.com/run/quotas; our h2c is U |
| n8n webhook JSON/raw | `N8N_PAYLOAD_SIZE_MAX` 16 MiB | not JSON | V docs.n8n.io endpoints page |
| n8n multipart file | `N8N_FORMDATA_FILE_SIZE_MAX` 200 MiB | 7.1 MiB | V same; whether the 16 MiB bounds a multipart total is U |
| Code node memory | no documented limit | Buffer 7.5 + base64 10 + copies: guess 40-50 MB per job (task runner may serialise Buffers larger, U) | R `index.html:4024`; U until measured |
| Gemini request | 20 MB incl. prompt (Files page says 100, conflict) | 10.0 MB base64 | V aistudio.google.com/docs/audio |
**M5, size before ADMIT.** `Job Start Endpoint` is `onReceived`: n8n reads and stores the whole body before ADMIT can refuse, and the 7.5 MB cap is client plus Validate only. Needed: (1) e2e on local n8n 2.29.7: 25 MB multipart with a garbage token, record whether n8n answers 401/403 before reading the body (auth-before-parse) and the bytes it read; (2) **CORRECTED in the S3 review (H2): do NOT set `N8N_FORMDATA_FILE_SIZE_MAX` to 10 MiB (or 8).** It limits the size of ONE file, not the number of leaked files, and a value below the largest live upload breaks live uploads (see the owner items); (3) Cloud Run `max-instances` and `containerConcurrency` as the memory fence. **Auth-before-parse is NOT guaranteed (measured: the body is parsed to `os.tmpdir()` and kept before the 401/403):** the bound is the Cloud Run fence and a front gate only; an unauthenticated sender can then make n8n write up to the per-file limit per request, a memory-pressure risk, not a spend risk (no Gemini before Validate); the mitigation is low concurrency and max-instances, and this is recorded as an accepted risk, not hidden. Owner-run read-only check: `gcloud run services describe <n8n-service> --region africa-south1 --project drafts-to-digital --format=yaml`: `env` (the four n8n variables, `N8N_DEFAULT_BINARY_DATA_MODE`, `N8N_BINARY_DATA_TTL`), `volumes`/`volumeMounts` (anything on `/home/node/.n8n`), memory limit, `containerConcurrency`, `timeoutSeconds`, `minScale`, port name (h2c).

## 2. MP3 validation (`Audio - Validate`, Code node)
Sandbox (R `n8n/tools/tests/harness.js`, n8n 2.29.7): `Buffer`, `TextDecoder`, `btoa`, `atob`; no `require`/`crypto`/`fetch`. Bytes via `await this.helpers.getBinaryDataBuffer(0,'audio')`. Frame: MPEG-2 L3, 16 kHz, mono, 32 kbps, no CRC, no padding: header `FF F3 48|49 C0..`, 144 B, 576 samples = 36 ms (P: ffmpeg `-write_xing 0 -id3v2_version 0 -write_id3v1 0` gives `FF F3 48 C4`, 16,669 frames x 144 for 600 s).
```
walk(buf):                       // duration comes ONLY from this loop
 len%144 != 0 -> 'size' ; frames=len/144 ; frames < 28 -> 'short' ; frames > 52010 -> 'long'
 for p=0; p<len; p+=144:
   buf[p]!=0xFF || buf[p+1]!=0xF3     -> p==0 ? 'header' : 'sync'
   (buf[p+2]&0xFE)!=0x48              -> 'format'   ;  (buf[p+3]&0xC3)!=0xC0 -> 'format'
   // B2: a header-valid frame can carry a lying duration tag (P: lie.mp3, 558 frames, ffprobe says 30 h)
   tag at p+13 == 'Xing'|'Info'  or  tag at p+36 == 'VBRI'   -> 'format'   // checked on EVERY frame, 4 compares
 dur = frames*0.036    // the only duration the server uses: for R check, weights, window, ledger
```
The server never reads a container duration, a Xing count, or client seconds for cost; the walked frames are what a decoder yields (576 samples each, P: junk payload decodes shorter, never longer). Tolerance (client sends seconds, lamejs pieces run 2-3 frames long): **under-claim** `dur > job.audio.sec + 1.5` or `dur > lenSec + leadSec + tailSec + 1.5` -> `mismatch` (the job fails, reserve released, charge 0); **over-claim** (client `sec` above the walked `dur`) is allowed up to `sec <= dur + 30` (only over-reserves, never lowers a bill; above that `mismatch`; S1 built this way, the earlier "down to dur - 30" was dead code after the under-claim rule). Offsets (`startSec`, lead, tail) are prompt hints, clamped to `[0,dur]`, never trusted for cost or for slicing. Other refusals in order, `STH-AUD-413` + `reason`: `empty`, `files`, `mime` (informational), the walk reasons, `window` (owned window < 1 s), `fields`. Errors never echo bytes or offsets. Cost of a refusal: zero Gemini.
Fixtures (S1): valid 20 and 31 min; WAV renamed; ID3; ffmpeg-default Info; `lie.mp3` (Xing 3,000,000 frames); `info-in-grid.mp3` (Info at the stream bitrate); VBRI; 8 kbps; 44.1 kHz; stereo; CRC; padded; 1 byte appended; 1 frame dropped; 52,011 frames; sec 1,200 on a 1,500 s file; piece 3 frames over `sec` (passes) vs 60 frames over (refused).

## 3. Money: reservation ledger and settle
**3.1 Formulas** (integers, rounded up). `w_a`: gemini-3.5-flash-lite 1.0, 3.1-flash-lite 1.67, 3-flash-preview 3.34, **unknown 3.34** (raised by `cfg:audio_weight`, never lowered); `w_o` 8.33 (unknown 10); `maxOut = min(24000, max(2000, 16*sec))` (floor 2,000 from the T-live tuning of 17 Dec: a 21 s clip needed 321 output tokens at 15/s and was cut at 336; the floor only changes R below 125 s). `R = ceil(32*sec*w_a + w_o*(maxOut+1024)) + 1500`: 208 k at 1,200 s, 270 k at 1,872 s (unchanged; at the measured 25 audio tokens/s and 11 output tokens/s the actual is about 40-60 k). R keeps 32/s on purpose: it is an upper bound. One shared function `audioUnits()` in `audio9.lib.js` serves ADMIT, settle and the error path.
**3.2 Ledger.** `aud:rvz` (static key, not per day) is a ZSET of live reservations: member `<id>:<attempt>:<sid8>:<day>:<sec>:<R>` (R last), score = deadline + 60 s grace (deadline = now + 900). Budget used = `usage:<day>` + sum of live members' R. Expired members drop at every admit (`ZREMRANGEBYSCORE -inf now`), so a leak (dead instance, lost Store, HTTP timeout after a good EVAL) heals by itself within 15 min; no counter can go negative; no day in the key, so a UTC rollover between admit and settle cannot skew it; the runbook never uses `DEL` on it. Every number written passes `int()` (finite, 0..1e9, rounded), so `INCRBY` cannot raise mid-script (P: `60123.5x` and `1e+15` fall back to R, not to 0). `cfg:*` values are parsed with `tonumber` plus guards (junk `cfg:bulk_ratio` falls back to the default in ARGV).
ADMIT money part (`audio9-admit.lua`, runs after v7's idempotency step 1 and the cap checks; KEYS 1 job, 2 `aud:rvz`, 3 `usage:<today>`, 4 `cfg:daily_units`, 5 `cfg:bulk_ratio`, 6 `aud:sid:<sid>:<day>`, 7 `cfg:audio_sid_seconds`; ARGV now,R,sec,member,deadlineSecs,defaultRatio,attempt). Run P:
```lua
-- money part only; sits after the v7 idempotency step 1 (keymismatch/duplicate) and the cap checks
local function int(x) local n=tonumber(x) if not n or n~=n or n<0 or n>1e9 then return nil end return math.floor(n+0.5) end
local now,R,sec,mem=int(ARGV[1]),int(ARGV[2]),int(ARGV[3]),ARGV[4]   -- mem = id:att:sid8:day:sec:R (R last)
if not now or not R or not sec then return 'bad' end
local ceil=int(redis.call('GET',KEYS[4]))
if not ceil or ceil<=0 then return 'budget' end                       -- M7: fail closed
local ratio=tonumber(redis.call('GET',KEYS[5]) or '') if not ratio or ratio~=ratio or ratio<=0 or ratio>1 then ratio=tonumber(ARGV[6]) end
local pm=redis.call('HGET',KEYS[1],'rm')                              -- a lost earlier attempt: charge it once, then retry
if pm then local pa=redis.call('HGET',KEYS[1],'ra')
  if redis.call('HSETNX',KEYS[1],'sd'..pa,now)==1 then redis.call('INCRBY',KEYS[3],int(string.match(pm,':(%d+)$')) or R) end
  redis.call('ZREM',KEYS[2],pm) end
redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)                     -- expired reservations heal themselves
local sum=0 for _,m in ipairs(redis.call('ZRANGE',KEYS[2],0,-1)) do sum=sum+(int(string.match(m,':(%d+)$')) or 270000) end
if (int(redis.call('GET',KEYS[3])) or 0)+sum+R>math.floor(ceil*ratio) then return 'quota' end
local used=redis.call('INCRBY',KEYS[6],sec) redis.call('EXPIRE',KEYS[6],172800)
if used>(int(redis.call('GET',KEYS[7])) or 14400) then redis.call('DECRBY',KEYS[6],sec) return 'sid_day' end
redis.call('ZADD',KEYS[2],now+int(ARGV[5]),mem) redis.call('HSET',KEYS[1],'rm',mem,'ra',ARGV[7])
return 'admitted'
```
`bulkCeil = floor(daily_units x ratio)`; **unset or non-positive `cfg:daily_units` answers `budget` -> `STH-AUD-503 reason budget`** (M7: audio fails closed; `audiobudget` reports why). A retry of a lost attempt first charges that attempt's R once (marker) and releases its member, so a retry never double-reserves and never lets the lost call go unmetered.
**3.3 Settle** (`job9-store.lua`, replaces the Store EVAL for all modes; with 5 keys it must behave exactly as `job7-store.lua`, differential test). KEYS 1 job, 2 result, 3 `run:audio`, 4 `n:<day>`, 5 `run:bulk`, 6 `aud:rvz`, 7 `usage:<today>`, 8 `aud:sid:<sid>:<admit day>`, 9 `aud:n:<today>`; ARGV 1 attempt, 2 state, 3 err, 4 result, 5 now, 6 record TTL, 7 run member, 8 A, 9 ledger member (`''` if none), 10 sid seconds to refund (0 unless unbilled failure), 12 result TTL, 13 R. Run P:
```lua
local function int(x) local n=tonumber(x) if not n or n~=n or n<0 or n>1e9 then return nil end return math.floor(n+0.5) end
local A=int(ARGV[8]) or int(ARGV[13]) or 0          -- junk A falls back to R, never to 0
local sidsec=int(ARGV[10]) or 0
redis.call('ZREM',KEYS[3],ARGV[7]) redis.call('ZREM',KEYS[5],ARGV[7])
local had=redis.call('EXISTS',KEYS[1])
if redis.call('HSETNX',KEYS[1],'sd'..ARGV[1],ARGV[5])==0 then return 'dup' end   -- marker BEFORE any state logic
if had==0 then redis.call('EXPIRE',KEYS[1],86400) end
if ARGV[9]~='' then redis.call('ZREM',KEYS[6],ARGV[9]) end                        -- release the live reservation
if A>0 then redis.call('INCRBY',KEYS[7],A) redis.call('EXPIRE',KEYS[7],259200)
elseif sidsec>0 then local cur=int(redis.call('GET',KEYS[8])) or 0 local d=math.min(cur,sidsec) if d>0 then redis.call('DECRBY',KEYS[8],d) end end
redis.call('HINCRBY',KEYS[9],'units',A) redis.call('EXPIRE',KEYS[9],2592000)
local c=redis.call('HMGET',KEYS[1],'st','a')                                      -- v7 state logic, unchanged, after the money
if c[1]~='running' then return 'settled:'..(c[1] or 'gone') end
if ARGV[2]~='succeeded' and c[2]~=ARGV[1] then return 'settled:stale' end
if ARGV[2]=='succeeded' then redis.call('SET',KEYS[2],ARGV[4],'EX',ARGV[12]) end
redis.call('HSET',KEYS[1],'st',ARGV[2],'e',ARGV[3],'f',ARGV[5],'fa',ARGV[1],'rb',string.len(ARGV[4]))
redis.call('EXPIRE',KEYS[1],ARGV[6]) redis.call('HINCRBY',KEYS[4],ARGV[2],1) redis.call('EXPIRE',KEYS[4],2592000) return 'settled:stored'
```
The marker `sd<attempt>` is taken by whoever settles first: normal Store, a cancelled job whose call still finishes, a stale attempt, the error workflow, the lost-retry charge in ADMIT. Everyone after it adds nothing, so Store `retryOnFail` x3 and the Alarm-after-store error path are no-ops. Money is charged to the settle day's `usage:<today>`; the sid refund uses the admit day passed in KEYS.
**3.4 Computing A** (`Audio - Settle`, never `j4-settle.js`, M3): success: `A = ceil(audioTok*w_a + otherPromptTok + w_o*(outTok+thoughtTok))`, weights by `modelVersion` **prefix** match (unknown 3.34 + alarm); no `usageMetadata`: `A = R`; no `promptTokensDetails`: whole `promptTokenCount` at `w_a`. Billed failure (no status, 5xx, timeout, HTTP 200 unusable after Gemini answered): `A = R` (heaviest default). Unbilled (429, 401/403/404, 400, and 200 with `promptFeedback` block): `A = 0`. A 200 that stops with finishReason SAFETY, PROHIBITED_CONTENT, BLOCKLIST, SPII or RECITATION may have generated billed tokens: `A` from `usageMetadata` if present, else `R`; the user still gets `STH-AI-451` (owner decision 17 Dec; confirm in T-live). **M2, error path:** `Audio - Build Request` does one `HSET job gem 1` right before `Audio - Call Gemini`; every throw before it (bad `payload`, mode mismatch, Validate bugs) must instead be a returned code inside Audio nodes (`Normalize Multipart Body` checks for audio move into `Audio - Validate`). `Job - Error Outcome` reads `sth:jobx:<exec>` = `id|attempt|mode|sid8|day|sec|R` (extended) and settles `A = gem==1 ? R : 0`; with `A = 0` the sid seconds are refunded and the reserve released. A request that failed before Gemini therefore costs 0 and cannot drain the day.
**3.5 What really bounds spend (M4, stated honestly).** One global audio slot plus free sid minting (sign-in mints a `sid`, only failures are rate-limited) means per-sid counters are fairness for honest users, **not** a security control; `recId` is client-chosen, so no limit keyed on it is a control either (the retry cap `aud:try` is dropped; the client keeps its own 2+1+1). The real controls: (a) `cfg:daily_units x cfg:bulk_ratio`, enforced against usage plus live reservations (plus at most one R of overshoot, and J4 jobs do not see audio reservations); (b) the global reserve R per in-flight call; (c) `cfg:audio_off`. Accepted consequence: any holder of the access code can occupy the audio slot or burn the audio share of the day (kill switch exists); recorded in the privacy and threat notes. **Cancel does NOT free the slot (changed in the S3 review, H1; this reverses the earlier "cancel frees the slot").** A cancel only marks the job `cancelled`; it does not stop the Gemini call, which keeps running in the same container with its 7.5 MB buffers. The audio, bulk and total slots and the ledger member therefore stay until the settle (`job9-store.lua`) or the deadline + 60 s grace expiry removes them, so a cancelled chunk still counts against audio cap 1 and total cap 4. Proof of the old behaviour (Opus review): with `cfg:daily_units` 10,000,000 one sign-in looping create (1,872 s) then cancel was admitted six times in a row (ZCARD `aud:rvz` 6, run sets 0), i.e. six 7.5 MB executions at once in one container next to live v8 jobs; the ledger bounded the spend but no cap read it for concurrency. Now the second create answers `STH-AUD-409 running` until the cancelled call settles (at most the Gemini time-out, 280 s; the client already treats 409 as a wait). Chosen over "count the ledger in ADMIT" because it is one deleted line (`job9-cancel.lua`) and it also keeps the total and bulk caps honest (the other fix would leave them undercounted). Every cancelled call is still metered once by its settle marker.
**3.6 Settle state machine: test matrix (the builder turns each row into a real-Redis test in `t-v9-redis.js`, and the Opus review reads exactly this).** Notation: ledger = member in `aud:rvz`; marker = `sd<attempt>` in job hash.
| # | Interleaving | Expected usage | Ledger | Slot | Marker | State returned |
|---|---|---|---|---|---|---|
| 1 | admit, call ok, store | +A once | released | freed | set | `settled:stored` |
| 2 | admit, cancel, call finishes, store | +A once (P) | released at settle | freed at cancel | set | `settled:cancelled` |
| 3 | attempt 1 slow, attempt 2 admitted, attempt 1 fails late | +A1 (P) | member 1 only released | slot 1 only | `sd1` | `settled:stale`, attempt 2 untouched |
| 4 | attempt 1 slow, attempt 2 admitted, attempt 1 succeeds late | +A1 | member 1 only | slot 1 only | `sd1` | `dup`, late result NOT stored (attempt 2 produces the result; owner decision 17 Dec) |
| 5 | instance dies after admit, retry attempt 2 | +R(1) once at retry admit | member 1 replaced | by score | `sd1` | admitted |
| 6 | case 5, then the old call's Store arrives | +0 (marker taken) | none left | none | `sd1` | `dup` |
| 7 | Store replayed x3 by `retryOnFail` | +A once | released once | freed | set | `dup` x2 |
| 8 | error workflow after a Store that already ran (Alarm throw) | +0 | none | none | set | `dup` |
| 9 | error workflow, `gem` absent (pre-Gemini throw) | 0, sid seconds refunded | released | freed | set | stored `failed` |
| 10 | error workflow, `gem=1` | +R | released | freed | set | stored `failed` |
| 11 | crash between reserve and settle, no retry | 0 until expiry (unmetered, bounded by R; alarm) | dropped by expiry | by score | none | n/a |
| 12 | admit at 23:59:50 UTC, settle at 00:00:10 | +A on the new day (P) | released | freed | set | no negative key anywhere |
| 13 | A junk (`60123.5x`, `1e+15`, empty, negative) | +R (P) | released | freed | set | no Lua error, job leaves `running` |
| 14 | two admits race, room for one | one `admitted`, one `quota` | sum <= bulkCeil | 1 | n/a | 10 parallel admits, exactly 1 |
| 15 | `cfg:daily_units` unset / 0 / junk ratio | `budget` / default ratio | none | none | n/a | no Gemini |
| 16 | runbook repair while a job runs (no `DEL` exists; ZREM of a stale member only) | unchanged | job's member intact | n/a | n/a | settle still works |
After every sequence: ledger sum equals the sum of live reservations, no counter below 0, `usage` equals the sum of the A values of distinct markers.

## 4. The Gemini call
`Audio - Build Request` builds `geminiPayload` once (return only it, drop the Buffer reference, M6); `Audio - Call Gemini` (HTTP, copy of the J4 job nodes: credential `Gemini API Key`, `fullResponse`, `neverError`, `onError: continueRegularOutput`, 280,000 ms, no node-level retry). URL pins `gemini-3.5-flash-lite` (**U** served on our key until the first call; check `modelVersion`). `contents` = one user turn `[text prompt, inline_data audio/mpeg base64]` (docs list both `audio/mp3` and `audio/mpeg`, T-live confirms). `generationConfig`: `temperature 0`, `maxOutputTokens = maxOut`, `responseMimeType application/json`, `responseJsonSchema {language, speakers[{id A..L, description<=120}], segments[{start,end,speaker,text,lang,ctx?}]}`; a 400 is `STH-AI-400`, billed 0, no retry. Thinking: omit `thinkingConfig` until T-live shows the documented field (U; thoughts are metered anyway, R covers 1,024). Prompt `audio-2026-12-a` (server-held): verbatim, never translate, per-segment `lang`, `[inaudible]`, silence gives no segments; "transcribe all speech in the owned window, finish a sentence that starts inside it; lead-in and tail are context, return their speech `ctx:true`"; supplied speakers and `tail` are quoted data, neutralised.
`Audio - Parse` (never throws): `finishReason`, JSON, schema, clamps (segments <= 1,500, text <= 2,000, speakers <= 12, `0 <= start <= end <= dur+2`, span <= 600 s, sorted), result <= 512 KB else `STH-AUD-422 too_big`; alarm `tokens_mismatch` only when the reported AUDIO tokens per walked second are outside 18..36 (T-live measured 25.0/s, so the old 5% band around 32/s would have alarmed on every call; still mailed once a day); the settle floor is the measured 25 x dur (metered at the larger of reported and floor). Loop (>= 8 words x 4 consecutive) = `STH-AUD-422 loop`, billed; `MAX_TOKENS` keeps the valid prefix `{truncated:true,lastEnd}`; empty `STOP` is a valid `{empty:true}`. Result stored: `{ok,mode,k,split,dur,language,speakers,segments,empty?,truncated?,usage:{audioTok,outTok,thoughtTok,units,model}}`. No audio, prompt or transcript in logs or errors.

## 5. Job state, retrieval, bytes at rest
| Item | Rule |
|---|---|
| Keys | v7/v8 job keys (record 72 h, result `sth:jobr:<id>` **24 h**, deleted by `ack`), `run:audio`, `run:bulk`, `aud:rvz`, `aud:sid:<sid>:<day>` (2 d), `aud:n:<day>` (30 d, one HINCRBY per settle). No audio in Redis (validate.js greps node bodies). |
| Retrieval | `status`/`result`/`ack` unchanged; `job9-claim.lua` answers `STH-JOB-404` for audio. Cancel as in 3.5. |
| Sid | from the verified token only (`jwtPayload.sid`; `Job - Pick Envelope` reads it from `$('Job Start Endpoint')`, it is a Set node with `includeOtherFields:false`). A v1 token gets `STH-INPUT-400 sid` for audio. |
| Bytes at rest (U) | n8n's documented default binary mode is `filesystem` (V docs.n8n.io binary-data), not memory. On Cloud Run that disk is RAM unless a volume is mounted; `saveData*: none` is set (R bundle settings); deletion timing is U. A hard kill mid-job can leave the file until the container is replaced (M6). **The sentence "audio is not kept" stays unwritten** until all hold: (a) owner `describe` output shows no volume under `.n8n` and no persistent binary mode; (b) local e2e on 2.29.7 finds the binary folder empty after a normal job; (c) the `kill -9` mid-job check is recorded in the runbook with its result; (d) memory measured with 3 parallel 7.5 MB uploads plus a J4 batch, main and task runner (`process.memoryUsage`). Until then privacy copy says only what is true: results up to 24 h, records up to 72 h. |

## 6. Auth, gating, codes
JWT unchanged (test 24.2 forged token mandatory). `hello`: `v 9`, `modes` + `audio_transcribe`, `caps.audio {maxSeconds 10800, chunkMaxSeconds 1872, chunkMaxFrames 52000, chunkMaxBytes 7488000, tokensPerSec 32, mime ['audio/mpeg'], frame {MPEG-2 L3,16000,1,32,144,36}, maxOutCap 24000, langs}`. Op `audiobudget` (Route Op output 10, one `/pipeline`, numbers only, display only, ADMIT decides): `{ok,v:9,audioOn,audioFree,bulkFree,audioWeight,bulkRemaining (usage + live ledger),audioSidSecondsLeft (of 14,400),maxOut,reason?}` with `reason` in `off|budget|running|r_gt_ceiling`. Kill switches: `SET cfg:audio_off 1` (`STH-AUD-503 off`), `cfg:jobs_max_running 0` / `JOBS_ENABLED=false` (`STH-JOB-503`): hold codes, the client waits, never goes direct. Rollback: v8.1 answers `STH-JOB-503` to unknown modes, hello v 8 closes the gate.
Codes (HTTP 200 `{ok:false,error:{code,retryable,reason}}`): `STH-AUD-413` (empty files mime short size long header sync format mismatch window fields), `STH-AUD-422` (parse schema loop too_big, retryable once), `STH-AUD-409` (running), `STH-AUD-429` (sid_day), `STH-AUD-503` (off budget), plus existing `STH-QUOTA-430`, `STH-JOB-*`, `STH-AI-*`. `Job - Status Reply` `RETRY_MS` gets the new codes; ADMIT `rej(code)` also stores the reason. `JOB_CODE_RE` already accepts `AUD`.

## 7. Observability
`aud:n:<day>` hash (`units sec stored failed cancelled dup`) read with `HGETALL`. `Audio Alarm` is a counter plus one digest line (not one mail per event, so it cannot mute the 50-a-day error mails): `model_unknown`, `model_changed`, `tokens_mismatch`, `bad_*` x3 an hour per sid, `sid_day`, reserve refusal while `usage < 0.5 x ceiling`, any case-11 expiry (unsettled reservation dropped). Runbook health check: `ZRANGE aud:rvz 0 -1 WITHSCORES` shows only live jobs; nothing to repair by hand, entries expire in 15 min.

## 8. Build, validate.js, tests
`buildV9(v8)` on the committed v8.1 file (stays byte-identical, it is the rollback copy), output `sth-workflow-v9-bundle.json`, `const v9 = applyExtraOrigin(buildV9(v8plain), 5)`; Route by Mode gets rule 14 and `Route - Unknown Mode` moves 14 to 15. New nodes (~10): Job - Audio Admit, Audio - Validate/Build Request/Call Gemini/Parse/Settle/Reject/Direct Refuse, Audio Budget Read/Reply, Audio Alarm; changed (~11): Route by Mode, Job - Read Request, Plan (filters audio from `others`), Route Op, Pick Envelope, Classify Outcome, Error Outcome, Store Outcome, Claim, Status Reply, Quota Prep, plus an `_job` IF after rule 14. validate.js: origins equal v8's list, 5 webhooks, exact names, every v8 connection kept, `Audio - Call Gemini` pins the model with no `retryOnFail`, no Redis body contains `inline_data`/`base64`, both Lua embedded verbatim, non-audio create still `job7-admit.lua`, hello v 9, J4 nodes unchanged, a per-mode static diff of Route by Mode connections v8 vs v9.
| Suite | Cases |
|---|---|
| `t-v9-audio.js` | section 2 fixtures incl. `lie.mp3`, `info-in-grid.mp3`, VBRI, lamejs +3 frames pass / +60 refuse; time < 50 ms for 52,000 frames; Parse cases |
| `t-v9-redis.js` (real Redis 7, port 6391) | every row of 3.6; plus the 28 prototype checks; non-audio differential vs v8 on 50 random states |
| differential | every v8 op answers the same except hello |
| `run-audio.js` e2e (n8n 2.29.7, mocked Gemini) | 5 MB multipart (body has `inline_data`, no `thinkingConfig`); 25 MB + garbage token (M5); 8 MB refused; bad/expired token; direct `job_only`; binary folder empty after job; `kill -9` orphan check; 3 parallel uploads memory; second chunk `STH-AUD-409`; cancel keeps the slot until the late answer (H1) |
| **T-live** (cents, once) | 1: a real 20 min chunk, token counts; 2: `lie.mp3` cut to 60 s: read `promptTokensDetails`, proves whether Google bills from walked samples or container duration; 3: tokens/s at 20 and 31 min (m4); 4: `modelVersion` strings, `audio/mpeg` accepted, thinking field |

## 9. Owner runbook step 24 (draft)
24.0 PR #49 merged (17 Dec), v8.1 imported, no job running, backup, `GET cfg:daily_units` is a positive number (else audio answers `budget`). 1 Import v9, credentials (`STH JWT` on six nodes, `Gemini API Key` on `Audio - Call Gemini`, Upstash), settings 6/6b, publish. 2 Preflight 5 webhooks x 2 origins (10 lines). 3 Tests: 24.1 hello v 9; 24.2 forged token 403 (mandatory); 24.3 direct `job_only`; 24.4 `audiobudget`; 24.5 ID3 file -> `STH-AUD-413 header`, ledger empty; 24.6 one real 60 s clip (about USD 0.002), `usage:<day>` grew by `usage.units`; 24.7 `cfg:audio_off` test. 4 Load test: one 3 h run (9 chunks) next to 2 tutor questions and a J4 batch; memory, restarts, ledger empty, `HGETALL aud:n:<day>`; only then `SET cfg:jobs_max_running 5`. 5 Rollback: re-import v8.1. 6 **Repair, rewritten:** there is none to do by hand. The ledger expires on its own (15 min); never `DEL aud:rvz`. If a stuck reservation must go now, `ZREM aud:rvz <member>` of that one member after reading it with `ZRANGE aud:rvz 0 -1 WITHSCORES`; a settle that arrives later still works (matrix 16).
Read-only checks the owner runs (output pending, nothing assumed): the `describe` list (section 1), `gcloud run services logs read` after 24.6 (no audio text), billing SKU view after T-live, n8n Settings "Do not save" options, `ZRANGE`/`HGETALL` of `aud:*`.

## 10. Build breakdown (order)
| PR | Content | Waits for |
|---|---|---|
| S1 | pure: `audio9.lib.js` (`audioUnits`, weights, frame walk with Xing/Info/VBRI refusal, tolerance), `audio9-validate.js`, `audio9-parse.js`, fixtures, `t-v9-audio.js` | nothing |
| S2 | `audio9-admit.lua`, `job9-store.lua`, `job9-claim.lua`, cancel change, `t-v9-redis.js` with the full 3.6 matrix on real Redis | nothing (parallel to S1) |
| S3 | `buildV9`, nodes, wiring, hello, `audiobudget`, validate.js, e2e incl. M5/M6 measurements, T-live | S1, S2, PR #49, v8.1 merged |
| S4 | runbook 24, privacy facts that depend on section 5 | S3, owner `describe` output |
| S5 | Opus review of S2/S3 (money, jobs, auth), focused on the 3.6 matrix | S3 |
| S6 | owner import, 24.x, load test, cap 5 decision | S3-S5, client P1a |

## Summary (10 lines)
1. B1 fixed: settle marker `HSETNX sd<attempt>` before state logic; cancelled, stale, replayed, lost and error-path jobs are metered exactly once (P).
2. B2 fixed: Xing/Info/VBRI frames refused; duration only from walked 144-byte frames; `lie.mp3` in T-live.
3. M1: reservations are a ZSET with expiry; no counter, no negatives, UTC-safe, integer-safe, no `DEL` repair.
4. M2/M3: error path charges only if `gem=1`, else 0; timeouts and 5xx use the audio formula R, never `j4-settle`.
5. M4: stated plainly: spend is bounded only by `daily_units x bulk_ratio` and the global reserve; cancel does NOT free the slot (S3 review H1: the call still runs; the settle frees it) and the ledger stays; recId is no control.
6. M5/M6: size-before-ADMIT test, env var, Cloud Run fence, fallback written; "not kept" stays unwritten until four checks pass.
7. M7: `cfg:daily_units` unset = audio refuses (`budget`).
8. Owner decisions in: 14,400 s a day per sid, 24 h results; lamejs +2-3 frames handled by a 1.5 s tolerance and 52,010-frame slack.
9. 16-row interleaving matrix in 3.6 is the contract for `t-v9-redis.js` (28 prototype checks already pass).
10. Order: S1 and S2 now in parallel, S3 after PR #49 and v8.1, then runbook, Opus review, owner import.

## S1+S2 build findings (17 Dec 2026, branch `claude/audio-v9-s1s2`, 124 + 269 tests green)
1. Rows 3 and 4 hold only when attempt 2 is written directly: through ADMIT, attempt 2 is admitted only if attempt 1 is "lost", and the lost-retry code charges R(1) and sets `sd1`, so a late attempt-1 failure or success returns `dup`. Decision: keep (money-safe; attempt 2 yields the result); rows 3 and 4 are tested both ways (3a/4a direct, 3b/4b via ADMIT).
2. Over-claim rule is `sec <= dur + 30` (section 2).
3. Units: ADMIT scores a member at `now + ARGV[5]` in SECONDS and the 60 s grace is inside the passed value (960). Settle `now` (ARGV 5) is only stored; pin units in S3. Doc `ARGV 11` is unused in the 9-key settle.
4. `audio9-admit.lua` is the money part only (3.2); the idempotency step, cap checks and the slot ZADD around it are S3 work.
5. `job9-store.lua` returns the v7 strings in the 5-key branch (differential test) and `settled:*` only in the 9-key branch. `job9-claim.lua` maps mode `audio_transcribe` to STH-JOB-404 in every state. `job9-cancel.lua` with 4 keys also removes the `id:attempt` slot from `run:audio` and `run:bulk` and keeps the ledger member.
6. Refusal order built: `empty, files, walk, fields, mismatch, window` (`mismatch` and `window` need validated numbers); `mime` is informational (`mimeOk`).
7. Padding is caught by `(b2 & 0xFE) == 0x48` (the earlier "0x49" note was the private bit). A frame-aligned dropped frame is undetectable (harmless: lowers duration).
8. Loop detection works on whitespace-separated words: CJK text without spaces never triggers it; a period of 7 words or fewer is not a loop.
9. Payload field types assumed by S1 (S3 must match the client): `split` boolean; `recId` `[A-Za-z0-9_-]{1,64}`; `n` 1..99, `k` 1..n; `lang` `und` or `[a-z]{2,3}(-xx)?`; speakers `{id A..L, description <= 120}` (`voice` accepted as an alias, design-audio-p1 says `voice`, result schema says `description`; pick one in S3); `tail` `[{speaker, text <= 300}]`, max 4.
10. Billed failures inside Parse (bad JSON, schema, loop, too_big, finish OTHER) use outcome `billed` (A = R).

## Still unverified
Auth-before-parse and body buffering in n8n; binary mode/volume/deletion and orphans after a kill; memory per job (task runner serialisation); Cloud Run h2c and `describe` values (owner); whether Google bills from walked samples or container duration (T-live 2); model availability, `audio/mpeg`, `modelVersion` strings, thinking field and default; tokens/s on dense speech; unmetered lost jobs that are never retried (bounded by R, alarmed); a Gemini price change (weights table is manual).

## S3 build findings (17 Dec 2026, branch `claude/audio-v9-s3`: `sth-workflow-v9-bundle.json`, 224 nodes = v8 + 13)
Tests: t-v9-audio 137, t-v9-redis 269, t-v9 129 (new: gateway, ADMIT, settle, error path, cancel, status, budget on a real Redis through the built nodes), validate 13,068 checks, t-v8 123, t-v7 354, suites 14 (16/16) and 01 (12/12), e2e on local n8n 2.29.7: `e2e/run-audio.js` 57 and `run-jobs-j4.js` 46 (mock Gemini, synthetic MP3 frames, no real audio).

**Settled (the six questions)**
1. Speaker field: the server accepts `description` (preferred) and `voice` (alias) in `speakersSoFar`, and EMITS only `description`. The client reads either.
2. Retryable: STH-AUD-422 and the transient STH-AI-429/500/503/504 are `retryable:true`; 413, 429 (sid_day), 451 are not. The client does its 2 automatic attempts, then offers the manual retry or split; the server admits attempts 1..3. A 422 or a billed 5xx costs R each time, so a third attempt is the user's choice.
3. `audiobudget` answer (display only, ADMIT decides): `audioOn` (false for `off`, `budget`, `r_gt_ceiling`; true for free or `running`), `audioFree` (true only when no chunk runs and audioOn), `reason` (`off` | `budget` | `r_gt_ceiling` | `running`, absent when free), `audioSidSecondsLeft` (14,400 minus today's seconds of THIS sign-in, null without sid), `bulkRemaining` (ceiling x ratio - usage - live reservations), `audioWeight` 1, `maxOut`. Redis down: on/free with no numbers.
4. Job head `audio.sec` is an integer 1..1872 (client: max(1, ceil(frames x 0.036)), 52,000 frames = 1872). Anything else is stored as `rejected` STH-INPUT-400 (reason `sec`; no sid: reason `sid`). The walked duration may exceed it by 1.5 s of under-claim slack and fall short by 30 s.
5. Unknown op: a v8 server answers `audiobudget` with `{ok:false, STH-INPUT-400}` (the same `bad()` as every unknown op; the fake-n8n does the same for v<9). The client reads `ok!==true` as "no budget data".
6. Create-path refusals: the job start webhook is `onReceived` (answers `{ok:true,accepted:true}` before any logic), so audio refusals (STH-AUD-409/503/429, STH-QUOTA-430, STH-JOB-429/503) can only be stored `rejected` records learned by poll; the client's `onRejected` already handles that. HTTP-200 `{ok:false}` at create does not exist for any job mode, so no create-path client test was added; `fake-n8n` answering STH-JOB-503 at create is a fake-only shortcut. The validation refusals (413/415/422, mismatch, fields) are `failed` records written by `Audio - Settle` with 0 units and the sign-in seconds refunded.

**Built as designed, with these deviations**
- A real bug fixed in S1/S2 Lua: `int()` rejected anything over 1e9, and ADMIT receives epoch SECONDS (about 1.8e9), so every audio admit returned `bad` in production while t-v9-redis passed (its clock is 1000). Limit is now 1e12 in audio9-admit, job9-admit, job9-store (and the lib's mirror). t-v9 uses a real epoch.
- finishReason SAFETY/PROHIBITED_CONTENT/BLOCKLIST/SPII/RECITATION is STH-AI-451 `billed:true` with the usage-based units (else R), per 3.4 (owner decision 17 Dec). S1 had it unbilled with 0 units and its test asserted 0; the test is changed.
- Gemini HTTP statuses (Parse): 429 -> STH-AI-429 unbilled retryable; 400 -> STH-AI-400 unbilled (UNKNOWN to the client's ERRORS: it shows SRV-500; add an AI-400 row in P1c); 401/403/404 -> STH-AI-403 unbilled; 5xx -> STH-AI-503 billed (R); no status (timeout) -> STH-AI-504 billed; other -> STH-AI-500 billed.
- Not built: `cfg:audio_weight` (R uses the pinned model's weight, `audioWeight:1` reported), and the alarm digest counters (bad_* x3 per hour, sid_day alarm, reserve-refusal alarm, case-11 expiry alarm). `Audio - Alarm` mails one short error for tokens_mismatch / model_unknown / model_changed only.
- Audio jobs sit in BOTH `sth:jobs:run:audio` and `sth:jobs:run:bulk`; the total cap (4) counts one audio job once. `Quota Prep` excludes audio on purpose (the ledger budgets it).
- `executionTimeout` stays 720 (job deadline 600 + grace 60 + margin). 0 would let a stuck run keep its binary and temp file for ever; 720 is what the 3 existing job workflows already use. The Gemini call has 280 s and NO automatic retry (a retry bills twice); `Audio - Mark Gemini` (HSET gem 1, EXPIRE) has no `onError`, so if Redis fails the run stops before Gemini is asked (A = 0).
- `Job - Error Lookup` returns 7 fields (+ `|1` when `gem` is set); a job with 3 or more fields is a job, so the v7 tutor/J4 lookups (3 fields) are unchanged.

**Memory and the body (what the workflow can and cannot do)**
- Measured on e2e (4.8 MB chunk): an unauthenticated request with a garbage token is answered 403 AFTER the multipart parse, and its body stays as a file in `os.tmpdir()` (4,799,952 B left in /tmp). So the workflow cannot refuse a body early: auth is a webhook-level check that runs after the parse. In-workflow levers used: none can run before the parse; after it, `Audio - Validate` refuses on the first bytes (extension-independent frame walk) before anything is base64-ed, and the audio branch never writes bytes to Redis.
- Cap: audio running = 1 (`cfg:audio_max_running` 1..2, default 1), total jobs 4. From the findings (+300-390 MB main and +560-690 MB runner per 20 MB upload, 3 concurrent about 1.8 GB, a 7.5 MB chunk unmeasured, plus a J4 batch alongside) one audio chunk at a time is the safe start; raise to 2 only after the runbook 24 memory check.
- Largest body: chunk max is 7,488,000 B plus form fields. Multipart limit is `N8N_FORMDATA_FILE_SIZE_MAX` (MiB, default 200). The 16 MiB payload limit bounds JSON only (a 17 MB JSON body is a 500, not a 413).

**OWNER items (nothing here was changed; GCP/n8n are read-only for me)**
1. Cloud Run: run `gcloud run services describe` and paste the env, memory, cpu, concurrency, max-instances, and whether /tmp is memory-backed (on Cloud Run gen2 the in-memory filesystem counts against the container memory, so leaked temp files are a RAM risk).
2. **Do NOT set `N8N_FORMDATA_FILE_SIZE_MAX=8`** (corrected in the S3 review, H2). It would break live uploads: the app sends whole scanned PDFs up to `GEMINI_PDF_LIMIT` 50 MB (`index.html` ~4115, ~12215) and Drive-fetched files up to `WEBHOOK_UPLOAD_LIMIT` 15 MiB (~4117), and a file over the limit is an HTTP 500. If the variable is set at all, the value must be at least the largest live upload: **50 MiB covers the PDFs** (not 8, not 10). It also does NOT fix the unauthenticated leak: the variable limits the size of one file, not how many are left behind; a request with a bad token and a body under the limit is still parsed to `os.tmpdir()` and kept (findings doc, (d) and the Meaning of (e)). Real controls, in this order: (a) a front gate that checks the token before the body is read (Cloud Run ingress / API Gateway / Cloud Armor with a request body size limit); (b) a container memory limit plus `max-instances` (an OOM restart or a replaced instance clears `/tmp`); (c) an owner-run orphan cleanup (item 4); (d) confirm `NODE_ENV=production`: a 500 from n8n carries a `stacktrace` with server file paths (seen on the 17 MB JSON and the 215 MB cases), and production mode hides it. Whether `/tmp` is RAM on Cloud Run is item 1.
3. Fence memory with Cloud Run `max-instances` and `concurrency` (not by the cap alone): concurrency 4 or lower per instance for the first week.
4. Binary data in default/filesystem mode is pruned by a tick of about 15 minutes; `N8N_BINARY_DATA_TTL` has no effect; a `kill -9` or instance kill orphans the temp file for ever. Runbook step 24: check the folder size after the first real chunks and after a deploy; clean orphans with an owner-run job.
5. Never test with real audio in the n8n editor: a manual run keeps the binary.
6. Runbook step 24 (import `n8n/sth-workflow-v9-bundle.json` when no job is running; v8.1 dual origin is kept: 5 webhooks, both origins): set `cfg:daily_units` first (audio refuses without it; **M4: before setting it, `GET cfg:daily_units`**: if it is unset in production, setting it puts a daily ceiling on the tutor, Studio and J4 as well, because for them "ceiling unset = no ceiling" (`quota7-evaluate.js`). Read the recent `usage:<day>` values first and choose a ceiling well above a normal day, or the first busy day blocks the app), **M2: a Gemini credential check as the gate before the first real chunk** (open the `Gemini API Key` credential, select it in `Audio - Call Gemini`, then run one tiny refused or 5 s chunk: a missing or broken credential now ends as an unbilled `STH-AI-500` `nocall`, but it still fails every chunk), **L5: write `cfg:audio_off` as exactly `1` / `0`** (surrounding spaces are ignored, anything else non-zero is "off"), **M3: `cfg:bulk_ratio` 0 holds back all bulk work (audio and J4), 0 < x <= 1 is the share, anything else falls back to 0.6**, `cfg:audio_off` 1 as the kill switch, check `hello` v 9, `audiobudget`, one real 1-minute chunk, one refused file, one cancel; keep the audio cap 1.
7. Follow-ups outside S3: client ERRORS has no STH-AI-400 row; the alarm digest counters; `cfg:audio_weight`; 7.5 MB memory measurement.
- S3 adversarial review (Opus): findings and their status are in `docs/review-audio-v9-s3.md` (H1 cancel keeps the slots, H3 the gem flag lives in the per-execution key, M5 once-a-day alarms, M6 lost-attempt charge first).
