# Runbook: suspected incident and user data requests

For the owner (Jay-Leigh). Plain steps, in order. Nothing here is legal advice. Lines marked **[unverified]** were written from the repo and from memory and have not been checked against the live systems or the law: check them before you rely on them.

Source of truth for what is stored where: `privacy.html`, sections 2, 5, 7, 8 and 14 (Upstash keys table, Browser storage, Google Drive). If this runbook and the privacy page differ, the privacy page is what users were told: fix the runbook, or fix the page and bump TERMS_VERSION.

Contact for users: jayleigh.dev@gmail.com (the only contact). No postal address is published; not registered as Information Officer (CLAUDE.md decisions).

---

## A. Suspected incident (a leak, a stolen code or token, odd traffic, a bill spike)

### A1. First hour: contain, do not delete evidence
1. Write down the time you noticed and what made you suspect it (an email, a bill, a user message). Keep screenshots. Do not paste secret values anywhere, names only.
2. Decide the type:
   - **The access code is out** (shared outside the people it was meant for): rotate it, only with the combined EVAL in runbook step 3 (the n8n runbook). Never `DEL auth:ep`. Rotating raises the epoch; tokens already issued end by their own expiry, at most 7 days, and no renewal is accepted.
   - **A Google key or OAuth secret is out** (Gemini key, Vision/OAuth/Drive project `drafts-to-digital`): in Google Cloud console, create a new key, update the n8n credential, then disable the old key. Gemini is paid Tier 1 project `gen-lang-client-0679788985` (never delete the project). **[unverified: exact console clicks]**
   - **n8n or Cloud Run is being abused** (traffic, cost): check Cloud Run requests and the Gemini usage page; the app already has `cfg:daily_units` and per-run caps. If needed set max-instances low or pause the service in Cloud Run **(your approval first, per CLAUDE.md; this is a change)**.
   - **A user's Google account is involved** (they say someone used their sync): tell them to remove the app at myaccount.google.com/connections and change their Google password. The app holds no Google password.
   - **Upstash keys exposed** (REST token leaked): rotate the token in the Upstash console and update n8n credentials; Upstash eviction stays OFF.
3. Check the audit trail you have (all **[unverified]**: confirm each exists for you):
   - Google Cloud audit logs and Cloud Run request logs (project that owns the n8n service; the privacy page says hosting logs are deleted on the schedule in section 2).
   - n8n execution list (what ran, when).
   - The error-report emails in the jayleigh.dev@gmail.com mailbox (kept 90 days by the Apps Script).
   - Upstash console: key counts and the `auth:fail:<ip>` / `auth:ok:<ip>` counters.
   - Google Search Console and Google Cloud security emails (they go to Project Owner/Editor accounts, keep those current).

### A2. What data could be involved (from the privacy page)
- On the **server**, short lived: tutor chat text (`session:<chatId>` 3 h), Gemini file pointers (47 h), scanned-PDF text (30 days), background answers (at most 72 h; audio parts at most 24 h), notes with no content (72 h). Keys are filed under a secret that lives only in the user's browser, so entries cannot be tied to a person.
- **IP addresses** in `auth:fail:<ip>` (up to 10 minutes) and `auth:ok:<ip>` (up to 1 hour), and in hosting logs.
- On **Google** (Gemini, Vision, Drive, Gmail): under Google's terms.
- In the **user's own Drive** (hidden appData) and **browser**: not held by you; an incident there is the user's account or device, unless it comes from the app's code.
- **Error reports** by email: scrubbed of emails, tokens, keys, ids, urls and file names by the app, but they can contain fragments (see the privacy page, log row).

### A3. Who to tell, and when
1. **Users**: the privacy page (section 7) says you will tell the Information Regulator and the affected people as soon as reasonably possible, by a notice on the privacy page and, where you can, in the app (the status banner). The app has no accounts and no contact list, so there is no list to email.
2. **Information Regulator (South Africa)**: POPIA section 22 asks for notification of the Regulator and of affected people **"as soon as reasonably possible after the discovery"** of a compromise. Since 1 April 2025 the Regulator takes section 22 notifications on its eServices portal (https://eservices.inforegulator.org.za), not the older PDF form (FORM-SCN1). No materiality threshold, and the investigation need not be finished first. Source: the Regulator's own page and secondary commentary, read 17 Dec 2026 **[check the portal's current user guide before filing; the portal may ask you to register first]**.
3. **The 72 hour note**: POPIA itself does not fix 72 hours. The 72 hour figure comes from the EU GDPR and is a sensible internal target: aim to decide within 72 hours of discovery whether a notification is needed, and to file inside that window if it is. **[unverified: confirm with a lawyer whether any current Regulator guidance sets a fixed period]**
4. **Google**: if Google reports abuse or a policy issue (an email to the project owners), reply from the Project Owner account.
5. Write the decision down (who decided, when, why) even when you decide no notification is needed.

### A4. After
- Fix the cause, rotate anything that touched it, record the dates in `docs/` (a short incident note: what, when, who told, what changed).
- If users are told, give the date in the privacy page change note and follow the one 14-day notice rule for future changes (a notice about an incident is not a change to the terms; ask a lawyer if unsure **[unverified]**).
- Update this runbook with anything you had to guess.

---

## B. A user data request (access, correction, deletion, objection)

POPIA rights, privacy page section 8. You reply within 30 days, free of charge. You may ask the person to show who they are. Because the server holds no name or email, most of what is stored **cannot be found from a person**, and the privacy page says so; the steps below follow that.

### B1. Receive and log
1. The request arrives at jayleigh.dev@gmail.com. Note date received, what they ask (access / correct / delete / stop use), and how they proved who they are (for example the email they write from).
2. Reply within a few days to confirm you got it and what you will do. Final reply inside 30 days.

### B2. What is where, and what you can do

| Where | What | Can you find it for a person? | Access | Delete |
|---|---|---|---|---|
| **Their browser** (localStorage, IndexedDB `sth_cache`, `sth_knowledge_bay`, `sth_tutor`, `sth_studio`, `sth_jobs`, `sth_audio`) | Chats, Knowledge Bay, study aids, History, drafts, audio, sign-in token `sth_token`, consent | Only the person can | They can open the app, or DevTools, Application tab | Clear site data for studenttools.jelliapps.com (and the old jay-leigh.github.io address); the privacy page "How to delete your data" |
| **Their Google Drive, hidden appData** | `sth-userdata-v1.json`, `sth-studio-<id>.json`, History files, `sth-audio-<id>.json`, `sth-jobs-v1.json` | Only the person (you cannot open another person's appData) | They connect sync and see it in the app | Drive, Settings, Manage apps, Student Tools Hub, Options, Delete hidden app data; or Sign out of sync in the app (this revokes Google permissions) |
| **Docs they exported** | Ordinary Docs in their Drive | Only the person | n/a | They delete the Docs |
| **Upstash Redis** (`session:<chatId>` 3 h; `gemini-file:<key>` 47 h; `ocr:<key>:<range>` 30 days; `sth:job:<id>` and `sth:jobr:<id>` at most 72 h; audio parts at most 24 h; `usage:<date>` 3 days; `auth:fail:<ip>` 10 min; `auth:ok:<ip>` 1 h) | Short lived working data | **No** for almost all keys: they are filed under a secret from the user's browser, or a random id. By **IP** you can look up `auth:fail:<ip>` and `auth:ok:<ip>` if the person gives you their IP | Cannot be matched to a person; they expire on their own timer | Wait for expiry. For an IP counter: `DEL auth:fail:<ip>` / `auth:ok:<ip>` in the Upstash console. Never delete `auth:code` or `auth:ep` |
| **Gemini / Google Cloud Vision** | Files and text sent for processing; Gemini files expire after 48 h; Google may log prompts for abuse detection | Not from your side | Google's own processes | Gemini files delete themselves; anything else is Google's (privacy page section 5) |
| **Cloud Run / hosting logs, error-report emails** | Logs can hold fragments of requests; error emails in jayleigh.dev@gmail.com | By date and time if the person gives it | You search the mailbox and logs by that time | Delete the error email or the log entry; the privacy page promises you will do this on request |
| **GitHub Pages** | IP and browser details when the site loads (GitHub's logs) | No | GitHub's process | GitHub's |
| **n8n** (Cloud Run, africa-south1) | Execution data (may hold request content depending on the n8n setting) | **[unverified: n8n execution data retention/pruning setting, check it]** | n8n UI, Executions | Delete executions in n8n; **ask first, n8n is read-only unless you approve a change** |

### B3. Steps by request type
**Access ("what do you hold about me")**
1. Tell them what the privacy page lists (sections 2 and 14), and that the server cannot find their data without the secret in their browser.
2. Offer: their own copy is already on their device and (if sync is on) in their hidden Drive file; Export to Docs and History downloads exist in the app.
3. If they give an IP or a date and time, search `auth:*:<ip>`, the error mailbox and the Cloud Run logs for that, and report what you find (or that you found nothing).

**Deletion**
1. Send the privacy page "How to delete your data" steps in plain words (clear site data; Sign out of sync; delete hidden app data in Drive; delete exported Docs; Delete recording in Audio transcription).
2. On your side: delete any error email or log entry they point you to, and any `auth:*:<ip>` counters for an IP they give.
3. Tell them honestly that short-lived server data (chat text 3 h, pointers, scanned text, background answers) expires by itself and cannot be searched out by name.
4. Write down what you deleted and when.

**Correction**: the app only holds what the person typed or uploaded. Tell them to edit it in the app.

**Object / stop use**: they can sign out of sync, remove the app at myaccount.google.com/connections, clear site data and stop using the service. You cannot block a person (no accounts); if they ask you to stop processing a specific error email or log, delete it.

### B4. Close
1. Reply in writing inside 30 days with what you did and what you could not do and why.
2. Keep a one line record (date, type, outcome). No personal data beyond what you need.
3. If the same question comes up often, improve the privacy page (and bump TERMS_VERSION).

---

## Unverified list (check these before relying on the runbook)
- Whether any Regulator guidance sets a fixed period (portal address now filled in, see item 2) (POPIA s22 says "as soon as reasonably possible"; 72 h is a GDPR figure used here as an internal target).
- Whether Cloud Run audit logs and n8n execution data are kept, and for how long.
- Console click paths for rotating Google keys.
- Whether a notice about an incident counts as a "change" under the 14-day notice rule.
- The Cloud Run `/tmp` and CPU-throttling answers (see `docs/guide-cloudrun-upstash-readonly.md`).
