import { BOARD_SIZE, FLEET, HORIZONTAL, VERTICAL } from './ships.js';
import { randomInt } from './rng.js';

export function inBounds(row, col) {
  return (
    Number.isInteger(row) && Number.isInteger(col) &&
    row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE
  );
}

export function shipCells(length, row, col, orientation) {
  const cells = [];
  for (let i = 0; i < length; i++) {
    cells.push(orientation === HORIZONTAL ? [row, col + i] : [row + i, col]);
  }
  return cells;
}

const key = (row, col) => row * BOARD_SIZE + col;

export class Board {
  constructor() {
    this.ships = [];
    this.occupied = new Map(); // cell key -> ship
    this.shots = new Map(); // cell key -> 'hit' | 'miss'
  }

  canPlace(length, row, col, orientation) {
    if (orientation !== HORIZONTAL && orientation !== VERTICAL) return false;
    return shipCells(length, row, col, orientation).every(
      ([r, c]) => inBounds(r, c) && !this.occupied.has(key(r, c)),
    );
  }

  place(spec, row, col, orientation) {
    if (this.ships.some((s) => s.id === spec.id)) {
      throw new Error(`${spec.name} is already placed`);
    }
    if (!this.canPlace(spec.length, row, col, orientation)) {
      throw new Error(`${spec.name} cannot be placed there`);
    }
    const ship = {
      id: spec.id,
      name: spec.name,
      length: spec.length,
      cells: shipCells(spec.length, row, col, orientation),
      hits: 0,
    };
    for (const [r, c] of ship.cells) this.occupied.set(key(r, c), ship);
    this.ships.push(ship);
    return ship;
  }

  /** Take a ship off the board (placement only: it must not have been hit). */
  remove(id) {
    const ship = this.ships.find((s) => s.id === id);
    if (!ship || ship.hits > 0) return null;
    for (const [r, c] of ship.cells) this.occupied.delete(key(r, c));
    this.ships = this.ships.filter((s) => s !== ship);
    return ship;
  }

  /** Orientation of a placed ship. */
  static orientationOf(ship) {
    return ship.length > 1 && ship.cells[0][0] === ship.cells[1][0] ? HORIZONTAL : VERTICAL;
  }

  hasShot(row, col) {
    return this.shots.has(key(row, col));
  }

  /**
   * Fire at a cell. Returns only what an opponent is told in real Battleship:
   * { outcome: 'miss' } | { outcome: 'hit' } | { outcome: 'sunk', ship: { name, length } }
   */
  receiveShot(row, col) {
    if (!inBounds(row, col)) throw new RangeError(`Shot out of bounds: ${row},${col}`);
    const k = key(row, col);
    if (this.shots.has(k)) throw new Error(`Cell already targeted: ${row},${col}`);
    const ship = this.occupied.get(k);
    if (!ship) {
      this.shots.set(k, 'miss');
      return { outcome: 'miss' };
    }
    this.shots.set(k, 'hit');
    ship.hits += 1;
    if (ship.hits === ship.length) {
      return { outcome: 'sunk', ship: { name: ship.name, length: ship.length } };
    }
    return { outcome: 'hit' };
  }

  isSunk(ship) {
    return ship.hits >= ship.length;
  }

  allSunk() {
    return this.ships.length > 0 && this.ships.every((s) => this.isSunk(s));
  }

  /** Rendering helper: what is at a cell, from the owner's point of view. */
  cellAt(row, col) {
    const k = key(row, col);
    const ship = this.occupied.get(k) ?? null;
    return {
      ship,
      shot: this.shots.get(k) ?? null,
      sunk: ship ? this.isSunk(ship) : false,
    };
  }
}

export function placeFleetRandomly(board, rng, fleet = FLEET) {
  for (const spec of fleet) {
    for (let attempt = 0; ; attempt++) {
      if (attempt > 10000) throw new Error('Could not place fleet');
      const orientation = rng() < 0.5 ? HORIZONTAL : VERTICAL;
      const row = randomInt(rng, BOARD_SIZE);
      const col = randomInt(rng, BOARD_SIZE);
      if (board.canPlace(spec.length, row, col, orientation)) {
        board.place(spec, row, col, orientation);
        break;
      }
    }
  }
  return board;
}
