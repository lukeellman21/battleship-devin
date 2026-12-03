import { Game, PLACEMENT, BATTLE, OVER, PLAYER, COMPUTER } from '../game/game.js';
import { FLEET, HORIZONTAL, VERTICAL } from '../game/ships.js';
import { buildBoard, renderBoard, renderFleet, previewCells, coordName } from './render.js';

const COMPUTER_DELAY_MS = 550;
const RESULT_DELAY_MS = 1700;
const SPARK_COLORS = ['#38bdf8', '#34d399', '#fbbf24', '#e6eef8'];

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
  playerBoard: $('player-board'),
  enemyBoard: $('enemy-board'),
  playerPanel: $('player-panel'),
  enemyPanel: $('enemy-panel'),
  enemyOverlay: $('enemy-overlay'),
  playerFleet: $('player-fleet'),
  enemyFleet: $('enemy-fleet'),
  dialog: $('result-dialog'),
  resultTitle: $('result-title'),
  resultDetail: $('result-detail'),
};

const playerCells = buildBoard(el.playerBoard);
const enemyCells = buildBoard(el.enemyBoard);

let game;
let orientation = HORIZONTAL;
let hover = null; // { row, col } on the player board during placement
let computerTimer = null;
let stats;

function newGame() {
  clearTimeout(computerTimer);
  computerTimer = null;
  if (el.dialog.open) el.dialog.close();
  clearEffects();
  game = new Game();
  orientation = HORIZONTAL;
  hover = null;
  stats = { shots: 0, hits: 0 };
  setStatus('Place your fleet. Click a cell on your board, or press Randomize.');
  render();
}

function setStatus(text, tone = '') {
  el.status.textContent = text;
  el.status.dataset.tone = tone;
}

function render() {
  const placing = game.phase === PLACEMENT;
  const next = game.nextShipToPlace;

  let preview = null;
  if (placing && next && hover) {
    preview = {
      keys: previewCells(next.length, hover.row, hover.col, orientation),
      valid: game.canPlaceNext(hover.row, hover.col, orientation),
    };
  }

  renderBoard(playerCells, game.playerBoard, {
    revealShips: true,
    preview,
    interactive: () => placing && !!next,
  });
  renderBoard(enemyCells, game.enemyBoard, {
    revealShips: game.phase === OVER,
    interactive: (r, c) => game.canPlayerFire(r, c),
  });
  renderFleet(el.playerFleet, FLEET, game.playerBoard, { showDamage: true });
  renderFleet(el.enemyFleet, FLEET, game.enemyBoard, { showDamage: false });

  el.placement.hidden = !placing;
  el.enemyOverlay.hidden = !placing;
  el.enemyPanel.classList.toggle('inactive', placing);
  el.enemyPanel.classList.toggle('waiting', game.phase === BATTLE && game.turn === COMPUTER);
  el.playerBoard.classList.toggle('placing', placing && !!next);
  el.start.disabled = !!next;
  el.rotate.textContent = '';
  el.rotate.append(`Rotate: ${orientation === HORIZONTAL ? 'Horizontal' : 'Vertical'} `, kbd('R'));
  el.prompt.textContent = next
    ? `Place your ${next.name} (${next.length} cells)`
    : 'Fleet ready. Start the battle when you are.';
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
  const cell = event.target.closest('.cell');
  if (!cell) return null;
  return { row: Number(cell.dataset.row), col: Number(cell.dataset.col) };
}

// --- Placement -------------------------------------------------------------

el.playerBoard.addEventListener('click', (event) => {
  const pos = cellFrom(event);
  if (!pos || game.phase !== PLACEMENT) return;
  const placed = game.placeShip(pos.row, pos.col, orientation);
  if (!placed) {
    setStatus("That ship doesn't fit there. Try another spot or rotate.", 'warn');
  } else {
    setStatus(`${placed.name} placed.`);
  }
  render();
});

el.playerBoard.addEventListener('mouseover', (event) => {
  const pos = cellFrom(event);
  if (!pos || game.phase !== PLACEMENT) return;
  hover = pos;
  render();
});

el.playerBoard.addEventListener('focusin', (event) => {
  const pos = cellFrom(event);
  if (!pos || game.phase !== PLACEMENT) return;
  hover = pos;
  render();
});

el.playerBoard.addEventListener('mouseleave', () => {
  hover = null;
  if (game.phase === PLACEMENT) render();
});

function rotate() {
  if (game.phase !== PLACEMENT) return;
  orientation = orientation === HORIZONTAL ? VERTICAL : HORIZONTAL;
  render();
}

el.rotate.addEventListener('click', rotate);
document.addEventListener('keydown', (event) => {
  if ((event.key === 'r' || event.key === 'R') && !event.ctrlKey && !event.metaKey && !event.altKey) {
    rotate();
  }
});

el.randomize.addEventListener('click', () => {
  game.randomizePlayerFleet();
  setStatus('Fleet placed at random. Start the battle or randomize again.');
  render();
});

el.clear.addEventListener('click', () => {
  game.clearPlayerFleet();
  setStatus('Board cleared. Place your fleet.');
  render();
});

el.start.addEventListener('click', () => {
  if (!game.startBattle()) return;
  hover = null;
  setStatus('Battle stations! Fire at the enemy waters.');
  render();
  enemyCells[0][0].focus();
});

// --- Battle ----------------------------------------------------------------

el.enemyBoard.addEventListener('click', (event) => {
  const pos = cellFrom(event);
  if (!pos) return;
  const result = game.playerFire(pos.row, pos.col);
  if (!result) return;
  stats.shots += 1;
  if (result.outcome !== 'miss') stats.hits += 1;
  setStatus(`You fire at ${coordName(result.row, result.col)}: ${describe(result)}`, result.outcome);
  render();
  if (result.outcome === 'sunk') announceSink(el.enemyPanel, `Enemy ${result.ship.name} sunk`);
  if (game.phase === OVER) return finish();
  const current = game;
  computerTimer = setTimeout(() => computerTurn(current), COMPUTER_DELAY_MS);
});

function computerTurn(forGame) {
  computerTimer = null;
  if (forGame !== game) return;
  const result = game.computerFire();
  if (!result) return;
  const tone = result.outcome === 'miss' ? '' : 'enemy-hit';
  setStatus(
    `Enemy fires at ${coordName(result.row, result.col)}: ${describe(result)} Your turn.`,
    tone,
  );
  render();
  if (result.outcome === 'sunk') announceSink(el.playerPanel, `Your ${result.ship.name} was sunk`);
  if (game.phase === OVER) finish();
}

function finish() {
  const won = game.winner === PLAYER;
  const accuracy = stats.shots ? Math.round((stats.hits / stats.shots) * 100) : 0;
  setStatus(won ? 'Victory! The enemy fleet is destroyed.' : 'Defeat. Your fleet has been sunk.', won ? 'win' : 'loss');
  el.resultTitle.textContent = won ? 'Victory' : 'Defeat';
  el.resultDetail.textContent = won
    ? `You sank the enemy fleet in ${stats.shots} shots (${accuracy}% accuracy).`
    : `The enemy sank your fleet in ${game.ai.shotsFired} shots. Its remaining ships are now revealed.`;
  el.dialog.dataset.result = won ? 'win' : 'loss';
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

el.restart.addEventListener('click', newGame);
el.dialog.addEventListener('close', () => {
  if (el.dialog.returnValue === 'again') newGame();
});

newGame();
