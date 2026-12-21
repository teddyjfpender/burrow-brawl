import { WEAPONS } from '@burrow-brawl/engine';
import { describe, expect, it } from 'vitest';
import { Camera } from '../src/camera.js';
import { hex, mix, packAbgr } from '../src/color.js';
import { hash2, valueNoise } from '../src/noise.js';
import { THEMES, themeForSeed } from '../src/theme.js';
import { hitTestWeaponPanel, layoutWeaponPanel } from '../src/weapon-panel.js';

describe('camera', () => {
  it('round-trips screen and world coordinates', () => {
    const c = new Camera();
    c.setViewport(1280, 720);
    c.snapTo({ x: 400, y: 300 });
    const w = c.toWorld({ x: 100, y: 50 });
    const s = c.toScreen(w);
    expect(s.x).toBeCloseTo(100);
    expect(s.y).toBeCloseTo(50);
  });

  it('zooms around the cursor', () => {
    const c = new Camera();
    c.setViewport(1280, 720);
    c.snapTo({ x: 500, y: 250 });
    const anchor = { x: 900, y: 400 };
    const before = c.toWorld(anchor);
    c.zoomAt(1.5, anchor);
    const after = c.toWorld(anchor);
    expect(after.x).toBeCloseTo(before.x, 0);
    expect(after.y).toBeCloseTo(before.y, 0);
  });
});

describe('weapon panel', () => {
  it('lays out every weapon and hit-tests cells', () => {
    const layout = layoutWeaponPanel(1280, 720);
    expect(layout.cells).toHaveLength(WEAPONS.length);
    for (const cell of layout.cells) {
      expect(hitTestWeaponPanel(layout, cell.x + 2, cell.y + 2)).toBe(cell.id);
    }
    expect(hitTestWeaponPanel(layout, 5, 5)).toBeNull();
  });
});

describe('art helpers', () => {
  it('is deterministic and bounded', () => {
    expect(hash2(3, 4, 5)).toBe(hash2(3, 4, 5));
    for (let i = 0; i < 100; i += 1) {
      const v = valueNoise(i * 3.7, i * 1.3, 16, 9);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('packs colours for ImageData', () => {
    expect(packAbgr(hex('#102030'))).toBe(0xff302010);
    expect(mix([0, 0, 0], [100, 200, 50], 0.5)).toEqual([50, 100, 25]);
  });

  it('chooses a theme from the seed', () => {
    expect(THEMES).toContain(themeForSeed(123n));
  });
});
