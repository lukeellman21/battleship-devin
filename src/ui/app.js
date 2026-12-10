import { Game, PLACEMENT, BATTLE, OVER, PLAYER, COMPUTER, SALVO, scanArea } from '../game/game.js';
import { Replay } from '../game/replay.js';
import { Board } from '../game/board.js';
import { FLEET, HORIZONTAL, VERTICAL } from '../game/ships.js';
import { recordGame } from '../game/stats.js';
import { dailyKey, shareText } from '../game/daily.js';
import { awardMedals } from '../game/medals.js';
import { intelHeat, camouflageScore } from '../game/intel.js';
import {
  buildBoard, renderBoard, renderFleet, renderDock, renderLog, renderStats, renderMedals,
  previewCells, anchorFor, coordName,
} from './render.js';
import { createStore } from './storage.js';
import * as sound from './sound.js';

const COMPUTER_DELAY_MS = 600;
const SALVO_GAP_MS = 420;
const RESULT_DELAY_MS = 1700;
const DRAG_THRESHOLD_PX = 5;
const DRAG_SCROLL_EDGE_PX = 48;
const DRAG_SCROLL_STEP_PX = 14;
const REPLAY_STEP_MS = 900;
const SPARK_COLORS = ['#41f08a', '#a7ffc9', '#ffd166', '#e8fff1'];

const $ = (id) => document.getElementById(id);
const el = {
  status: $('status'),
  placement: $('placement'),
  prompt: $('placement-prompt'),
  rotate: $('rotate'),
  randomize: $('randomize'),
  clear: $('clear'),
  start: $('start'),
  restart: $('restart'),
  mute: $('mute'),
  modeReadout: $('mode-readout'),
  shotsLeft: $('shots-left'),
  difficulty: $('difficulty'),
  rules: $('rules'),
  dock: $('dock'),
  playerBoard: $('player-board'),
  enemyBoard: $('enemy-board'),
  playerScope: $('player-scope'),
  enemyScope: $('enemy-scope'),
  playerPanel: $('player-panel'),
  enemyPanel: $('enemy-panel'),
  enemyOverlay: $('enemy-overlay'),
  playerFleet: $('player-fleet'),
  enemyFleet: $('enemy-fleet'),
  log: $('log'),
  stats: $('stats'),
  dialog: $('result-dialog'),
  resultTitle: $('result-title'),
  resultDetail: $('result-detail'),
  scan: $('scan'),
  daily: $('daily'),
  intel: $('intel'),
  intelKey: $('intel-key'),
  intelScore: $('intel-score'),
  medals: $('medals'),
  medalCount: $('medal-count'),
  resultDaily: $('result-daily'),
  resultMedals: $('result-medals'),
  share: $('share'),
  replayOpen: $('replay-open'),
  replayBar: $('replay-bar'),
  replayBack: $('replay-back'),
  replayPlay: $('replay-play'),
  replayForward: $('replay-forward'),
  replaySeek: $('replay-seek'),
  replayPos: $('replay-pos'),
  replaySpeed: $('replay-speed'),
  replayExit: $('replay-exit'),
};

let storage = null;
try {
  storage = window.localStorage;
} catch {
  // storage blocked (e.g. some private modes): play without saving
}
const store = createStore(storage);

const playerCells = buildBoard(el.playerBoard);
const enemyCells = buildBoard(el.enemyBoard);

let settings = store.loadSettings();
let stats = store.loadStats();
let game;
let orientation = HORIZONTAL;
let hover = null; // { row, col } on the player board during placement
let selectedId = null; // ship chosen in the dock for click placement
let drag = null; // pointer drag of a ship during placement
let ghost = null;
let suppressClick = false;
let computerTimer = null;
let scanMode = false; // sonar armed: the next enemy-board tap scans instead of firing
let scanHover = null; // { row, col } previewing the scan area
let savedReplay = store.loadReplay(); // the last finished battle
let replay = null; // { model: Replay, timer, playing } while watching it
let medals = store.loadMedals();
let dailyResults = store.loadDaily(); // kept in memory too, in case storage can't save
let intel = null; // { heat, camouflage } once a battle is over
let intelOn = false;

sound.setMuted(settings.muted);

function freshSeed() {
  return globalThis.crypto?.getRandomValues
    ? crypto.getRandomValues(new Uint32Array(1))[0] >>> 1
    : Math.floor(Math.random() * 2 ** 31);
}

function resetTransientState() {
  clearTimeout(computerTimer);
  computerTimer = null;
  if (el.dialog.open) el.dialog.close();
  clearEffects();
  endDrag();
  orientation = HORIZONTAL;
  hover = null;
  selectedId = null;
  scanMode = false;
  scanHover = null;
  intel = null;
  intelOn = false;
  stopReplay();
}

function newGame() {
  resetTransientState();
  game = new Game({ seed: freshSeed(), difficulty: settings.difficulty, rules: settings.rules });
  save();
  setStatus('Place your fleet: drag ships onto your board, click a cell, or press Randomize.');
  render();
}

function newDailyGame() {
  const key = dailyKey();
  if (game.daily === key && game.phase !== OVER) {
    // Today's challenge is already under way: keep it rather than restart it.
    stopReplay();
    setStatus(`Daily challenge ${key} is already in progress.${salvoNote()}`);
    render();
    return;
  }
  resetTransientState();
  game = Game.daily(key);
  save();
  const done = store.loadDaily(dailyResults)[key];
  setStatus(done
    ? `Daily challenge ${key}: you already finished today (${done.won ? 'victory' : 'defeat'} in ${done.shots} shots). This run won't change it.`
    : `Daily challenge ${key}: everyone faces the same enemy fleet today. Normal opponent, classic rules. Place your fleet.`);
  render();
}

function resume() {
  const saved = store.loadGame();
  if (!saved) return newGame();
  resetTransientState();
  game = saved;
  if (game.phase === PLACEMENT && game.history.length === 0) {
    setStatus('Place your fleet: drag ships onto your board, click a cell, or press Randomize.');
  } else if (game.phase === PLACEMENT) {
    setStatus('Welcome back, commander. Your placement was restored.');
  } else if (game.turn === COMPUTER) {
    setStatus('Welcome back, commander. The enemy is taking its turn.');
    scheduleComputer();
  } else {
    setStatus(`Welcome back, commander. Your turn.${salvoNote()}`);
  }
  render();
}

function save() {
  if (game.phase === OVER) store.clearGame();
  else store.saveGame(game);
}

function setStatus(text, tone = '') {
  el.status.textContent = text;
  el.status.dataset.tone = tone;
}

function salvoNote() {
  if (game.rules !== SALVO || game.phase !== BATTLE || game.turn !== PLAYER) return '';
  return ` ${game.shotsLeft} shot${game.shotsLeft === 1 ? '' : 's'} left in your salvo.`;
}

const isPlaced = (id) => game.playerBoard.ships.some((s) => s.id === id);

/** The ship the next placement applies to: dragged, selected, or the next in line. */
function activeShip() {
  if (replay || game.phase !== PLACEMENT) return null;
  if (drag?.active) return drag.spec;
  if (selectedId && !isPlaced(selectedId)) return FLEET.find((s) => s.id === selectedId);
  return game.nextShipToPlace;
}

function render() {
  // While a replay runs, the boards show the replayed game; `game` is untouched.
  const g = replay ? replay.model.game : game;
  const placing = !replay && g.phase === PLACEMENT;
  const scanning = !replay && scanMode && g.phase === BATTLE && g.turn === PLAYER;
  const ship = activeShip();

  let preview = null;
  if (ship && hover) {
    const at = anchorFor(hover, drag?.active ? drag.offset : 0, orientation);
    preview = {
      keys: previewCells(ship.length, at.row, at.col, orientation),
      valid: g.canPlaceNext(at.row, at.col, orientation, ship.id),
    };
  }

  const showIntel = !replay && intelOn && !!intel;
  renderBoard(playerCells, g.playerBoard, {
    revealShips: true,
    preview,
    interactive: () => placing,
    heat: showIntel ? intel.heat : null,
  });
  renderBoard(enemyCells, g.enemyBoard, {
    revealShips: !!replay || g.phase === OVER,
    scans: g.scans,
    scanPreview: scanning && scanHover
      ? new Set(scanArea(scanHover.row, scanHover.col).map(([r, c]) => `${r},${c}`))
      : null,
    interactive: (r, c) => !replay && (scanning ? g.canPlayerScan(r, c) : g.canPlayerFire(r, c)),
  });
  renderFleet(el.playerFleet, FLEET, g.playerBoard, { showDamage: true });
  renderFleet(el.enemyFleet, FLEET, g.enemyBoard, { showDamage: false });
  renderLog(el.log, g.log);
  renderStats(el.stats, stats);
  renderMedals(el.medals, el.medalCount, medals);

  el.placement.hidden = !placing;
  el.enemyOverlay.hidden = !placing;
  el.enemyPanel.classList.toggle('inactive', placing);
  el.enemyPanel.classList.toggle('waiting', g.phase === BATTLE && g.turn === COMPUTER);
  el.playerScope.classList.toggle('sweep', placing || (g.phase === BATTLE && g.turn === COMPUTER));
  el.enemyScope.classList.toggle('sweep', g.phase === BATTLE && g.turn === PLAYER);
  el.playerBoard.classList.toggle('placing', placing);
  el.log.parentElement.classList.toggle('empty', g.log.length === 0);
  el.start.disabled = !!g.nextShipToPlace;
  el.rotate.textContent = '';
  el.rotate.append(`Rotate: ${orientation === HORIZONTAL ? 'Horizontal' : 'Vertical'} `, kbd('R'));
  el.prompt.textContent = ship
    ? `Place your ${ship.name} (${ship.length} cells)`
    : 'Fleet ready. Start the battle when you are.';
  if (placing) renderDock(el.dock, FLEET, g.playerBoard, ship?.id ?? null);
  el.difficulty.value = g.difficulty;
  el.rules.value = g.rules;
  el.difficulty.disabled = !!g.daily;
  el.rules.disabled = !!g.daily;
  el.modeReadout.textContent = g.daily ? `daily · ${g.daily}` : `${g.difficulty} · ${g.rules}`;
  el.daily.setAttribute('aria-pressed', String(!!game.daily));

  el.intel.hidden = !!replay || !intel;
  el.intel.setAttribute('aria-pressed', String(showIntel));
  el.intel.textContent = showIntel ? 'Hide intel' : 'Enemy intel';
  el.intelKey.hidden = !showIntel;
  el.playerBoard.classList.toggle('intel', showIntel);
  if (intel) el.intelScore.textContent = `Camouflage ${intel.camouflage}/100`;

  const salvoTurn = g.rules === SALVO && g.phase === BATTLE;
  el.shotsLeft.hidden = !salvoTurn;
  if (salvoTurn) {
    el.shotsLeft.textContent = g.turn === PLAYER
      ? `Salvo ${g.shotsLeft}/${g.shotsPerTurn(PLAYER)}`
      : 'Enemy salvo';
  }

  el.enemyBoard.classList.toggle('scanning', scanning);
  el.scan.hidden = !!replay || g.phase !== BATTLE;
  el.scan.disabled = g.turn !== PLAYER || g.scansLeft === 0;
  el.scan.setAttribute('aria-pressed', String(scanning));
  el.scan.textContent = scanning ? 'Cancel scan' : `Sonar scan ×${g.scansLeft}`;

  el.replayOpen.hidden = !savedReplay || !!replay || game.phase === BATTLE;
  el.replayBar.hidden = !replay;
  if (replay) {
    const { position, length, done } = replay.model;
    el.replaySeek.max = String(length);
    el.replaySeek.value = String(position);
    el.replayPos.textContent = `${position}/${length}`;
    el.replayPlay.textContent = replay.playing ? 'Pause' : done ? 'Watch again' : 'Play';
    el.replayBack.disabled = position === 0;
    el.replayForward.disabled = done;
  }

  el.mute.setAttribute('aria-pressed', String(settings.muted));
  el.mute.textContent = settings.muted ? 'Sound off' : 'Sound on';
}

function kbd(text) {
  const k = document.createElement('kbd');
  k.textContent = text;
  return k;
}

function describe(result) {
  if (result.outcome === 'sunk') return `sunk the ${result.ship.name}!`;
  return result.outcome === 'hit' ? 'hit!' : 'miss.';
}

function cellFrom(event) {
  const cell = event.target.closest?.('.cell');
  if (!cell) return null;
  return { row: Number(cell.dataset.row), col: Number(cell.dataset.col) };
}

function playerCellAt(x, y) {
  const cell = document.elementFromPoint(x, y)?.closest('#player-board .cell');
  return cell ? { row: Number(cell.dataset.row), col: Number(cell.dataset.col) } : null;
}

// --- Placement: click ----------------------------------------------------

function place(spec, row, col) {
  const placed = game.placeShip(row, col, orientation, spec.id);
  if (placed) {
    selectedId = null;
    sound.play('place');
    setStatus(`${placed.name} placed.${game.nextShipToPlace ? '' : ' Fleet ready: start the battle.'}`);
    save();
  } else {
    sound.play('invalid');
    setStatus("That ship doesn't fit there. Try another spot or rotate.", 'warn');
  }
  render();
  return placed;
}

function pickUp(ship) {
  orientation = Board.orientationOf(ship);
  game.removeShip(ship.id);
  selectedId = ship.id;
  sound.play('place');
  setStatus(`${ship.name} lifted. Drag it or click a cell to place it again.`);
  save();
  render();
}

el.playerBoard.addEventListener('click', (event) => {
  if (suppressClick) return;
  const pos = cellFrom(event);
  if (!pos || replay || game.phase !== PLACEMENT) return;
  const occupant = game.playerBoard.cellAt(pos.row, pos.col).ship;
  if (occupant) return pickUp(occupant);
  const spec = activeShip();
  if (spec) place(spec, pos.row, pos.col);
});

el.dock.addEventListener('click', (event) => {
  if (suppressClick) return;
  const btn = event.target.closest('.dock-ship');
  if (!btn || game.phase !== PLACEMENT || isPlaced(btn.dataset.id)) return;
  selectedId = btn.dataset.id;
  const spec = FLEET.find((s) => s.id === selectedId);
  setStatus(`${spec.name} selected. Click a cell on your board to place it.`);
  render();
});

function setHover(pos) {
  if (replay || game.phase !== PLACEMENT || drag?.active) return;
  hover = pos;
  render();
}

// Mouse only: on touch a hover would leave a stale preview where the finger lifted.
el.playerBoard.addEventListener('pointerover', (event) => {
  if (event.pointerType !== 'mouse') return;
  const pos = cellFrom(event);
  if (pos) setHover(pos);
});
el.playerBoard.addEventListener('focusin', (event) => {
  const pos = cellFrom(event);
  if (pos) setHover(pos);
});
el.playerBoard.addEventListener('mouseleave', () => setHover(null));

// --- Placement: drag and drop (pointer events, so touch works too) -------

el.playerBoard.addEventListener('pointerdown', (event) => {
  suppressClick = false;
  const pos = cellFrom(event);
  if (!pos || replay || game.phase !== PLACEMENT || event.button !== 0) return;
  const ship = game.playerBoard.cellAt(pos.row, pos.col).ship;
  if (!ship) return;
  const [first] = ship.cells;
  drag = {
    spec: FLEET.find((s) => s.id === ship.id),
    offset: ship.cells.findIndex(([r, c]) => r === pos.row && c === pos.col),
    origin: { row: first[0], col: first[1], orientation: Board.orientationOf(ship) },
    x: event.clientX,
    y: event.clientY,
    pointerId: event.pointerId,
    active: false,
  };
});

el.dock.addEventListener('pointerdown', (event) => {
  suppressClick = false;
  const btn = event.target.closest('.dock-ship');
  if (!btn || game.phase !== PLACEMENT || event.button !== 0 || isPlaced(btn.dataset.id)) return;
  drag = {
    spec: FLEET.find((s) => s.id === btn.dataset.id),
    offset: 0,
    origin: null,
    x: event.clientX,
    y: event.clientY,
    pointerId: event.pointerId,
    active: false,
  };
});

document.addEventListener('pointermove', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  if (!drag.active) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < DRAG_THRESHOLD_PX) return;
    drag.active = true;
    if (drag.origin) {
      orientation = drag.origin.orientation;
      game.removeShip(drag.spec.id);
    }
    selectedId = drag.spec.id;
    ghost = makeGhost(drag.spec);
    document.body.classList.add('dragging');
  }
  event.preventDefault();
  // Touch drags can't scroll the page themselves, so scroll when the pointer nears an edge.
  if (event.clientY > innerHeight - DRAG_SCROLL_EDGE_PX) scrollBy(0, DRAG_SCROLL_STEP_PX);
  else if (event.clientY < DRAG_SCROLL_EDGE_PX) scrollBy(0, -DRAG_SCROLL_STEP_PX);
  moveGhost(event.clientX, event.clientY);
  hover = playerCellAt(event.clientX, event.clientY);
  render();
});

document.addEventListener('pointerup', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) {
    // A drag cancelled with Escape: the click after this release must not pick the ship up.
    if (suppressClick) setTimeout(() => { suppressClick = false; }, 0);
    return;
  }
  const d = drag;
  endDrag();
  if (!d.active) return; // a plain click: the click handlers take it from here
  // The click that follows this pointerup must not pick the ship up again.
  suppressClick = true;
  setTimeout(() => { suppressClick = false; }, 0);
  drop(d, playerCellAt(event.clientX, event.clientY), event.pointerType === 'mouse');
});

document.addEventListener('pointercancel', (event) => {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const d = drag;
  endDrag();
  if (d.active) drop(d, null);
});

function drop(d, pos, keepHover = false) {
  const at = pos && anchorFor(pos, d.offset, orientation);
  // A touch has no hover, so don't leave a stale preview where the finger lifted.
  hover = keepHover ? pos : null;
  if (at && game.placeShip(at.row, at.col, orientation, d.spec.id)) {
    selectedId = null;
    sound.play('place');
    setStatus(`${d.spec.name} placed.${game.nextShipToPlace ? '' : ' Fleet ready: start the battle.'}`);
  } else if (d.origin) {
    game.placeShip(d.origin.row, d.origin.col, d.origin.orientation, d.spec.id);
    orientation = d.origin.orientation;
    selectedId = null;
    sound.play('invalid');
    setStatus(`The ${d.spec.name} doesn't fit there, so it went back to its berth.`, 'warn');
  } else if (pos) {
    sound.play('invalid');
    setStatus("That ship doesn't fit there. Try another spot or rotate.", 'warn');
  } else {
    setStatus(`Drop the ${d.spec.name} on your board, or click a cell to place it.`);
  }
  save();
  render();
}

function endDrag() {
  drag = null;
  ghost?.remove();
  ghost = null;
  document.body.classList.remove('dragging');
}

function makeGhost(spec) {
  const node = document.createElement('div');
  node.className = 'drag-ghost';
  node.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < spec.length; i++) node.append(document.createElement('i'));
  document.body.append(node);
  return node;
}

function moveGhost(x, y) {
  if (!ghost) return;
  ghost.classList.toggle('vertical', orientation === VERTICAL);
  ghost.style.transform = `translate(${x}px, ${y}px)`;
}

function rotate() {
  if (game.phase !== PLACEMENT) return;
  orientation = orientation === HORIZONTAL ? VERTICAL : HORIZONTAL;
  if (ghost) ghost.classList.toggle('vertical', orientation === VERTICAL);
  render();
}

el.rotate.addEventListener('click', rotate);
document.addEventListener('keydown', (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.target.closest?.('select')) return;
  if (event.key === 'Escape' && replay && !el.dialog.open) return exitReplay();
  if (event.key === 'Escape' && scanMode) return toggleScan();
  if (event.key === 'r' || event.key === 'R') rotate();
  if (event.key === 'Escape' && game.phase === PLACEMENT && (drag || selectedId)) {
    const d = drag;
    endDrag();
    if (d?.active) {
      suppressClick = true;
      drop(d, null);
    }
    selectedId = null;
    render();
  }
});

el.randomize.addEventListener('click', () => {
  endDrag();
  selectedId = null;
  game.randomizePlayerFleet();
  sound.play('place');
  setStatus('Fleet placed at random. Start the battle or randomize again.');
  save();
  render();
});

el.clear.addEventListener('click', () => {
  endDrag();
  selectedId = null;
  game.clearPlayerFleet();
  setStatus('Board cleared. Place your fleet.');
  save();
  render();
});

function changeOptions(options) {
  settings = { ...settings, ...options };
  store.saveSettings(settings);
  if (game.phase === PLACEMENT) game.setOptions(options);
  save();
  const salvo = game.rules === SALVO ? ' Salvo: each side fires one shot per ship it has afloat.' : '';
  setStatus(`${game.difficulty[0].toUpperCase()}${game.difficulty.slice(1)} opponent, ${game.rules} rules.${salvo}`);
  render();
}

el.difficulty.addEventListener('change', () => changeOptions({ difficulty: el.difficulty.value }));
el.rules.addEventListener('change', () => changeOptions({ rules: el.rules.value }));

el.start.addEventListener('click', () => {
  if (!game.startBattle()) return;
  hover = null;
  selectedId = null;
  sound.play('ping');
  setStatus(`Battle stations! Fire at the enemy waters.${salvoNote()}`);
  save();
  render();
  enemyCells[0][0].focus();
});

// --- Battle ----------------------------------------------------------------

el.enemyBoard.addEventListener('click', (event) => {
  const pos = cellFrom(event);
  if (!pos || replay) return;
  if (scanMode) return sonarScan(pos);
  const result = game.playerFire(pos.row, pos.col);
  if (!result) return;
  sound.shot(result.outcome, true);
  setStatus(`You fire at ${coordName(result.row, result.col)}: ${describe(result)}${salvoNote()}`, result.outcome);
  save();
  render();
  if (result.outcome === 'sunk') announceSink(el.enemyPanel, `Enemy ${result.ship.name} sunk`);
  if (game.phase === OVER) return finish();
  if (game.turn === COMPUTER) scheduleComputer();
});

// --- Sonar scan --------------------------------------------------------------

const contacts = (n) => `${n} ship cell${n === 1 ? '' : 's'}`;

function toggleScan() {
  if (!scanMode && !(game.phase === BATTLE && game.turn === PLAYER && game.scansLeft > 0)) return;
  scanMode = !scanMode;
  scanHover = null;
  setStatus(scanMode
    ? 'Sonar armed: pick a cell to scan the 3×3 area around it. Costs one shot.'
    : `Sonar scan cancelled.${salvoNote()}`);
  render();
}

function sonarScan(pos) {
  const scan = game.playerScan(pos.row, pos.col);
  if (!scan) return;
  scanMode = false;
  scanHover = null;
  sound.play('ping');
  setStatus(`Sonar around ${coordName(scan.row, scan.col)}: ${contacts(scan.count)} detected.${salvoNote()}`);
  save();
  render();
  if (game.turn === COMPUTER) scheduleComputer();
}

function setScanHover(pos) {
  if (!scanMode) return;
  scanHover = pos;
  render();
}

el.scan.addEventListener('click', toggleScan);
el.enemyBoard.addEventListener('pointerover', (event) => {
  if (event.pointerType === 'mouse') setScanHover(cellFrom(event));
});
el.enemyBoard.addEventListener('focusin', (event) => setScanHover(cellFrom(event)));
el.enemyBoard.addEventListener('mouseleave', () => setScanHover(null));

function scheduleComputer(delay = COMPUTER_DELAY_MS) {
  const current = game;
  computerTimer = setTimeout(() => computerTurn(current), delay);
}

function computerTurn(forGame) {
  computerTimer = null;
  if (forGame !== game) return;
  const result = game.computerFire();
  if (!result) return;
  sound.shot(result.outcome, false);
  const more = game.phase === BATTLE && game.turn === COMPUTER;
  setStatus(
    `Enemy fires at ${coordName(result.row, result.col)}: ${describe(result)}${more ? '' : ` Your turn.${salvoNote()}`}`,
    result.outcome === 'miss' ? '' : 'enemy-hit',
  );
  save();
  render();
  if (result.outcome === 'sunk') announceSink(el.playerPanel, `Your ${result.ship.name} was sunk`);
  if (game.phase === OVER) return finish();
  if (more) scheduleComputer(SALVO_GAP_MS);
}

function finish() {
  const won = game.winner === PLAYER;
  const { shots, hits } = game.shotStats(PLAYER);
  const accuracy = shots ? Math.round((hits / shots) * 100) : 0;
  // Re-read first: another tab may have finished a game since this one loaded.
  stats = recordGame(store.loadStats(stats), { won, shots, hits });
  store.saveStats(stats);
  const award = awardMedals(store.loadMedals(medals), game, stats);
  medals = award.earned;
  store.saveMedals(medals);
  const daily = game.daily ? store.recordDaily(game.daily, { won, shots, hits }, dailyResults) : null;
  if (daily) dailyResults = { ...dailyResults, [game.daily]: daily.result };
  const heat = intelHeat(game.log);
  intel = { heat, camouflage: camouflageScore(heat, game.playerBoard) };
  store.saveReplay(game);
  try {
    savedReplay = new Replay(game.toJSON());
  } catch {
    savedReplay = null;
  }
  render();
  sound.play(won ? 'win' : 'lose');
  const medalNote = award.fresh.length ? ` Medal earned: ${award.fresh.map((m) => m.name).join(', ')}.` : '';
  setStatus(`${won ? 'Victory! The enemy fleet is destroyed.' : 'Defeat. Your fleet has been sunk.'}${medalNote} Check Enemy intel to see where it hunted.`, won ? 'win' : 'loss');
  if (award.fresh.length) setTimeout(() => sound.play('medal'), 900);
  el.resultTitle.textContent = won ? 'Victory' : 'Defeat';
  el.resultDetail.textContent = won
    ? `You sank the enemy fleet in ${shots} shots (${accuracy}% accuracy). Win streak: ${stats.streak}.`
    : `The enemy sank your fleet in ${game.shotStats(COMPUTER).shots} shots. Its remaining ships are now revealed.`;
  el.dialog.dataset.result = won ? 'win' : 'loss';
  el.resultMedals.hidden = award.fresh.length === 0;
  el.resultMedals.replaceChildren(...award.fresh.map((m) => {
    const li = document.createElement('li');
    li.textContent = `${m.name}: ${m.description}`;
    return li;
  }));
  el.resultDaily.hidden = !daily;
  if (daily) {
    const r = daily.result;
    el.resultDaily.textContent = daily.first
      ? `Daily challenge ${game.daily} recorded.`
      : `Daily challenge ${game.daily}: your first attempt (${r.won ? 'victory' : 'defeat'} in ${r.shots} shots) is the one recorded.`;
  }
  el.share.hidden = !game.daily;
  el.share.textContent = 'Share result';
  celebrate(won);
  const finished = game;
  setTimeout(() => {
    if (finished !== game || el.dialog.open) return;
    el.dialog.returnValue = '';
    el.dialog.showModal();
  }, RESULT_DELAY_MS);
}

// --- Effects (decorative; the status line announces everything) ------------

function announceSink(panel, text) {
  const toast = document.createElement('div');
  toast.className = 'sink-toast';
  toast.setAttribute('aria-hidden', 'true');
  toast.textContent = text;
  panel.append(toast);
  setTimeout(() => toast.remove(), 1800);
}

function celebrate(won) {
  const board = (won ? el.enemyBoard : el.playerBoard).getBoundingClientRect();
  const fx = document.createElement('div');
  fx.className = `fx ${won ? 'fx-win' : 'fx-loss'}`;
  fx.setAttribute('aria-hidden', 'true');
  fx.style.setProperty('--x', `${board.left + board.width / 2}px`);
  fx.style.setProperty('--y', `${board.top + board.height / 2}px`);
  for (let i = 0; i < 3; i++) fx.append(fxPart('fx-ring'));
  if (won) {
    for (let i = 0; i < 40; i++) {
      const spark = fxPart('fx-spark');
      const angle = Math.random() * Math.PI * 2;
      const distance = 120 + Math.random() * 220;
      spark.style.setProperty('--dx', `${Math.cos(angle) * distance}px`);
      spark.style.setProperty('--dy', `${Math.sin(angle) * distance}px`);
      spark.style.setProperty('--c', SPARK_COLORS[i % SPARK_COLORS.length]);
      spark.style.animationDelay = `${Math.random() * 0.25}s`;
      fx.append(spark);
    }
  } else {
    fx.append(fxPart('fx-vignette'));
  }
  document.body.append(fx);
  document.body.dataset.result = won ? 'win' : 'loss';
  setTimeout(() => fx.remove(), 2500);
}

function fxPart(className) {
  const part = document.createElement('span');
  part.className = className;
  return part;
}

function clearEffects() {
  for (const node of document.querySelectorAll('.fx, .sink-toast')) node.remove();
  delete document.body.dataset.result;
}

el.mute.addEventListener('click', () => {
  settings = { ...settings, muted: !settings.muted };
  sound.setMuted(settings.muted);
  store.saveSettings(settings);
  if (!settings.muted) sound.play('place');
  render();
});

el.restart.addEventListener('click', newGame);
el.daily.addEventListener('click', newDailyGame);

el.intel.addEventListener('click', () => {
  intelOn = !intelOn;
  setStatus(intelOn
    ? `Enemy intel: the hotter the cell, the more the enemy's own shot results pointed at it during the battle. Camouflage ${intel.camouflage}/100: higher means your ships sat in colder water.`
    : 'Enemy intel hidden.');
  render();
});

el.share.addEventListener('click', async () => {
  const text = shareText(game, location.href.split(/[?#]/)[0]);
  try {
    if (navigator.share) {
      await navigator.share({ text });
      return;
    }
    await navigator.clipboard.writeText(text);
    el.share.textContent = 'Copied!';
  } catch (error) {
    if (error?.name === 'AbortError') return;
    window.prompt('Copy your result:', text);
  }
});
el.dialog.addEventListener('close', () => {
  if (el.dialog.returnValue === 'again') newGame();
  if (el.dialog.returnValue === 'replay') startReplay();
});

// --- Battle replay ---------------------------------------------------------------

function startReplay() {
  if (!savedReplay || game.phase === BATTLE) return;
  clearTimeout(computerTimer);
  clearEffects();
  endDrag();
  scanMode = false;
  hover = null;
  savedReplay.seek(0);
  replay = { model: savedReplay, timer: null, playing: false };
  setStatus('Battle replay: both fleets are shown. Play it, or step shot by shot.');
  playReplay();
  el.replayPlay.focus();
}

function playReplay() {
  if (replay.model.done) replay.model.seek(0);
  replay.playing = true;
  render();
  scheduleReplay();
}

function pauseReplay() {
  replay.playing = false;
  clearTimeout(replay.timer);
  render();
}

function scheduleReplay() {
  clearTimeout(replay.timer);
  replay.timer = setTimeout(() => {
    if (!replay?.playing) return;
    stepReplay();
    if (replay.model.done) pauseReplay();
    else scheduleReplay();
  }, REPLAY_STEP_MS / Number(el.replaySpeed.value || 1));
}

function stepReplay() {
  const entry = replay.model.step();
  if (!entry) return;
  if (entry.outcome === 'scan') sound.play('ping');
  else sound.shot(entry.outcome, entry.shooter === PLAYER);
  replayStatus(entry);
  render();
  if (entry.outcome === 'sunk') {
    const mine = entry.shooter === COMPUTER;
    announceSink(mine ? el.playerPanel : el.enemyPanel, mine ? `Your ${entry.ship.name} was sunk` : `Enemy ${entry.ship.name} sunk`);
  }
}

function seekReplay(position) {
  pauseReplay();
  clearEffects();
  replay.model.seek(position);
  replayStatus(replay.model.game.log.at(-1));
  render();
}

function replayStatus(entry) {
  const { game: g, done } = replay.model;
  if (done) {
    const turns = g.log.at(-1)?.volley ?? 0;
    setStatus(`Replay finished: ${g.winner === PLAYER ? 'you won' : 'the enemy won'} on turn ${turns}.`, g.winner === PLAYER ? 'win' : 'loss');
  } else if (!entry) {
    setStatus('Replay: the battle begins.');
  } else if (entry.outcome === 'scan') {
    setStatus(`Turn ${entry.volley}: you scan around ${coordName(entry.row, entry.col)}: ${contacts(entry.count)} detected.`);
  } else {
    const you = entry.shooter === PLAYER;
    setStatus(`Turn ${entry.volley}: ${you ? 'you fire' : 'enemy fires'} at ${coordName(entry.row, entry.col)}: ${describe(entry)}`,
      you ? entry.outcome : entry.outcome === 'miss' ? '' : 'enemy-hit');
  }
}

function stopReplay() {
  if (!replay) return;
  clearTimeout(replay.timer);
  replay = null;
  clearEffects();
}

function exitReplay() {
  stopReplay();
  setStatus(game.phase === OVER
    ? 'Replay closed. Press New game for another battle.'
    : 'Replay closed. Place your fleet.');
  render();
}

el.replayOpen.addEventListener('click', startReplay);
el.replayExit.addEventListener('click', exitReplay);
el.replayPlay.addEventListener('click', () => (replay.playing ? pauseReplay() : playReplay()));
el.replayBack.addEventListener('click', () => seekReplay(replay.model.position - 1));
el.replayForward.addEventListener('click', () => {
  pauseReplay();
  stepReplay();
});
el.replaySeek.addEventListener('input', () => seekReplay(Number(el.replaySeek.value)));
el.replaySpeed.addEventListener('change', () => {
  if (replay?.playing) scheduleReplay();
});

// iOS Safari only starts audio inside a user gesture, so unlock on the first one.
// A touch pointerdown doesn't count as a gesture there; touchend and click do.
for (const type of ['pointerdown', 'touchend', 'click', 'keydown']) {
  document.addEventListener(type, () => sound.unlock(), { capture: true, passive: true });
}

resume();
