import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HuntTargetAI, RandomAI, ProbabilityAI, createAI, DIFFICULTIES } from '../src/game/ai.js';
import { Board, placeFleetRandomly } from '../src/game/board.js';
import { createRng, randomInt } from '../src/game/rng.js';
import { HORIZONTAL, VERTICAL } from '../src/game/ships.js';
import { boardWith, crowdedBoard, playOut, randomGame } from './helpers.js';

const miss = { outcome: 'miss' };
const hit = { outcome: 'hit' };
const sunk = (length) => ({ outcome: 'sunk', ship: { name: 'x', length } });
const adjacent = (a, b) => Math.abs(a.row - b.row) + Math.abs(a.col - b.col) === 1;

/** Drive the AI with scripted answers: answer(row, col) -> result. */
function fire(ai, answer) {
  const shot = ai.nextShot();
  ai.recordResult(shot.row, shot.col, answer(shot.row, shot.col));
  return shot;
}

// --- Separation from hidden information ---------------------------------

test('AI module does not import the board or game modules', () => {
  const source = readFileSync(new URL('../src/game/ai.js', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.deepEqual(imports.sort(), ['./rng.js', './ships.js']);
});

test('AI only accepts results for the shot it just fired', () => {
  const ai = new HuntTargetAI({ rng: createRng(1) });
  assert.throws(() => ai.recordResult(0, 0, miss), /does not match/);
  const { row, col } = ai.nextShot();
  assert.throws(() => ai.nextShot(), /not recorded/);
  assert.throws(() => ai.recordResult((row + 1) % 10, col, miss), /does not match/);
  assert.throws(() => ai.recordResult(row, col, { outcome: 'ship-at-3,4' }), /Unknown outcome/);
  ai.recordResult(row, col, miss);
  assert.equal(ai.shotsFired, 1);
});

test('AI decisions depend only on shot results, not on the hidden layout', () => {
  // Two different layouts that give identical answers to every shot the AI
  // makes must produce identical AI shots. A Destroyer at the same place on
  // both boards; the other ships differ but are hidden in cells the AI only
  // reaches later.
  const a = boardWith([['destroyer', 0, 0, HORIZONTAL], ['carrier', 9, 5, HORIZONTAL]]);
  const b = boardWith([['destroyer', 0, 0, HORIZONTAL], ['carrier', 5, 9, VERTICAL]]);
  const aiA = new HuntTargetAI({ rng: createRng(42) });
  const aiB = new HuntTargetAI({ rng: createRng(42) });
  for (let i = 0; i < 100; i++) {
    const sa = aiA.nextShot();
    const sb = aiB.nextShot();
    assert.deepEqual(sa, sb, `shot ${i} diverged before the answers differed`);
    const ra = a.receiveShot(sa.row, sa.col);
    const rb = b.receiveShot(sb.row, sb.col);
    aiA.recordResult(sa.row, sa.col, ra);
    aiB.recordResult(sb.row, sb.col, rb);
    if (JSON.stringify(ra) !== JSON.stringify(rb)) return; // answers differ: free to diverge
  }
  assert.fail('layouts never produced different answers');
});

test('extra fields smuggled into a result are ignored', () => {
  const plain = new HuntTargetAI({ rng: createRng(5) });
  const leaky = new HuntTargetAI({ rng: createRng(5) });
  const s1 = fire(plain, () => miss);
  const s2 = fire(leaky, () => ({ outcome: 'miss', ships: [[3, 3], [3, 4]] }));
  assert.deepEqual(s1, s2);
  assert.deepEqual(plain.nextShot(), leaky.nextShot());
});

// --- Hunt mode ------------------------------------------------------------

test('hunt mode only fires on one parity colour until it is exhausted', () => {
  const ai = new HuntTargetAI({ rng: createRng(7) });
  const shots = [];
  for (let i = 0; i < 50; i++) shots.push(fire(ai, () => miss));
  const parity = (shots[0].row + shots[0].col) % 2;
  for (const s of shots) assert.equal((s.row + s.col) % 2, parity);
  assert.equal(new Set(shots.map((s) => `${s.row},${s.col}`)).size, 50);
});

test('hunt spacing widens to the smallest ship still afloat', () => {
  const ai = new HuntTargetAI({ rng: createRng(3) });
  assert.equal(ai.huntSpacing, 2);
  // Sink the destroyer: hit then sunk on two adjacent cells.
  let first = null;
  fire(ai, (r, c) => { first = { row: r, col: c }; return hit; });
  const second = fire(ai, () => sunk(2));
  assert.ok(adjacent(first, second));
  assert.equal(ai.mode, 'hunt');
  assert.equal(ai.huntSpacing, 3);
  const shots = [];
  for (let i = 0; i < 20; i++) shots.push(fire(ai, () => miss));
  const residue = (shots[0].row + shots[0].col) % 3;
  for (const s of shots) assert.equal((s.row + s.col) % 3, residue);
});

// --- Target mode ----------------------------------------------------------

test('after a hit the AI fires at an orthogonal neighbour', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const ai = new HuntTargetAI({ rng: createRng(seed) });
    const h = fire(ai, () => hit);
    assert.equal(ai.mode, 'target');
    const next = ai.nextShot();
    assert.ok(adjacent(h, next), `seed ${seed}: ${JSON.stringify(next)} not next to hit`);
  }
});

test('after two hits in a line the AI extends along that line', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const ai = new HuntTargetAI({ rng: createRng(seed) });
    const h1 = fire(ai, () => hit);
    let h2;
    do h2 = fire(ai, (r, c) => (adjacent(h1, { row: r, col: c }) && c === h1.col ? hit : miss));
    while (h2.col !== h1.col);
    // h1 and h2 are vertical neighbours: next shot must be in the same column.
    const next = ai.nextShot();
    assert.equal(next.col, h1.col, `seed ${seed}`);
    const top = Math.min(h1.row, h2.row);
    const bottom = Math.max(h1.row, h2.row);
    assert.ok(next.row === top - 1 || next.row === bottom + 1, `seed ${seed}`);
  }
});

test('after reaching a miss at one end the AI tries the other end', () => {
  // Ship at row 5, cols 3..6 (length 4). Force the AI's first hit at (5,4)
  // by answering everything else as miss until it fires there.
  const ship = new Set(['5,3', '5,4', '5,5', '5,6']);
  const board = boardWith([['battleship', 5, 3, HORIZONTAL]]);
  const ai = new HuntTargetAI({ rng: createRng(11), fleetLengths: [4] });
  const log = playOut(ai, board);
  const hits = log.filter((s) => s.result.outcome !== 'miss');
  assert.equal(hits.length, 4);
  const firstHitIndex = log.findIndex((s) => s.result.outcome !== 'miss');
  const afterFirstHit = log.slice(firstHitIndex);
  // From the first hit to the sink takes at most 4 hits + 3 misses
  // (up to 2 misses finding the axis, 1 miss overshooting an end).
  assert.ok(afterFirstHit.length <= 7, `took ${afterFirstHit.length} shots`);
  for (const s of hits) assert.ok(ship.has(`${s.row},${s.col}`));
});

test('after a sink with no leftover hits the AI returns to hunting', () => {
  const ai = new HuntTargetAI({ rng: createRng(9) });
  const h1 = fire(ai, () => hit);
  fire(ai, (r, c) => (adjacent(h1, { row: r, col: c }) ? sunk(2) : miss));
  assert.equal(ai.mode, 'hunt');
});

/** True if some ship has been hit but not sunk (ground truth from the board). */
const damagedShipAfloat = (board) => board.ships.some((s) => s.hits > 0 && s.hits < s.length);

/** Play a game, asserting the AI never hunts while a damaged ship is afloat. */
function assertFinishesDamagedShips(ai, board, label) {
  while (!board.allSunk()) {
    const { row, col } = ai.nextShot();
    ai.recordResult(row, col, board.receiveShot(row, col));
    if (damagedShipAfloat(board)) {
      assert.equal(ai.mode, 'target', `${label}: hunting after ${row},${col} with a damaged ship afloat`);
    }
    assert.ok(ai.shotsFired <= 100, label);
  }
}

test('touching ships: leftover hits keep the AI in target mode', () => {
  const layouts = [
    // Destroyer directly above the Cruiser.
    [['destroyer', 4, 4, HORIZONTAL], ['cruiser', 5, 4, HORIZONTAL]],
    // End to end on the same row.
    [['destroyer', 2, 1, HORIZONTAL], ['cruiser', 2, 3, HORIZONTAL]],
    // A T-junction.
    [['submarine', 6, 2, HORIZONTAL], ['destroyer', 7, 3, VERTICAL]],
    // Parallel ships side by side.
    [['battleship', 1, 7, VERTICAL], ['cruiser', 1, 8, VERTICAL], ['destroyer', 1, 9, VERTICAL]],
  ];
  for (const layout of layouts) {
    for (let seed = 1; seed <= 100; seed++) {
      const board = boardWith(layout);
      const lengths = board.ships.map((s) => s.length);
      const ai = new HuntTargetAI({ rng: createRng(seed), fleetLengths: lengths });
      assertFinishesDamagedShips(ai, board, `${layout[0][0]} layout, seed ${seed}`);
    }
  }
});

test('random games: the AI never hunts while a damaged ship is afloat', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const board = placeFleetRandomly(new Board(), createRng(seed));
    const ai = new HuntTargetAI({ rng: createRng(seed * 31 + 7) });
    assertFinishesDamagedShips(ai, board, `seed ${seed}`);
  }
});

// --- Whole games ----------------------------------------------------------

test('the AI never repeats a cell or fires off the board', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const { log } = randomGame(seed);
    const keys = log.map((s) => `${s.row},${s.col}`);
    assert.equal(new Set(keys).size, keys.length, `seed ${seed} repeated a cell`);
    for (const s of log) assert.ok(s.row >= 0 && s.row < 10 && s.col >= 0 && s.col < 10);
  }
});

test('the AI sinks the whole fleet within 100 of its own shots, every game', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const { board, log } = randomGame(seed);
    assert.ok(board.allSunk());
    assert.ok(log.length <= 100, `seed ${seed}: ${log.length} shots`);
  }
});

test('the AI is much stronger than a random shooter', () => {
  const games = 300;
  let aiTotal = 0;
  let randomTotal = 0;
  for (let seed = 1; seed <= games; seed++) {
    aiTotal += randomGame(seed).log.length;

    const board = placeFleetRandomly(new Board(), createRng(seed));
    const rng = createRng(seed + 99991);
    const cells = Array.from({ length: 100 }, (_, i) => i);
    let shots = 0;
    while (!board.allSunk()) {
      const k = cells.splice(randomInt(rng, cells.length), 1)[0];
      board.receiveShot(Math.floor(k / 10), k % 10);
      shots++;
    }
    randomTotal += shots;
  }
  const aiAvg = aiTotal / games;
  const randomAvg = randomTotal / games;
  assert.ok(aiAvg < 70, `AI average ${aiAvg.toFixed(1)} shots`);
  assert.ok(aiAvg < randomAvg * 0.75, `AI ${aiAvg.toFixed(1)} vs random ${randomAvg.toFixed(1)}`);
  console.log(`# AI average ${aiAvg.toFixed(1)} shots, random ${randomAvg.toFixed(1)}`);
});

test('the AI never writes off a hit on a ship that is still afloat', () => {
  // Ground truth from the board: a cell the AI believes is 'sunk' must belong
  // to a ship that really is sunk.
  const check = (ai, board, label) => {
    while (!board.allSunk()) {
      const { row, col } = ai.nextShot();
      ai.recordResult(row, col, board.receiveShot(row, col));
      for (const ship of board.ships) {
        if (board.isSunk(ship)) continue;
        for (const [r, c] of ship.cells) {
          assert.notEqual(ai.knowledgeAt(r, c), 'sunk', `${label}: ${ship.name} cell ${r},${c} marked sunk while afloat`);
        }
      }
    }
  };
  for (let seed = 1; seed <= 2000; seed++) {
    const board = placeFleetRandomly(new Board(), createRng(seed));
    check(new HuntTargetAI({ rng: createRng(seed * 13 + 5) }), board, `seed ${seed}`);
  }
  // Crowded fleets, where a sink can complete two crossing lines of hits.
  // Seeds 3296, 3421, 7121, 8541, 10854, 10870, 11031, 12173 and 18993 used to fail.
  for (let seed = 1; seed <= 20000; seed++) {
    check(new HuntTargetAI({ rng: createRng(seed * 13 + 5) }), crowdedBoard(seed), `crowded seed ${seed}`);
  }
});

test('a sink that fits two lines of hits writes off only the final shot', () => {
  // Destroyer vertical at (4,1)-(5,1); Submarine horizontal at (5,2)-(5,4).
  // Seed 3296 with a crowded board reaches this state: (4,1) and (5,2) are hit,
  // then (5,1) sinks the Destroyer. Both [(4,1),(5,1)] and [(5,1),(5,2)] fit.
  const board = crowdedBoard(3296);
  const ai = new HuntTargetAI({ rng: createRng(3296 * 13 + 5) });
  let sinkAt = null;
  while (!sinkAt) {
    const { row, col } = ai.nextShot();
    const result = board.receiveShot(row, col);
    ai.recordResult(row, col, result);
    if (result.outcome === 'sunk' && result.ship.length === 2) sinkAt = { row, col };
  }
  assert.deepEqual(sinkAt, { row: 5, col: 1 });
  assert.equal(ai.knowledgeAt(5, 1), 'sunk');
  assert.equal(ai.knowledgeAt(5, 2), 'hit', 'Submarine hit must stay live');
  assert.equal(ai.knowledgeAt(4, 1), 'hit', 'ambiguous, so not written off');
  assert.equal(ai.mode, 'target');
});

// --- Difficulty levels ------------------------------------------------------

const playGame = (difficulty, seed) => {
  const board = placeFleetRandomly(new Board(), createRng(seed));
  const ai = createAI(difficulty, { rng: createRng(seed * 7919 + 1) });
  return { board, ai, log: playOut(ai, board) };
};

test('createAI maps each difficulty to its opponent', () => {
  assert.deepEqual([...DIFFICULTIES], ['easy', 'normal', 'hard']);
  assert.ok(createAI('easy') instanceof RandomAI);
  assert.ok(createAI('normal') instanceof HuntTargetAI);
  assert.ok(createAI('hard') instanceof ProbabilityAI);
  assert.throws(() => createAI('impossible'), /Unknown difficulty/);
});

test('every difficulty decides only from shot results, not the hidden layout', () => {
  const a = boardWith([['destroyer', 0, 0, HORIZONTAL], ['carrier', 9, 5, HORIZONTAL]]);
  const b = boardWith([['destroyer', 0, 0, HORIZONTAL], ['carrier', 5, 9, VERTICAL]]);
  for (const difficulty of DIFFICULTIES) {
    const boards = [a, b].map((board) => {
      const copy = new Board();
      for (const s of board.ships) copy.place(s, s.cells[0][0], s.cells[0][1], Board.orientationOf(s));
      return copy;
    });
    const ais = boards.map(() => createAI(difficulty, { rng: createRng(42) }));
    let diverged = false;
    for (let i = 0; i < 100 && !diverged; i++) {
      const shots = ais.map((ai) => ai.nextShot());
      assert.deepEqual(shots[0], shots[1], `${difficulty}: shot ${i} diverged before the answers differed`);
      const results = boards.map((board, k) => board.receiveShot(shots[k].row, shots[k].col));
      ais.forEach((ai, k) => ai.recordResult(shots[k].row, shots[k].col, results[k]));
      diverged = JSON.stringify(results[0]) !== JSON.stringify(results[1]);
    }
    assert.ok(diverged, `${difficulty}: layouts never produced different answers`);
  }
});

test('every difficulty finishes within 100 of its own shots without repeats', () => {
  for (const difficulty of DIFFICULTIES) {
    for (let seed = 1; seed <= 150; seed++) {
      const { board, log } = playGame(difficulty, seed);
      assert.ok(board.allSunk());
      assert.ok(log.length <= 100, `${difficulty} seed ${seed}: ${log.length} shots`);
      const keys = new Set(log.map((s) => `${s.row},${s.col}`));
      assert.equal(keys.size, log.length, `${difficulty} seed ${seed} repeated a cell`);
    }
  }
});

test('hard beats normal, and normal beats easy, on average', () => {
  const games = 300;
  const avg = (difficulty) => {
    let total = 0;
    for (let seed = 1; seed <= games; seed++) total += playGame(difficulty, seed).log.length;
    return total / games;
  };
  const easy = avg('easy');
  const normal = avg('normal');
  const hard = avg('hard');
  assert.ok(hard < normal - 2, `hard ${hard.toFixed(1)} vs normal ${normal.toFixed(1)}`);
  assert.ok(normal < easy * 0.75, `normal ${normal.toFixed(1)} vs easy ${easy.toFixed(1)}`);
  console.log(`# average shots: easy ${easy.toFixed(1)}, normal ${normal.toFixed(1)}, hard ${hard.toFixed(1)}`);
});

test('hard AI targets around a hit instead of hunting elsewhere', () => {
  const ai = new ProbabilityAI({ rng: createRng(3) });
  const first = ai.nextShot();
  ai.recordResult(first.row, first.col, hit);
  const next = ai.nextShot();
  assert.ok(adjacent(first, next), `${JSON.stringify(next)} is not next to ${JSON.stringify(first)}`);
});

test('hard AI never fires where no remaining ship could fit', () => {
  // A lone Carrier and every shot a miss: each chosen cell must still have
  // room for a 5-cell ship through untried cells.
  const ai = new ProbabilityAI({ rng: createRng(4), fleetLengths: [5] });
  const fits = (row, col) => [[0, 1], [1, 0]].some(([dr, dc]) => {
    for (let start = -4; start <= 0; start++) {
      let ok = true;
      for (let i = 0; i < 5 && ok; i++) {
        const r = row + dr * (start + i), c = col + dc * (start + i);
        ok = r >= 0 && r < 10 && c >= 0 && c < 10 && ai.knowledgeAt(r, c) === 'unknown';
      }
      if (ok) return true;
    }
    return false;
  });
  const anyFit = () => [...Array(100).keys()].some((k) => fits(Math.floor(k / 10), k % 10));
  // 20 well-spread misses rule out every Carrier position; stop once that happens.
  for (let i = 0; anyFit(); i++) {
    const s = ai.nextShot();
    assert.ok(fits(s.row, s.col), `shot ${i} at ${s.row},${s.col} cannot hold the Carrier`);
    ai.recordResult(s.row, s.col, miss);
  }
});

test('hard AI never writes off a hit on a ship that is still afloat', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const board = crowdedBoard(seed);
    const ai = new ProbabilityAI({ rng: createRng(seed) });
    while (!board.allSunk()) {
      const { row, col } = ai.nextShot();
      ai.recordResult(row, col, board.receiveShot(row, col));
      for (const ship of board.ships) {
        if (board.isSunk(ship)) continue;
        for (const [r, c] of ship.cells) assert.notEqual(ai.knowledgeAt(r, c), 'sunk', `seed ${seed}`);
      }
    }
  }
});

test('observe learns a public result the same way as recordResult', () => {
  const fleetLengths = [5, 4, 3, 3, 2];
  const played = new ProbabilityAI({ rng: createRng(4), fleetLengths });
  const watched = new ProbabilityAI({ rng: createRng(4), fleetLengths });
  const board = placeFleetRandomly(new Board(), createRng(9));
  for (let i = 0; i < 30 && !board.allSunk(); i++) {
    const { row, col } = played.nextShot();
    const result = board.receiveShot(row, col);
    played.recordResult(row, col, result);
    watched.observe(row, col, result);
  }
  assert.deepEqual(watched.heatMap(), played.heatMap());
  assert.deepEqual(watched.remainingLengths, played.remainingLengths);
  const [row, col] = [...Array(100).keys()].map((i) => [Math.floor(i / 10), i % 10]).find(([r, c]) => !watched.isUnknown(r, c));
  assert.throws(() => watched.observe(row, col, { outcome: 'miss' }));
  assert.throws(() => watched.observe(0, 0, { outcome: 'boom' }));
});
