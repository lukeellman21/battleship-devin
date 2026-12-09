# Bug log

Real bugs found while building this game, logged when they were found. Each entry lists the symptom, root cause, fix, the commit that fixed it and the regression test that covers it.

## 1. Mirrored ghost copies of the page behind the game-over dialog

- **Found:** play-testing in Chrome, when the Victory/Defeat dialog opened.
- **Symptom:** the dimmed page behind the dialog showed flipped copies of itself: the "BATTLESHIP" header appeared upside down at the bottom and mirrored on the right.
- **Root cause:** the dialog's full-screen `::backdrop` used `backdrop-filter: blur(3px)`. Chrome rendered the blurred backdrop with mirrored edges across the whole viewport. Taking the filter off in the same page made the artifact disappear, which confirmed the cause.
- **Fix:** removed `backdrop-filter` from `.result::backdrop` and used a slightly darker solid overlay instead.
- **Commit:** [62ccb49](https://github.com/lukeellman21/battleship-devin/commit/62ccb49)
- **Regression test:** `tests/styles.test.js`: "the result dialog backdrop does not use backdrop-filter"

## 2. Keyboard focus lost after every shot

- **Found:** play-testing with the keyboard (Tab to an enemy cell, press Enter).
- **Symptom:** after firing, focus jumped to the page body, so keyboard players had to Tab back through the board before every shot.
- **Root cause:** during the computer's turn every enemy cell was rendered with the `disabled` attribute. Browsers remove focus from a button when it becomes disabled.
- **Fix:** cells now use `aria-disabled` to mark them inactive and stay focusable. Clicks on inactive cells were already ignored by the game rules (`Game.canPlayerFire`).
- **Commit:** [8fa6e8d](https://github.com/lukeellman21/battleship-devin/commit/8fa6e8d)
- **Regression test:** `tests/render.test.js`: "inactive cells stay focusable so keyboard focus survives the computer turn"

## 3. Tab order walked through 100 inactive cells after the battle started

- **Found:** automated code review on the PR, then reproduced in Chrome by pressing Enter on "Start battle" and then Tab.
- **Symptom:** the placement controls disappear when the battle starts, so focus fell back to the page. Tab then stepped through all 100 cells of the player's own board, which can't be clicked during battle, before reaching the enemy board.
- **Root cause:** the fix for bug 2 kept inactive cells focusable with `aria-disabled` but left them in the Tab order. Nothing moved focus when the focused Start button was hidden.
- **Fix:** inactive cells get `tabIndex = -1`, so Tab skips them. A cell that already has focus keeps it, so bug 2 stays fixed. Starting the battle moves focus to the enemy board.
- **Commit:** [9f5142f](https://github.com/lukeellman21/battleship-devin/commit/9f5142f)
- **Regression test:** `tests/render.test.js`: "inactive cells are skipped by Tab; active cells are reachable"

## 4. AI forgot about a damaged ship after an ambiguous sink

- **Found:** automated code review on the PR flagged the case. A simulation with crowded fleets confirmed it: it happened in 9 of 20,000 games.
- **Symptom:** after sinking a ship, the AI sometimes treated a hit on a different, still-afloat ship as part of the wreck. It stopped following up on that ship and kept probing around the wreck instead.
- **Root cause:** a sink tells the AI only the ship's length. When the final shot completed two lines of hits that both fit that length (for example a vertical Destroyer whose last cell also touched a hit Submarine), `#markSunk` picked one line by a fixed preference and wrote off the wrong hits.
- **Fix:** `#markSunk` now lists every placement of the sunk ship that fits the hits. Other cells are written off only when exactly one placement fits. Otherwise only the final shot is marked sunk and the other hits stay live targets.
- **Commit:** [e359910](https://github.com/lukeellman21/battleship-devin/commit/e359910)
- **Regression tests:** `tests/ai.test.js`: "the AI never writes off a hit on a ship that is still afloat" (2,000 random and 20,000 crowded games, checked against the real board after every shot) and "a sink that fits two lines of hits writes off only the final shot"

## 5. Stale red preview left on the board after a touch drag

- **Found:** scripted touch drag (Chrome DevTools touch events, 390 px phone viewport) while testing drag-and-drop placement.
- **Symptom:** after dragging the Cruiser from the dock and lifting the finger, the ship was placed correctly, but a red "doesn't fit" preview for the next ship stayed on the board where the finger had been.
- **Root cause:** the drop handler kept the drop cell as the hover position so a mouse user sees the next ship's preview under the cursor. A touch has no hover, so nothing ever cleared it, and the next ship's preview overlapped the ship just placed.
- **Fix:** keep the hover position only for mouse drops (`event.pointerType === 'mouse'`); touch and pen drops clear it.
- **Commit:** [63164f4](https://github.com/lukeellman21/battleship-devin/commit/63164f4)
- **Regression test:** none automated. The pointer handling lives in `src/ui/app.js`, which has no unit tests; the fix was verified by re-running the scripted touch drag.
