# Claims audit, December 2026

Scope: visible copy and user-facing messages in `index.html`, `privacy.html` and `terms.html`, as of 17 Dec 2026. Audio text is out of scope.
Verdicts: **supported** (the code or docs back it), **softened** (changed in `index.html` in this PR), **soften / remove** (recommended; belongs to the legal PR, not edited here), **owner check** (cannot be verified from the repo).
No percentages, accuracy figures, speed figures, "best", "100%", "guarantee" or "no tracking" slogans appear in the three pages. The only security claims are the hedged ones in privacy section 7.

## index.html

| Quoted claim | Evidence | Verdict |
|---|---|---|
| "Your personal study library — stored on this device only." (Knowledge Bay header) | Sync writes Knowledge Bay items to Drive appData (`sth-userdata-v1.json`); contradicts privacy section on sync and the line at "Your saved items only travel through Google Drive sync". | **Softened**: "kept on this device, and in your Google Drive if sync is on." |
| "Nothing is lost." (server down message, `DOWN_MESSAGE`) | A failed request can lose an unsent background job input; only saved items are certainly kept. | **Softened**: "Your saved items are still on this device." |
| "The backup did not finish. Nothing was lost; …" (move backup) | Backup only reads local data; local items are untouched. | **Softened**: "Your items are still on this device; …" |
| "Carefully parsing every word on the page." (handwriting loading text) | AI reading is best effort; implies completeness. | **Softened**: "Reading the text on each page." |
| "Access restricted to authorised students" (login) | Terms: the access code is "a simple gate, not a security measure"; one shared code. | **Softened**: "An access code is required" |
| "Sign in with Google to keep your data on every device" | Drive sync of Knowledge Bay, study aids, History (C1/C2). | Supported |
| "Your saved items only travel through Google Drive sync." | Move flow; items only leave the browser via sync/export (privacy section 2). | Supported |
| "AI-generated. Always double-check before submission." | A caution, not a claim. | Supported |
| "Generate formatted reference lists from any source" (References card) | Sources are limited to the input types the tool offers (web page, DOI, KB item, manual). | Owner check: consider "from your sources" |
| "Finished jobs stay for 7 days." / "the result is kept for 72 hours" / "kept 72 hours on the server" | Job store 7-day cleanup in client; server result 72 h (privacy table). Two different things (device record vs server result). | Supported |
| "You can leave; it will be ready here." | Background jobs on server; large runs say the next part only starts while the app is open (stated). | Supported |
| "Optimizing each page for fast processing." | Image compression runs before upload. | Supported |
| Login text "turns handwritten notes and study files into text and Google Docs, and offers an AI study tutor. For students aged 18 and over." | Matches features and terms. | Supported |

## privacy.html

| Quoted claim | Evidence | Verdict |
|---|---|---|
| "The service is free today, and you will never be charged without agreeing first" | Same text in terms; no payment code exists. | Supported (a promise, owner commitment) |
| "the server keeps no record of them" (Study Studio requests) and "The server does not keep your files. It is set not to save a record of requests" | n8n execution saving is a setting on the owner's instance; the same page admits "technical records that can contain parts of your files (see the log row)". Not verifiable from the repo. | Owner check: confirm n8n "save execution data" is off for every workflow in the live instance; consider "is set not to keep" wording everywhere |
| "nobody, including me, can find it from a file" (OCR cache, file pointers) | Keys are HMAC of file hash plus a per-device secret (A3). The owner could still list keys but not map them to a file. | Supported, but "nobody can" is absolute: soften to "cannot find it from a file without your browser's secret" |
| "Text read from scanned PDFs is kept for 30 days" | `EX 2592000` in `sth-workflow-v8-bundle.json` (OCR write). | Supported |
| Tutor chats "for 3 hours" | `EX 10800` on the session key in the bundle. | Supported |
| "Google access keys … are never stored on your device or sent to the app's server" | Client comments: token "is never stored" and held in memory; Picker/Drive called from the browser. | Supported |
| "I do not use what you upload to train any AI" | Gemini paid Tier 1 project (no training on paid API data per Google's terms). | Supported; owner to re-check Google's terms yearly |
| "Study Studio has no analytics" / "no ad networks and no third-party analytics" | No analytics scripts in any page (searched). | Supported |
| "I reply within 30 days. Rights requests are free of charge." | A commitment. | Supported (owner commitment) |
| "no online service is completely secure and I cannot promise it is" | A disclaimer. | Supported |
| "the app never sees your Google password" | Google Identity Services. | Supported |
| "Every change gets at least 14 days' notice … only exception urgent change" | Matches CLAUDE.md decisions. Owner waived notice on 26/27 Nov and 9 Dec; those changes were announced in-app instead. | Owner check: the policy promised notice that was waived for earlier releases; keep to the exception wording going forward |
| "deleted by itself" / "expire by themselves" (cache, results) | Redis `EX` set on every write found in the bundle. | Supported |
| Background processing "on a best-effort basis" | A hedge. | Supported |
| "The only contact for the service" (terms) / contact email | Matches CLAUDE.md. | Supported |
| "It is not sold and not used for advertising" (Google user data) | No ads. | Supported |
| "Only what the features need" (what is collected) | Broad but consistent with the tables. | Supported |

## terms.html

| Quoted claim | Evidence | Verdict |
|---|---|---|
| "I will never charge you unless you clearly agree to a price first" | No payment code. | Supported (commitment) |
| "It is a simple gate, not a security measure." (access code) | Shared code in Upstash, plain text (runbook step 3). | Supported, honest |
| "Your content stays yours." | A licence statement, not a technical claim. | Supported |
| "the service is provided as it is" / liability limited to nothing while free | Legal position; CPA and POPIA carve-out is included. | Owner check with the outside legal review (already pending) |
| "answers from background processing, which are deleted after 72 hours or once collected" | After collection the record is cut to a note kept 72 h (privacy). Answer content itself is removed on collection. | Supported |
| "existing sign-ins … end within 7 days" after an access code change | Token life 7 days; renewal refused on epoch change (auth). | Supported |

## Summary

- Rows reviewed: 36 (index.html 13, privacy.html 17, terms.html 6).
- Supported: 27 (one of them, the privacy "nobody, including me, can find it" wording, has a recommended soften for the legal PR). Softened in `index.html`: 5. Owner check: 4 (References "from any source", n8n execution saving in the live instance, the notice promise versus the waived notices, the outside legal review of the liability text). Remove: 0.

## Recommended edits for the legal PR (not applied here)

1. Privacy, OCR cache and file pointers: replace "nobody, including me, can find it from a file" with "I cannot find it from a file, because the key needs a secret that only your browser holds".
2. Privacy, "the server keeps no record of them": keep, but confirm in the live n8n instance that execution data is not saved, and mention the hosting logs in the same sentence.
3. Privacy and terms, 14-day notice: add that urgent or owner-waived changes may be announced inside the app at the time (matches what happened on 26 and 27 Nov and 9 Dec).
