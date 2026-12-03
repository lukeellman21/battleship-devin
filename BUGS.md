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
