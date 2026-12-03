import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBoard } from '../src/ui/render.js';
import { Game, COMPUTER } from '../src/game/game.js';
import { createRng } from '../src/game/rng.js';

function fakeCells() {
  return Array.from({ length: 10 }, () =>
    Array.from({ length: 10 }, () => {
      const attrs = {};
      return {
        className: '',
        disabled: false,
        tabIndex: 0,
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => attrs[k] ?? null,
      };
    }),
  );
}

test('inactive cells stay focusable so keyboard focus survives the computer turn', () => {
  const game = new Game({ rng: createRng(1) });
  game.randomizePlayerFleet();
  game.startBattle();
  const cells = fakeCells();
  const render = () => renderBoard(cells, game.enemyBoard, {
    revealShips: false,
    interactive: (r, c) => game.canPlayerFire(r, c),
  });

  render();
  assert.equal(cells[4][4].getAttribute('aria-disabled'), 'false');

  game.playerFire(4, 4);
  assert.equal(game.turn, COMPUTER);
  render();
  for (const row of cells) {
    for (const cell of row) {
      assert.equal(cell.disabled, false, 'cells must not use the disabled property');
      assert.equal(cell.getAttribute('aria-disabled'), 'true');
    }
  }

  game.computerFire();
  render();
  assert.equal(cells[4][4].getAttribute('aria-disabled'), 'true', 'already fired');
  assert.equal(cells[4][5].getAttribute('aria-disabled'), 'false');
});

test('cell labels announce coordinates and shot results', () => {
  const game = new Game({ rng: createRng(2) });
  game.randomizePlayerFleet();
  game.startBattle();
  const [r, c] = game.enemyBoard.ships[0].cells[0];
  game.playerFire(r, c);
  const cells = fakeCells();
  renderBoard(cells, game.enemyBoard, { revealShips: false });
  assert.match(cells[r][c].getAttribute('aria-label'), /, hit$/);
  assert.match(cells[r][c].className, /\bhit\b/);
});

test('inactive cells are skipped by Tab; active cells are reachable', () => {
  const game = new Game({ rng: createRng(3) });
  game.randomizePlayerFleet();
  game.startBattle();
  const playerCells = fakeCells();
  const enemyCells = fakeCells();
  renderBoard(playerCells, game.playerBoard, { revealShips: true, interactive: () => false });
  renderBoard(enemyCells, game.enemyBoard, {
    revealShips: false,
    interactive: (r, c) => game.canPlayerFire(r, c),
  });
  for (const row of playerCells) for (const cell of row) assert.equal(cell.tabIndex, -1);
  for (const row of enemyCells) for (const cell of row) assert.equal(cell.tabIndex, 0);
});
