# Legal draft: audio transcription P1 (privacy.html, terms.html, consent, notice)

Status: DRAFT for owner review, 10 Dec 2026. Branch `claude/audio-p1-1796848901`. Nothing here is applied to `privacy.html` / `terms.html` yet: they are edited at the announcement (about 18 Dec 2026), release about 1 Jan 2027 (14 days later). Drafting approach: legal:brief (topic brief: summary, current state, considerations, gaps, next steps). This is drafting support, not legal advice; the owner (or a lawyer, if she wants one) decides. Facts come from `docs/design-audio-p1.md` (v2) and `docs/review-audio-p1.md` (M9). Anything the design does not say is tagged `[FLAG]` and must be settled before merge.

Placeholders: `[RELEASE DATE]` = the day audio goes live (about 1 Jan 2027). `[NOTICE DATE]` = the day the notice goes up (about 18 Dec 2026). The pages' meta line and `TERMS_VERSION` change in the release PR, not here.

Naming used in the text: **Audio transcription** (the new tool, route `#audio`). The existing J4 tool "Transcribe" (handwritten pages) is a different thing; the legal text always says "audio transcription" or "recording" for the new one. `[FLAG]` the app UI should use the same two names.

---

## 0. Gemini paid-API terms check (tag: VERIFIED 10 Dec 2026)

Source: https://ai.google.dev/gemini-api/terms (301 redirects to https://aistudio.google.com/docs/terms), read through a fetch summariser, not verbatim from a browser. Treat the quotes as close paraphrase and re-read the page once before merging.

| Point | What the page says | Tag |
|---|---|---|
| Paid vs unpaid | API use counts as a paid service "only when accessing the API through a Cloud Project associated with an active billing account". Our Gemini project is the paid Tier 1 one (CLAUDE.md), so the paid section applies. | verified |
| Training / improvement (paid) | "Google doesn't use your prompts ... or responses to improve our products." (Unpaid is the opposite: content is used and human reviewers may read it.) | verified |
| Logging (paid) | "Google logs prompts and responses for a limited period of time", "solely for detecting and preventing violations of the Prohibited Use Policy". **No retention period is stated.** | verified; period UNVERIFIED (not published on that page) |
| Where stored | "stored transiently or cached in any country in which Google or its agents maintain facilities". Consistent with privacy section 6 ("may be outside South Africa"). | verified |
| Human review (paid) | The page does not say who may read logged data on the paid tier. The existing privacy wording already avoids a promise ("I cannot promise that no person at Google will ever see them"). Keep it. | unverified, existing wording is safe |
| Audio specifically | The page does not mention audio. We rely on it covering all prompt content. | verified absent; coverage of audio is an inference |
| Age | "Age Requirements": users must be 18+; the Services may not be used in an application "directed towards or is likely to be accessed by individuals under the age of 18". Matches the 18+ rule. A recording of a child is not a child user, but see the children paragraph below. | verified |
| Content responsibility | "You're responsible for your use of generated content". Nothing on consent to record: that stays our user's duty. | verified |

Result: the existing sentence "the project is on Google's paid tier, where Google says prompts and responses are not used to improve its products" stays true for audio. Do not claim "Google does not keep audio": Google logs prompts for a limited, unstated period.

---

## 1. Consent tick-box and the short line before upload

**Insertion point:** the Audio transcription start screen (app, not a legal page), above the file drop zone / Start button. Unchecked every time; the tick is stored locally as `consentAt` on the recording record (design 9.1, section 10). The text below also lives in the app, so the legal pages must match it word for word where they quote it.

Short privacy line (two sentences, plain language):

```html
<p class="audio-privacy-note">Your recording is converted on this device, then sent in parts through the app's server to Google Gemini to be turned into text, and it stays on this device until you delete it. Do not upload recordings of children, or of health or research interviews, unless you have the consent or approval that is needed (<a href="privacy.html#audio" target="_blank" rel="noopener">Privacy Policy</a>).</p>
```

Tick-box (recommended wording = your wording plus the design's M9(a) points, so it names Google and the people recorded):

```html
<label class="audio-consent">
  <input type="checkbox" id="audioConsent" />
  <span>I have permission to record this audio and to have it processed, including sending it to Google Gemini for transcription, and the people in it know or have agreed where the law requires.</span>
</label>
```

Shorter alternative if the owner wants your literal wording: "I have permission to record and process this audio, and I understand it is sent to Google Gemini for transcription." It drops the "people in it know" limb; I advise against it because that limb is what M9(a) asked for. Owner choice (Q1).

Notes:
- The tick is the user's statement, kept on the device. The server is sent `consent:true` but does not check it; the policy must not call it a server check (design 10, M9(d)). The text above does not.
- The existing login tick (18+ and terms) is unchanged. A second tick per recording is an addition, not a replacement.

---

## 2. Privacy Policy additions (privacy.html)

### 2.1 "In short" box
**Insertion point:** `#in-short`, new `<li>` after the "background processing" bullet (the one starting "The app runs some requests ...").

```html
<li>Audio transcription (a lecture, meeting or interview, up to 3 hours) turns your recording into text. Your browser first converts it to a smaller mono copy and cuts it into parts of about 20 minutes. Each part is sent through the app's server to Google's AI (Gemini) and is not kept by the server, and the transcript comes back to your browser. The recording copy and the transcript stay on your device until you delete them, and if you connect Google the transcript (not the audio) is also kept in hidden files in your own Google Drive. A recording can hold other people's voices and personal details, so only use recordings you have permission to make and process, and do not upload recordings of children, or health or research interviews, without the consent or approval you need (<a href="#audio">section 2, Audio transcription</a>).</li>
```

### 2.2 New subsection "Audio transcription"
**Insertion point:** `<h3 id="audio">` directly after the Study Studio subsection (after the paragraph ending "... the same age rule as the rest of the app (section 10)."), before the paragraph that begins "The app asks for a shared access code". Also add `<li><a href="#audio">...</a></li>` is NOT needed (the ToC lists h2 only).

```html
  <h3 id="audio">Audio transcription</h3>
  <p>Audio transcription makes a timestamped transcript, with generic speaker labels (Speaker A, B and so on) that you can rename, from a recording you give the app: an MP3, M4A, WAV, OGG, FLAC or AAC file of up to 3 hours. What happens, step by step:</p>
  <ul>
    <li><strong>On your device.</strong> Your browser reads the file and makes a smaller copy (mono, 16 kHz, compressed) in pieces, and keeps those pieces in your browser's storage. Tags and cover art in the original file are not used and are not sent. The original file is not uploaded or copied anywhere.</li>
    <li><strong>To the server and Google.</strong> Before anything is sent, the app shows an estimate and asks you to confirm, and you must tick the permission box on the start screen. Each part is then sent, about 20 minutes at a time plus a few seconds of overlap on each side, to the app's server (n8n, on Google Cloud in Johannesburg), which passes it to Google Gemini (<code>gemini-3.5-flash-lite</code>) inside the same request and sends the transcript back. The server writes no audio to its storage: the part is held in the server's memory while the request runs. <strong>[FLAG: confirm n8n binary data mode is memory, not filesystem, before this sentence is published (design M9(h)).]</strong> No file name is sent. [FLAG: confirm the final payload carries no <code>fileName</code> or title.] Google logs prompts for a limited time to detect abuse (<a href="#others">section 5</a>).</li>
    <li><strong>Who is in the recording.</strong> The AI works out where the speech is, who seems to be speaking (it does not know or identify anyone, it only labels voices as Speaker A, B and so on) and which language is spoken. For each voice it can add a short description (for example "deep voice, fast speaker") that you see as a tooltip. It does not identify people, and the app has no voice-recognition feature.</li>
    <li><strong>Answers on the server.</strong> A finished part's transcript (text only) waits in Upstash like any background answer, until your browser collects it, for at most 72 hours, and then a short note with no content stays for 72 hours (see Background processing). The server keeps a count of how many seconds of audio a sign-in has sent each day, and which audio request is running, to keep within its limits. No audio and no transcript text is in those counters (<a href="#tech-redis">section 14</a>).</li>
    <li><strong>On your device afterwards.</strong> The converted playback copy of the recording, the transcript, the speaker names you chose and the progress records stay in this browser until you delete them. The app shows how much space each recording uses and offers "Delete audio, keep transcript" and "Delete recording" (<a href="#delete">section 8</a>). Some browsers (Safari, for example) can remove a site's stored data after a period of not using it, so a recording can disappear from your device without you deleting it; the transcript then comes back from your Google Drive if sync is on.</li>
    <li><strong>In your Google Drive (if sync is on).</strong> The transcript and the speaker names, never the audio, are saved in hidden app data: one hidden file per recording (<code>sth-audio-&lt;id&gt;.json</code>) and a short summary in the sync file (title, length, language, number of speakers, size and time). When you delete a recording its hidden file is deleted, and its id stays in the sync file for 90 days so that your other devices delete it too. The audio itself is not synced, so it plays only on the device that made it.</li>
    <li><strong>Knowledge Bay.</strong> If you choose "Send to Knowledge Bay", the transcript becomes an item in your Knowledge Bay (long transcripts become several items) and is then handled like any other item: it can be used in Study Studio and the tutor, and it goes to Google Gemini when you do that. The text of that item stays on the device where you created it; other devices rebuild it from the hidden transcript file.</li>
    <li><strong>Exports.</strong> TXT, SRT subtitle and Word (DOCX) files are made in your browser and are not sent anywhere.</li>
  </ul>
  <p><strong>Other people's voices and personal details.</strong> A recording can hold the voices, names and other personal details of people who never used this app: a lecturer, classmates, an interviewee, a colleague. That is their personal information, and you are responsible for having the right to record it and to have it processed as described here. Recording is generally lawful in South Africa where you are a party to the conversation or the people recorded have agreed, and may not be lawful where you are not a party and nobody agreed; the rules differ with the setting, so check the position for your situation, and in a classroom or workplace also the rules of your institution or employer. This policy is not legal advice. Do not use the app to record or transcribe a conversation you are not part of or that was recorded secretly. The tick box on the start screen records that you confirm this; it is kept on your device and the server does not check it.</p>
  <p><strong>Children and sensitive recordings.</strong> The age rule (<a href="#age">section 10</a>) is about who uses the app, not who is in a recording. Do not upload recordings in which children can be heard (for example classroom or teaching-practice recordings) unless a parent or guardian, or another competent person, has given the consent the law requires. Do not upload recordings that contain health information, or interviews for research, unless every person in them has consented and, for research, your ethics approval allows the use of a third-party AI service such as Google Gemini. If you upload such a recording anyway, you are responsible for that, and you accept that it is processed as described in this policy (<a href="#why">section 3</a>).</p>
  <p><strong>Limits.</strong> One audio transcription can run at a time on your device, a recording can be up to 3 hours, and the service has a daily capacity that everyone shares (see Study Studio above and the <a href="terms.html#availability">Terms of Service</a>). The parts of a recording are sent one after the other while the app is open: a part that has been sent keeps running if you close the app, but the next part is sent only when you open the app again. Audio transcription runs in the background only; if background processing is not available, it pauses and waits instead of sending the audio another way, and nothing is lost on your device. Audio transcription runs are not collected on your other devices. [FLAG: the existing text says that if background processing is unavailable "the request is sent directly instead"; that must be limited to "other kinds of request" (see section 6, item 6).]</p>
  <p>A transcript is made by AI. It can contain errors, wrong speaker labels, wrong timestamps and a wrongly detected language, and it is not an official record (see the <a href="terms.html#ai">Terms of Service</a>).</p>
```

### 2.3 Section 2 data table rows (new data category)
**Insertion point:** `#data` table `<tbody>`, new rows directly after the "History entries" row and before the "Background request record" row.

```html
        <tr>
          <td data-label="Data">Audio recordings and what is in them: the sound of your recording, which can include other people's voices, names and personal details; the converted copy of it (mono, 16 kHz, compressed, in pieces of about 20 minutes); and the checks the app makes to cut the pieces (for example where there is silence)</td>
          <td data-label="Why">To transcribe it, and so you can play it along with the transcript</td>
          <td data-label="Where it goes">Your browser keeps the converted copy (IndexedDB, database <code>sth_audio</code>). To transcribe it, your browser sends each part through the app's server (n8n, on Google Cloud in Johannesburg) to Google Gemini. The server writes none of it to storage and the part is held in the server's memory while the request runs [FLAG: verify n8n binary data mode]. The original file is not uploaded. Audio is not synced to your Drive.</td>
          <td data-label="How long">On your device until you delete it (or clear this site's data, or your browser removes it). In the server's memory only while a request runs. Google's handling is in <a href="#others">section 5</a>.</td>
        </tr>
        <tr>
          <td data-label="Data">Audio transcripts: the text of what was said, the start and end time of each passage, generic speaker labels and the names you give them, the language of each passage, short descriptions of each voice, and the title and length of the recording. It holds other people's words and can hold personal details</td>
          <td data-label="Why">So you can read, play along with, edit, export and reuse the transcript, and so it follows you between your devices</td>
          <td data-label="Where it goes">Your browser (IndexedDB, database <code>sth_audio</code>). If sync is on, also your Google Drive, in the hidden app data: a summary in the sync file (id, title, length, language, number of speakers, size and time, at most 100 recordings) and one hidden file per recording (<code>sth-audio-&lt;id&gt;.json</code>, the transcript and speaker names). If you send it to Knowledge Bay, it also becomes Knowledge Bay items. While it is being made, each part's transcript also waits on the server as a background answer (next rows).</td>
          <td data-label="How long">Until you delete the recording, clear this site's data or delete the hidden app data. Deleting a recording removes it from this device; if sync is on, its Drive file is deleted too and your other devices remove it the next time they sync. The ids of deleted recordings are kept in the sync file for 90 days so that your other devices can do this. Transcripts do not expire by themselves, unlike History.</td>
        </tr>
```

Edits to EXISTING rows (replace the quoted phrase; same table):

| Row | Change |
|---|---|
| "Files and text you give the app" (Data cell) | append: ", and recordings of speech (see the audio rows below)". |
| "Background request record" (Data cell) | in the list of kinds add "audio transcription (one part of a recording)". |
| "Background answer" (Data cell) | add: "or the transcript of one part of a recording (text with times and speaker labels)". |
| "Background pickup list" (How long cell) | change "Tutor replies and big multi-part Study Studio runs are not collected on other devices" to "Tutor replies, audio transcription and big multi-part Study Studio runs are not collected on other devices". [FLAG: design 6.1 says audio never enters the pickup list (`pickup.eligible` false); confirm no audio entry is written to `sth-jobs-v1.json` at all.] |
| "Daily usage total" row | currently "No content, and not linked to you or anyone else". Keep for `usage:<date>`, but add a new row for the per-sign-in audio counter (below). |
| "Sync file in your Google Drive" (Data cell) | append: "The sync file also holds the summary list of your audio transcripts (see the Audio transcripts row) and the ids of deleted ones, and each transcript is one more hidden file there." |

New row for the per-sign-in counter (insert after the "Daily usage total" row):

```html
        <tr>
          <td data-label="Data">Daily audio limit counters: how many seconds of audio one sign-in has sent today, and which audio request is running now (a request id and a number). No audio and no text</td>
          <td data-label="Why">To keep audio transcription within its limits and stop one person using up the day's capacity</td>
          <td data-label="Where it goes">Upstash Redis. The counter is filed under a random id that comes from your sign-in token, not under your name or email. [FLAG: the design calls it <code>aud:sid:&lt;sid&gt;:&lt;day&gt;</code>; what exactly <code>sid</code> is, and the TTL, must be confirmed in the server build.]</td>
          <td data-label="How long">[FLAG: TTL not stated in the design; expected about 1 to 3 days like the other daily counters.]</td>
        </tr>
```

### 2.4 Section 3 "Why your information is used"
**Insertion point:** `#why`, after the paragraph "Your notes and files can contain any personal information ...".

```html
  <p>Recordings are different from notes in one way: other people's voices and words are in them. For audio transcription, the legal basis for processing the recording is your request to have it transcribed. You confirm with the tick box that you have the right to record it and to have it processed, and that the people in it know or have agreed where the law requires. You are the one who decides what to record and upload; I do not see your recordings or transcripts (<a href="#google">section 4</a>). If a person who is in a recording asks me to delete their information, I can only help if you tell me what to look for, because nothing on the server is filed under a name: see <a href="#delete">section 8</a>.</p>
```

### 2.5 Section 4 Google permissions
**Insertion point:** `#google`, the `drive.appdata` bullet. Replace "your History entries and the background pickup list" with "your History entries, your audio transcripts and the background pickup list". The permission list itself does not change (no new scope). Limited Use statement unchanged: transcripts held in appdata are not used for AI training by the app.

### 2.6 Section 5 "Who else handles your information" (tables)
**Insertion point:** `#processors` table.

- Google Gemini row, "What it receives" cell: insert after the first sentence: "<strong>Your recordings too</strong>: audio transcription sends the converted audio in parts of about 20 minutes, inside the request, and Gemini returns text. Audio is not stored as an uploaded file at Google for audio (it is sent inline, so there is no 48-hour Gemini file copy)." and keep the existing paid-tier sentence and the abuse-logging sentence. Add: "Google's terms for paid use of the Gemini API say it logs prompts and responses for a limited time to detect abuse; it does not say how long." [VERIFIED, section 0; period UNVERIFIED]
- Gemini row "Service" cell: model name. Currently `gemini-2.5-flash; gemini-2.5-flash-lite as tutor fallback`. See section 6 item 1 (model name inconsistency). At release it should read the pinned id from the v8.1 bundle; audio uses `gemini-3.5-flash-lite`.
- Google Drive row, "What it receives": add "one file per audio transcript (<code>sth-audio-&lt;id&gt;.json</code>)".
- Upstash row, "What it receives": add "the transcript of each part of a recording while it waits, and a daily count of audio seconds per sign-in".
- Google Cloud Run row: unchanged (it already says "every request you send for processing"). It now also receives audio parts, in memory.

**Insertion point:** `#other-services` table, "Google Fonts, Google Identity Services, jsDelivr, cdnjs, Tailwind CDN" row, "Why it is contacted": append "and audio transcription loads a small open-source MP3 encoder (lamejs) from jsDelivr the first time you prepare a recording, [and, only where your browser cannot read the format itself, a small decoder: mp4box.js for M4A and a WASM decoder for OGG] ; your browser checks each against a fixed hash and refuses any other file". [FLAG: the final list of pinned libraries comes from the spike (design 4.2, 4.5): lamejs and mp4box.js are named, the WASM decoder is conditional. Name exactly what ships.]

### 2.7 Section 8 "Rights and deleting"
**Insertion point:** `#delete` list, new `<li>` after the "History" bullet, and extend the "Your hidden Drive data" bullet.

```html
    <li><strong>Recordings and transcripts:</strong> open Audio transcription and choose "Delete audio, keep transcript" (removes the playback copy of the recording from this device and keeps the transcript) or "Delete recording" (removes the audio, the transcript and the speaker names from this device). If sync is on, deleting the recording also deletes its hidden Drive file, and your other devices remove it the next time they sync. Cancelling a running transcription deletes the pieces of that recording from this device, but a part that was already sent may still be finished and billed on the server and is then discarded (see <a href="#background">Background processing</a>). Signing out of sync does not delete your recordings or transcripts, and neither does stopping Google access. Clearing this site's data deletes everything stored on this device.</li>
```

- "Your hidden Drive data" bullet: change "removes the sync file, your study aids, your History entries and the background pickup list" to "removes the sync file, your study aids, your History entries, your audio transcripts and the background pickup list".
- "On the server" bullet: add "audio transcript parts waiting as background answers (at most 72 hours, or earlier once your browser collects them) and the per-sign-in audio counters". Add after the existing "Background answers ... simply expire" sentence: "A transcript part carries no name or email, so I cannot tell which one is yours and it simply expires."
- Rights paragraph (POPIA rights): unchanged. The rights apply to people in your recordings too, but I hold none of their data by name; see section 2.4 text.

### 2.8 Section 14 "Technical details"
**Insertion point, Redis table (`#tech-redis`):** rows after `sth:jobs:n:<date>`:

```html
        <tr>
          <td data-label="Key"><code>sth:job:&lt;id&gt;</code>, <code>sth:jobr:&lt;id&gt;</code>, <code>sth:jobs:run:audio_transcribe</code></td>
          <td data-label="Holds">As described above for background requests. For audio transcription, <code>sth:jobr:&lt;id&gt;</code> holds the transcript text of one part of a recording, and the run list holds which audio request is running (request id and attempt number). No audio is written to Redis.</td>
          <td data-label="Lifetime">As the rows above: the transcript part at most 72 hours or until collected, the note 72 hours after collection</td>
        </tr>
        <tr>
          <td data-label="Key"><code>aud:sid:&lt;sid&gt;:&lt;day&gt;</code> [FLAG: name and TTL to be confirmed in the v9 build]</td>
          <td data-label="Holds">Seconds of audio sent today by one sign-in (a number), to limit use. No content.</td>
          <td data-label="Lifetime">[FLAG: not in the design]</td>
        </tr>
```

**Insertion point, Browser storage (`#tech-browser`):** new `<li>` after the `sth_jobs` and "Background runs of Transcribe..." bullets. The list the legal pages must name is in section 4 of this draft.

```html
    <li><strong>IndexedDB database <code>sth_audio</code> (audio transcription):</strong> for each recording, a record with its id, title, the original file name, the length, the language, the date, the state, the time you ticked the permission box, the number of parts, the size, a fingerprint of the file (its size and a hash of its first and last 64 KB, used to continue an interrupted conversion when you pick the same file again), the speaker names and the id of the run; the converted pieces of the recording (<code>seg:</code> entries, which is the playback copy); the transcript (<code>tx:</code> entry: the text, times, speaker labels, languages and gaps); and progress records of a conversion in progress (<code>prep:</code> entries). They stay until you delete the recording, clear this site's data or your browser removes it, and are not removed by signing out of sync. The app asks your browser to keep this storage (persistent storage) once, and shows the space used. They are not sent to the server except the pieces, which are sent while a transcription runs (see section 2). Only the transcript and speaker names are synced to your Drive.</li>
    <li><strong>Audio parts inside <code>sth_jobs</code> (background processing):</strong> while a part is being sent or retried, the database <code>sth_jobs</code> also holds a copy of that part of the audio (the "files" kept with each request, entry <code>in:&lt;job id&gt;</code>, up to about 7.5 MB per part), and a group record for the recording's run (the parts and the state of each). They are removed when the part is applied, when you cancel or dismiss the run, or 7 days after a stop, like the other leftovers of background runs described above. This replaces "any files" in the earlier bullet with "including audio parts".</li>
```

Edit the existing `sth_jobs` bullet: "a copy of the request (text and any files)" becomes "(text and any files, including parts of an audio recording)" [design M9(e)].

**Insertion point, Google Drive (`#tech-drive`):** append to the paragraph: "An <code>audio</code> field in the sync file holds a short summary of each audio transcript (id, title, length, language, number of speakers, size and time; at most 100) and the ids of deleted ones with the time of deletion (kept 90 days), and each transcript, with its speaker names, is one more hidden file there, named <code>sth-audio-&lt;id&gt;.json</code> (up to about 900 KB; a transcript larger than that is not synced and the app tells you). The audio itself is never saved to Drive."

### 2.9 Meta line, ToC, section 10, section 12
- `<p class="meta">`: Effective `[RELEASE DATE]` · Last updated `[NOTICE DATE]` text: "audio transcription (recordings, transcripts and other people's voices) is being added; announced [NOTICE DATE], applies from [RELEASE DATE]". Use the same "Last updated ... : ..." sentence style as now.
- Section 10 (Age) and section 12 (Changes): unchanged. The 14-day rule stays as written.

---

## 3. Terms of Service additions (terms.html)

### 3.1 "In short" box
**Insertion point:** `#in-short`, new `<li>` after "Only upload what you have the right to upload."

```html
<li>Audio transcription: only record and upload audio you have permission to record and to have processed. Do not record people in secret or without the consent the law requires, and do not upload recordings of children, or health or research interviews, without the consent or approval you need. A transcript is made by AI and can be wrong (<a href="#content">section 7</a>, <a href="#ai">section 8</a>).</li>
```

### 3.2 Section 2 "The service"
**Insertion point:** `#service`, sentence listing features: after "make study aids (...) from your personal library of notes in Study Studio," insert "turn recordings of lectures, meetings and interviews into text (audio transcription),".

### 3.3 Section 7 "Your content"
**Insertion point:** `#content`, new `<li>` after the "You must have the right to upload it" bullet.

```html
    <li><strong>Recordings.</strong> Audio transcription is for your own study and work. Before you upload a recording you must have the right to make it and to have it processed, including sent to Google Gemini for transcription, and every person in it must know or have agreed, where the law requires. Recording is generally lawful in South Africa where you are a party to the conversation or the people recorded agreed, and the position can differ with the setting; this is not legal advice, so check it for your situation and follow the rules of your institution or employer. By ticking the box on the start screen you confirm that you have this permission. Do not record or upload a conversation you are not part of, or that someone recorded secretly or unlawfully. Do not upload recordings in which children can be heard unless the consent the law requires has been given by a parent, guardian or other competent person. Do not upload recordings that contain health information, or interviews for research, unless everyone in them has consented and, for research, your ethics approval allows the use of a third-party AI service. You are responsible for your recordings and for what you do with a transcript, including who you share it with. The service does not check any of this.</li>
```

### 3.4 Section 8 "AI output can be wrong"
**Insertion point:** `#ai`, add a second-last paragraph and extend the opening list.

- Opening sentence: add "audio transcripts" to the list ("Handwriting transcription, audio transcripts, summaries ...").
- New paragraph:

```html
  <p>An audio transcript can miss words, mishear names, numbers and technical terms, put words in the wrong place or time, give the wrong speaker for a passage, merge or split speakers wrongly, mark passages as unclear, detect the wrong language, or invent text, especially where the sound is poor, people talk over one another or the speech is in a language the AI handles less well. Its quality is lower for some South African languages, such as isiZulu and isiXhosa, than for English. Timestamps can drift by several seconds in a long recording. A transcript is not a verbatim legal record, minutes, a court or disciplinary record or professional advice, and you must check it against the recording before you rely on it, quote it or hand it in.</p>
```

### 3.5 Section 9 "Acceptable use"
**Insertion point:** `#acceptable-use` list, new items after "infringe copyright or anyone's privacy;".

```html
    <li>record people unlawfully or secretly, or use audio transcription to process a recording you were not allowed to make or to share;</li>
    <li>use audio transcription on a recording of children, or on health or research recordings, without the consent or approval described in section 7;</li>
    <li>use a transcript or the speaker labels to identify, track, harass or harm anyone;</li>
```

(The existing "run many background requests at once outside the app's own limits" line already covers trying to get past the audio limits.)

### 3.6 Section 10 "Availability"
**Insertion point:** `#availability`, new paragraph after "Big Study Studio runs."

```html
  <p><strong>Audio transcription.</strong> A recording can be up to 3 hours long, and the app can work on one recording at a time on your device. The app converts it on your device and sends it in parts of about 20 minutes, one after the other. <strong>Keep the page open</strong>: a part that has been sent keeps running on the server even if you close the app, but the next part is sent only when you open the app again, so closing the app pauses the transcription until you return. If you cancel, the part being transcribed at that moment still runs and still uses the day's AI capacity. The service has a daily capacity ceiling for AI work that everyone shares (see Study Studio limits above). A long recording can use a large share of one day's capacity, so a long recording can be refused or paused until the next day when others have used it, and the app shows an estimate and asks you to confirm before it sends anything; the estimate is not a charge, because the service is free. The recording and the finished parts stay on your device, and you can carry on when the server is available again. I do not promise that audio transcription will be available, will finish, or will finish by a certain time. Audio is kept on your device until you delete it, but your browser can remove it earlier (for example if storage runs out or a browser clears unused sites), so keep your own copy of the original recording. How the data is handled is in the <a href="privacy.html#audio">Privacy Policy</a>.</p>
```

### 3.7 Section 11 and others
- Section 11 "Suspension and ending": add to the first bullet "... follow the steps in the Privacy Policy to remove your data, including your recordings and transcripts on this device and in your Drive". Optional.
- Section 14 "Changes": unchanged, the 14-day rule governs this very change. Do not add a waiver. `TERMS_VERSION` bump happens in the release PR (design 15).
- Meta line: same pattern as privacy, `[RELEASE DATE]`.

---

## 4. Browser storage and keys the legal pages must name

Source: design 4.3, 4.4, 6.1, 9.1, 9.2, 9.3, 10(5). `[FLAG]` The design lists no localStorage or sessionStorage key for audio; the suite 07 check ("privacy lists every browser key") must be run when P1a is built, because every new key has to be named (rule in CLAUDE.md: every browser key named).

| Store | Name | Holds | Named in |
|---|---|---|---|
| IndexedDB database | `sth_audio` (localforage, IndexedDB driver only) | `rec:<id>` record (title, file name, duration, language, created, status, `consentAt`, parts, size, fingerprint, speakers, run id); `seg:<id>:<k>` converted audio pieces (the playback copy); `tx:<id>` transcript (segments, languages, gaps, drift); `prep:<id>` conversion checkpoint (piece number, next source offset, fingerprint) | privacy 14 (new bullet, 2.8) |
| IndexedDB database | `sth_jobs`, entries `in:<jobId>` (audio part copy, up to about 7.5 MB each) and the audio group record (`kind 'audio'`, `mode audio_transcribe`, `chain`, members, `ref {recId, n, lang}`) | Copy of the part being sent; run state | privacy 14 (edit of existing `sth_jobs` bullet, 2.8) |
| Persistent storage request | `navigator.storage.persist()` asked once | Asks the browser to keep `sth_audio`; stores nothing itself | privacy 14 (mentioned in the bullet) |
| Web Locks, wake lock | `navigator.locks` per recording id; screen wake lock | In memory only, no storage | not a storage key; one sentence in privacy 2.2 is enough (screen kept on while preparing) [optional] |
| Google Drive appData | `audio` field in `sth-userdata-v1.json` (max 100 summaries `{id, title, durationMs, lang, updated, nSpeakers, bytes}` + `deleted:[{id, at}]` 90 days); hidden `sth-audio-<id>.json` (transcript and speaker names, up to about 900 KB) | Text only, never audio | privacy 2 (rows), 14 Drive (2.8), 5 (Drive row) |
| Knowledge Bay | item "<title> (transcript)" (local `content`; synced as `{audioId}` only, rebuilt from `sth-audio-<id>.json`); long ones as "(part 1 of 2)" | Transcript text with timestamps, labelled as quoted spoken material | privacy 2.2 (Knowledge Bay bullet) |
| Upstash Redis | `sth:job:<id>`, `sth:jobr:<id>` (transcript part, at most 72 h), `sth:jobs:run:audio_transcribe`, `aud:sid:<sid>:<day>` [FLAG name/TTL], reservation counters [FLAG: the admit EVAL INCRBYs reserved units; confirm key name and TTL] | See 2.8 | privacy 14 Redis table |
| Third-party scripts | lamejs (jsDelivr, pinned + hash), mp4box.js (pinned + hash), optional WASM OGG decoder | Load events (IP, browser) | privacy 5 other-services row |
| Not stored | the original file (only read in slices), the access code, any `sth_*` flag | | |

---

## 5. 14-day notice text (in-app banner and email-free announcement, 18 Dec 2026)

Rule: one 14-day notice for FUTURE changes (CLAUDE.md). Audio is a new data category, so the notice is given even though audio is dark until release. Shown only on https://studenttools.jelliapps.com (design, PR #49). Announce about 18 Dec 2026, release no earlier than [NOTICE DATE] + 14 days (1 Jan 2027). The `#upcoming` box and in-app banner that were removed on 26 Nov come back for this, with the same pattern as the v7 notice.

Five lines (banner, also usable as the announcement paragraph; the page carries the link):

```
Coming on [RELEASE DATE]: audio transcription for lectures, meetings and interviews (up to 3 hours).
Your recording is converted on your device and sent in parts through the app's server to Google Gemini; the server keeps no audio.
The recording copy and transcript stay on your device until you delete them; the transcript (not the audio) also syncs to your own Google Drive if you connect it.
Only record and upload audio you have permission for; the Privacy Policy and Terms of Service are updated to say so.
Read the changes now at privacy.html#audio and terms.html#content; if you do not agree, you can stop using the service before [RELEASE DATE].
```

Where it must also appear: the top of privacy.html and terms.html (a dated "What changes on [RELEASE DATE]" box above "In short", or the meta line), because the policies promise notice "on this page, in the Terms of Service and, where possible, in the app". `[FLAG]` the notice text on the pages and in the app must be live for the full 14 days before `AUDIO_RELEASE_MS`; the gate date constant is the only thing that turns audio on, so merging the notice PR early is safe as long as the release date constant stays at 1 Jan 2027 or later.

---

## 6. Inconsistencies between existing legal text and the code/design (flagged, not fixed)

1. **Model name.** `privacy.html` names `gemini-2.5-flash` (Study Studio row, line 208; Gemini row, line 366). The design says it was shut down on 1 Dec 2026 and auto-routed, and the v8.1 pin to `gemini-3.5-flash-lite` is to "make it correct". Until v8.1 ships and the page is edited, the existing text is wrong, and audio text names `gemini-3.5-flash-lite`. The pin and the page edit need to go in the same release or earlier (not part of this notice).
2. **"The server does not keep your files"** (privacy 2 first row, in-short bullet, 5 on Cloud Run) is true for audio only if n8n's binary data mode is memory (design M9(h), unverified). Do not publish "no audio kept" until confirmed.
3. **"No per-user data on the server"** (privacy 2: "No content, and not linked to you or anyone else" for daily counters; section 2 intro "not built to store your name"). The planned per-sign-in counter `aud:sid:<sid>:<day>` is keyed to a sign-in id (the id in the token, "random chain id"). It is not a name, but it is not "not linked to anyone" either. The new row (2.3) says so honestly; the existing sentence applies only to the service-wide counters and should stay limited to them.
4. **Background text says requests continue after you close the app** (privacy summary bullet and `#background`; terms section 10 "so that they keep going after you close the app"). For chained audio runs only the part in progress finishes; the next parts wait for the browser (design 6.2, 11). Added in 2.2 and 3.6; the general statements stay true for the other kinds but should carry "except audio transcription, below" at release.
5. **"If background processing is not available ... the request is sent directly instead"** (privacy summary and `#background`, terms 10). Design 6.6 forbids the direct fallback for audio (members are held). Same fix as item 4.
6. **Pickup list wording.** Privacy lists kinds collected on other devices; audio is excluded (design 6.1, 8). Confirm that no audio entry is written to `sth-jobs-v1.json` (the existing row says the entry holds "the names of your files and sources"; audio must not leak a file name there).
7. **"Files uploaded to Gemini carry their original file name to Google"** (Gemini row). True for the File API (PDFs). Audio goes inline and, per the payload design (5.2), carries no file name. If any title/file name is put in the prompt, this must be updated.
8. **Google keeps no 48-hour copy for audio** (design 10(10)), unlike the existing "Google deletes uploaded Gemini files after 48 hours" row, which stays correct for PDFs.
9. **History is "30 days on every device"**; transcripts are not History and have no expiry (design 9). Existing text "Only the History list ... and the list of background requests expire" in the paragraph after the data table (line 317) needs "and audio transcripts do not expire" or a pointer to the audio rows.
10. **"Nothing is deleted automatically from your browser or Drive when you simply stop using the app"** (section 8): true, but audio adds a case where the browser removes data after a few unused days (Safari 7-day policy, design 9.1). Covered in 2.2; the sentence in section 8 can stay.
11. **Consent record location.** Privacy section 10 says the app keeps the 18+/terms tick "in your browser only". Audio adds a second per-recording tick (`consentAt` in `sth_audio`). Add one sentence in 2.2 or section 10: done in 2.2 (kept on your device; server does not check).
12. **Section 3 says you "agree to it being processed as described" if you upload special personal information.** The new text says not to upload some categories (children, health, research interviews) without consent/approval. These are consistent in spirit but section 3 reads as a blanket acceptance; the audio paragraph says the user is responsible. The owner may want to tighten section 3 for all uploads (not drafted here).
13. **Privacy "Study Studio ... same paid Gemini service and the same age rule"** repeats nothing new for audio; the audio subsection points to section 10 for age. No conflict.
14. **Naming collision:** existing "transcription" language (Transcribe, handwriting, J4) vs the new tool. Text uses "audio transcription"; the existing privacy sentence "a transcription, template or review" in `#background` should become "a handwriting transcription ..." at release to avoid reading as audio. [FLAG: owner call on the UI name.]
15. **Privacy says the sync file is "sth-userdata-v1.json" plus `studio`, `history` fields**; adding `audio` needs the unknown-field passthrough PR (M6) merged first, otherwise old tabs delete the field and the privacy statement "stays until you delete it" would be untrue for those users. Release dependency, not a text change.
16. **Dates.** privacy/terms meta says "Effective 10 December 2026", `TERMS_VERSION = '2026-12-10'` (index.html:4097). At release the version bump forces everyone to tick again; the notice should say so (it does, by implication; the banner could add "you will be asked to accept the updated terms").

Unverified facts used above, in one place: n8n binary mode (2); whether the payload carries no file name or title (7); the final list of pinned libraries and whether a WASM decoder ships; the TTL and name of the per-sign-in counter and reservation keys; Google's retention period for paid-tier prompt logs (not published on the terms page); that Gemini's paid terms apply to audio in the same way as text (inferred; the page does not mention audio); South African recording law summary (kept general on purpose; I did not cite statutes or section numbers in the published text, and a lawyer's check of the "party to the conversation or consent" sentence is advisable); POPIA treatment of children's and special personal information (stated generally, with no section numbers, following design M9(b)(c)).

---

## 7. Summary (10 lines)

1. Drafted paste-ready HTML for privacy.html (in short, new `#audio` subsection, two data-table rows plus a counter row, Gemini/Drive/Upstash/jsDelivr rows, deletion bullet, section 14 Redis/browser/Drive additions) and terms.html (in short, sections 2, 7, 8, 9, 10).
2. Consent: tick-box plus a two-sentence privacy line for the start screen; recommended wording names Google and the people recorded (M9a); the tick is local and not presented as a server check.
3. Gemini paid terms verified 10 Dec 2026: no use of prompts/responses to improve products; limited-time abuse logging with no stated period (unverified); storage in any country; audio not mentioned.
4. Third-party voices, children, and health/research recordings: user duty, consent or ethics approval, general wording only, no statute numbers, not legal advice.
5. Storage the pages must name: IndexedDB `sth_audio` (`rec`, `seg`, `tx`, `prep`), `in:<jobId>` audio part copies in `sth_jobs`, Drive `audio` field plus `sth-audio-<id>.json`, Redis transcript parts (72 h) and a per-sign-in counter; no localStorage key is in the design yet.
6. Terms: permitted use, user warranty of permission, no unlawful recordings, accuracy disclaimer (isiZulu/isiXhosa weaker, timestamp drift), 3 h and shared daily limits, keep the page open, deletion.
7. 14-day notice (5 lines) written for the banner and the 18 Dec announcement; release no earlier than 1 Jan 2027; effective date left as `[RELEASE DATE]`.
8. 16 inconsistencies flagged (not fixed): model name 2.5-flash, "server keeps no files" depends on n8n binary mode, per-sign-in counter vs "not linked to anyone", background "keeps running / direct fallback" wording, History 30-day text, naming collision with J4 "Transcribe".
9. Open items before merge: n8n binary data mode, payload file-name check, TTL and name of audio counters, final pinned-library list, M6 passthrough PR merged before P1c, lawyer glance at the recording-law sentence (optional).
10. Nothing was edited in privacy.html, terms.html or index.html; nothing committed; only this file was written.

### Questions for the owner (3)
1. Tick-box wording: recommended (permission to record and process, sent to Google Gemini, and the people in it know or agreed where the law requires) or your shorter one (permission to record and process, and it goes to Google Gemini)?
2. Do you want a lawyer, or only yourself, to check the South African recording-law sentence in privacy `#audio` and terms section 7 before 18 Dec? I kept it general and cited no statutes.
3. Should the UI call the new tool "Audio transcription" and rename the old one "Handwriting transcription" in the legal text, to end the naming collision, or keep "Transcribe" for both?
