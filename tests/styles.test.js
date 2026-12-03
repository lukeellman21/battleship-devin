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
