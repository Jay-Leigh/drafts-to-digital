'use strict';
// Domain move, PR 1: the "we're moving" banner and the back-up dialog on the OLD address, and the restore hint on the NEW one. The host is forced with the test
// hook window.__sthMoveTest = { host } (the harness serves on 127.0.0.1, so without it nothing shows). The clock is the harness's fake clock (`now`).
// Covers: banner on the old host only, dismiss for the session (kept on reload, back in a new session), no dismiss in the last 48 hours and after the switch,
// back-up with sync on (full sync, checklist confirmed from the Drive file), sync off (connect, then the same), running job warning, Escape and focus,
// the new address's hint, and no horizontal scroll at 390 px.
const { suite, assert, FakeDrive } = require('../lib/harness');
const { connectDrive, studioItem, noHScroll, fx } = require('../lib/common');

const t = suite('19-move-banner');
const SWITCH = Date.parse('2026-12-17T00:00:00+02:00');
const DAY = 86400e3;
const OLD = 'jay-leigh.github.io', NEW = 'studenttools.jelliapps.com';
const host = (h) => `window.__sthMoveTest = { host: ${JSON.stringify(h)} };`;
const app$ = (h, host_, o = {}) => h.newApp({ now: SWITCH - 5 * DAY, initScript: host(host_), ...o });
const bannerShown = (app) => app.ev(`!document.getElementById('moveBanner').hidden`);
const closeShown = (app) => app.ev(`!document.getElementById('moveBannerClose').hidden`);
const modalOpen = (app) => app.ev(`document.getElementById('moveModal').classList.contains('open')`);
const bodyText = (app) => app.ev(`document.getElementById('moveModalBody').textContent`);
const rows = (app) => app.page.evaluate(() => [...document.querySelectorAll('#moveModalBody .move-list li')].map(li => ({ ok: !!li.querySelector('.move-tick:not(.is-warn)'), text: li.textContent.replace(/\s+/g, ' ').trim() })));
const doneUi = (app) => app.until(`!!document.querySelector('#moveModalBody .move-list')`, { what: 'checklist', timeout: 20000 });

t.test('banner shows on the old host, with the date, the button and a dismiss button', async (h) => {
  const app = await app$(h, OLD);
  await app.until(`!document.getElementById('moveBanner').hidden`, { what: 'banner' });
  const text = await app.ev(`document.getElementById('moveBannerText').textContent`);
  assert.match(text, /We're moving to studenttools\.jelliapps\.com on 17 December 2026\./);
  assert.match(text, /your saved items only travel via Google Drive sync\. Then sign in again on the new address\./);
  assert.equal(await closeShown(app), true);
  assert.equal(await app.ev(`document.getElementById('moveBannerBtn').textContent`), 'Back up now');
  assert.equal(await app.ev(`document.getElementById('btnMoveBackup').classList.contains('hidden')`), false, 'the sync area has its own way in');
  assert.deepEqual(app.pageErrors, []);
});

t.test('no banner on other hosts (localhost, the new host)', async (h) => {
  for (const hostName of [null, NEW, 'example.test']) {
    const app = await h.newApp({ now: SWITCH - 5 * DAY, ...(hostName ? { initScript: host(hostName) } : {}) });
    await h.sleep(300);
    assert.equal(await bannerShown(app), false, `hidden on ${hostName || '127.0.0.1'}`);
    assert.equal(await app.ev(`document.getElementById('btnMoveBackup').classList.contains('hidden')`), true);
  }
});

t.test('dismiss lasts the session (also after a reload) and the banner is back in a new session', async (h) => {
  const app = await app$(h, OLD);
  await app.until(`!document.getElementById('moveBanner').hidden`);
  await app.page.click('#moveBannerClose');
  assert.equal(await bannerShown(app), false);
  assert.equal(await app.page.evaluate(() => sessionStorage.getItem('sth_move_dismissed')), '1');
  await app.page.reload();
  await app.ready();
  await h.sleep(300);
  assert.equal(await bannerShown(app), false, 'same session: still dismissed');
  const next = await app$(h, OLD);
  await next.until(`!document.getElementById('moveBanner').hidden`, { what: 'banner in a new session' });
});

t.test('dismiss blocked by sessionStorage is harmless', async (h) => {
  const app = await app$(h, OLD, { initScript: `${host(OLD)} Storage.prototype.setItem = new Proxy(Storage.prototype.setItem, { apply(t, th, a) { if (a[0] === 'sth_move_dismissed') throw new Error('blocked'); return Reflect.apply(t, th, a); } });` });
  await app.until(`!document.getElementById('moveBanner').hidden`);
  await app.page.click('#moveBannerClose');
  assert.equal(await bannerShown(app), false, 'hidden for this page even when it cannot be remembered');
  assert.deepEqual(app.pageErrors, []);
});

t.test('last 48 hours and after the switch: not dismissible', async (h) => {
  for (const [label, now] of [['24 h before', SWITCH - DAY], ['47 h before', SWITCH - 47 * 3600e3], ['1 h after', SWITCH + 3600e3]]) {
    const app = await app$(h, OLD, { now });
    await app.until(`!document.getElementById('moveBanner').hidden`, { what: `banner ${label}` });
    assert.equal(await closeShown(app), false, `${label}: no dismiss button`);
    await app.ev(`document.getElementById('moveBannerClose').click()`);
    assert.equal(await bannerShown(app), true, `${label}: still shown`);
  }
  const early = await app$(h, OLD, { now: SWITCH - 49 * 3600e3 });
  await early.until(`!document.getElementById('moveBanner').hidden`);
  assert.equal(await closeShown(early), true, '49 h before: dismissible');
});

t.test('the 48-hour mark arrives while the page is open: the dismiss button goes', async (h) => {
  const app = await app$(h, OLD, { now: SWITCH - 49 * 3600e3 });
  await app.until(`!document.getElementById('moveBanner').hidden`);
  assert.equal(await closeShown(app), true);
  await app.advance(2 * 3600e3, { step: 30 * 60e3, pause: 5 });
  await app.until(`document.getElementById('moveBannerClose').hidden`, { what: 'dismiss gone' });
});

t.test('Back up now with sync on: full sync, checklist with counts and ticks confirmed from the Drive file, Escape closes and focus returns', async (h) => {
  const drive = new FakeDrive();
  const app = await app$(h, OLD, { drive });
  await app.seedKb([fx.kbItem('a.txt', { tokens: 100, id: 'k_a' }), fx.kbItem('b.txt', { tokens: 100, id: 'k_b' })]);
  await app.seedItems([studioItem('mindmap', { id: 'item_mm1' })]);
  await app.ev(`saveToHistory('template', 'Some result text', ['essay.docx'])`);
  await connectDrive(app);
  await app.until(`!document.getElementById('moveBanner').hidden`);
  await app.page.focus('#moveBannerBtn');
  await app.page.click('#moveBannerBtn');
  await app.until(`document.getElementById('moveModal').classList.contains('open')`);
  assert.equal(await app.ev(`document.getElementById('moveModal').contains(document.activeElement)`), true, 'focus moves into the dialog');
  assert.equal(await app.ev(`document.getElementById('moveModalGo').textContent`), 'Back up now');
  assert.equal(await app.ev(`document.getElementById('moveBanner').closest('[inert]') !== null || document.getElementById('moveBanner').hasAttribute('inert')`), true, 'the page behind is inert');
  await app.page.click('#moveModalGo');
  await doneUi(app);
  const r = await rows(app);
  assert.deepEqual(r.map(x => x.text.replace(/^\u2713\s*/, '').replace(/\s*\d+$/, '')), ['Knowledge Bay items', 'Tutor chats', 'Study aids', 'History entries']);
  assert.ok(r.every(x => x.ok), `all ticked: ${JSON.stringify(r)}`);
  assert.match(r[0].text, /2$/);
  assert.match(r[2].text, /1$/);
  assert.match(r[3].text, /1$/);
  const file = drive.json(drive.byName('sth-userdata-v1.json')[0].id);
  assert.equal(file.kbItems.length, 2, 'what the checklist says is in the Drive file');
  assert.match(await bodyText(app), /Background jobs running: 0/);
  assert.match(await bodyText(app), /studenttools\.jelliapps\.com/);
  assert.match(await bodyText(app), /sign in with your access code and reconnect Google to restore/);
  assert.equal(await app.ev(`document.querySelector('#moveModalBody a').href`), 'https://studenttools.jelliapps.com/');
  await app.page.keyboard.press('Escape');
  assert.equal(await modalOpen(app), false);
  assert.equal(await app.ev(`document.activeElement && document.activeElement.id`), 'moveBannerBtn', 'focus returns to the button');
  assert.equal(await app.ev(`document.querySelectorAll('[inert]').length`), 0, 'nothing left inert');
  assert.deepEqual(app.pageErrors, []);
});

t.test('a count not fully in Drive is flagged, not ticked', async (h) => {
  const drive = new FakeDrive();
  const app = await app$(h, OLD, { drive });
  await connectDrive(app);
  await app.seedKb([fx.kbItem('a.txt', { tokens: 100, id: 'k_a' })]);
  await app.ev(`clearTimeout(state.driveSyncTimer)`);
  await app.page.click('#btnMoveBackup');
  // the push goes through, but the file read back is an older copy: the dialog must not claim the tick
  await app.ev(`(() => { const real = driveReadSyncFile; window.__fake = true; driveReadSyncFile = async (...a) => { const d = await real(...a); return { ...d, kbItems: [] }; }; })()`).catch(() => {});
  await app.page.click('#moveModalGo');
  await doneUi(app);
  const r = await rows(app);
  assert.equal(r[0].ok, false);
  assert.match(r[0].text, /0 of 1/);
});

t.test('sync off: the dialog explains and connects Google, then runs the first push and shows the checklist', async (h) => {
  const drive = new FakeDrive();
  const app = await app$(h, OLD, { drive });
  await app.seedKb([fx.kbItem('a.txt', { tokens: 100, id: 'k_a' })]);
  await app.until(`!!state.driveSyncClient`, { what: 'Google client', timeout: 20000 });
  await app.page.click('#moveBannerBtn');
  assert.match(await bodyText(app), /Sync is off/);
  assert.equal(await app.ev(`document.getElementById('moveModalGo').textContent`), 'Connect Google and back up');
  await app.page.click('#moveModalGo');
  await doneUi(app);
  assert.equal(await app.ev(`!!state.driveSyncToken`), true, 'connected');
  const r = await rows(app);
  assert.ok(r[0].ok && /1$/.test(r[0].text));
  assert.equal(drive.json(drive.byName('sth-userdata-v1.json')[0].id).kbItems.length, 1);
});

t.test('sync off and the Google window is refused: a clear message, nothing claimed, and it can be tried again', async (h) => {
  const app = await app$(h, OLD);
  await app.until(`!!state.driveSyncClient`, { timeout: 20000 });
  await app.page.click('#moveBannerBtn');
  await app.ev(`requestSyncToken = () => Promise.reject(new Error('refused'))`).catch(() => {});
  await app.page.click('#moveModalGo');
  await app.until(`!!document.querySelector('#moveModalBody .move-warn[role="alert"]')`, { what: 'failure note' });
  assert.match(await bodyText(app), /nothing was backed up/);
  assert.equal(await app.ev(`document.getElementById('moveModalGo').disabled`), false);
});

t.test('a running job is named and warned about; the backup still runs', async (h) => {
  const app = await app$(h, OLD);
  await connectDrive(app);
  await app.ev(`jobs.recs.set('j_move1', { v: 1, id: 'j_move1', kind: 'tutor', mode: 'tutor', state: 'running', label: 'Biology chat', createdAt: Date.now(), ref: { chatId: 'c1', msgId: 'm1' } })`);
  await app.page.click('#btnMoveBackup');
  const before = await bodyText(app);
  assert.match(before, /Background jobs running: 1/);
  assert.match(before, /still running\. Wait for it to finish before the move/);
  await app.page.click('#moveModalGo');
  await doneUi(app);
  assert.match(await bodyText(app), /Background jobs running: 1/);
  assert.match(await bodyText(app), /Wait for it to finish/);
  assert.equal(await app.ev(`document.getElementById('moveModalGo').disabled`), false, 'not blocked');
});

t.test('new host: the restore hint shows when the library is empty and Google is not connected, not otherwise', async (h) => {
  const app = await app$(h, NEW);
  await app.until(`!document.getElementById('moveRestoreHint').classList.contains('hidden')`, { what: 'hint' });
  assert.equal(await app.page.isVisible('#moveRestoreHint'), true);
  assert.equal(await app.page.textContent('#moveRestoreHint'), 'Reconnect Google to restore your library');
  assert.equal(await bannerShown(app), false);
  assert.equal(await app.ev(`document.getElementById('btnMoveBackup').classList.contains('hidden')`), true);
  await app.seedKb([fx.kbItem('a.txt', { tokens: 100, id: 'k_a' })]);
  await app.ev(`moveRefresh()`);
  assert.equal(await app.ev(`document.getElementById('moveRestoreHint').classList.contains('hidden')`), true, 'a library on the device: no hint');
  const connected = await app$(h, NEW);
  await connectDrive(connected);
  assert.equal(await connected.ev(`document.getElementById('moveRestoreHint').classList.contains('hidden')`), true, 'connected: no hint');
  const plain = await h.newApp({ now: SWITCH - 5 * DAY });
  await h.sleep(300);
  assert.equal(await plain.ev(`document.getElementById('moveRestoreHint').classList.contains('hidden')`), true, 'other hosts: no hint');
});

t.test('390 px: no horizontal scroll with the banner and the dialog open', async (h) => {
  const app = await app$(h, OLD, { width: 390, height: 780 });
  await app.until(`!document.getElementById('moveBanner').hidden`);
  assert.equal(await app.ev(noHScroll), true, 'banner');
  await app.ev(`openMoveModal()`);
  assert.equal(await app.ev(noHScroll), true, 'dialog');
  assert.equal(await app.page.isVisible('#moveModalGo'), true);
});

t.run();
