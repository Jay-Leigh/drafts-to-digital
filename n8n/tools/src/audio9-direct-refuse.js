// Audio v9: audio_transcribe is a background-job mode only (the chunk is too big for a synchronous answer and its cost is reserved by ADMIT). A direct request is refused with a fixed answer.
return [{ json: { ok: false, error: { code: 'STH-INPUT-400', retryable: false, reason: 'job_only' } } }];
