// Audio v9: answer to `audiobudget`. Numbers and flags only, display only (ADMIT decides). One read, never writes. Fail-open for display: when Redis does not answer,
// audioOn is true, audioFree true and the numbers are null; the real answer comes from ADMIT.
// Redis read (see "Audio - Budget Read"): MGET-like array in the order of the keys of "Job - Plan": usage, cfg:daily_units, cfg:bulk_ratio, cfg:audio_off, cfg:audio_max_running,
// ZCOUNT run:audio, the live ledger members, this sign-in's seconds today, cfg:audio_sid_seconds, cfg:jobs_max_running.
const plan = $('Job - Plan').first().json;
const r = $input.first().json || {};
const ok = Array.isArray(r.result) && r.result.length === 10;
const [usageRaw, ceilRaw, ratioRaw, offRaw, maxRunRaw, runningRaw, ledgerRaw, sidRaw, sidCapRaw, jobsCapRaw] = ok ? r.result : [];
const text = (x) => (typeof x === 'number' ? String(x) : typeof x === 'string' ? x.trim() : '');
const num = (x) => { const t = text(x); return t !== '' && Number.isFinite(Number(t)) ? Number(t) : null; };
const used = num(usageRaw) === null ? 0 : num(usageRaw);
const ceiling = num(ceilRaw);
const ratioN = num(ratioRaw);
const ratio = ratioN !== null && ratioN >= 0 && ratioN <= 1 ? ratioN : 0.6;
const bulkCeiling = ceiling !== null && ceiling > 0 ? Math.floor(ceiling * ratio) : null;
const members = Array.isArray(ledgerRaw) ? ledgerRaw : [];
const live = members.reduce((n, m) => { const mm = /:(\d{1,10})$/.exec(String(m)); return n + (mm ? Number(mm[1]) : 270000); }, 0); // a member without a readable R counts at the largest R
const off = text(offRaw) !== '' && text(offRaw) !== '0';
const jobsOff = num(jobsCapRaw) === 0;
const maxRun = Math.max(1, Math.min(2, num(maxRunRaw) === null ? 1 : num(maxRunRaw)));
const running = num(runningRaw) === null ? 0 : num(runningRaw);
const bulkRemaining = bulkCeiling === null ? null : Math.max(0, bulkCeiling - used - live);
const sidCap = num(sidCapRaw) === null ? 14400 : num(sidCapRaw);
const sidLeft = plan.sid ? Math.max(0, sidCap - (num(sidRaw) === null ? 0 : num(sidRaw))) : null;
// reason (the first that holds): off (cfg:audio_off or cfg:jobs_max_running 0), budget (cfg:daily_units unset, or today's bulk room used up), r_gt_ceiling (the bulk ceiling is below the
// largest reserve R = 270,000: a configuration that can never admit a full chunk), running (the audio slot is taken: wait). Only `running` leaves audioOn true.
let reason = '';
if (off || jobsOff) reason = 'off';
else if (ok && (ceiling === null || ceiling <= 0)) reason = 'budget';
else if (bulkCeiling === 0) reason = 'budget'; // cfg:bulk_ratio 0: the owner holds bulk work back (M3)
else if (bulkCeiling !== null && bulkCeiling < 270000) reason = 'r_gt_ceiling';
else if (bulkRemaining !== null && bulkRemaining <= 0) reason = 'budget';
else if (ok && running >= maxRun) reason = 'running';
const audioOn = reason === '' || reason === 'running';
const audioFree = reason === '';
return [{
  json: {
    ok: true,
    v: 9,
    now: plan.now,
    audioOn,
    audioFree,
    bulkFree: bulkRemaining === null ? true : bulkRemaining > 0,
    audioWeight: 1,
    bulkRemaining,
    audioSidSecondsLeft: sidLeft,
    maxOut: 24000,
    ...(reason ? { reason } : {}),
  },
}];
