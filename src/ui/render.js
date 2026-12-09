import { BOARD_SIZE, HORIZONTAL } from '../game/ships.js';
import { winRate } from '../game/stats.js';
import { MEDALS } from '../game/medals.js';

export const COLUMNS = 'ABCDEFGHIJ';

export function coordName(row, col) {
  return `${COLUMNS[col]}${row + 1}`;
}

/** Build the 11x11 grid (labels + 100 cell buttons) once. Returns cells[row][col]. */
export function buildBoard(container) {
  container.replaceChildren();
  const cells = [];
  container.append(label(''));
  for (let c = 0; c < BOARD_SIZE; c++) container.append(label(COLUMNS[c]));
  for (let r = 0; r < BOARD_SIZE; r++) {
    container.append(label(String(r + 1)));
    const row = [];
    for (let c = 0; c < BOARD_SIZE; c++) {
      const cell = document.createElement('button');
      cell.type = 'button';
      cell.className = 'cell';
      cell.dataset.row = r;
      cell.dataset.col = c;
      cell.setAttribute('role', 'gridcell');
      container.append(cell);
      row.push(cell);
    }
    cells.push(row);
  }
  return cells;
}

function label(text) {
  const el = document.createElement('span');
  el.className = 'label';
  el.setAttribute('aria-hidden', 'true');
  el.textContent = text;
  return el;
}

/**
 * Update cell classes from board state. Only touches cells whose state
 * changed, so CSS animations play once per new shot.
 */
export function renderBoard(cells, board, {
  revealShips, preview = null, interactive = () => false, scans = [], scanPreview = null, heat = null,
}) {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const { ship, shot, sunk } = board.cellAt(r, c);
      const classes = ['cell'];
      const showShip = ship && (revealShips || sunk);
      if (showShip) classes.push('ship', ...shipEdges(ship, r, c));
      if (shot) classes.push(shot);
      if (sunk) classes.push('sunk');
      if (preview?.keys.has(`${r},${c}`)) classes.push(preview.valid ? 'preview' : 'preview-invalid');
      if (scans.some((s) => Math.abs(s.row - r) <= 1 && Math.abs(s.col - c) <= 1)) classes.push('scanned');
      if (scanPreview?.has(`${r},${c}`)) classes.push('scan-preview');
      if (heat) classes.push('heat');
      const className = classes.join(' ');
      const el = cells[r][c];
      const scan = scans.find((s) => s.row === r && s.col === c);
      renderScanBadge(el, scan);
      if (el.className !== className) el.className = className;
      const heatValue = heat ? heat[r][c].toFixed(2) : '';
      if (el.style && el.style.getPropertyValue('--heat') !== heatValue) {
        if (heat) el.style.setProperty('--heat', heatValue);
        else el.style.removeProperty('--heat');
      }
      if (sunk && el.style) {
        const seg = String(ship.cells.findIndex(([sr, sc]) => sr === r && sc === c));
        if (el.style.getPropertyValue('--seg') !== seg) el.style.setProperty('--seg', seg);
      }

      // aria-disabled instead of disabled: a disabled button drops keyboard
      // focus, which would reset the player's position after every turn.
      // Inactive cells leave the Tab order but keep focus if they have it.
      const active = interactive(r, c);
      const inactive = String(!active);
      if (el.getAttribute('aria-disabled') !== inactive) el.setAttribute('aria-disabled', inactive);
      const tabIndex = active ? 0 : -1;
      if (el.tabIndex !== tabIndex) el.tabIndex = tabIndex;
      const state = sunk ? 'sunk' : shot ?? (showShip ? `${ship.name}` : 'water');
      const sonar = scan ? `, sonar: ${contacts(scan.count)} nearby` : '';
      const intel = heat ? `, enemy intel ${Math.round(heat[r][c] * 100)}%` : '';
      const ariaLabel = `${coordName(r, c)}, ${state}${sonar}${intel}`;
      if (el.getAttribute('aria-label') !== ariaLabel) el.setAttribute('aria-label', ariaLabel);
    }
  }
}

const contacts = (n) => `${n} ship cell${n === 1 ? '' : 's'}`;

/** The sonar count badge shown on the centre cell of a scan. */
function renderScanBadge(el, scan) {
  if (!el.querySelector) return; // not a real DOM node (unit tests)
  const badge = el.querySelector('.scan-count');
  if (!scan) {
    badge?.remove();
    return;
  }
  if (badge?.textContent === String(scan.count)) return;
  const node = badge ?? document.createElement('span');
  node.className = 'scan-count';
  node.setAttribute('aria-hidden', 'true');
  node.textContent = String(scan.count);
  if (!badge) el.append(node);
}

function shipEdges(ship, r, c) {
  const [first] = ship.cells;
  const last = ship.cells[ship.cells.length - 1];
  const horizontal = first[0] === last[0] && ship.length > 1;
  const edges = [horizontal ? 'ship-h' : 'ship-v'];
  if (r === first[0] && c === first[1]) edges.push('ship-start');
  if (r === last[0] && c === last[1]) edges.push('ship-end');
  return edges;
}

export function renderFleet(listEl, fleet, board, { showDamage }) {
  listEl.replaceChildren(
    ...fleet.map((spec) => {
      const ship = board.ships.find((s) => s.id === spec.id);
      const sunk = ship ? board.isSunk(ship) : false;
      const li = document.createElement('li');
      li.className = sunk ? 'sunk' : '';
      li.title = `${spec.name} (${spec.length})${sunk ? ' — sunk' : ''}`;
      li.setAttribute('aria-label', li.title);
      for (let i = 0; i < spec.length; i++) {
        const pip = document.createElement('i');
        if (sunk || (showDamage && ship && i < ship.hits)) pip.className = 'hit';
        li.append(pip);
      }
      return li;
    }),
  );
}

export function previewCells(length, row, col, orientation) {
  const keys = new Set();
  for (let i = 0; i < length; i++) {
    keys.add(orientation === HORIZONTAL ? `${row},${col + i}` : `${row + i},${col}`);
  }
  return keys;
}

/** Top-left cell for a ship held by its `offset`-th segment over `pos`. */
export function anchorFor(pos, offset, orientation) {
  return orientation === HORIZONTAL
    ? { row: pos.row, col: pos.col - offset }
    : { row: pos.row - offset, col: pos.col };
}

/** Ships waiting to be placed (placed ones stay listed, dimmed). Built once, then updated. */
export function renderDock(listEl, fleet, board, activeId) {
  if (listEl.children.length !== fleet.length) {
    listEl.replaceChildren(...fleet.map((spec) => {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dock-ship';
      btn.dataset.id = spec.id;
      const name = document.createElement('span');
      name.textContent = spec.name;
      const hull = document.createElement('span');
      hull.className = 'dock-hull';
      hull.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < spec.length; i++) hull.append(document.createElement('i'));
      btn.append(hull, name);
      li.append(btn);
      return li;
    }));
  }
  fleet.forEach((spec, i) => {
    const btn = listEl.children[i].firstChild;
    const placed = board.ships.some((s) => s.id === spec.id);
    const className = `dock-ship${placed ? ' placed' : ''}${spec.id === activeId ? ' active' : ''}`;
    if (btn.className !== className) btn.className = className;
    btn.setAttribute('aria-disabled', String(placed));
    btn.setAttribute('aria-pressed', String(spec.id === activeId));
    btn.setAttribute('aria-label', `${spec.name}, ${spec.length} cells${placed ? ', placed' : ''}`);
  });
}

export function describeOutcome({ outcome, ship, count }) {
  if (outcome === 'scan') return `SCAN ${count} CONTACT${count === 1 ? '' : 'S'}`;
  if (outcome === 'sunk') return `SUNK ${ship.name.toUpperCase()}`;
  return outcome === 'hit' ? 'HIT' : 'MISS';
}

export function formatLogEntry(entry) {
  return {
    turn: String(entry.volley).padStart(2, '0'),
    who: entry.shooter === 'player' ? 'YOU' : 'ENEMY',
    coord: coordName(entry.row, entry.col),
    result: describeOutcome(entry),
  };
}

/** Newest shot first. Only adds entries that aren't shown yet. */
export function renderLog(listEl, log) {
  if (listEl.children.length > log.length) listEl.replaceChildren();
  for (let i = listEl.children.length; i < log.length; i++) {
    const entry = log[i];
    const f = formatLogEntry(entry);
    const li = document.createElement('li');
    li.className = `log-${entry.shooter} log-${entry.outcome}`;
    for (const [cls, text] of [['log-turn', f.turn], ['log-who', f.who], ['log-coord', f.coord], ['log-result', f.result]]) {
      const span = document.createElement('span');
      span.className = cls;
      span.textContent = text;
      li.append(span);
    }
    li.setAttribute('aria-label', entry.outcome === 'scan'
      ? `Turn ${entry.volley}: you scanned around ${f.coord}, ${contacts(entry.count)} detected`
      : `Turn ${entry.volley}: ${f.who === 'YOU' ? 'you' : 'enemy'} fired at ${f.coord}, ${f.result.toLowerCase()}`);
    listEl.prepend(li);
  }
}

export function statRows(stats) {
  return [
    ['Wins', stats.wins],
    ['Losses', stats.losses],
    ['Win rate', stats.played ? `${winRate(stats)}%` : '—'],
    ['Streak', stats.streak],
    ['Best streak', stats.bestStreak],
    ['Best accuracy', stats.bestAccuracy === null ? '—' : `${stats.bestAccuracy}%`],
    ['Fewest shots', stats.fewestShots ?? '—'],
  ];
}

export function renderStats(dl, stats) {
  const rows = statRows(stats);
  const key = JSON.stringify(rows);
  if (dl.dataset.key === key) return;
  dl.dataset.key = key;
  dl.replaceChildren(...rows.map(([label, value]) => {
    const div = document.createElement('div');
    const dt = document.createElement('dt');
    const dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = String(value);
    div.append(dt, dd);
    return div;
  }));
}

/** Every medal with whether it has been earned, earned ones first. */
export function medalItems(earned) {
  const items = MEDALS.map(({ id, name, description }) => ({ id, name, description, earned: earned[id] === true }));
  return [...items.filter((m) => m.earned), ...items.filter((m) => !m.earned)];
}

export function renderMedals(list, countEl, earned) {
  const items = medalItems(earned);
  const key = items.map((m) => `${m.id}:${m.earned}`).join();
  if (list.dataset.key === key) return;
  list.dataset.key = key;
  countEl.textContent = `${items.filter((m) => m.earned).length}/${items.length}`;
  list.replaceChildren(...items.map((m) => {
    const li = document.createElement('li');
    li.className = `medal${m.earned ? ' earned' : ''}`;
    li.dataset.medal = m.id;
    const icon = document.createElement('span');
    icon.className = 'medal-icon';
    icon.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    const name = document.createElement('strong');
    name.className = 'medal-name';
    name.textContent = m.name;
    const desc = document.createElement('span');
    desc.className = 'medal-desc';
    desc.textContent = m.earned ? m.description : `Locked: ${m.description}`;
    text.append(name, desc);
    li.append(icon, text);
    return li;
  }));
}
