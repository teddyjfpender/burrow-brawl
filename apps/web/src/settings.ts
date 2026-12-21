import { GRAVE_STYLES, type GraveStyle } from '@burrow-brawl/renderer';
import { VOICE_BANKS } from './game/voice.js';

export interface Settings {
  /** Team name (also the on-chain player name). */
  playerName: string;
  /** Up to four custom mole names; blanks fall back to random names. */
  moleNames: string[];
  voice: string;
  grave: GraveStyle;
  /** Spoken lines via speech synthesis. */
  speech: boolean;
  volume: number;
  muted: boolean;
}

const KEY = 'burrow-brawl:settings';
const DEFAULTS: Settings = {
  playerName: 'The Dirt Bags',
  moleNames: ['Sir Digsalot', 'Molly Holes', 'Captain Snout', 'Lord Loam'],
  voice: 'squeaky',
  grave: 'cross',
  speech: true,
  volume: 0.6,
  muted: false,
};

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return { ...DEFAULTS, moleNames: [...DEFAULTS.moleNames] };
    const v = JSON.parse(raw) as Partial<Record<keyof Settings, unknown>>;
    const names = Array.isArray(v.moleNames) ? v.moleNames : [];
    return {
      playerName: str(v.playerName, 24) ?? DEFAULTS.playerName,
      moleNames: DEFAULTS.moleNames.map((d, i) => str(names[i], 16) ?? d),
      voice: VOICE_BANKS.some((b) => b.id === v.voice) ? (v.voice as string) : DEFAULTS.voice,
      grave: GRAVE_STYLES.some((g) => g.id === v.grave) ? (v.grave as GraveStyle) : DEFAULTS.grave,
      speech: typeof v.speech === 'boolean' ? v.speech : DEFAULTS.speech,
      volume: typeof v.volume === 'number' ? Math.max(0, Math.min(1, v.volume)) : DEFAULTS.volume,
      muted: typeof v.muted === 'boolean' ? v.muted : DEFAULTS.muted,
    };
  } catch {
    return { ...DEFAULTS, moleNames: [...DEFAULTS.moleNames] };
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Per-wallet list of ids (arena tokens, duels) remembered locally. */
export function rememberList(key: string): { get(): string[]; add(id: string): void } {
  const k = `burrow-brawl:${key}`;
  return {
    get(): string[] {
      try {
        const v = JSON.parse(localStorage.getItem(k) ?? '[]') as unknown;
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
      } catch {
        return [];
      }
    },
    add(id: string): void {
      const cur = this.get().filter((x) => x !== id);
      cur.unshift(id);
      localStorage.setItem(k, JSON.stringify(cur.slice(0, 30)));
    },
  };
}
