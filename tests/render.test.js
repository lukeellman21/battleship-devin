import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBoard, medalItems } from '../src/ui/render.js';
import { Board } from '../src/game/board.js';
import { MEDALS } from '../src/game/medals.js';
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

test('battle log entries read as turn, shooter, coordinate and result', async () => {
  const { formatLogEntry } = await import('../src/ui/render.js');
  assert.deepEqual(
    formatLogEntry({ volley: 3, shooter: 'player', row: 6, col: 1, outcome: 'hit' }),
    { turn: '03', who: 'YOU', coord: 'B7', result: 'HIT' },
  );
  assert.deepEqual(
    formatLogEntry({ volley: 12, shooter: 'computer', row: 0, col: 9, outcome: 'sunk', ship: { name: 'Cruiser', length: 3 } }),
    { turn: '12', who: 'ENEMY', coord: 'J1', result: 'SUNK CRUISER' },
  );
});

test('log entries for the enemy board never reveal unsunk ships', () => {
  const game = new Game({ rng: createRng(4) });
  game.randomizePlayerFleet();
  game.startBattle();
  const [r, c] = game.enemyBoard.ships[0].cells[0];
  game.playerFire(r, c);
  assert.deepEqual(Object.keys(game.log[0]).sort(), ['col', 'outcome', 'row', 'shooter', 'volley']);
});

test('dragging a ship by a middle segment keeps that segment under the pointer', async () => {
  const { anchorFor } = await import('../src/ui/render.js');
  assert.deepEqual(anchorFor({ row: 4, col: 6 }, 2, 'horizontal'), { row: 4, col: 4 });
  assert.deepEqual(anchorFor({ row: 4, col: 6 }, 2, 'vertical'), { row: 2, col: 6 });
  assert.deepEqual(anchorFor({ row: 0, col: 0 }, 0, 'vertical'), { row: 0, col: 0 });
});

test('stat rows show dashes until there is something to show', async () => {
  const { statRows } = await import('../src/ui/render.js');
  const { EMPTY_STATS, recordGame } = await import('../src/game/stats.js');
  assert.deepEqual(Object.fromEntries(statRows(EMPTY_STATS)), {
    Wins: 0, Losses: 0, 'Win rate': '—', Streak: 0, 'Best streak': 0, 'Best accuracy': '—', 'Fewest shots': '—',
  });
  const s = recordGame(EMPTY_STATS, { won: true, shots: 50, hits: 17 });
  assert.equal(Object.fromEntries(statRows(s))['Win rate'], '100%');
  assert.equal(Object.fromEntries(statRows(s))['Best accuracy'], '34%');
});

test('sonar scans appear in the log and on the centre cell label', async () => {
  const { formatLogEntry, renderBoard } = await import('../src/ui/render.js');
  assert.equal(formatLogEntry({ volley: 4, shooter: 'player', row: 4, col: 4, outcome: 'scan', count: 2 }).result, 'SCAN 2 CONTACTS');
  assert.equal(formatLogEntry({ volley: 4, shooter: 'player', row: 4, col: 4, outcome: 'scan', count: 1 }).result, 'SCAN 1 CONTACT');

  const game = new Game({ rng: createRng(9) });
  const cells = fakeCells();
  renderBoard(cells, game.enemyBoard, { revealShips: false, scans: [{ row: 0, col: 0, count: 0 }] });
  assert.match(cells[0][0].getAttribute('aria-label'), /^A1, water, sonar: 0 ship cells nearby$/);
  assert.match(cells[1][1].className, /\bscanned\b/);
  assert.doesNotMatch(cells[2][2].className, /\bscanned\b/);
});

test('enemy intel shades cells by heat, labels them, and clears when hidden', () => {
  const board = new Board();
  const cells = fakeCells();
  for (const row of cells) {
    for (const cell of row) {
      const props = {};
      cell.style = {
        setProperty: (k, v) => { props[k] = v; },
        getPropertyValue: (k) => props[k] ?? '',
        removeProperty: (k) => { delete props[k]; },
      };
    }
  }
  const heat = Array.from({ length: 10 }, (_, r) => Array.from({ length: 10 }, (_, c) => (r === 2 && c === 3 ? 1 : 0.25)));
  renderBoard(cells, board, { revealShips: true, heat });
  assert.match(cells[2][3].className, /\bheat\b/);
  assert.equal(cells[2][3].style.getPropertyValue('--heat'), '1.00');
  assert.equal(cells[0][0].style.getPropertyValue('--heat'), '0.25');
  assert.equal(cells[2][3].getAttribute('aria-label'), 'D3, water, enemy intel 100%');

  renderBoard(cells, board, { revealShips: true });
  assert.doesNotMatch(cells[2][3].className, /heat/);
  assert.equal(cells[2][3].style.getPropertyValue('--heat'), '');
  assert.equal(cells[2][3].getAttribute('aria-label'), 'D3, water');
});

test('medal list puts earned medals first and covers every medal', () => {
  const items = medalItems({ blitz: true, admiral: true });
  assert.equal(items.length, MEDALS.length);
  assert.deepEqual(items.slice(0, 2).map((m) => m.id).sort(), ['admiral', 'blitz']);
  assert.ok(items.slice(2).every((m) => !m.earned));
});
