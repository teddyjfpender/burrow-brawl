/** Original mole names, picked deterministically per match. */
const NAMES = [
  'Digby',
  'Clod',
  'Tunnel Tim',
  'Pebbles',
  'Mudge',
  'Loam',
  'Rootsy',
  'Gravel',
  'Snout',
  'Velvet',
  'Spade',
  'Burrowes',
  'Crumbs',
  'Nibs',
  'Scoop',
  'Truffle',
  'Mossy',
  'Grub',
  'Dusty',
  'Sod',
  'Bramble',
  'Pip',
  'Clay',
  'Whiskers',
  'Rumble',
  'Shale',
  'Tater',
  'Dirtnap',
  'Molesworth',
  'Earl Grey',
  'Fudge',
  'Badger',
];

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Names for `count` moles in `teams` teams; no duplicates within a match. */
export function moleNames(matchKey: string, teams: number, perTeam: number): string[] {
  const pool = [...NAMES];
  let h = hashString(matchKey);
  const out: string[] = [];
  for (let i = 0; i < teams * perTeam; i += 1) {
    h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
    const [name] = pool.splice(h % pool.length, 1);
    out.push(name ?? `Mole ${i + 1}`);
  }
  return out;
}
