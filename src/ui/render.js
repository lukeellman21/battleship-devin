import { BOARD_SIZE, HORIZONTAL } from '../game/ships.js';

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
export function renderBoard(cells, board, { revealShips, preview = null, interactive = () => false }) {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const { ship, shot, sunk } = board.cellAt(r, c);
      const classes = ['cell'];
      const showShip = ship && (revealShips || sunk);
      if (showShip) classes.push('ship', ...shipEdges(ship, r, c));
      if (shot) classes.push(shot);
      if (sunk) classes.push('sunk');
      if (preview?.keys.has(`${r},${c}`)) classes.push(preview.valid ? 'preview' : 'preview-invalid');
      const className = classes.join(' ');
      const el = cells[r][c];
      if (el.className !== className) el.className = className;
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
      const ariaLabel = `${coordName(r, c)}, ${state}`;
      if (el.getAttribute('aria-label') !== ariaLabel) el.setAttribute('aria-label', ariaLabel);
    }
  }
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
