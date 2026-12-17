// Audio v9, "Audio - Alarm": runs after the answer is stored. A chunk whose answer showed something the owner should know (tokens_mismatch, model_unknown, model_changed)
// raises ONE short error, mailed to the owner by the error workflow (the same pattern as "Auth Alarm"); the settle marker makes the error path a no-op for this job.
// Nothing else passes through here: a normal chunk, every other mode and an error-workflow run end without an error.
let alarms = [];
try { alarms = $('Audio - Settle').isExecuted ? $('Audio - Settle').first().json.alarms || [] : []; } catch (e) { alarms = []; }
const names = alarms.filter((a) => typeof a === 'string' && /^[a-z_]{1,24}$/.test(a));
if (names.length) throw new Error('STH-AUD-ALARM ' + names.slice(0, 3).join(','));
return $input.all();
