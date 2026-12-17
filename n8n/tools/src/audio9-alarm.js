// Audio v9, "Audio - Alarm": runs after "Audio - Alarm Once" (only a chunk whose answer showed an alarm gets here). An alarm (tokens_mismatch, model_unknown, model_changed)
// raises ONE short error, mailed to the owner by the error workflow (the same pattern as "Auth Alarm"); the settle marker makes the error path a no-op for this job.
// "Audio - Alarm Once" claimed `aud:alarm:<name>:<day>` (SET NX EX 86400): only the names that were new today are mailed, so a model change does not mail per chunk and does not use up
// the 50 mails a day of the error workflow. If that claim failed (no `result` array) every name is mailed (fail open: a lost alarm is worse than a repeated one).
let names = [];
try { names = $('Audio - Settle').isExecuted ? ($('Audio - Settle').first().json.alarms || []).filter((a) => typeof a === 'string' && /^[a-z_]{1,24}$/.test(a)) : []; } catch (e) { names = []; }
const claimed = $input.first().json.result;
const mail = Array.isArray(claimed) ? names.filter((a) => claimed.includes(a)) : names;
if (mail.length) throw new Error('STH-AUD-ALARM ' + mail.slice(0, 3).join(','));
return $input.all();
