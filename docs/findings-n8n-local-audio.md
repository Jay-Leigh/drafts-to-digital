# Findings: local n8n 2.29.7 experiment for audio (plan step A4)

Date of run: 17 Dec 2026. Local only (npm registry was the only network use). Synthetic bytes only (ffmpeg silent MP3, `/dev/urandom` filler). No secrets: the JWT secret in the test credential is a made-up string. Scratch files are outside the repo, in the session scratchpad `n8n-local/`.

## 1. Environment

| Item | Value |
|---|---|
| Host | Linux 6.18, 4 cores, 16 GB RAM, ext4-like root disk (no tmpfs `/tmp`) |
| Node / npm | v22.23.5 / 10.9.9 |
| n8n | `npm install n8n@2.29.7` (same as `n8n/tools/tests/harness.js`); started with `n8n start`; SQLite DB; JS task runner in **internal mode** (child process of the main; one per instance). The Python runner failed to start (no venv), irrelevant. |
| Fixed env | `N8N_DIAGNOSTICS_ENABLED=false`, `N8N_VERSION_NOTIFICATIONS_ENABLED=false`, `N8N_TEMPLATES_ENABLED=false`, `N8N_LISTEN_ADDRESS=127.0.0.1`, own `N8N_USER_FOLDER`, `N8N_PORT`, `N8N_RUNNERS_BROKER_PORT` per instance. Everything else default. |
| Binary mode | `N8N_DEFAULT_BINARY_DATA_MODE` **unset**, `=filesystem`, `=default`, and `=memory` (see 2) |
| Workflows | Imported with `n8n import:workflow`, published with `n8n publish:workflow`. Webhook v2 `POST`, `authentication: jwtAuth` (credential type `jwtAuth`, HS256 passphrase), `allowedOrigins` and `rawBody:false` as in the repo bundle, then a Code node (v2) that does `await this.helpers.getBinaryDataBuffer(0,'audio')` and returns `{length, fnv-hash, sleptMs}`. Two response modes: `lastNode` (as `Student Hub Endpoint (JWT)`) and `onReceived` with `responseData` (as `Job Start Endpoint`). Settings: `saveDataSuccessExecution:none`, `saveDataErrorExecution:none`, `saveManualExecutions:true`, `executionTimeout:720` (the repo value), except test (e). |
| Hash | The task-runner sandbox has no `crypto`/`process`, so the Code node uses a strided FNV over the buffer. `process.memoryUsage` is not available either (returned `null`), so RSS was taken with `ps` from outside. |

**Differences between the owner's description and what the repo bundle says:** the v8 bundle settings are `executionTimeout: 720` (not 0:0:0) and no `errorWorkflow`. I tested the owner's description (timeout 0, error workflow = itself) in (e).

**Version facts read from the installed 2.29.7 code (not just measured):**
- `N8N_DEFAULT_BINARY_DATA_MODE` accepts `default | filesystem | s3 | azure | database`. **`memory` is not a valid value.** n8n logs `Invalid value for N8N_DEFAULT_BINARY_DATA_MODE ... received 'memory'. Falling back to default value.` and then behaves as unset.
- **Unset = filesystem** (the config sets `filesystem` unless queue mode). Files go to `<user folder>/.n8n/storage/workflows/<workflowId>/executions/<executionId>/binary_data/<uuid>` (+`.metadata`).
- **`default` = in memory**: the bytes are stored as base64 inside the execution data row of the SQLite DB.
- `N8N_BINARY_DATA_TTL` and `N8N_PERSISTED_BINARY_DATA_TTL` are only in the deprecation list ("safe to remove"): **no effect in 2.29.7**.
- Pruning defaults: `EXECUTIONS_DATA_PRUNE=true`, max age 336 h, max count 10,000, hard-delete buffer 1 h, soft-delete interval 60 min, hard-delete interval 15 min.
- An execution that is not saved (settings `none`) is not removed at once: it is given `deletedAt = now - 1 h` and the row stays (status `running`) until the next **hard-delete tick**, which removes the row, its binary dir and its data. The first tick is 15 min after n8n starts, then 15 min after the previous one finished.

## 2. Results

### (a) Files and DB rows after a normal upload (5 MB + 20 MB, `lastNode`, valid token)

| Binary mode | During the first 2 min (polled every 5 s) | When removed (round 1, uploaded 08:01:51 to 08:02:00) | Round 2 (uploaded 08:17:56 to 08:18:01, plus one error run without an `audio` field) |
|---|---|---|---|
| unset | 2 files (5.28 MB + 20.80 MB = 26.08 MB) in `executions/<id>/binary_data/`; 2 execution rows (status `running`, soft-deleted), 4.1 KB of data total. Constant, nothing deleted in 130 s. | Present at 08:16:01, gone at 08:16:31 (about 14.5 min; n8n start was 08:01:10) | 3 files, 31.4 MB; gone between 08:31:01 and 08:31:31 (about 13 to 13.5 min). The error run was removed the same way. |
| `filesystem` | identical to unset | identical | identical |
| `memory` (invalid, falls back) | identical to unset | identical | identical |
| `default` (in memory) | **0 files**; 2 rows with **34.78 MB** of data in `execution_data` (base64 of the 5 + 20 MB) | row and data removed at the same tick (08:16:31) | removed at the same tick. **Afterwards the SQLite file stays large: 36.5 MB plus 28 MB WAL, 8,501 free pages (about 34.8 MB) not returned to the OS.** Whether the free pages still contain the audio bytes: not inspected. |

So after a normal job the audio is **not gone when the request returns**. It is on disk (or in the DB) until the next 15-minute tick: 13 to 14.5 min measured, in theory up to 15 min plus the time the tick takes. Nothing sooner.

### (b) `kill -9` in the middle of a job, then restart

Run: 20 MB to `onReceived` webhook, Code node waiting 120 s, `kill -9` of the n8n main pid 13 s into the run, restart with the same folder 9 s later. The task-runner child exited too (checked, gone within 5 s). Polled every 5 s then every 30 s for 28 min after the restart.

| Mode | Before kill | After restart | After the first hard-delete tick (first seen 08:19:48, 15 min after restart) | 28 min after restart |
|---|---|---|---|---|
| unset | 1 file 20.8 MB in `executions/temp/binary_data/`; 1 row `running` | row `crashed` (log: `[Recovery] Logs available, amended execution`), file still there | **row removed, file NOT removed** | file still there |
| `filesystem` | same | same | same | same |
| `default` (in memory) | 0 files; 1 row with 27.7 MB | row `crashed`, 27.7 MB still in the DB | row and data removed | none (but the SQLite file keeps the freed pages: 57 MB DB + 28.6 MB WAL, not shrunk) |

Why the file stays (read in `file-system.manager.js`): while a run is in flight its binary lives in `executions/temp/binary_data/`. When the run finishes it is moved to `executions/<id>/`. Pruning deletes only `executions/<id>/`. There is **no startup sweep** and no TTL in 2.29.7. So a file in `temp/` after a hard kill is never removed by n8n. Not measured: for how long (we stopped at 28 min); n8n code shows no cleanup path at all.

Second kill case, a **slow body** (valid token, 20 MB at 2 MB/s, killed at 8.5 MB received): the partial upload exists as a random-named file in the **OS temp dir** (`TMPDIR`; `/tmp` by default), 8.45 MB, not in the n8n user folder, and no DB row. It was still there after restart and 19 min later. A complete normal upload leaves nothing in the temp dir (checked).

### (c) Memory (RSS in MB, main / task runner), `lastNode`, ~20.8 MB uploads, sampled every 0.1 s

Idle after start (and a warm runner): main 399 / runner 106 in every mode. "After" is 2 s after the last response.

| Mode | 1x 20 MB: peak main / runner (after) | 3x concurrent: peak (after) | 3x concurrent, second round: peak (after) |
|---|---|---|---|
| unset | 699 / 769 (644 / 493) | 1182 / 950 (1010 / 694) | 1846 / 895 (1708 / 489) |
| `filesystem` | 656 / 668 (497 / 492) | 1043 / 949 (984 / 694) | 1537 / 854 (786 / 695) |
| `default` | 789 / 794 (519 / 516) | 1543 / 975 (651 / 742) | 1689 / 953 (645 / 735) |

One 20 MB upload costs about +300 to +390 MB in the main process and +560 to +690 MB in the runner at the peak (peak minus idle). Main RSS is slow to come back down (1.7 GB after the second 3x round in unset mode). A single **100 MB** valid upload (unset): main peak 2,696 MB and runner peak 3,427 MB, and the runner stayed at 3,086 MB afterwards. The 3x runs took 1.5 to 5.3 s per request. Not measured: 7.5 MB bodies (the real chunk size), so the numbers cannot be scaled down linearly with confidence; and not measured with a real Gemini call, base64 conversion or a J4 batch in the same process.

### (d) Is the JWT checked before the multipart body is buffered? **No (corrected during the run).**

My first check looked only at the n8n user folder and at RSS and wrongly said "yes". Looking at the OS temp dir shows the truth. Tests: `lastNode` webhook, unset mode, 100 MB and 30 MB bodies.

| Case | Status | Time | Main RSS peak | n8n user folder | OS temp dir |
|---|---|---|---|---|---|
| No token, 100 MB, full speed | 401 `No token provided` | 0.42 s | 515 MB (idle 500 to 514) | no change | **100 MB file left behind** |
| Bad signature, 100 MB | 403 `invalid signature` | 0.47 s | 502 MB | no change | **100 MB file left behind** |
| No token, 30 MB, 3 MB/s | 401 | **9.5 s (the whole upload time)** | 419 to 422 MB (flat) | no change | file grows 6.3 MB at 2 s, 15.8 MB at 5 s, 25.2 MB at 8 s, **30 MB left behind** |
| Bad signature, 30 MB, 3 MB/s | 403 | 9.5 s | 425 to 428 MB | no change | same, **30 MB left behind** |
| Valid token, 100 MB | 200 | 12.6 s | main 2,696 MB, runner 3,427 MB | file created (cleaned at the tick) | nothing left |

Meaning: n8n **receives the whole body and streams it to a temp file in `os.tmpdir()` before it answers 401/403**; memory stays flat (the body is not buffered in RAM) but disk is written, and **the temp file of a rejected request is never deleted**: it stayed after the request, and after a restart of n8n (checked after 60 s). With `N8N_FORMDATA_FILE_SIZE_MAX=10` a 20 MB body without any token gets `500` (size error) in 0.02 s, not 401, which also shows that the parser runs before the auth check; size-error requests left nothing behind. Not tested: expired token, `alg:none`, wrong claims (only missing and wrong-signature tokens). Not tested: whether a bad-token request with the `onReceived` webhook behaves the same (same code path expected).

### (e) Timeout Workflow ON with 0:0:0

`executionTimeout: 0` in the workflow settings JSON, Code node waiting 20 s, 5 MB upload: `200` after 20.3 s with the result. Same with `errorWorkflow` = the workflow itself and timeout 0: `200` after 20.5 s. **0 means no timeout, not an immediate one.** Not measured: how the editor UI serialises "ON with 0h 0m 0s" (I set the JSON field directly), behaviour beyond 20 s, the global `EXECUTIONS_TIMEOUT` (default -1) and `EXECUTIONS_TIMEOUT_MAX` (3,600 s in the code) interaction, and the task-runner's own task timeout. The runner log showed `Task ... rejected by Runner with reason "Offer expired - not accepted within validity window"` six times on the instance that ran the 100 MB and 20 s jobs; requests still completed.

### (f) Largest body accepted (default `N8N_PAYLOAD_SIZE_MAX`, default `N8N_FORMDATA_FILE_SIZE_MAX`), valid token, multipart field `audio`

| Body | `lastNode` | `onReceived` |
|---|---|---|
| 15 MB (15,000,000 B) | 200 | 200 |
| 17 MB | 200 | 200 |
| 40 MB | 200 (5.3 s) | 200 |
| 100 MB | 200 (12.6 s) | not tested |
| 215 MB (above 200 MiB) | 500 `The submitted form data exceeds the allowed size` | not tested |
| JSON body 15 MB | accepted (my Code node then failed on missing `audio`, 500) | not tested |
| JSON body 17 MB | **500** (`PayloadTooLargeError: request entity too large` in the log, not a 413) | not tested |

So the 16 MiB `N8N_PAYLOAD_SIZE_MAX` bounds JSON/raw bodies only. **Multipart is bounded by `N8N_FORMDATA_FILE_SIZE_MAX` (default 200 MiB), not by the 16 MiB.** With `N8N_FORMDATA_FILE_SIZE_MAX=10` (the value is in MiB): 9.9 MB gives 200, 11 MB gives 500. Error bodies on 500 include a `stacktrace` with the server file paths (seen on the 17 MB JSON and the 215 MB cases).

### Manual execution (editor "Execute workflow" equivalent)

Done through the REST API on a local instance (owner account set up with a made-up address; `POST /rest/workflows/<id>/run` with `triggerToStartFrom: Endpoint`, then a 5 MB POST to `/webhook-test/aud-last` with a valid token). Result: `200`, the execution row has `mode=manual`, `status=success`, `deletedAt=NULL`, 2.2 KB of data in `execution_data`, and the **5.28 MB file stayed in `executions/temp/binary_data/`** and was still there 26 min later while all production executions of that instance had been removed at their tick. The row is not due for pruning until 336 h or 10,000 executions. Confirms: never test with real audio in the editor. Not measured: whether `saveManualExecutions:false` prevents it, whether pruning of that row would ever remove the file in `temp/`, and what the editor UI itself shows.

## 3. What a local run does NOT prove (Cloud Run)

- HTTP/2 or h2c behaviour, the 32 MiB HTTP/1 request cap, Google front-end timeouts and body handling (no Google front end was in the path).
- What `/tmp` and `/home/node/.n8n` are on Cloud Run: if they are in-memory filesystems, every leaked temp file and every undeleted binary counts against the container memory limit. The memory limit, `containerConcurrency`, `max-instances` and `min-instances` values were not read (owner `gcloud describe` still needed).
- Instance lifecycle: when Cloud Run replaces or scales down an instance, and whether CPU is throttled between requests (the 15-minute prune timer needs CPU; with request-based billing and no traffic it may not run).
- Whether the production instance runs in `regular` mode with SQLite or uses an external DB (queue mode would use the `database` binary mode, which I did not test), and the actual `N8N_*` environment on the owner's service.
- Real MP3 (the Code node only reads bytes), a Gemini call, base64 of the buffer, 7.5 MB chunks, and 3 parallel jobs plus a J4 batch in one container.
- Behaviour of the owner's other workflows sharing the same n8n process (memory, runner queue).
- Expired/forged-claim tokens against the webhook, and the `onReceived` mode with a rejected token.
- How long a hard-kill orphan lasts on a real instance (here: until the folder is deleted; it never expired in 28 min).

## 4. Wording consequence

- **"Audio is not kept after processing" cannot be written.** In the default mode (also when `filesystem` is set) the upload is on the server's disk until the next prune tick: 13 to 14.5 min measured, a theoretical 15 min or a bit more. A hard kill during a job leaves the file in `executions/temp/` with no automatic removal, so the true bound is "until the instance's filesystem is replaced", which is not a number we measured.
- A truthful sentence today: *"Your audio is sent to our server only to be transcribed. Our server keeps a temporary copy while the job runs and deletes it automatically, normally within about 15 minutes after the job ends. If the server crashes during a job, a temporary copy can stay in the server's temporary storage until that storage is cleared when the server instance is replaced. The transcript, not the audio, is what we keep (up to 24 h in the result, per the design)."* The "15 minutes" is the measured 13 to 14.5 min plus the unmeasured Cloud Run timer risk, so say "about 15 minutes" only if the owner accepts that the Cloud Run timer was not measured; otherwise say "temporarily".
- Do **not** claim the rejected or unauthenticated uploads are discarded: n8n writes them to `/tmp` and keeps them. That is a security and capacity finding (design M5): an unauthenticated sender can leave up to `N8N_FORMDATA_FILE_SIZE_MAX` (200 MiB default) per request in the temp dir, with no cleanup until the container is replaced. If `/tmp` is RAM on Cloud Run this is a memory-exhaustion path. Setting `N8N_FORMDATA_FILE_SIZE_MAX` to about 10 MiB limits each file but does not remove the leak; it needs a front gate (Cloud Run ingress/IAM, a proxy that checks the token before the body, or a low `max-instances`) and a decision by the owner.
- The in-memory mode (`default`) avoids files and orphan files after a kill, but moves the bytes into the SQLite DB (34.8 MB for 26 MB of audio, and the DB file does not shrink), so it is not a "not kept" mode either.
- The editor must never be used with real audio: a manual run keeps the file (`saveManualExecutions` default).
- The design doc's "Still unverified" list can change as follows: auth-before-parse is **disproved** (parse and temp file first, then 401/403); binary mode is **filesystem when unset**; the `memory` value does not exist; `N8N_BINARY_DATA_TTL` does nothing; multipart is bounded by the 200 MiB form-data limit, not the 16 MiB; timeout 0 means no timeout; deletion timing and the orphan-after-kill result are measured locally only.

**Correction (S3 review, H2).** Two statements above are superseded: (1) `N8N_FORMDATA_FILE_SIZE_MAX=8` or `=10` must NOT be set: the app uploads whole scanned PDFs up to 50 MB (and Drive files up to 15 MiB), so a value below 50 MiB turns live uploads into HTTP 500, and the variable limits one file, not the number of leaked files (an unauthenticated body under the limit is still parsed to `os.tmpdir()` and kept). (2) The real controls are a front gate that checks the token before the body (Cloud Run ingress / API Gateway / Cloud Armor body limit), a memory limit plus `max-instances`, and an owner-run orphan cleanup; also confirm `NODE_ENV=production` (500s carry a stacktrace with server paths). See `design-audio-v9-server.md`, owner item 2.
