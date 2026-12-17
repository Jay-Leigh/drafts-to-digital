'use strict';
// The compiled stylesheet: index.html links tailwind.css, the file is served with status 200 and applies, and the page no longer asks the Tailwind CDN for anything.
const fs = require('fs');
const path = require('path');
const { suite, assert } = require('../lib/harness');

const t = suite('22-tailwind');
const PAGE = process.env.PAGE || path.join(__dirname, '..', '..', 'index.html');

t.test('index.html links tailwind.css and never references the Tailwind CDN', async () => {
  const html = fs.readFileSync(PAGE, 'utf8');
  assert.ok(/<link[^>]+rel="stylesheet"[^>]+href="tailwind\.css"/.test(html), 'link to tailwind.css missing');
  assert.ok(!/cdn\.tailwindcss\.com/.test(html), 'index.html still mentions cdn.tailwindcss.com');
  assert.ok(!/tailwind\.config\s*=/.test(html), 'inline tailwind.config is still there');
});

t.test('tailwind.css loads (200) from the local server and its rules apply', async (h) => {
  const app = await h.newApp({});
  const status = await app.page.evaluate(async () => (await fetch('tailwind.css')).status);
  assert.equal(status, 200);
  const r = await app.page.evaluate(() => {
    const sheet = [...document.styleSheets].find(s => /tailwind\.css$/.test(s.href || ''));
    const el = document.createElement('div');
    el.className = 'hidden bg-accent';
    document.body.appendChild(el);
    const cs = getComputedStyle(el);
    const out = { loaded: !!sheet && sheet.cssRules.length > 0, display: cs.display, bg: cs.backgroundColor };
    el.remove();
    return out;
  });
  assert.ok(r.loaded, 'stylesheet not loaded or empty');
  assert.equal(r.display, 'none');
  assert.equal(r.bg, 'rgb(44, 95, 45)');
  assert.ok(!app.blocked.some(u => /tailwindcss\.com/.test(u)), 'a request went to the Tailwind CDN');
  assert.deepEqual(app.pageErrors, []);
});

t.run();
