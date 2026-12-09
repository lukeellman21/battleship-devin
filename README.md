# battleship-devin

Browser-based Battleship in a green CRT sonar room, against a computer opponent with three difficulty levels. Built, tested and debugged with Devin.

**Play it live:** https://lukeellman21.github.io/battleship-devin/

**Bug log:** [BUGS.md](BUGS.md): real bugs found during development, with root cause, fix, commit and regression test.

## How to play

1. **Pick your opponent and rules** (before the battle starts):
   - **Easy** fires at random. **Normal** hunts and targets with a parity pattern. **Hard** fires where a ship is most likely to be.
   - **Classic:** one shot per turn. **Salvo:** each side fires one shot per ship it still has afloat, so losing ships costs you firepower.
2. **Place your fleet.** Drag a ship from the dock onto your board, or click a cell to place the highlighted ship (click a ship in the dock to choose a different one). A preview shows where it will go; red means it doesn't fit. Press **R** or Rotate to switch direction, including mid-drag. Drag or click a placed ship to move it. **Randomize** places the whole fleet for you; **Clear** starts over. Dragging works with touch too.
3. **Start the battle.** Click a cell in *Enemy waters* to fire. In salvo mode the badge above the board counts the shots left in your volley.
4. **Read the board.** A red core is a hit, a small green dot is a miss, and a crimson hull with ✕ marks is sunk. The status bar announces every shot and the **battle log** lists them all, newest first (e.g. `03 YOU B7 HIT`).
5. **Sonar scan (once per game).** Press **Sonar scan**, then pick an enemy cell: sonar reports how many unhit ship cells are in the 3×3 area around it (a number appears on that cell), without saying where. It costs one shot: your turn in classic, one shot of your volley in salvo. It doesn't count towards accuracy. **Esc** or **Cancel scan** disarms it.
6. **Win** by sinking all five enemy ships before the computer sinks yours. **New game** restarts at any time.
7. **Battle replay.** After a game, **Watch replay** (or **Replay** in the header) plays it back shot by shot with both fleets shown. Play/Pause, Back, Next, the slider and 1×/2×/4× speed control it; **Exit replay** returns to your game. The last finished battle is kept in your browser.

Fleet (standard rules): Carrier 5, Battleship 4, Cruiser 3, Submarine 3, Destroyer 2. Ships can't overlap or leave the board, but they may touch.

**Also:**
- **Sound:** sonar pings, splashes and explosions are synthesised in the browser (no audio files). **Sound on/off** in the header mutes them.
- **Service record:** wins, losses, win rate, current and best streak, best accuracy and fewest shots to win, saved in your browser.
- **Resume:** a game in progress, including placement, survives a page refresh.
- **Phones:** works on iPhone (Safari) and Android (Chrome) at any width. Tap or drag to place ships and tap to fire. The layout respects the notch and home indicator, double-tap zoom and long-press menus are off on the boards, and sound starts on your first tap (iOS only plays audio after a tap). The phone's silent switch can still mute it on iPhone.

## How it was built

- **Stack:** plain HTML, CSS and JavaScript ES modules. No framework, no build step, no runtime dependencies.
- **Architecture:** game rules are pure modules in `src/game/` with no DOM access. `src/ui/` renders state, handles input (clicks, drag-and-drop, keyboard), plays sounds and saves to `localStorage`.
  - `ships.js`: fleet and board size
  - `board.js`: placement, firing, sunk and all-sunk rules
  - `game.js`: placement → battle → over, turn order and winner
  - `ai.js`: the computer opponents
  - `stats.js`: the service record
  - `replay.js`: steps through a saved battle for Battle replay
  - `rng.js`: seedable random numbers, so tests are repeatable
- **Computer opponents** (`ai.js`). All three share one fair-play boundary: the AI never sees your board. Its only inputs are the fleet's ship lengths and the result of each of its own shots (miss, hit, or sunk plus the ship's name and length). `ai.js` doesn't import the board or game modules, and tests check that every difficulty fires the same shots against two different layouts until their answers differ.
  - *Easy:* random untried cells.
  - *Normal (hunt and target with parity):* in hunt mode it fires only at cells where `(row + col) % n` is constant, with `n` the smallest ship still afloat, so every remaining ship must cover one of them. After a hit it tries the neighbouring cells, and once two hits line up it extends that line until the ship sinks. Hits that don't belong to the sunk ship (touching ships) keep it in target mode.
  - *Hard (probability density):* for every untried cell it counts how many ways each remaining ship could lie across it, skipping misses and sunk ships. Placements that pass through unresolved hits count 8× per hit, so it finishes damaged ships first. It fires at the highest-scoring cell.
  - Average shots to sink a fleet over 1,000 random boards: Easy about 95, Normal about 50, Hard about 45. Tests check Hard beats Normal and Normal beats Easy.
- **Salvo and turns** (`game.js`): a turn is a volley of `shotsPerTurn(side)` shots: 1 in classic, or the side's ships afloat in salvo, counted when the volley starts.
- **Saving** (`game.js`, `src/ui/storage.js`): every game has a seed, and the save is just the seed plus the list of accepted actions. Replaying it rebuilds the same enemy fleet, boards, AI memory and log, so no hidden state is stored separately. Corrupt, finished or unreplayable saves are discarded, and blocked or full storage never stops play.
- **Sonar scan and replay:** `Game#playerScan` counts unhit enemy ship cells in the 3×3 area and spends one shot. The scan never reaches the AI, which still sees only its own shots. `Replay` rebuilds the battle from the same seed-plus-actions save, so position *n* is exactly the game after *n* shots or scans.
- **Stats** (`src/game/stats.js`): pure functions that add a finished game to the record and clean up anything invalid read back from storage.
- **Tests:** `npm test` (Node's built-in test runner, Node 20+). The tests cover board rules, game flow, classic and salvo turns, sonar scans, battle replays, saving and replaying, storage failures, stats, rendering helpers, the theme's non-blocking overlays, and every AI's fairness and targeting over hundreds of simulated games. In every simulated game each AI sinks the fleet within 100 of its own shots. They run in GitHub Actions on every push and pull request. The page was also played end to end with scripted taps in Playwright WebKit (iPhone 13 emulation) and Chrome (Pixel 7 emulation); real devices weren't tested.
- **Deployment:** `.github/workflows/pages.yml` runs the tests, then publishes the site to GitHub Pages on every push to `main`.

## Run locally

```sh
npm test          # run the test suite
npm start         # serve at http://localhost:8000 (needs Python 3)
```

Any static file server works; ES modules just need to be served over HTTP rather than opened as `file://`.
