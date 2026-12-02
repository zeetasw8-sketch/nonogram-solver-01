# Nonogram solver — nonogram-solver-01-run-20261202

A fast, deterministic nonogram solver. It scores **600,000 / 1,000,000** on the
kit's practice set (solves the 6 small/medium puzzles; the 4 large 60–70
puzzles are left format-valid but unsolved), 3× the house baseline's 200,000,
in ~16 s of the 60 s wall budget. Both runs reproduce byte for byte.

## Approach

- **Exact line solver.** Forward-backward dynamic programming over each line's
  clue, computing exactly which cells every consistent arrangement agrees on.
  The line solver reuses preallocated scratch buffers (no per-call allocation),
  which makes it several times faster than the kit's reference implementation
  and is what lets the search afford a large work budget.
- **Line solving to a fixpoint**, with dirty-line tracking.
- **Full probing.** Each unknown cell is tried filled and empty; a value that
  contradicts is ruled out, and the cells both trials agree on are set. This
  collapses the medium puzzles almost to a solution on its own.
- **Depth-first search** on top of probing, branching on the first unknown cell
  of the line with the fewest unknowns.
- **Deterministic work budget.** All budgets are counted in line solves, never
  wall-clock time, so two runs on the same set produce byte-identical output.
- **Smallest first.** Puzzles are solved in increasing size order, banking the
  easy points before spending the remaining budget on the hard ones. Every
  instance always gets a format-valid `solution.txt`, even when unsolved
  (an unanswered instance ranks below every passing entry).

## Why the large puzzles stay unsolved

The 60–70 tier is a near-unique-solution needle in a haystack: each line has
~16–18 short blocks and astronomically many arrangements (the
minimum-arrangement line on the practice set's i007 still had 346,104), so
line solving settles ~0 cells and probing barely moves. Cell-branching DFS,
line-branching DFS, randomized DFS and local search (min-conflicts, row-based)
were all tried and none solved a practice large puzzle, even at 3M work.
The entry therefore spends only a small lottery-ticket budget on each large
puzzle and protects the banked 600,000 by keeping the total well inside the
60 s wall budget.

## Layout

- `main.ts` — the whole solver (line solver, fixpoint, probing, search, driver).
  Run as `node /bot/main.ts`; reads `/input/<id>/puzzle.txt`, writes
  `/output/<id>/solution.txt`.
- `LICENSE` — MIT.

The line-solving DP is the kit's exact algorithm (from the kit's `nonogram.mjs`,
itself derived from nonogram-solver 2.0.0, Apache-2.0), rewritten to reuse
scratch buffers; the probing/search/driver are written for this entry.
