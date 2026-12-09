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

## 6. Releasing an Escape-cancelled drag picked the ship up

- **Found:** Devin Review on PR #2, then reproduced with a scripted mouse drag in Chrome (17 ship cells before, 14 after).
- **Symptom:** dragging a placed ship, pressing Escape, then releasing the mouse over the ship removed the ship from the board instead of leaving it in place.
- **Root cause:** Escape ended the drag immediately, so the later `pointerup` found no drag and didn't set `suppressClick`. The browser's click on the ship then ran the normal "click a placed ship to pick it up" path.
- **Fix:** Escape sets `suppressClick` when it cancels an active drag, and the next `pointerup` clears it after the click has been ignored.
- **Commit:** [d0b3390](https://github.com/lukeellman21/battleship-devin/commit/d0b3390)
- **Regression test:** none automated (pointer wiring in `src/ui/app.js`); verified by re-running the scripted drag.

## 7. A game finished in one tab erased a result recorded by another tab

- **Found:** Devin Review on PR #2, then reproduced in Chrome by recording a win in storage while a game was open and then losing that game: the record showed 1 played instead of 2.
- **Symptom:** with two tabs open, finishing a game in the second tab overwrote the service record with only that tab's result.
- **Root cause:** `finish()` added the result to the stats the tab loaded at startup, not to what was in storage now.
- **Fix:** `finish()` re-reads stats with `store.loadStats(stats)` before recording. The argument is a fallback, so a browser without storage keeps the in-memory record.
- **Commit:** [b087169](https://github.com/lukeellman21/battleship-devin/commit/b087169)
- **Regression test:** `tests/storage.test.js`: "loading stats picks up games recorded by another tab, and keeps in-memory stats without storage" (covers the storage side; the call in `finish()` was verified in the browser).

## 8. Touch drags couldn't reach the lower rows on short screens

- **Found:** Devin Review on PR #2, then reproduced at 375×600 with touch emulation: the dock was at y=490 and row 10 at y=935, and holding a drag at the bottom edge didn't scroll.
- **Symptom:** on a short phone screen, ships couldn't be dragged from the dock to rows below the fold. Tapping a ship and then a cell still worked.
- **Root cause:** dock buttons and placement cells use `touch-action: none` so drags don't scroll the page, and nothing scrolled it during a drag.
- **Fix:** while dragging, the page scrolls when the pointer is within 48 px of the top or bottom of the window.
- **Commit:** [1192f5c](https://github.com/lukeellman21/battleship-devin/commit/1192f5c)
- **Regression test:** none automated (pointer wiring in `src/ui/app.js`); verified by re-running the scripted touch drag, which now scrolls and drops the Destroyer on row 10.

## 9. The radar sweep let phones scroll sideways (iOS zoomed the page out)

- **Found:** scripted tap-through of a full game in Playwright WebKit with iPhone 13 emulation, while testing the sonar scan. A tap on an enemy cell landed on a neighbouring cell; at that moment the page was 482 px wide in a 390 px screen and zoomed out to 0.90. Chrome with phone emulation showed the same overflow (page 399–407 px wide) whenever the sweep was turning.
- **Symptom:** during a battle the page could be panned sideways on a phone, and iOS Safari shrank it to fit, so taps no longer hit the intended cell.
- **Root cause:** the radar sweep is a square `.scope::after` layer rotated by a CSS animation. Its corners stick out past the board while it turns, and nothing clipped it, so the page grew wider than the screen. Turning the animation off brought the width back to 390 px.
- **Fix:** `.board-wrap` now has `overflow: hidden` (with 3 px padding so focus rings stay visible), which clips the sweep and the shot pings to the board.
- **Commit:** [4b13e3e](https://github.com/lukeellman21/battleship-devin/commit/4b13e3e)
- **Regression test:** `tests/styles.test.js`: "the rotating sweep and shot pings are clipped to the board, so phones never scroll sideways". The full WebKit iPhone and Chrome Android runs now stay at the screen width with zoom 1.0.

## 10. Earned medals disappeared when storage was blocked

- **Found:** Devin Review on PR #3, then confirmed with a storage test using a store whose reads and writes throw.
- **Symptom:** with browser storage blocked (e.g. some private modes), a medal earned in one battle vanished from the Medals panel after the next battle unless it was earned again.
- **Root cause:** `finish()` scored each battle against `store.loadMedals()`, which returns an empty set when storage can't be read, instead of also using the medals already held in memory.
- **Fix:** `loadMedals(fallback)` merges the in-memory medals with whatever storage holds, and `finish()` passes them in (the same pattern the service record uses).
- **Commit:** [1081288](https://github.com/lukeellman21/battleship-devin/commit/1081288)
- **Regression test:** `tests/storage.test.js`: "medals earned this session survive when storage is blocked or empty"

## 11. A daily result was forgotten when storage couldn't save it

- **Found:** Devin Review on PR #3, then confirmed with a storage test using a throwing store.
- **Symptom:** with storage blocked, finishing today's challenge said it was recorded, but the next attempt in the same session was treated as the first again and replaced it.
- **Root cause:** `recordDaily` only read previous results from storage, so a failed write left no trace.
- **Fix:** the page keeps daily results in memory as well, and `loadDaily(fallback)` / `recordDaily(key, result, fallback)` merge them with storage.
- **Commit:** [159a707](https://github.com/lukeellman21/battleship-devin/commit/159a707)
- **Regression test:** `tests/storage.test.js`: "a daily result is still known this session when storage cannot save it"

## 12. Pressing Daily during today's challenge restarted it

- **Found:** Devin Review on PR #3, then reproduced in Chrome: start today's challenge, fire a shot, press Daily again. The battle log went from 2 entries to 0 and the battle was back at placement.
- **Symptom:** an accidental second tap on Daily threw away the challenge in progress.
- **Root cause:** `newDailyGame()` always built a fresh `Game.daily(key)`, even when the current game was already today's unfinished challenge.
- **Fix:** if today's challenge is already under way, Daily keeps it and says so. (Pressing Daily from a normal game still starts the challenge, just as New game starts over.)
- **Commit:** [f0ef9ce](https://github.com/lukeellman21/battleship-devin/commit/f0ef9ce)
- **Regression test:** none automated (button wiring in `src/ui/app.js`); verified by re-running the scripted Chrome repro, where the log keeps its 2 entries.
