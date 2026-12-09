import { Game } from './game.js';

/**
 * Steps through a finished (or in-progress) battle from a save made by
 * Game#toJSON. Position 0 is the moment the battle started; each step
 * applies one more shot or scan.
 */
export class Replay {
  constructor(data) {
    Game.fromJSON(data); // throws if the save can't be replayed
    const start = data.history.findIndex(([type]) => type === 'start');
    if (start < 0) throw new Error('The battle never started');
    this.data = data;
    this.setup = data.history.slice(0, start + 1);
    this.actions = data.history.slice(start + 1);
    this.seek(0);
  }

  get length() {
    return this.actions.length;
  }

  get done() {
    return this.position >= this.length;
  }

  /** Jump to a position (0..length), rebuilding the game from the seed. */
  seek(position) {
    this.position = Math.max(0, Math.min(this.length, Math.trunc(position) || 0));
    this.game = Game.fromJSON({ ...this.data, history: [...this.setup, ...this.actions.slice(0, this.position)] });
    return this.game;
  }

  /** Apply the next action. Returns its log entry, or null at the end. */
  step() {
    if (this.done) return null;
    this.game.applyAction(this.actions[this.position]);
    this.position += 1;
    return this.game.log[this.game.log.length - 1];
  }
}
