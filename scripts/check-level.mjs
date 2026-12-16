// Checks that a level can be finished.
//
// It models what the player can do: fly up, slide sideways, and rewind to any
// place already visited while keeping everything collected (bonuses travel
// back in time). It repeats "explore, collect, explore again" until nothing
// new is reachable, then reports whether the exit was reached.
// Enemies are assumed beatable, except the armored sentry, which needs gun 3.
//
// Usage: node scripts/check-level.mjs
import { LEVEL_1, parseLevel, COLS } from '../src/level.js';

function check(levelDef) {
  const L = parseLevel(levelDef);
  const inv = { gun: 1, keys: new Set(), taken: new Set() };
  const log = [];

  const passable = (r, c) => {
    if (r < 0 || c < 0 || c >= COLS) return false;
    if (r >= L.rows.length) return true;
    const ch = L.rows[r][c];
    if (ch === '#' || ch === 'T' || ch === 'S') return false;
    if (ch >= '1' && ch <= '5') return inv.gun >= Number(ch);
    if ('RBY'.includes(ch)) return inv.keys.has(ch.toLowerCase());
    if (ch === 'A') return inv.gun >= 3;
    return true;
  };

  let reached = new Set();
  for (let pass = 1; pass < 50; pass++) {
    // Flood fill from the start (row 0, the two middle columns) with what we hold now.
    reached = new Set();
    const queue = [];
    for (const c of [3, 4]) if (passable(0, c)) { reached.add(c); queue.push([0, c]); }
    while (queue.length) {
      const [r, c] = queue.shift();
      for (const [nr, nc] of [[r + 1, c], [r, c - 1], [r, c + 1]]) {
        const k = nr * COLS + nc;
        if (nr <= L.rows.length && !reached.has(k) && passable(nr, nc)) { reached.add(k); queue.push([nr, nc]); }
      }
    }
    let gained = false;
    for (const it of L.items) {
      if (inv.taken.has(it.id) || !reached.has(it.r * COLS + it.c)) continue;
      inv.taken.add(it.id);
      if (it.kind === 'P') { inv.gun = Math.min(5, inv.gun + 1); log.push(`pass ${pass}: gun upgrade on line ${it.r} -> gun ${inv.gun}`); gained = true; }
      else if (it.kind === '+') { /* energy only */ }
      else { inv.keys.add(it.kind); log.push(`pass ${pass}: ${({ r: 'red', b: 'blue', y: 'yellow' })[it.kind]} key on line ${it.r}`); gained = true; }
    }
    if (!gained) break;
  }

  const exitReached = [...Array(COLS).keys()].some((c) => reached.has(L.exitRow * COLS + c));
  const missed = L.items.filter((it) => !inv.taken.has(it.id));
  return { name: L.name, lines: L.rows.length, exitRow: L.exitRow, exitReached, log, missed };
}

let failed = false;
for (const def of [LEVEL_1]) {
  const r = check(def);
  console.log(`Level "${r.name}": ${r.lines} lines, exit on line ${r.exitRow}`);
  for (const l of r.log) console.log('  ' + l);
  for (const m of r.missed) console.log(`  warning: "${m.kind}" on line ${m.r}, column ${m.c} can never be reached`);
  console.log(r.exitReached ? '  OK: the exit can be reached' : '  FAIL: the exit cannot be reached');
  if (!r.exitReached) failed = true;
}
process.exit(failed ? 1 : 0);
