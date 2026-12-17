# Requirements baseline for web projects (reusable)

Status: DRAFT 17 Dec 2026. Not legal advice: every legal item needs an outside check before it is relied on.
Origin: a 29 s Instagram reel ("20 things to ask Claude so your site doesn't get sued", creator niki.aroca). Only the on-screen list was read (frames); no spoken transcript was captured (no Whisper key), so nothing below depends on what was said. The reel is a prompt for the list; every item here is checked against this app and South African law, not taken on trust.
How to use: copy section 2 into a new project's plan, mark each row, keep evidence links. Re-run the checks at every release.

## 1. The reel's 20 items, checked against Student Tools Hub (17 Dec 2026)

| # | Item (on screen, with approx. time) | Needed for us? | Status | Action |
|---|---|---|---|---|
| 1 | Privacy policy (~0:05) | Yes (POPIA) | Have: privacy.html, 14-day notice rule | Keep in sync with every feature (audio text is drafted) |
| 2 | Terms and conditions (~0:05) | Yes | Have: terms.html, TERMS_VERSION gate | Same |
| 3 | Cookie policy (~0:08) | Only if cookies are set | N/A: site sets no cookies (stated in privacy); browser storage is listed per key | Keep the statement true; add a policy before any cookie |
| 4 | Cookie consent (~0:08) | Only with non-essential cookies or trackers | N/A today | Needed if analytics/ads are added |
| 5 | Refund policy (~0:08) | Only when charging | N/A: free; terms promise no charge without agreement | Write before commercialising (plus CPA and ECTA review) |
| 6 | Form consent (~0:11) | Yes | Partly: consent tick-boxes for AI runs and jobs; sign-in consent | Every form that sends data must state purpose and link privacy; audio consent is drafted |
| 7 | Only necessary data (~0:11) | Yes (POPIA minimality) | Have by design: files processed, not stored; Drive sync in the user's own Drive | Re-check per feature in its design doc |
| 8 | Analytics tracking (~0:11) | Optional | None, none planned | If added: privacy-friendly, disclosed, consent where required |
| 9 | Third-party embeds (~0:14) | Yes | Named in privacy: Google Fonts, Google Identity Services, jsDelivr, cdnjs, Tailwind CDN | Gap: Tailwind Play CDN is not meant for production and has no SRI; decide on compiled CSS or self-hosted fonts (owner; conflicts with "no build") |
| 10 | Accessibility (~0:14) | Yes (public service, students) | axe-core on live pages: privacy 0, terms 0, app 2 issues | See 12 and the zoom rule below |
| 11 | Alt text (~0:17) | Yes | 5 static images all have alt | Check images generated at runtime (infographics) |
| 12 | Colour contrast (~0:17) | Yes | axe: 2 nodes fail on the app page | Fix (follow-up C11) |
| 13 | Keyboard-friendly forms (~0:17) | Yes | Escape now closes modals (PR #55); full keyboard pass not done | One manual pass (C12) |
| 14 | Clear button labels (~0:20) | Yes | axe button-name passes; 88 aria-labels | Keep in review checklist |
| 15 | Remove fake reviews (~0:20) | Yes | None present | Rule: never add invented testimonials or ratings |
| 16 | Unsupported claims (~0:20) | Yes | Needs a copy audit ("100%", "never", "not kept") | C13; we already hold back "audio is not kept" until measured |
| 17 | Business details (~0:23) | Yes if selling; good practice anyway | Contact email only; no postal address and no Information Officer registration (owner decision) | Revisit when commercialising (ECTA supplier details) |
| 18 | Image copyright (~0:23) | Yes | Own logo; libraries are MIT/Apache; fonts are open | Add a third-party notices page; check each licence (lamejs is believed LGPL: verify before relying) (C14) |
| 19 | Applicable local laws (~0:26) | Yes | POPIA, ECTA, Consumer Protection Act, Copyright Act, RICA and recording rules for audio | Outside legal check before the audio notice |
| 20 | Other legal risks (~0:26) | Yes | 18+ only (Gemini terms), AI output disclaimer, breach notification (POPIA s22), data-subject requests | Keep a one-page incident and requests procedure (C15) |

Accessibility findings (live site, axe-core 4.10.2, WCAG 2.0/2.1 A and AA, mobile viewport):
- `meta-viewport` (critical): zooming is disabled on the app page. Rule: never disable zoom.
- `color-contrast` (serious): 2 elements.

## 2. Baseline for any new project (copy and tick)

Legal and trust
- [ ] Privacy policy, terms, contact route, last-updated date, versioned acceptance; 14-day notice rule for changes (our rule).
- [ ] Policy lists every third party that sees a visitor (fonts, CDNs, sign-in, AI provider, hosting) and every browser storage key.
- [ ] Cookies: none, or a policy plus consent for non-essential ones.
- [ ] Each form or upload: purpose, what is sent, who receives it, a consent tick where needed.
- [ ] Data minimisation: collect only what the feature needs; document retention (hours or days, with the real mechanism).
- [ ] Claims: nothing absolute ("never kept", "100% private") unless measured and recorded; no fake reviews.
- [ ] Age rule stated and enforced where a provider's terms require it.
- [ ] Jurisdiction check: POPIA, ECTA, CPA, Copyright, recording or interception rules; outside legal check on consent wording.
- [ ] Business details and refund policy before any payment.
- [ ] Third-party notices: library names, versions, licences.

Security and cost
- [ ] Secrets never in the repo or chat; keys in environment or credential stores; rotation procedure written.
- [ ] External scripts pinned to an exact version with SRI, from a small allowed host list.
- [ ] Server endpoints authenticate before reading bodies; size and rate limits; spend ceilings with a kill switch.
- [ ] Output sanitised before it is rendered (Markdown, SVG, HTML).
- [ ] Incident procedure: who is told, within what time, what is logged without storing user content.

Accessibility and quality
- [ ] axe-core (WCAG 2.1 AA) run on every page at a phone width: zero serious or critical.
- [ ] Zoom allowed; contrast 4.5:1 text, 3:1 large text and controls; focus visible; Escape and Tab work in every dialog.
- [ ] Alt text for images, including generated ones; buttons have text or aria-label; forms have labels.
- [ ] Reduced-motion respected; touch targets at least 44 px.

Process
- [ ] Stages: align, adversarial review of risky parts, build in small diffs, targeted tests, owner test, owner merge.
- [ ] Every feature adds or updates its legal text and its test in the same PR or the announced one.
- [ ] Release checklist: notice period done, rollback written, monitoring watched for 3 days.

## 3. Proposed follow-ups from this audit (owner decides)
- C11 accessibility: allow zoom, fix the 2 contrast failures, re-run axe (small PR, with a test that runs axe on the app page).
- C12 one manual keyboard pass over every dialog and form.
- C13 copy audit of absolute claims on the app, privacy and terms.
- C14 third-party notices page and licence check (including lamejs before the audio release).
- C15 one-page incident and data-request procedure in the runbook.
- Owner decision: Tailwind Play CDN versus compiled CSS (supply-chain and production-use risk against the no-build rule).
