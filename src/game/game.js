import { Board, placeFleetRandomly, inBounds } from './board.js';
import { HuntTargetAI } from './ai.js';
import { FLEET } from './ships.js';

export const PLACEMENT = 'placement';
export const BATTLE = 'battle';
export const OVER = 'over';

export const PLAYER = 'player';
export const COMPUTER = 'computer';

/** Copy only what Battleship rules let the shooter know. */
function publicResult({ outcome, ship }) {
  return ship ? { outcome, ship: { name: ship.name, length: ship.length } } : { outcome };
}

export class Game {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.phase = PLACEMENT;
    this.turn = PLAYER;
    this.winner = null;
    this.playerBoard = new Board();
    this.enemyBoard = placeFleetRandomly(new Board(), rng);
    this.ai = new HuntTargetAI({ rng, fleetLengths: FLEET.map((s) => s.length) });
  }

  get nextShipToPlace() {
    return FLEET.find((spec) => !this.playerBoard.ships.some((s) => s.id === spec.id)) ?? null;
  }

  canPlaceNext(row, col, orientation) {
    const spec = this.nextShipToPlace;
    return this.phase === PLACEMENT && !!spec &&
      this.playerBoard.canPlace(spec.length, row, col, orientation);
  }

  /** Place the next unplaced ship. Returns the ship, or null if not allowed. */
  placeShip(row, col, orientation) {
    if (!this.canPlaceNext(row, col, orientation)) return null;
    return this.playerBoard.place(this.nextShipToPlace, row, col, orientation);
  }

  randomizePlayerFleet() {
    if (this.phase !== PLACEMENT) return;
    this.playerBoard = placeFleetRandomly(new Board(), this.rng);
  }

  clearPlayerFleet() {
    if (this.phase !== PLACEMENT) return;
    this.playerBoard = new Board();
  }

  startBattle() {
    if (this.phase !== PLACEMENT || this.nextShipToPlace) return false;
    this.phase = BATTLE;
    this.turn = PLAYER;
    return true;
  }

  canPlayerFire(row, col) {
    return this.phase === BATTLE && this.turn === PLAYER &&
      inBounds(row, col) && !this.enemyBoard.hasShot(row, col);
  }

  /** Player fires at the enemy board. Returns the result, or null if not allowed. */
  playerFire(row, col) {
    if (!this.canPlayerFire(row, col)) return null;
    const result = publicResult(this.enemyBoard.receiveShot(row, col));
    this.#afterShot(this.enemyBoard, PLAYER, COMPUTER);
    return { row, col, ...result };
  }

  /** Computer takes its turn. Returns the result, or null if it is not its turn. */
  computerFire() {
    if (this.phase !== BATTLE || this.turn !== COMPUTER) return null;
    const { row, col } = this.ai.nextShot();
    const result = publicResult(this.playerBoard.receiveShot(row, col));
    this.ai.recordResult(row, col, result);
    this.#afterShot(this.playerBoard, COMPUTER, PLAYER);
    return { row, col, ...result };
  }

  #afterShot(targetBoard, shooter, other) {
    if (targetBoard.allSunk()) {
      this.phase = OVER;
      this.winner = shooter;
    } else {
      this.turn = other;
    }
  }
}
