'use strict';
// axe-core 4.10.2 (wcag2a, wcag2aa, wcag21aa) at 390x844: no serious or critical violation on the views reachable without extra data, and pinch zoom is not disabled.
// axe is fetched once into tests/.cache; the tests skip with a message when it cannot be fetched. The real Tailwind build is needed for true colours; without it the colour check is skipped.
const fs = require('fs');
const path = require('path');
const { suite, assert } = require('../lib/harness');
const vendor = require('../lib/vendor');

const t = suite('23-a11y-axe');
const VIEWS = [['#home', 'home'], ['#tutor', 'tutor landing'], ['#studio', 'Study Studio'], ['#knowledge', 'Knowledge Bay'], ['#transcribe', 'transcribe'], ['#template', 'template'], ['#reviewer', 'reviewer'], ['#pdf', 'PDF tools']];
const axePath = vendor.axePath();
const tailwindReal = fs.existsSync(path.join(vendor.CACHE, 'tailwind.js')) && fs.statSync(path.join(vendor.CACHE, 'tailwind.js')).size > 10000;

t.test('the viewport meta allows pinch zoom', async (h) => {
  const app = await h.newApp({ width: 390, height: 844 });
  const content = await app.page.evaluate(() => document.querySelector('meta[name="viewport"]').getAttribute('content'));
  assert.ok(!/user-scalable\s*=\s*(no|0)/i.test(content), `user-scalable disables zoom: ${content}`);
  const max = /maximum-scale\s*=\s*([\d.]+)/i.exec(content);
  assert.ok(!max || parseFloat(max[1]) >= 5, `maximum-scale ${max && max[1]} is below 5: ${content}`);
});

for (const [hash, label] of VIEWS) {
  const title = `axe: no serious or critical violation on ${label}`;
  if (!axePath) { t.skip(`${title} (axe-core 4.10.2 could not be fetched from the CDN: offline, put axe.min.js into tests/.cache)`); continue; }
  if (!tailwindReal) { t.skip(`${title} (the Tailwind CDN build is not cached: colours would be wrong)`); continue; }
  t.test(title, async (h) => {
    const app = await h.newApp({ width: 390, height: 844, hash });
    await h.sleep(800);
    await app.page.addScriptTag({ path: axePath });
    const res = await app.page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }));
    const bad = res.violations.filter(v => v.impact === 'serious' || v.impact === 'critical');
    assert.deepEqual(bad.map(v => `${v.id} (${v.impact}): ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), []);
  });
}

t.run();
