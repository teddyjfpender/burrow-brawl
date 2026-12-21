/**
 * @burrow-brawl/renderer — a modular Canvas2D presentation layer for the
 * Burrow Brawl engine: camera, textured destructible terrain, parallax sky,
 * animated water, moles, projectiles, particles, classic HUD and a WebAudio
 * synthesiser. Every module can be used on its own.
 */
export { Sfx, type SoundName } from './audio.js';
export { Background, drawWater } from './background.js';
export { Camera, type Point } from './camera.js';
export { css, hex, mix, shade, type Rgb } from './color.js';
export { Effects } from './effects.js';
export {
  HUD_FONT,
  bevelPanel,
  drawTeamBars,
  drawTimer,
  drawWind,
  outlinedText,
  roundRect,
  tagBox,
  type TeamHud,
} from './hud.js';
export { drawGrave, drawMole, moleFeet, type MoleMood, type MolePose } from './mole-sprite.js';
export { SpeechBubbles, wrapText } from './speech.js';
export {
  drawWeaponBar,
  hitTestWeaponBar,
  layoutWeaponBar,
  weaponHotkey,
  type BarSlot,
  type WeaponBarView,
} from './weapon-bar.js';
export { cosmeticRng, hash2, valueNoise } from './noise.js';
export { Particles, type FloatText, type Particle, type ParticleKind } from './particles.js';
export { drawProjectile } from './projectiles.js';
export { Renderer, type AimView, type Scene } from './renderer.js';
export { createSurface, type Surface, type Surface2D } from './surface.js';
export { GRAVE_STYLES, TEAM_COLORS, teamColor, type GraveStyle, type TeamStyle } from './teams.js';
export { TerrainLayer } from './terrain-layer.js';
export { THEMES, themeForSeed, type Theme } from './theme.js';
export { CELL_PX, WATER_Y, WORLD_H, WORLD_W, cellToPx, subToPx } from './units.js';
export { drawWeaponIcon } from './weapon-icons.js';
export {
  drawWeaponPanel,
  hitTestWeaponPanel,
  layoutWeaponPanel,
  type PanelCell,
  type PanelLayout,
  type WeaponPanelView,
} from './weapon-panel.js';
