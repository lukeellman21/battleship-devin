import { Board, placeFleetRandomly, inBounds } from './board.js';
import { createAI, DIFFICULTIES } from './ai.js';
import { createRng } from './rng.js';
import { FLEET } from './ships.js';
import { DAILY_DIFFICULTY, DAILY_RULES, dailySeed, isDailyKey } from './daily.js';

export const PLACEMENT = 'placement';
export const BATTLE = 'battle';
export const OVER = 'over';

export const PLAYER = 'player';
export const COMPUTER = 'computer';

export const CLASSIC = 'classic';
export const SALVO = 'salvo';
export const RULES = Object.freeze([CLASSIC, SALVO]);
export { DIFFICULTIES };

const SAVE_VERSION = 1;
export const SCANS_PER_GAME = 1;
export const SCAN_RADIUS = 1; // 3x3 area

/** Copy only what Battleship rules let the shooter know. */
function publicResult({ outcome, ship }) {
  return ship ? { outcome, ship: { name: ship.name, length: ship.length } } : { outcome };
}

const afloat = (board) => board.ships.filter((s) => !board.isSunk(s)).length;

export class Game {
  /**
   * @param {object} options
   * @param {number} [options.seed] seeds the random numbers; needed for toJSON()
   * @param {() => number} [options.rng] random source (defaults to one built from seed)
   * @param {'easy'|'normal'|'hard'} [options.difficulty]
   * @param {'classic'|'salvo'} [options.rules] salvo: one shot per ship still afloat
   * @param {string} [options.daily] 'YYYY-MM-DD' for that day's challenge (see Game.daily)
   */
  constructor({ seed = null, rng = null, difficulty = 'normal', rules = CLASSIC, daily = null } = {}) {
    this.#checkOptions(difficulty, rules);
    if (daily !== null) {
      const fixed = isDailyKey(daily) && seed === dailySeed(daily) && rng === null &&
        difficulty === DAILY_DIFFICULTY && rules === DAILY_RULES;
      if (!fixed) throw new Error(`Not a valid daily challenge: ${daily}`);
    }
    this.seed = seed;
    this.rng = rng ?? (seed === null ? Math.random : createRng(seed));
    this.daily = daily;
    this.initialOptions = daily ? { difficulty, rules, daily } : { difficulty, rules };
    this.difficulty = difficulty;
    this.rules = rules;
    this.phase = PLACEMENT;
    this.turn = PLAYER;
    this.winner = null;
    this.shotsLeft = 0;
    this.volley = 0;
    this.scansLeft = SCANS_PER_GAME;
    this.scans = []; // { row, col, count }
    this.log = []; // { volley, shooter, row, col, outcome, ship?, count? }
    this.history = []; // every accepted action, replayed by fromJSON
    this.playerBoard = new Board();
    this.enemyBoard = placeFleetRandomly(new Board(), this.rng);
    this.ai = this.#createAI();
  }

  /**
   * The challenge for one day: everyone gets the same seed, so the same
   * enemy fleet, with fixed difficulty and rules.
   */
  static daily(key) {
    return new Game({ seed: dailySeed(key), daily: key, difficulty: DAILY_DIFFICULTY, rules: DAILY_RULES });
  }

  #checkOptions(difficulty, rules) {
    if (!DIFFICULTIES.includes(difficulty)) throw new Error(`Unknown difficulty: ${difficulty}`);
    if (!RULES.includes(rules)) throw new Error(`Unknown rules: ${rules}`);
  }

  #createAI() {
    return createAI(this.difficulty, { rng: this.rng, fleetLengths: FLEET.map((s) => s.length) });
  }

  /** Change difficulty or rules. Only allowed before the battle starts. */
  setOptions({ difficulty = this.difficulty, rules = this.rules }) {
    if (this.phase !== PLACEMENT || this.daily) return false;
    this.#checkOptions(difficulty, rules);
    this.difficulty = difficulty;
    this.rules = rules;
    this.ai = this.#createAI();
    this.history.push(['options', difficulty, rules]);
    return true;
  }

  get nextShipToPlace() {
    return FLEET.find((spec) => !this.playerBoard.ships.some((s) => s.id === spec.id)) ?? null;
  }

  #unplaced(id) {
    const spec = id ? FLEET.find((s) => s.id === id) : this.nextShipToPlace;
    if (!spec || this.playerBoard.ships.some((s) => s.id === spec.id)) return null;
    return spec;
  }

  canPlaceNext(row, col, orientation, id = null) {
    const spec = this.#unplaced(id);
    return this.phase === PLACEMENT && !!spec &&
      this.playerBoard.canPlace(spec.length, row, col, orientation);
  }

  /** Place a ship (the next unplaced one by default). Returns it, or null if not allowed. */
  placeShip(row, col, orientation, id = null) {
    if (!this.canPlaceNext(row, col, orientation, id)) return null;
    const ship = this.playerBoard.place(this.#unplaced(id), row, col, orientation);
    this.history.push(['place', ship.id, row, col, orientation]);
    return ship;
  }

  /** Pick a placed ship back up during placement. */
  removeShip(id) {
    if (this.phase !== PLACEMENT) return null;
    const ship = this.playerBoard.remove(id);
    if (ship) this.history.push(['remove', id]);
    return ship;
  }

  randomizePlayerFleet() {
    if (this.phase !== PLACEMENT) return false;
    this.playerBoard = placeFleetRandomly(new Board(), this.rng);
    this.history.push(['randomize']);
    return true;
  }

  clearPlayerFleet() {
    if (this.phase !== PLACEMENT) return false;
    this.playerBoard = new Board();
    this.history.push(['clear']);
    return true;
  }

  startBattle() {
    if (this.phase !== PLACEMENT || this.nextShipToPlace) return false;
    this.phase = BATTLE;
    this.#beginVolley(PLAYER);
    this.history.push(['start']);
    return true;
  }

  /** Shots a side gets per turn: 1, or in salvo one per ship it has afloat. */
  shotsPerTurn(side) {
    if (this.rules === CLASSIC) return 1;
    return afloat(side === PLAYER ? this.playerBoard : this.enemyBoard);
  }

  canPlayerFire(row, col) {
    return this.phase === BATTLE && this.turn === PLAYER &&
      inBounds(row, col) && !this.enemyBoard.hasShot(row, col);
  }

  /** Player fires at the enemy board. Returns the result, or null if not allowed. */
  playerFire(row, col) {
    if (!this.canPlayerFire(row, col)) return null;
    const result = publicResult(this.enemyBoard.receiveShot(row, col));
    this.history.push(['fire', row, col]);
    return this.#afterShot(this.enemyBoard, PLAYER, COMPUTER, row, col, result);
  }

  canPlayerScan(row, col) {
    return this.phase === BATTLE && this.turn === PLAYER && this.scansLeft > 0 && inBounds(row, col);
  }

  /**
   * Sonar scan: costs one shot and reports how many unhit ship cells lie in
   * the 3x3 area centred on (row, col). Returns { row, col, count } or null.
   */
  playerScan(row, col) {
    if (!this.canPlayerScan(row, col)) return null;
    let count = 0;
    for (const [r, c] of scanArea(row, col)) {
      const cell = this.enemyBoard.cellAt(r, c);
      if (cell.ship && !cell.shot) count += 1;
    }
    this.scansLeft -= 1;
    const scan = { row, col, count };
    this.scans.push(scan);
    this.history.push(['scan', row, col]);
    this.log.push({ volley: this.volley, shooter: PLAYER, row, col, outcome: 'scan', count });
    this.#spendShot(COMPUTER);
    return scan;
  }

  /** Computer takes one shot. Returns the result, or null if it is not its turn. */
  computerFire() {
    if (this.phase !== BATTLE || this.turn !== COMPUTER) return null;
    const { row, col } = this.ai.nextShot();
    const result = publicResult(this.playerBoard.receiveShot(row, col));
    this.ai.recordResult(row, col, result);
    this.history.push(['computer']);
    return this.#afterShot(this.playerBoard, COMPUTER, PLAYER, row, col, result);
  }

  #beginVolley(side) {
    this.turn = side;
    this.volley += 1;
    this.shotsLeft = this.shotsPerTurn(side);
  }

  #afterShot(targetBoard, shooter, other, row, col, result) {
    const entry = { volley: this.volley, shooter, row, col, ...result };
    this.log.push(entry);
    if (targetBoard.allSunk()) {
      this.phase = OVER;
      this.winner = shooter;
      this.shotsLeft = 0;
    } else {
      this.#spendShot(other);
    }
    return { row, col, ...result };
  }

  #spendShot(other) {
    this.shotsLeft -= 1;
    if (this.shotsLeft <= 0) this.#beginVolley(other);
  }

  /** Shots and hits fired by one side so far. */
  shotStats(side) {
    const shots = this.log.filter((e) => e.shooter === side && e.outcome !== 'scan');
    return { shots: shots.length, hits: shots.filter((e) => e.outcome !== 'miss').length };
  }

  /**
   * A compact save: the seed plus every accepted action. Replaying it
   * rebuilds the same boards, AI memory and log, so no hidden state needs to
   * be stored separately.
   */
  toJSON() {
    if (this.seed === null) throw new Error('Only seeded games can be saved');
    return { version: SAVE_VERSION, seed: this.seed, ...this.initialOptions, history: this.history };
  }

  /** Rebuild a game from toJSON() output. Throws if the save is invalid. */
  static fromJSON(data) {
    if (!data || data.version !== SAVE_VERSION || !Number.isInteger(data.seed) || !Array.isArray(data.history)) {
      throw new Error('Unrecognised save');
    }
    const game = new Game({ seed: data.seed, difficulty: data.difficulty, rules: data.rules, daily: data.daily ?? null });
    for (const action of data.history) {
      if (!game.applyAction(action)) {
        throw new Error(`Save could not be replayed at ${JSON.stringify(action)}`);
      }
    }
    return game;
  }

  /** Apply one entry of `history` (as a replay does). Returns false if it isn't allowed. */
  applyAction(action) {
    if (!Array.isArray(action)) return false;
    const [type, ...args] = action;
    switch (type) {
      case 'options': return this.setOptions({ difficulty: args[0], rules: args[1] });
      case 'place': return !!this.placeShip(args[1], args[2], args[3], args[0]);
      case 'remove': return !!this.removeShip(args[0]);
      case 'randomize': return this.randomizePlayerFleet();
      case 'clear': return this.clearPlayerFleet();
      case 'start': return this.startBattle();
      case 'fire': return !!this.playerFire(args[0], args[1]);
      case 'computer': return !!this.computerFire();
      case 'scan': return !!this.playerScan(args[0], args[1]);
      default: return false;
    }
  }
}

/** In-bounds cells of the sonar scan area centred on (row, col). */
export function scanArea(row, col) {
  const cells = [];
  for (let r = row - SCAN_RADIUS; r <= row + SCAN_RADIUS; r++) {
    for (let c = col - SCAN_RADIUS; c <= col + SCAN_RADIUS; c++) {
      if (inBounds(r, c)) cells.push([r, c]);
    }
  }
  return cells;
}
