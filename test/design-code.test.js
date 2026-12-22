// Keeps docs/design-code.md true: shared tokens on every surface, no old-style confirmations, readable text sizes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const views = dir => fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(e => (e.isDirectory() ? views(path.join(dir, e.name)) : e.name.endsWith('.ejs') ? [path.join(dir, e.name)] : []));

test('every surface loads the shared tokens before its own styles', () => {
  for (const [f, own, ui] of [['views/v2/partials/head.ejs', 'v2.css'], ['views/v2/admin/_head.ejs', 'v2-admin.css', 1], ['views/crm/_top.ejs', 'crm-app.css', 1], ['views/v2/admin/_auth-top.ejs', 'auth.css', 1]]) {
    const s = read(f), t = s.indexOf('/css/tokens.css'), o = s.indexOf('/css/' + own), u = s.indexOf('/css/ui.css');
    assert.ok(t > 0 && t < o, f + ': tokens.css first');
    if (ui) assert.ok(u > t && u < o, f + ': ui.css between tokens and own styles');
    assert.ok(s.indexOf('brandCss') > o, f + ': brand colours last');
  }
});

test('screens do not redefine the shared colours', () => {
  for (const f of ['v2', 'v2-admin', 'crm-app', 'auth', 'crm', 'dash', 'integrations']) {
    assert.doesNotMatch(read(`public/css/${f}.css`), /--(?:coral|teal|acc|ink|line|bg|card|muted|ok|bad|warn|blue)\s*:/, f);
  }
});

test('confirmations use the shared dialog', () => {
  for (const f of views('views')) assert.doesNotMatch(read(f), /return confirm\(/, f);
});

test('no text smaller than 12px in the current design', () => {
  for (const f of ['v2', 'v2-admin', 'ui', 'crm-app', 'auth', 'crm', 'dash', 'integrations']) {
    assert.doesNotMatch(read(`public/css/${f}.css`), /font(?:-size)?:[^;}]*?\b(?:[6-9]|1[01])(?:\.\d+)?px/, f);
  }
});

test('lead stages have one colour each', () => {
  const css = read('public/css/tokens.css');
  for (const [, v] of Object.entries(require('../src/lib/stage-colors'))) assert.ok(css.includes(v.slice(4, -1) + ':'), v);
});
