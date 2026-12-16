// ---------------------------------------------------------------------------
// Level format
//
// A level is a grid 8 columns wide. Each character is one cell (3 x 3 units).
// The ship starts at the BOTTOM line and flies up, so read the map bottom-up.
//
//   .   empty space
//   #   wall (touching it destroys the ship)
//   1-5 armored wall: needs a gun of at least that level to break
//   r b y   red / blue / yellow key
//   R B Y   red / blue / yellow door (opens for good once you hold its key)
//   P   gun upgrade
//   +   rewind energy gem (+3 s)
//   d   drone: patrols sideways, bounces off walls
//   f   fighter: stays put, fires aimed bursts
//   h   gunship: stays put, fires bullet rings
//   A   armored sentry: needs gun level 3 to damage
//   T   curtain turret: indestructible, fires rows of bullets with a moving gap
//   S   stream turret: indestructible, fires a pulsing column of bullets
//   E   exit: reach this line to finish the level
//
// Hints are short messages shown when the ship reaches a given line
// (line 0 = the bottom line of the map).
// ---------------------------------------------------------------------------

export const LEVEL_1 = {
  name: 'FIRST LOOP',
  map: `
........
........
........
EEEEEEEE
...++...
........
#......#
#......#
#.S..S.#
#......#
#......#
#......#
#T.....#
#......#
#......#
#......#
#......#
#......#
###.####
###.####
###A####
###.####
###.####
###..###
###..###
###..###
#......#
#..+...#
#......#
#......#
......##
...#####
BBB#####
...#####
...##.P.
...##.b.
.d.##...
...##...
...##...
#......#
#......#
#.T....#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
#......#
##....##
##2222##
##....##
##....##
##.h..##
##....##
#......#
#..+...#
#......#
#......#
##......
#####...
#####RRR
#####...
#####...
.r.##...
.P.##...
...##...
...##..f
...##...
...##...
.d.##...
...##...
...##.d.
...##...
...##...
...##...
#......#
##....##
###..###
##....##
##....##
#......#
........
......P.
........
.+......
........
........
........
...d....
........
........
........
........
`,
  hints: [
    { line: 1, text: 'DRAG DOWN TO MOVE TIME · DRAG UP TO REWIND' },
    { line: 5, text: 'BONUSES YOU TAKE TRAVEL BACK IN TIME WITH YOU' },
    { line: 11, text: 'WALLS ARE DEADLY · CRASHED? DRAG UP TO REWIND' },
    { line: 16, text: 'A FORK: ONE PATH IS LOCKED, ONE IS A DEAD END' },
    { line: 37, text: 'GOLD WALLS NEED A STRONGER GUN' },
    { line: 47, text: 'TURRETS CAN’T BE DESTROYED · THREAD THE GAP' },
    { line: 60, text: 'ANOTHER LOCK · ANOTHER DEAD END' },
    { line: 72, text: 'ARMORED SENTRY: NEEDS GUN LEVEL 3' },
    { line: 82, text: 'STAY OUT OF THE BULLET STREAMS' },
    { line: 93, text: 'EXIT AHEAD' },
  ],
};

export const COLS = 8;
export const CELL = 3;
export const HALF_WIDTH = (COLS * CELL) / 2; // 12

export const ENEMY_CHARS = 'dfhATS';
export const ITEM_CHARS = 'rbyP+';
export const DOOR_CHARS = 'RBY';

// Turn the text map into rows (row 0 = bottom) plus lists of things placed on it.
export function parseLevel(level) {
  const lines = level.map.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.length);
  for (const [i, l] of lines.entries()) {
    if (l.length !== COLS) throw new Error(`Level line ${lines.length - 1 - i} must be ${COLS} characters: "${l}"`);
  }
  const rows = lines.reverse().map((l) => l.split(''));
  const items = [];
  const enemies = [];
  const armored = []; // armored wall cells
  let exitRow = rows.length;
  rows.forEach((row, r) => {
    row.forEach((ch, c) => {
      if (ITEM_CHARS.includes(ch)) items.push({ id: items.length, kind: ch, r, c });
      else if (ENEMY_CHARS.includes(ch)) enemies.push({ type: ch, r, c });
      else if (ch >= '1' && ch <= '5') armored.push({ id: armored.length, armor: Number(ch), r, c });
      else if (ch === 'E') exitRow = Math.min(exitRow, r);
      else if (ch !== '.' && ch !== '#' && !DOOR_CHARS.includes(ch)) {
        throw new Error(`Unknown character "${ch}" on level line ${r}`);
      }
    });
  });
  const armorIndex = new Map(armored.map((w) => [w.r * COLS + w.c, w.id]));
  return { name: level.name, rows, items, enemies, armored, armorIndex, exitRow, hints: level.hints || [] };
}

// Cell centers in level coordinates (x across, y along the track).
export const cellX = (c) => -HALF_WIDTH + c * CELL + CELL / 2;
export const cellY = (r) => r * CELL + CELL / 2;
