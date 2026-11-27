'use strict';
// WCAG 2.2 AA contrast guard: fails if any token pair regresses below AA.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const tokens = require('../../design-tokens.json');

function lum(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const f = c => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const AA = 4.5;
const pairs = [
  ['white on navy', '#FFFFFF', tokens.color.brand.navy.value],
  ['white on blue', '#FFFFFF', tokens.color.brand.blue.value],
  ['light text on white', tokens.color.light.textPrimary, '#FFFFFF'],
  ['light secondary on white', tokens.color.light.textSecondary, '#FFFFFF'],
  ['light secondary on bg', tokens.color.light.textSecondary, tokens.color.light.background],
  ['dark text on surface', tokens.color.dark.textPrimary, tokens.color.dark.surface],
  ['dark secondary on surface', tokens.color.dark.textSecondary, tokens.color.dark.surface],
  ['dark secondary on bg', tokens.color.dark.textSecondary, tokens.color.dark.background],
  ['sky on navy', tokens.color.brand.sky.value, tokens.color.brand.navy.value],
  ['success text on bg', tokens.color.semantic.success.textOnBg, tokens.color.semantic.success.bg],
  ['warning text on bg', tokens.color.semantic.warning.textOnBg, tokens.color.semantic.warning.bg],
  ['danger text on bg', tokens.color.semantic.danger.textOnBg, tokens.color.semantic.danger.bg],
];
for (const [name, fg, bg] of pairs) {
  test(`contrast AA: ${name}`, () => {
    assert.ok(ratio(fg, bg) >= AA, `${name} = ${ratio(fg, bg).toFixed(2)}:1 < ${AA}:1`);
  });
}
test('sky is never used with white text (known fail, guarded)', () => {
  assert.ok(ratio('#FFFFFF', tokens.color.brand.sky.value) < AA, 'guard: white-on-sky must stay documented as forbidden');
});
