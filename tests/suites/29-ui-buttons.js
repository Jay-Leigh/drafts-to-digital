'use strict';
// UI guard: no action control looks like a text link. Loads each main view and asserts that no visible <button> / [role=button] is underlined text on a
// transparent background with no border (the "link look"). Offenders are listed with their view, selector and text. Also checks the Studio "+ Add a source"
// button has a border or a background and keeps a 44 px touch target. Set DUMP=1 to print every visible text-only borderless button (audit helper).
const { suite, assert } = require('../lib/harness');
const { noHScroll, fx, AFTER } = require('../lib/common');

const t = suite('29-ui-buttons');
const kbs = () => [fx.kbItem('guide.txt', { tokens: 300, id: 'k_guide' }), fx.kbItem('book.pdf', { tokens: 600, pages: 6, id: 'k_book' })];

// runs in the page: the visible action controls that look like a link
function scan(dump) {
  const out = [];
  const clear = (c) => !c || c === 'transparent' || /rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(c);
  const sel = (e) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : ''));
  for (const e of document.querySelectorAll('button, [role="button"]')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (e.checkVisibility && !e.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) continue;
    if (e.closest('[aria-hidden="true"], [inert], .modal-overlay:not(.open):not(.active)')) continue;
    const txt = (e.textContent || '').trim().replace(/\s+/g, ' ');
    const noBorder = ['Top', 'Right', 'Bottom', 'Left'].every(s => !parseFloat(cs['border' + s + 'Width']) || cs['border' + s + 'Style'] === 'none' || clear(cs['border' + s + 'Color']));
    const flat = clear(cs.backgroundColor) && cs.backgroundImage === 'none' && noBorder;
    const underline = (cs.textDecorationLine || '').includes('underline');
    if (flat && underline && txt) out.push({ sel: sel(e), text: txt.slice(0, 40), why: 'underlined' });
    else if (dump && flat && txt.length > 2 && !e.querySelector('svg')) out.push({ sel: sel(e), text: txt.slice(0, 40), why: 'flat text' });
  }
  return out;
}

async function check(app, label, dump = !!process.env.DUMP) {
  const found = await app.page.evaluate(scan, dump);
  if (dump) for (const f of found) console.log(`  [${label}] ${f.why}: ${f.sel} "${f.text}"`);
  const bad = found.filter(f => f.why === 'underlined');
  assert.deepEqual(bad, [], `${label}: action controls styled as links: ${JSON.stringify(bad)}`);
}

for (const width of [1280, 390, 320]) {
  t.test(`${width}px: no action control looks like a text link (home, tutor, studio + picker, Knowledge Bay, tools, history, audio)`, async (h) => {
    const app = await h.newApp({ width, height: 800, now: AFTER, v: 9, initScript: 'window.__sthAudioTest = {on: true};' });
    await app.seedKb(kbs());
    for (const [hash, label] of [['#home', 'home'], ['#tutor', 'tutor landing'], ['#knowledge', 'Knowledge Bay'], ['#reference', 'reference'],
      ['#transcribe', 'handwriting transcription'], ['#template', 'template'], ['#reviewer', 'reviewer']]) {
      await app.goto(hash);
      await h.sleep(450);
      await check(app, label);
    }
    await app.goto('#audio');
    await app.until(`state.currentRoute === 'audio'`, { what: 'audio view' });
    await h.sleep(300);
    await check(app, 'audio');
    // PDF tool: only when the route exists in the page under test
    if (await app.ev(`!!document.getElementById('viewPdf')`)) { await app.goto('#pdf'); await h.sleep(450); await check(app, 'pdf'); }
    // Study Studio and its picker
    await app.goto('#studio');
    await app.until(`state.currentRoute === 'studio' && studio.wired`);
    await h.sleep(300);
    await check(app, 'studio');
    await app.page.evaluate(() => document.getElementById('studioTabSources').click());
    await check(app, 'studio sources');
    const b = await app.page.evaluate(() => {
      const e = document.getElementById('studioAddBtn'), cs = getComputedStyle(e), r = e.getBoundingClientRect();
      const clear = (c) => !c || c === 'transparent' || /,\s*0\)/.test(c);
      return { bw: parseFloat(cs.borderTopWidth), bs: cs.borderTopStyle, bg: cs.backgroundColor, h: r.height, w: r.width, deco: cs.textDecorationLine, hasBorder: parseFloat(cs.borderTopWidth) > 0 && cs.borderTopStyle !== 'none', hasBg: !clear(cs.backgroundColor) };
    });
    assert.ok(b.hasBorder || b.hasBg, `+ Add a source has a border or a background (${JSON.stringify(b)})`);
    assert.ok(!b.deco.includes('underline'), 'not underlined');
    assert.ok(b.h >= 43.5 || width >= 1024, `touch target height ${b.h}`);
    assert.ok(b.h >= 35.5, `height ${b.h}`);
    const head = await app.page.evaluate(() => { const e = document.getElementById('studioAddBtn'), p = e.closest('.studio-panel-head').getBoundingClientRect(), r = e.getBoundingClientRect(); return { right: r.right <= p.right + 1, left: r.left >= p.left - 1 }; });
    assert.deepEqual(head, { right: true, left: true }, 'the button stays inside the Sources panel header');
    await app.page.click('#studioAddBtn');
    await app.page.waitForSelector('#studioAddModal.open');
    await check(app, 'studio picker');
    await app.page.keyboard.press('Escape');
    // History panel
    await app.goto('#home');
    await h.sleep(300);
    await app.page.click('#historyBtn');
    await app.until(`document.getElementById('historyPanel').classList.contains('open')`);
    await h.sleep(300);
    await check(app, 'history');
    assert.equal(await app.ev(noHScroll), true, 'no sideways scroll');
    assert.deepEqual(app.pageErrors, []);
  });
}

// states that need a server answer or a modal to be seen: the same classes the page uses, put in place and scanned
t.test('CSS probe: the classes of rarely shown action controls are not link-look (error "Copy details", modal Close/Cancel, ghost buttons, sidebar buttons, Clear all)', async (h) => {
  const app = await h.newApp({ now: AFTER });
  await app.goto('#home');
  await h.sleep(300);
  const found = await app.page.evaluate((scanSrc) => {
    const scan = eval('(' + scanSrc + ')');
    const box = document.createElement('div');
    box.id = 'probeBox';
    box.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;background:#fff;width:300px';
    box.innerHTML = '<span class="chat-error-code">Code 1<button type="button" class="btn-secondary-sm">Copy details</button></span>' +
      '<button class="btn-secondary-sm">Cancel</button><button class="btn-secondary-sm is-danger">Clear All</button>' +
      '<button class="refs-panel-btn ghost">Cancel</button><button class="btn-secondary-sm sync-link-btn">Sign out</button>' +
      '<button class="btn-secondary-sm ml-auto">Start Over</button><button class="error-copy-btn">Copy details</button>';
    document.body.appendChild(box);
    const out = scan(false).concat([]);
    const flat = [...box.querySelectorAll('button')].filter(b => { const c = getComputedStyle(b); return (c.backgroundColor === 'rgba(0, 0, 0, 0)') && !parseFloat(c.borderTopWidth); }).map(b => b.className);
    const small = [...box.querySelectorAll('.btn-secondary-sm')].map(b => b.getBoundingClientRect().height);
    box.remove();
    return { out, flat, small };
  }, scan.toString());
  assert.deepEqual(found.out, [], 'no underlined flat button among the probes');
  assert.deepEqual(found.flat, [], 'every probe has a border or a background');
  assert.ok(found.small.every(x => x >= 32), 'height at least 32px: ' + found.small);
});

t.run();
