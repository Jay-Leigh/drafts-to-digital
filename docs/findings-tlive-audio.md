# T-live findings (audio v9), 17 Dec 2026

Run by a Sonnet session. Synthetic audio only (espeak-ng TTS, sentences "Marker N. ..."), model `gemini-3.5-flash-lite`, request shape of `n8n/tools/src/audio9-build-request.js` (inline `audio/mpeg`, response schema, temperature 0, no thinkingConfig, maxOut = min(24000, 16 x ceil(walked sec))). 16 kHz mono 32 kbps CBR MP3 (libmp3lame). Key from env `GEMINI_API_KEY` (53 characters; `GEMINI_API_KEY_FC` is not set in this session). Not printed or stored. Only generativelanguage.googleapis.com was called. 8 calls (7 generateContent + 1 free `models` list). No isiXhosa/isiZulu: espeak-ng has no such voice (not faked). Afrikaans TTS is very robotic, so its accuracy says nothing about real speakers.

## Facts

### Per-call numbers
| call | file (s) | HTTP | finish | prompt tok | audio tok | text tok | out tok | thoughts | wall s | segs |
|---|---|---|---|---|---|---|---|---|---|---|
| en60 | 60.08 | 200 | STOP | 1816 | 1503 | 313 | 762 | absent | 2.9 | 10 |
| en60lead (own 6..54) | 60.08 | 200 | STOP | 1816 | 1503 | 313 | 791 | absent | 2.5 | 10 |
| lie (Xing claims 1200 s, 60 s real) | 60.0 walked (ffprobe reads 1200) | 200 | STOP | 1813 | 1500 | 313 | 721 | absent | 2.3 | 9 |
| silence | 30.1 | 200 | STOP | 1066 | 753 | 313 | 23 | absent | 1.3 | 0 |
| af (Afrikaans TTS) | 20.88 | 200 | MAX_TOKENS (cap 336) | 836 | 522 | 314 | 321 | absent | 2.9 | cut off |
| en20 | 1200.1 | 200 | STOP | 30318 | 30003 | 315 | 13075 | absent | 26.1 | 165 |
| en31 | 1872.07 | 200 | STOP | 47117 | 46802 | 315 | 20976 | absent | 37.9 | 262 |

Every `modelVersion` = `gemini-3.5-flash-lite`. Every `usageMetadata` carries `serviceTier: "standard"` and the response header `X-Gemini-Service-Tier` is present.

### Answers (a)-(g)
| | question | answer |
|---|---|---|
| a | `audio/mpeg` accepted | YES, 200 on all 7 calls; model listed in `GET /v1beta/models` and served on this key. |
| b | audio tokens per second | **25.0/s** (1503/60.08, 30003/1200.1, 46802/1872.07, 753/30.1, 522/20.88), NOT 32. `lie.mp3` (container claims 1200 s, 60 s of frames) billed **1500 audio tokens = 60 s**: Google bills from the decoded samples, not the Xing header. |
| c | output tokens per second of audio | 20 min: 10.9/s (13,075 of maxOut 19,216 = 68%). 31 min: 11.2/s (20,976 of 24,000 = 87%, no MAX_TOKENS). 60 s: 12.7/s (762 of 976 = 78%). 21 s Afrikaans: 15.3/s, hit the cap (MAX_TOKENS, JSON cut mid-segment). Output is pretty-printed JSON, so tokens are mostly whitespace and keys. |
| d | modelVersion | `gemini-3.5-flash-lite` (bare, no `models/` prefix, no date suffix) in all calls. |
| e | thinking | No `thoughtsTokenCount` in any answer without `thinkingConfig`: no thoughts billed on this model with this request. No field needed for cost. |
| f | tier | Unknown. Only `serviceTier: "standard"` (that is the latency/priority tier, not paid vs free). No error or header shows paid vs free. Owner: Cloud Billing, Reports, Generative Language API, group by SKU, today. Also confirm the key belongs to project gen-lang-client-0679788985 (could not be checked from here). |
| g | silence | 30 s of digital silence: STOP, `segments: []`, 23 output tokens, audio still billed (753 tok). Matches the `empty` handling in Parse. |

### Context marking (lead/tail)
Clip 60 s, own window 6..54 s: lead segments (0.0-0.61 "Marker 1." and 0.61-6.64) returned with `ctx:true`; first owned segment starts 6.64 without ctx; tail segment (56.66-60.14) `ctx:true`; the segment 49.33-56.66 straddling the 54 s edge is not marked. ctx works on this synthetic sample.

### Timestamp drift (model start minus true TTS start, by "Marker N" match)
Timestamps run FAST and the error grows with position in the clip, whatever the clip length:
| true position | en20 | en31 |
|---|---|---|
| 1 min | -0.2 s | -0.6 s |
| 5 min | -6.4 s | -7.4 s |
| 10 min | -21.1 s | -23.8 s |
| 15 min | -40.6 s | -48.3 s |
| 20 min | -76.9 s | -89.4 s |
| 25 min | n/a | -129.1 s |
| 30 min | n/a | -165.0 s |
Segment ends were clamped to the clip length (1201 s, 1873 s). Text was complete: en20 155/155 markers found, en31 228/237 matched by number (9 merged or reworded). The model wrote "Marker one" (spelled) in the 60 s clip, so no number match there; no drift to report for it (starts matched within 1 s by eye).

### Costs
Total tokens: about 84.8k input (about 82.4k audio) and 36.7k output. At any plausible flash-lite price this is well under USD 0.20 (cap 1.00). Exact amount: owner to read from Cloud Billing.

## Not done
- isiXhosa/isiZulu (no TTS; not faked). Afrikaans only with robotic espeak output.
- Paid vs free tier (not observable). Safety-stop billing (no SAFETY stop was triggered; design 3.4 stays unverified).
- Whether the key is the paid project's key (unknown from here).
- Repeatability: each file sent once, as asked.

## Conclusions and recommendations (judgement, NOT facts; no code or weights changed)
1. **Audio token rate is 25/s, not 32.** `AUDIO_TOKENS_PER_SEC` 32 overstates input by 28%. The tokens_mismatch alarm in Parse (5% band around 32/s) would fire on EVERY real call. Set the floor to 25 (or alarm only below 25 and above 32). Reserve R shrinks accordingly; keep the settle from `promptTokensDetails`.
2. `lie.mp3` shows billing follows decoded samples. The walked-duration rule (Validate) matches Google's billing; keep it. The Xing refusal is still sensible (other decoders and players read it).
3. **Timestamp drift is the main risk to chunk alignment**: -21 s at 10 min, -77 s at 20 min, -165 s at 30 min. The ctx lead/tail marking aligns neighbouring parts by time, so long chunks misalign. Recommend chunks of at most about 10 min (drift under about 25 s) or, with the 20/31 min chunks, drop time-based alignment and align by text overlap; test with one 10 min chunk before choosing. Segment times must not be shown to the student as exact for long chunks.
4. **Output budget**: the real need is about 11-13 tokens/s with indented JSON; 16 tokens/s is the cap, so a fast or dense talker (Afrikaans clip hit it at 15.3/s) truncates. The 31 min chunk used 87% of 24,000. Options: raise `maxOut` to about 20 x sec (cap 30,000 if the model allows) for the reserve only, and/or ask for compact JSON; the existing MAX_TOKENS salvage in Parse covers a cut. For `t_out` in unit estimates use about 12/s typical, 16/s worst.
5. Thoughts are not billed here; keep the 1,024 allowance in R only if you want margin; it could drop to a small number. No `thinkingConfig` needed.
6. Weight table: model string is the bare `gemini-3.5-flash-lite`, so the prefix match works.
7. Owner checks: Billing SKU view (tier and exact cost), then decide on points 1, 3, 4. Revoke or rotate the test key if it was made for this run.
