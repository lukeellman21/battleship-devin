# battleship-devin

Browser-based Battleship against a computer opponent that uses a hunt-and-target strategy. Built, tested and debugged with Devin.

**Play it live:** https://lukeellman21.github.io/battleship-devin/

**Bug log:** [BUGS.md](BUGS.md): real bugs found during development, with root cause, fix, commit and regression test.

## How to play

1. **Place your fleet.** Click a cell on your board to place the highlighted ship. A preview shows where it will go (red means it doesn't fit). Press **R** or the Rotate button to switch between horizontal and vertical. **Randomize** places the whole fleet for you; **Clear** starts over.
2. **Start the battle.** Click a cell in *Enemy waters* to fire. You get one shot per turn, then the computer fires back.
3. **Read the board.** A red marker is a hit, a small grey dot is a miss, and a dark red ship is sunk. The status bar announces every shot, including "sunk the Cruiser!". The pips beside each board show which ships are still afloat.
4. **Win** by sinking all five enemy ships before the computer sinks yours. **New game** restarts at any time.

Fleet (standard rules): Carrier 5, Battleship 4, Cruiser 3, Submarine 3, Destroyer 2. Ships can't overlap or leave the board, but they may touch.

## How it was built

- **Stack:** plain HTML, CSS and JavaScript ES modules. No framework, no build step, no runtime dependencies.
- **Architecture:** game rules are pure modules in `src/game/` with no DOM access. `src/ui/` only renders state and forwards clicks.
  - `ships.js`: fleet and board size
  - `board.js`: placement, firing, sunk and all-sunk rules
  - `game.js`: placement → battle → over, turn order and winner
  - `ai.js`: the computer opponent
  - `rng.js`: seedable random numbers, so tests are repeatable
- **Computer opponent:** hunt and target with a parity pattern.
  - *Hunt:* it fires only at cells where `(row + col) % n` is constant, with `n` the smallest ship still afloat. Every remaining ship must cover one of those cells, so it searches half the board (or less once the Destroyer is gone).
  - *Target:* after a hit it tries the neighbouring cells. Once two hits line up, it extends that line in both directions until the ship sinks. Hits that don't belong to the sunk ship (touching ships) keep it in target mode.
  - *Fair play:* the AI never sees your board. Its only inputs are the fleet's ship lengths and the result of each of its own shots (miss, hit, or sunk plus the ship's name and length). `ai.js` doesn't import the board module, and tests enforce this.
  - It averages about 50 shots per game, against about 95 for random firing.
- **Tests:** `npm test` (Node's built-in test runner, Node 20+). The tests cover board rules, game flow, the AI's fairness and targeting, and hundreds of simulated games. In every simulated game the AI sinks the fleet within 100 of its own shots. They run in GitHub Actions on every push and pull request.
- **Deployment:** `.github/workflows/pages.yml` runs the tests, then publishes the site to GitHub Pages on every push to `main`.

## Run locally

```sh
npm test          # run the test suite
npm start         # serve at http://localhost:8000 (needs Python 3)
```

Any static file server works; ES modules just need to be served over HTTP rather than opened as `file://`.
