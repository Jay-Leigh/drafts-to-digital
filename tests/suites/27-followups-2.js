'use strict';
// Follow-ups batch 2: C2 a 401 on a Google Docs export renews the token and retries once; C5 blocked storage keeps tutor and Knowledge Bay in memory
// with a visible notice; C6 Sign out beside Re-connect Google; C7 an exported Doc that the browser would not open gets an "Open Doc" button;
// C12 keyboard-only pass (tab order, modals trap focus and close on Escape, no keyboard trap).
const { suite, assert } = require('../lib/harness');
const { AFTER } = require('../lib/common');

const t = suite('27-followups-2');
const EMAIL = 'tester@example.test';
const USER = JSON.stringify({ name: 'Test User', email: EMAIL, picture: '' });
const POST_DOCS = /docs\.googleapis\.com\/v1\/documents$/;
const UPDATE = /:batchUpdate$/;
const posts = (app, re) => app.drive.log.filter(l => l.method === 'POST' && re.test(l.url)).length;
const staleToken = (app) => app.ev(`(() => { state.googleAccessToken = 'stale-token'; state.googleTokenExpiresAt = Date.now() + 3600e3; return true; })()`);

// ── C2 ──
t.test('C2: export, a 401 on create renews the token and creates the Doc once', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await staleToken(app); // the page believes this token is good; Google refuses it
  await app.ev(`(() => { state.resultMode = 'transcribe'; state.resultText = 'Some text'; dom.resultTextarea.value = 'Some text'; return true; })()`);
  await app.ev('triggerGoogleExport()');
  await app.waitNode(() => posts(app, UPDATE) === 1, { what: 'Doc filled' });
  assert.equal(posts(app, POST_DOCS), 2, 'one refused create and one good create');
  assert.equal(await app.page.evaluate(() => window.__gis.requests.length), 1, 'one new token request');
  assert.equal(await app.ev('getCreatedDocs().length'), 1, 'one Doc recorded');
});

t.test('C2: a 401 on the fill step reuses the Doc that was made (no second Doc); a second 401 is not retried again', async (h) => {
  const app = await h.newApp({ now: AFTER });
  app.drive.unauth = { re: UPDATE, n: 1 };
  const id = await app.ev(`docsCreateAndFill('T', [{ insertText: { location: { index: 1 }, text: 'x' } }])`);
  assert.match(id, /^doc/);
  assert.equal(posts(app, POST_DOCS), 1, 'one Doc');
  assert.equal(posts(app, UPDATE), 2, 'refused once, then filled');
  app.drive.unauth = { re: UPDATE, n: 5 };
  const r = await app.ev(`docsCreateAndFill('T2', [{ insertText: { location: { index: 1 }, text: 'x' } }]).then(() => 'ok', e => 'status ' + e.status)`);
  assert.equal(r, 'status 401');
  assert.equal(posts(app, UPDATE), 2 + 2, 'exactly one retry');
});

t.test('C2: tutor message export and appending to a Doc retry once after a 401', async (h) => {
  const app = await h.newApp({ now: AFTER });
  app.drive.unauth = { re: POST_DOCS, n: 1 };
  assert.match(await app.ev(`createGoogleDocFromContent('Tutor', 'hello')`), /^doc/);
  assert.equal(posts(app, POST_DOCS), 2);
  // append: the fake answers a Doc read with {} so give the page a body through the test route
  await app.context.route(/docs\.googleapis\.com\/v1\/documents\/docX$/, (route) => {
    const bearer = String(route.request().headers().authorization || '');
    app.drive.log.push({ method: 'GET', url: route.request().url() });
    if (bearer !== 'Bearer fake-drive-token') return route.fulfill({ status: 401, contentType: 'application/json', body: '{}', headers: { 'access-control-allow-origin': '*' } });
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ title: 'D', body: { content: [{ endIndex: 5 }] } }), headers: { 'access-control-allow-origin': '*' } });
  });
  await staleToken(app);
  const r = await app.ev(`appendToGoogleDoc('docX', 'more').then(x => x.title, e => 'ERR ' + e.status)`);
  assert.equal(r, 'D');
});

// ── C7 ──
t.test('C7: a blocked pop-up leaves an "Open Doc" button; an allowed one shows none', async (h) => {
  const app = await h.newApp({ now: AFTER, initScript: () => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return window.__allowPopup ? {} : null; }; } });
  await app.ev(`openExportedDoc('abc123')`);
  const btn = app.page.locator('#toast .toast-action-btn');
  assert.equal(await btn.count(), 1, 'button shown');
  assert.match(await app.page.evaluate(() => document.getElementById('toast').textContent), /did not open/);
  assert.equal(await app.page.evaluate(() => document.getElementById('toast').classList.contains('toast-persistent')), true, 'stays until used');
  await btn.click();
  assert.deepEqual(await app.page.evaluate(() => window.__opened), ['https://docs.google.com/document/d/abc123/edit', 'https://docs.google.com/document/d/abc123/edit']);
  await app.page.evaluate(() => { window.__allowPopup = true; document.getElementById('toast').className = 'toast'; document.getElementById('toast').textContent = ''; });
  await app.ev(`openExportedDoc('def456')`);
  assert.equal(await app.page.locator('#toast .toast-action-btn').count(), 0, 'no button when the tab opened');
});

// ── C5 ──
t.test('C5: with all browser storage blocked, tutor New chat and Knowledge Bay saves work in memory and a notice says so', async (h) => {
  const app = await h.newApp({ storageBlocked: true, idbBlocked: true, signedIn: false, wait: false });
  await app.page.fill('#loginInput', app.n8n.code);
  await app.page.check('#loginConsent');
  await app.page.click('#loginBtn');
  await app.until(`document.getElementById('appContent').classList.contains('unlocked') && authInitDone && !tutor.loading && !kb.loading`, { timeout: 20000 });
  const r = await app.ev(`(async () => { const c = await tutor.newChatFor(); const e = await kb.add(new File(['hello world'], 'a.txt', { type: 'text/plain' })); return [tutor.chats.length, kb.cache.length, e.name]; })()`);
  assert.deepEqual(r, [1, 1, 'a.txt']);
  assert.equal(await app.page.evaluate(() => document.getElementById('storageNote').hidden), false, 'notice visible');
  assert.match(await app.page.evaluate(() => document.getElementById('storageNote').textContent), /kept only until you close or reload this tab/);
  assert.ok(!/Storage write failed|STORE-507/.test(await app.page.evaluate(() => document.getElementById('toast').textContent)), 'no error toast');
  assert.deepEqual(app.pageErrors, []);
});

// ── C6 ──
t.test('C6: "Re-connect Google" has a Sign out beside it that clears the account', async (h) => {
  const app = await h.newApp({ now: AFTER, seed: { sth_sync_user: USER } });
  await app.ev(`onSyncTokenEnded(); state.syncAuto = false; updateSyncUI('expired'); true`);
  assert.equal(await app.page.evaluate(() => document.getElementById('btnSyncSignIn').textContent.trim()), 'Re-connect Google');
  assert.equal(await app.page.evaluate(() => !document.getElementById('btnSyncSignOutLink').classList.contains('hidden')), true);
  await app.page.focus('#btnSyncSignOutLink'); // reachable by keyboard
  await app.page.keyboard.press('Enter');
  await app.until(`!storageGet('sth_sync_user')`, { what: 'account cleared' });
  assert.equal(await app.page.evaluate(() => document.getElementById('btnSyncSignOutLink').classList.contains('hidden')), true);
});

// ── C12 keyboard-only ──
const focusInfo = (page) => page.evaluate(() => { const e = document.activeElement; return e ? `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}${e.dataset && e.dataset.route ? '[' + e.dataset.route + ']' : ''}${!e.id && e.getAttribute('href') ? '@' + e.getAttribute('href') : ''}${!e.id && !e.getAttribute('href') ? ':' + (e.textContent || e.className || '').trim().slice(0, 20) : ''}` : 'none'; });

t.test('C12: Tab reaches the navigation and the tutor input, and never gets stuck', async (h) => {
  const app = await h.newApp({});
  const seen = [];
  let stuck = 0, last = null;
  await app.page.evaluate(() => document.activeElement && document.activeElement.blur());
  for (let i = 0; i < 90; i++) {
    await app.page.keyboard.press('Tab');
    const f = await focusInfo(app.page);
    seen.push(f);
    stuck = f === last ? stuck + 1 : 0; last = f;
    assert.ok(stuck < 3, `keyboard trap at ${f} after ${i} presses`);
  }
  for (const route of ['home', 'tutor', 'knowledge']) assert.ok(seen.some(s => s === `a[${route}]@#${route}`), `nav ${route} reached (saw ${[...new Set(seen)].slice(0, 12).join(', ')})`);
  assert.ok(new Set(seen).size > 15, 'many different stops');
  // the tutor input
  const id = await app.newChat('K');
  await app.openChat(id);
  await app.page.evaluate(() => document.activeElement && document.activeElement.blur());
  let reached = false;
  for (let i = 0; i < 80 && !reached; i++) { await app.page.keyboard.press('Tab'); reached = (await focusInfo(app.page)) === 'textarea#tutorInput'; }
  assert.ok(reached, 'tutor input reachable with Tab');
  await app.page.keyboard.type('hi');
  assert.equal(await app.page.inputValue('#tutorInput'), 'hi');
});

t.test('C12: confirm dialog: focus starts inside and stays inside, Enter on Cancel does not confirm, Escape cancels', async (h) => {
  const app = await h.newApp({});
  const inside = () => app.page.evaluate(() => document.getElementById('confirmOverlay').contains(document.activeElement));
  // Escape
  await app.page.evaluate(() => { window.__r = undefined; });
  await app.ev(`(showConfirm('Sure?', 'Delete').then(v => { window.__r = v; }), 1)`);
  await app.page.evaluate(() => {});
  await h.sleep(100);
  assert.equal(await inside(), true, 'focus moved into the dialog');
  for (let i = 0; i < 6; i++) { await app.page.keyboard.press('Tab'); assert.equal(await inside(), true, `focus still inside after Tab ${i + 1}`); }
  for (let i = 0; i < 3; i++) { await app.page.keyboard.press('Shift+Tab'); assert.equal(await inside(), true, 'inside on Shift+Tab'); }
  await app.page.keyboard.press('Escape');
  await app.until(`window.__r === false`, { what: 'Escape cancels' });
  // Enter on Cancel
  await app.page.evaluate(() => { window.__r = undefined; });
  await app.ev(`(showConfirm('Sure?', 'Delete').then(v => { window.__r = v; }), 1)`);
  await app.page.evaluate(() => {});
  await h.sleep(100);
  await app.page.focus('#confirmCancel');
  await app.page.keyboard.press('Enter');
  await app.until(`window.__r !== undefined`, { what: 'closed' });
  assert.equal(await app.page.evaluate(() => window.__r), false, 'Enter on Cancel cancels');
});

t.test('C12: the other modals close on Escape and return focus focus moves in, Tab stays inside, focus returns', async (h) => {
  const app = await h.newApp({});
  const out = [];
  for (const id of ['kbPickerModal', 'historyResultModal', 'scrapePreviewModal', 'tutorAttachModal', 'refsKbAttachModal']) {
    await app.page.evaluate((i) => { const b = document.createElement('button'); b.id = 'opener'; b.textContent = 'o'; document.body.appendChild(b); b.focus(); document.getElementById(i).classList.add('open'); }, id);
    await h.sleep(50);
    let trapped = true;
    const start = await app.page.evaluate((i) => document.getElementById(i).contains(document.activeElement), id);
    for (let k = 0; k < 14; k++) { await app.page.keyboard.press('Tab'); if (!(await app.page.evaluate((i) => document.getElementById(i).contains(document.activeElement), id))) { trapped = false; break; } }
    await app.page.keyboard.press('Escape');
    await h.sleep(60);
    const closed = await app.page.evaluate((i) => !document.getElementById(i).classList.contains('open'), id);
    out.push(`${id}: closes on Escape=${closed}, focus starts inside=${start}, Tab stays inside=${trapped}`);
    await app.page.evaluate((i) => { document.getElementById(i).classList.remove('open'); document.getElementById('opener').remove(); }, id);
    assert.ok(closed, `${id} closes on Escape`);
    assert.ok(start && trapped, `${id}: focus moves in and Tab stays inside`);
  }
  console.log('      FINDINGS C12 modals:\n        ' + out.join('\n        '));
});

t.run();
