// Nonogram solver entry — nonogram-solver-01-run-20261202.
// Fast exact line solver (forward-backward DP, preallocated scratch buffers),
// line solving to a fixpoint, full probing, and depth-first search with a
// deterministic work budget (line solves, never the wall clock), so two runs
// on the same set produce byte-identical output.
// Strategy: solve puzzles smallest-first (bank points), spend the work budget
// on the harder ones, and always write a format-valid solution.txt for every
// instance (an unanswered instance ranks below every passing entry).
// Derived in part from the kit's nonogram.mjs (make.fun's reference solver,
// itself derived from nonogram-solver 2.0.0, Apache-2.0) — the line-solving DP
// is the kit's exact algorithm, rewritten here to reuse scratch buffers
// instead of allocating per call.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------------------
// Scratch buffers for the line solver, allocated once per puzzle at max size
// and reused across every solveLine call (no per-call allocation / GC churn).
// Strides are fixed at the max line length so one set of buffers serves every
// line length and clue count up to the max.
// ---------------------------------------------------------------------------
function makeScratch(lmax, kmax) {
  return {
    S1: lmax + 1,
    S2: lmax + 2,
    emptyBefore: new Int32Array(lmax + 1),
    filledBefore: new Int32Array(lmax + 1),
    fwd: new Uint8Array((kmax + 1) * (lmax + 1)),
    bwd: new Uint8Array((kmax + 1) * (lmax + 2)),
    canEmpty: new Uint8Array(lmax),
    fillMark: new Int32Array(lmax + 1),
  };
}

// One line solved exactly: `line` (cells) against `clue`, every arrangement
// of the blocks consistent with it weighed. Writes the cells every arrangement
// agrees on into `out` and returns true, or returns false when no arrangement
// fits (a contradiction). Exact forward-backward DP, O(L*k), using `sc`.
function solveLine(line, clue, out, sc) {
  const L = line.length;
  const k = clue.length;
  const { S1, S2, emptyBefore, filledBefore, fwd, bwd, canEmpty, fillMark } = sc;
  // Boundary entries the DP reads but never writes in a call: the scratch
  // buffers are reused across calls, so stale values from a previous (longer)
  // line would leak in. They must be 0: no block fits in zero cells, and no
  // remaining block fits in an empty suffix. (The kit's fresh allocation
  // gets these as 0 for free; here they are set explicitly.)
  emptyBefore[0] = 0;
  filledBefore[0] = 0;
  for (let j = 1; j <= k; j++) fwd[j * S1] = 0;
  for (let j = 0; j < k; j++) bwd[j * S2 + L] = 0;
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i] + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i] + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a, b) => emptyBefore[b] - emptyBefore[a] === 0;
  const noFilled = (a, b) => filledBefore[b] - filledBefore[a] === 0;
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1];
    const base = j * S1;
    const prevBase = (j - 1) * S1;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[base + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[prevBase + s - 1] === 1;
      }
      fwd[base + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * S1 + L] !== 1) return false;
  for (let i = 0; i <= L; i++) bwd[k * S2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j];
    const base = j * S2;
    const nextBase = (j + 1) * S2;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[base + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * S2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[nextBase + e + 1] === 1;
      }
      bwd[base + i] = ok ? 1 : 0;
    }
  }
  for (let c = 0; c < L; c++) canEmpty[c] = 0;
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * S1 + c] === 1 && bwd[j * S2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  for (let c = 0; c <= L; c++) fillMark[c] = 0;
  for (let j = 0; j < k; j++) {
    const len = clue[j];
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left = j === 0 ? fwd[s] === 1 : s >= 1 && line[s - 1] !== FILLED && fwd[j * S1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right = j === k - 1 ? bwd[k * S2 + e] === 1 : e < L && line[e] !== FILLED && bwd[(j + 1) * S2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]++;
      fillMark[e]--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c];
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// The clues of a line of cells (FILLED or not).
function lineClue(cells) {
  const out = [];
  let run = 0;
  for (const c of cells) {
    if (c === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function makePuzzle(width, height, rows, cols) {
  return { width, height, rows, cols };
}

// Whether a grid with no unknown cell satisfies every clue.
function verify(puzzle, grid) {
  const { width: W, height: H, rows, cols } = puzzle;
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < H; y++) if (!same(lineClue(grid.subarray(y * W, (y + 1) * W)), rows[y])) return false;
  for (let x = 0; x < W; x++) if (!same(lineClue(Array.from({ length: H }, (_, y) => grid[y * W + x])), cols[x])) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Per-puzzle work context: the line-solver scratch plus reusable row/column
// buffers, so lineSolve/probe/search allocate nothing in their hot loops.
// ---------------------------------------------------------------------------
function makeCtx(puzzle) {
  const { width: W, height: H, rows, cols } = puzzle;
  let kmax = 0;
  for (const c of rows) if (c.length > kmax) kmax = c.length;
  for (const c of cols) if (c.length > kmax) kmax = c.length;
  return {
    sc: makeScratch(Math.max(W, H), kmax),
    rowBuf: new Int8Array(W),
    rowOut: new Int8Array(W),
    colBuf: new Int8Array(H),
    colOut: new Int8Array(H),
  };
}

// Line solving to a fixed point on `grid` (changed in place), from the dirty
// lines given (all of them by default). {status, work}: work counts the line
// solves spent; it stops at `budget` with status 'stuck'.
function lineSolve(puzzle, grid, budget, ctx, dirtyRows, dirtyCols) {
  const { width: W, height: H, rows, cols } = puzzle;
  const { sc, rowBuf, rowOut, colBuf, colOut } = ctx;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  let work = 0;
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x];
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(rowBuf, rows[y], rowOut, sc)) return { status: 'contradiction', work };
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x];
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x];
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++work > budget) return { status: 'stuck', work };
      if (!solveLine(colBuf, cols[x], colOut, sc)) return { status: 'contradiction', work };
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y];
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return { status: 'stuck', work };
  return { status: verify(puzzle, grid) ? 'solved' : 'contradiction', work };
}

// Line solving with one cell set, on a copy: the copy and its status.
function trial(puzzle, grid, cell, value, budget, ctx) {
  const g = grid.slice();
  g[cell] = value;
  const { width: W, height: H } = puzzle;
  const dr = new Uint8Array(H);
  const dc = new Uint8Array(W);
  dr[(cell / W) | 0] = 1;
  dc[cell % W] = 1;
  const r = lineSolve(puzzle, g, budget, ctx, dr, dc);
  return { grid: g, status: r.status, work: r.work };
}

// Probing on `grid` (changed in place): line solving, then each unknown cell
// tried filled and empty; a value that contradicts is ruled out (the other
// set), the cells both trials agree on are set, and it goes on until a full
// pass moves nothing. {status, work, settled}: settled counts the cells the
// probing settled (the branching signal for the search).
function probe(puzzle, grid, budget, ctx) {
  let work = 0;
  let settled = 0;
  let r = lineSolve(puzzle, grid, budget, ctx);
  work += r.work;
  if (r.status !== 'stuck' || work > budget) return { status: r.status, work, settled };
  for (let moved = true; moved; ) {
    moved = false;
    for (let cell = 0; cell < grid.length; cell++) {
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(puzzle, grid, cell, FILLED, budget - work, ctx);
      work += a.work;
      if (a.status === 'solved') {
        grid.set(a.grid);
        return { status: 'solved', work, settled: settled + 1 };
      }
      const b = trial(puzzle, grid, cell, EMPTY, budget - work, ctx);
      work += b.work;
      if (work > budget) return { status: 'stuck', work, settled };
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return { status: 'solved', work, settled: settled + 1 };
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') return { status: 'contradiction', work, settled };
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i];
            changed = true;
            settled++;
          }
        }
        if (changed) {
          r = lineSolve(puzzle, grid, budget - work, ctx);
          work += r.work;
          if (r.status !== 'stuck') return { status: r.status, work, settled };
        }
      }
      if (changed) moved = true;
    }
  }
  return { status: 'stuck', work, settled };
}

// The unknown cell to branch on: the first unknown cell of the line with the
// fewest unknown cells.
function branchCell(puzzle, grid) {
  const { width: W, height: H } = puzzle;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) {
      n++;
      if (first < 0) first = y * W + x;
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) {
      n++;
      if (first < 0) first = y * W + x;
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// Depth-first search for the puzzle's solutions: at most `limit` of them,
// within `budget` line solves. {solutions, work, complete}: complete when the
// whole tree was searched (or `limit` solutions found) within it.
function search(puzzle, opts) {
  const { limit = 1, budget = Infinity, probing = false, start = null, ctx } = opts;
  const solutions = [];
  let work = 0;
  let out = false;
  const settle = (grid) => {
    const r = probing ? probe(puzzle, grid, budget - work, ctx) : lineSolve(puzzle, grid, budget - work, ctx);
    work += r.work;
    if (work > budget) out = true;
    return r.status;
  };
  const visit = (grid) => {
    if (out || solutions.length >= limit) return;
    const status = settle(grid);
    if (out || status === 'contradiction') return;
    if (status === 'solved') {
      solutions.push(grid);
      return;
    }
    const cell = branchCell(puzzle, grid);
    for (const v of [FILLED, EMPTY]) {
      const g = grid.slice();
      g[cell] = v;
      visit(g);
      if (out || solutions.length >= limit) return;
    }
  };
  visit(start ? start.slice() : new Int8Array(puzzle.width * puzzle.height));
  return { solutions, work, complete: !out };
}

// ---------------------------------------------------------------------------
// Driver: read every instance, solve smallest-first, write a format-valid
// solution.txt for each one. Work is budgeted in line solves (deterministic);
// the wall clock is never read, so two runs agree byte for byte.
// ---------------------------------------------------------------------------

// Total work budget for the whole set, in line solves. Calibrated so the
// practice set finishes in ~12s wall on a fast machine, leaving headroom
// under the 60s wall on the slower 1-CPU grader and for a harder scored set.
const TOTAL_BUDGET = 800000;
// Per-puzzle caps by size (area). Small puzzles solve in a few hundred work;
// medium ones need up to ~150k; large ones are near-unsolvable even at 3M
// work, so they get a small lottery-ticket budget each rather than eating
// the clock (a timeout scores zero for the whole set).
const SMALL_CAP = 30000;
const MEDIUM_CAP = 200000;
const LARGE_CAP = 50000;

function readPuzzle(text) {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0].split(' ').map(Number);
  const clue = (l) => (l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number));
  const rows = lines.slice(1, 1 + height).map(clue);
  const cols = lines.slice(1 + height, 1 + height + width).map(clue);
  return makePuzzle(width, height, rows, cols);
}

function gridText(puzzle, grid) {
  const out = [];
  for (let y = 0; y < puzzle.height; y++) {
    let row = '';
    for (let x = 0; x < puzzle.width; x++) row += grid[y * puzzle.width + x] === FILLED ? '#' : '.';
    out.push(row);
  }
  return out.join('\n') + '\n';
}

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ids = readdirSync(I).sort();
const puzzles = ids.map((id) => ({ id, puzzle: readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8')) }));
// Smallest first: bank the easy points, then spend the remaining budget on
// the hard ones. Ties keep input order (stable sort by area).
puzzles.sort((a, b) => a.puzzle.width * a.puzzle.height - b.puzzle.width * b.puzzle.height);

let remaining = TOTAL_BUDGET;

for (const { id, puzzle } of puzzles) {
  const area = puzzle.width * puzzle.height;
  const ctx = makeCtx(puzzle);
  const grid = new Int8Array(area);
  // 1) Line solving to a fixpoint (cheap; often solves the small ones).
  const r1 = lineSolve(puzzle, grid, remaining, ctx);
  remaining -= r1.work;
  if (r1.status === 'solved') {
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, grid));
    continue;
  }
  // 2) Depth-first search with probing, within this puzzle's budget.
  const cap = area <= 900 ? SMALL_CAP : area <= 2500 ? MEDIUM_CAP : LARGE_CAP;
  const budget = Math.min(cap, remaining);
  let solvedGrid = null;
  if (budget > 0 && r1.status !== 'contradiction') {
    const r2 = search(puzzle, { limit: 1, budget, probing: true, start: grid, ctx });
    remaining -= r2.work;
    if (r2.solutions.length > 0) solvedGrid = r2.solutions[0];
  }
  // 3) Always write a format-valid grid: the solution if found, else the
  // line-solved partial with unknowns as empty (worth 0 points, but it keeps
  // the instance answered so the entry still passes).
  const out = solvedGrid ?? grid;
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), gridText(puzzle, out));
}
