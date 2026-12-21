/** Team presentation: display name and colour. */
export interface TeamStyle {
  readonly name: string;
  readonly color: string;
  /** Gravestone style (see {@link GRAVE_STYLES}). */
  readonly grave?: GraveStyle;
}

export type GraveStyle = 'cross' | 'rip' | 'shovel' | 'flowerpot' | 'cheese' | 'molehill';
export const GRAVE_STYLES: readonly { readonly id: GraveStyle; readonly label: string }[] = [
  { id: 'cross', label: 'Classic Cross' },
  { id: 'rip', label: 'R.I.P. Slab' },
  { id: 'shovel', label: 'Trusty Shovel' },
  { id: 'flowerpot', label: 'Potted Daisy' },
  { id: 'cheese', label: 'Cheese Wedge' },
  { id: 'molehill', label: 'Humble Molehill' },
];

/** Classic high-contrast team colours (red vs blue first). */
export const TEAM_COLORS: readonly string[] = ['#ff4d4d', '#4da6ff', '#ffd24d', '#6bff6b'];

export function teamColor(team: number): string {
  return TEAM_COLORS[team % TEAM_COLORS.length] ?? '#ffffff';
}
