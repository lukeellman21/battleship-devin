import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Board, placeFleetRandomly, shipCells } from '../src/game/board.js';
import { FLEET, HORIZONTAL, VERTICAL, BOARD_SIZE } from '../src/game/ships.js';
import { createRng } from '../src/game/rng.js';

const [carrier, battleship, cruiser, submarine, destroyer] = FLEET;

test('fleet follows the standard rules', () => {
  assert.deepEqual(FLEET.map((s) => s.length), [5, 4, 3, 3, 2]);
  assert.equal(BOARD_SIZE, 10);
});

test('ships can be placed inside the board in either orientation', () => {
  const b = new Board();
  b.place(carrier, 0, 0, HORIZONTAL);
  b.place(battleship, 6, 9, VERTICAL);
  assert.equal(b.ships.length, 2);
  assert.deepEqual(b.ships[1].cells, [[6, 9], [7, 9], [8, 9], [9, 9]]);
});

test('ships cannot extend past any edge', () => {
  const b = new Board();
  assert.equal(b.canPlace(5, 0, 6, HORIZONTAL), false);
  assert.equal(b.canPlace(5, 6, 0, VERTICAL), false);
  assert.equal(b.canPlace(2, -1, 0, VERTICAL), false);
  assert.equal(b.canPlace(2, 0, -1, HORIZONTAL), false);
  assert.equal(b.canPlace(5, 0, 5, HORIZONTAL), true);
  assert.equal(b.canPlace(5, 5, 0, VERTICAL), true);
  assert.throws(() => b.place(carrier, 0, 6, HORIZONTAL));
});

test('ships cannot overlap but may touch', () => {
  const b = new Board();
  b.place(cruiser, 2, 2, HORIZONTAL); // (2,2) (2,3) (2,4)
  assert.equal(b.canPlace(3, 0, 3, VERTICAL), false);
  assert.throws(() => b.place(submarine, 0, 3, VERTICAL));
  assert.equal(b.canPlace(3, 3, 2, HORIZONTAL), true);
  assert.equal(b.canPlace(2, 2, 5, HORIZONTAL), true);
});

test('the same ship cannot be placed twice', () => {
  const b = new Board();
  b.place(destroyer, 0, 0, HORIZONTAL);
  assert.throws(() => b.place(destroyer, 5, 5, HORIZONTAL), /already placed/);
});

test('invalid orientation is rejected', () => {
  const b = new Board();
  assert.equal(b.canPlace(2, 0, 0, 'diagonal'), false);
});

test('shots report miss, hit and sunk', () => {
  const b = new Board();
  b.place(destroyer, 4, 4, HORIZONTAL);
  assert.deepEqual(b.receiveShot(0, 0), { outcome: 'miss' });
  assert.deepEqual(b.receiveShot(4, 4), { outcome: 'hit' });
  assert.deepEqual(b.receiveShot(4, 5), {
    outcome: 'sunk',
    ship: { name: 'Destroyer', length: 2 },
  });
});

test('shot results never reveal ship coordinates', () => {
  const b = new Board();
  b.place(destroyer, 4, 4, HORIZONTAL);
  b.receiveShot(4, 4);
  const sunk = b.receiveShot(4, 5);
  assert.deepEqual(Object.keys(sunk.ship).sort(), ['length', 'name']);
});

test('the same cell cannot be shot twice', () => {
  const b = new Board();
  b.place(destroyer, 4, 4, HORIZONTAL);
  b.receiveShot(4, 4);
  b.receiveShot(0, 0);
  assert.throws(() => b.receiveShot(4, 4), /already targeted/);
  assert.throws(() => b.receiveShot(0, 0), /already targeted/);
  assert.equal(b.ships[0].hits, 1);
});

test('shots outside the board are rejected', () => {
  const b = new Board();
  assert.throws(() => b.receiveShot(10, 0), RangeError);
  assert.throws(() => b.receiveShot(0, -1), RangeError);
  assert.throws(() => b.receiveShot(1.5, 0), RangeError);
});

test('allSunk is true only when every ship is sunk', () => {
  const b = new Board();
  assert.equal(b.allSunk(), false, 'empty board is not a loss');
  b.place(destroyer, 0, 0, HORIZONTAL);
  b.place(cruiser, 5, 5, VERTICAL);
  b.receiveShot(0, 0);
  b.receiveShot(0, 1);
  assert.equal(b.allSunk(), false);
  for (const [r, c] of shipCells(3, 5, 5, VERTICAL)) b.receiveShot(r, c);
  assert.equal(b.allSunk(), true);
});

test('random fleets are always complete and valid', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const b = placeFleetRandomly(new Board(), createRng(seed));
    assert.equal(b.ships.length, FLEET.length);
    const cells = b.ships.flatMap((s) => s.cells);
    assert.equal(cells.length, 17);
    assert.equal(new Set(cells.map(([r, c]) => `${r},${c}`)).size, 17);
    for (const [r, c] of cells) {
      assert.ok(r >= 0 && r < 10 && c >= 0 && c < 10);
    }
  }
});
