# Guide: T-live (the one real Gemini test for audio)

Not legal advice. Costs about USD 1, once. Needs a new Claude session and a paid-project Gemini key. Never paste the key in chat.

## What it settles
1. `audio/mpeg` and model `gemini-3.5-flash-lite` are accepted on our key.
2. How Google bills audio: from the walked samples or the container length (the `lie.mp3` test).
3. Real tokens per second (input audio and output) at 20 and 31 minutes; sets the unit estimate and the chunk length.
4. The `modelVersion` string (weights table match), the thinking field, and whether a SAFETY stop is billed.
5. Quality and timestamp drift for isiXhosa, isiZulu, Afrikaans.

## Your steps
1. In Google AI Studio, open the key list for the PAID project `gen-lang-client-0679788985` (Tier 1). Make or pick a key for this test. Do not use any other project.
2. Start a new Claude session on this repo and say: "run T-live (docs/guide-audio-t-live.md)".
3. The session asks you for the key through a secure form (host `generativelanguage.googleapis.com`). Enter it there only. You never see it again, and it is not stored in the repo.
4. Say "go" when the session shows the plan and the cost cap. Approve once; the session stops at USD 1.
5. Afterwards, read-only: Google Cloud Billing, project `gen-lang-client-0679788985`, Reports, filter service "Generative Language API", group by SKU, for today. Send the SKU names and amounts (no keys). This is the evidence for point 2.
6. Revoke or delete the test key in AI Studio.

## What the session will do (so you can check it)
- Use only synthetic or sample audio (`sample-multilang.mp3`, short isiXhosa/isiZulu/Afrikaans clips, `lie.mp3` cut to 60 s). Never real student audio.
- Send each file once through the real v9 request shape (inline audio, response schema, no thinking field) and record `usageMetadata` (`promptTokensDetails`, `thoughtsTokenCount`), `modelVersion`, finishReason.
- Write the results table to `docs/findings-tlive-audio.md`, open a draft PR. No change to prices, caps or weights until you approve.

## Stop conditions
Stop and tell you if: the key is rejected, the model is not served on the key (404), spend would pass USD 1, or `lie.mp3` returns an unexpected billing pattern.
