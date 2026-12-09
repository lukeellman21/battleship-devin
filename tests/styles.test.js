import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');

test('the result dialog backdrop does not use backdrop-filter', () => {
  // A blurred full-screen ::backdrop rendered mirrored copies of the page in Chrome.
  const rules = [...css.matchAll(/([^{}]*::backdrop[^{}]*)\{([^}]*)\}/g)];
  assert.ok(rules.length > 0, 'expected a ::backdrop rule');
  for (const [, selector, body] of rules) {
    assert.doesNotMatch(body, /backdrop-filter/, `${selector.trim()} must not use backdrop-filter`);
  }
});

const rule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  return match ? match[2] : '';
};

test('decorative CRT and radar layers never block clicks on the boards', () => {
  assert.match(rule('body::before, body::after'), /pointer-events:\s*none/);
  assert.match(rule('.scope::after'), /pointer-events:\s*none/);
  assert.match(rule('.drag-ghost'), /pointer-events:\s*none/);
});

test('reduced motion turns off every animation, including the radar sweep', () => {
  const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(block, /animation:\s*none\s*!important/);
});

test('placement cells opt out of touch scrolling so ships can be dragged on phones', () => {
  assert.match(rule('.board.placing .cell'), /touch-action:\s*none/);
  assert.match(rule('.dock-ship'), /touch-action:\s*none/);
});

test('the rotating sweep and shot pings are clipped to the board, so phones never scroll sideways', () => {
  // The sweep is a rotating square; unclipped, its corners widened the page on
  // narrow screens (iOS zoomed out to fit, Android could pan sideways).
  assert.match(rule('.board-wrap'), /overflow:\s*hidden/);
});

test('hover effects only apply to devices that can hover, so taps leave no sticky highlight', () => {
  for (const selector of ['.btn:hover', '.dock-ship:hover', '#enemy-board .cell:not([aria-disabled="true"]):hover']) {
    const at = css.indexOf(selector);
    assert.ok(at > 0, `${selector} exists`);
    const before = css.slice(0, at);
    assert.ok(before.lastIndexOf('@media (hover: hover)') > before.lastIndexOf('}\n}'), `${selector} is inside @media (hover: hover)`);
  }
});
