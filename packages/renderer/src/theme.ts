import { hex, type Rgb } from './color.js';

/** Visual theme of a battlefield. Purely cosmetic; chosen from the match seed. */
export interface Theme {
  readonly name: string;
  readonly skyTop: string;
  readonly skyBottom: string;
  readonly farHills: string;
  readonly nearHills: string;
  readonly soilLight: Rgb;
  readonly soilDark: Rgb;
  readonly stone: Rgb;
  readonly edge: Rgb;
  readonly topLight: Rgb;
  readonly topDark: Rgb;
  readonly water: string;
  readonly waterDeep: string;
  readonly foam: string;
  /** Ambient debris drifting with the wind. */
  readonly debris: 'leaves' | 'sand' | 'snow';
  readonly debrisColors: readonly string[];
}

export const THEMES: readonly Theme[] = [
  {
    name: 'Meadow',
    skyTop: '#2a3d8f',
    skyBottom: '#c98fbf',
    farHills: '#5a4f8a',
    nearHills: '#3e3a6b',
    soilLight: hex('#9a6a3c'),
    soilDark: hex('#5b3a1e'),
    stone: hex('#a79d8f'),
    edge: hex('#2a1a0c'),
    topLight: hex('#7ad04a'),
    topDark: hex('#2f7d24'),
    water: '#3a58c9',
    waterDeep: '#1b2a72',
    foam: '#9db4ff',
    debris: 'leaves',
    debrisColors: ['#c9792a', '#e0b13a', '#9c4a1c'],
  },
  {
    name: 'Dunes',
    skyTop: '#f08a3c',
    skyBottom: '#ffe3a1',
    farHills: '#d9905a',
    nearHills: '#b86a3e',
    soilLight: hex('#e2b46c'),
    soilDark: hex('#a2683a'),
    stone: hex('#f3dcb0'),
    edge: hex('#5e3415'),
    topLight: hex('#cfd26a'),
    topDark: hex('#8a8f2e'),
    water: '#2c9aa8',
    waterDeep: '#155a6e',
    foam: '#bdf2ef',
    debris: 'sand',
    debrisColors: ['#f6d9a0', '#e8c27e'],
  },
  {
    name: 'Tundra',
    skyTop: '#16243f',
    skyBottom: '#6f8db8',
    farHills: '#3c5274',
    nearHills: '#2b3c58',
    soilLight: hex('#7d8796'),
    soilDark: hex('#434b59'),
    stone: hex('#a9c4d8'),
    edge: hex('#1a1f29'),
    topLight: hex('#ffffff'),
    topDark: hex('#bcd2e8'),
    water: '#2f4f7a',
    waterDeep: '#132640',
    foam: '#d8ecff',
    debris: 'snow',
    debrisColors: ['#ffffff', '#dfefff'],
  },
  {
    name: 'Orchard',
    skyTop: '#0f3b4a',
    skyBottom: '#7fc6b8',
    farHills: '#2d6b66',
    nearHills: '#1f4f4c',
    soilLight: hex('#8a4c3a'),
    soilDark: hex('#4a2420'),
    stone: hex('#c79a6a'),
    edge: hex('#200d0a'),
    topLight: hex('#e88ab8'),
    topDark: hex('#a04a7c'),
    water: '#2f7f8f',
    waterDeep: '#103c4c',
    foam: '#c4fff4',
    debris: 'leaves',
    debrisColors: ['#f4a6c8', '#ffd1e3', '#e77aa8'],
  },
];

export function themeForSeed(seed: bigint): Theme {
  const t = THEMES[Number(seed % BigInt(THEMES.length))];
  if (!t) throw new Error('no themes');
  return t;
}
