import type { GraveStyle } from './teams.js';
import type { Mole } from '@burrow-brawl/engine';
import { subToPx } from './units.js';

/** Facial expression; purely cosmetic. */
export type MoleMood = 'normal' | 'hurt' | 'scared' | 'sleep' | 'happy' | 'angry';

export interface MolePose {
  readonly mood?: MoleMood;
  /** Aim angle in degrees (-90..90), or null when not aiming. */
  readonly aim: number | null;
  readonly facing: 1 | -1;
  /** Seconds, for idle animation. */
  readonly time: number;
  /** Walking/airborne cue for a little bob. */
  readonly moving: boolean;
  readonly heldWeapon: number | null;
  readonly teamColor: string;
  /** Stable per-mole variation (blink timing). */
  readonly salt: number;
}

const FUR = '#6e4b37';
const FUR_DARK = '#3b2417';
const BELLY = '#b58e70';
const PINK = '#f49ab4';
const PINK_DARK = '#c2607f';
const OUTLINE = '#1c100a';

/**
 * Draws a mole in world pixels with its feet at (`x`, `y`). Roughly 12×16 px,
 * matching the engine's 3×4-cell hit box.
 */
export function drawMole(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  pose: MolePose,
): void {
  const f = pose.facing;
  const bob = pose.moving
    ? Math.abs(Math.sin(pose.time * 14)) * -1.2
    : Math.sin(pose.time * 2 + pose.salt) * 0.35;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(f, 1);
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = OUTLINE;

  // Feet
  ctx.fillStyle = PINK_DARK;
  ctx.beginPath();
  ctx.ellipse(-3, -0.6, 2, 0.9, 0, 0, Math.PI * 2);
  ctx.ellipse(2.5, -0.6, 2, 0.9, 0, 0, Math.PI * 2);
  ctx.fill();

  // Body
  ctx.fillStyle = FUR;
  ctx.beginPath();
  ctx.ellipse(0, -7, 5.8, 7.2, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  // Fur shading
  ctx.fillStyle = FUR_DARK;
  ctx.beginPath();
  ctx.ellipse(-2.6, -6, 2.4, 5.2, 0.15, 0, Math.PI * 2);
  ctx.globalAlpha = 0.35;
  ctx.fill();
  ctx.globalAlpha = 1;
  // Belly
  ctx.fillStyle = BELLY;
  ctx.beginPath();
  ctx.ellipse(1.6, -5.2, 3.2, 4.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Snout
  ctx.fillStyle = PINK;
  ctx.beginPath();
  ctx.ellipse(5.2, -9.2, 2.8, 1.8, -0.15, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = PINK_DARK;
  ctx.beginPath();
  ctx.arc(7.6, -9.6, 0.9, 0, Math.PI * 2);
  ctx.fill();
  // Whiskers
  ctx.strokeStyle = 'rgba(30,15,10,0.7)';
  ctx.lineWidth = 0.35;
  ctx.beginPath();
  ctx.moveTo(5.5, -8.8);
  ctx.lineTo(8.8, -7.9);
  ctx.moveTo(5.5, -9.4);
  ctx.lineTo(9, -9.6);
  ctx.stroke();

  // Eye + expression
  const mood = pose.mood ?? 'normal';
  const blink = (pose.time + pose.salt * 3.1) % 4 < 0.12;
  ctx.fillStyle = '#0b0605';
  ctx.strokeStyle = '#0b0605';
  if (mood === 'hurt') {
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(1.6, -12.1);
    ctx.lineTo(3.6, -10.1);
    ctx.moveTo(3.6, -12.1);
    ctx.lineTo(1.6, -10.1);
    ctx.stroke();
    // Wobbly mouth
    ctx.beginPath();
    ctx.moveTo(3.5, -7.2);
    ctx.quadraticCurveTo(4.5, -7.9, 5.5, -7.2);
    ctx.stroke();
  } else if (mood === 'sleep' || (blink && mood === 'normal')) {
    ctx.fillRect(1.6, -11.2, 2, 0.5);
  } else if (mood === 'happy') {
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.arc(2.6, -10.6, 1, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(4.6, -7.6, 1.3, 0.1, Math.PI - 0.1);
    ctx.stroke();
  } else {
    const big = mood === 'scared' ? 1.5 : 1.05;
    ctx.fillStyle = '#ffffff';
    if (mood === 'scared') {
      ctx.beginPath();
      ctx.arc(2.6, -11.1, big + 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#0b0605';
    ctx.beginPath();
    ctx.arc(2.6, -11.1, mood === 'scared' ? 0.7 : big, 0, Math.PI * 2);
    ctx.fill();
    if (mood !== 'scared') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(2.8, -11.8, 0.5, 0.5);
    }
    if (mood === 'angry') {
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.moveTo(1, -13.2);
      ctx.lineTo(4, -12.2);
      ctx.stroke();
    }
    if (mood === 'scared') {
      // Sweat drop
      ctx.fillStyle = '#8fd3ff';
      ctx.beginPath();
      ctx.moveTo(-3, -14);
      ctx.quadraticCurveTo(-1.6, -11.5, -3, -11);
      ctx.quadraticCurveTo(-4.4, -11.5, -3, -14);
      ctx.fill();
    }
  }
  if (mood === 'sleep') {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 4px sans-serif';
    const zz = (pose.time * 0.8) % 1;
    ctx.globalAlpha = 1 - zz;
    ctx.fillText('z', 5 + zz * 3, -16 - zz * 6);
    ctx.globalAlpha = 1;
  }

  // Team bandana with a tail that flutters.
  ctx.strokeStyle = pose.teamColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-5, -11.5);
  ctx.quadraticCurveTo(0, -14.4, 4.4, -12.6);
  ctx.stroke();
  const flutter = Math.sin(pose.time * 9 + pose.salt) * 1.2;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-5, -11.6);
  ctx.lineTo(-8, -12.2 + flutter);
  ctx.moveTo(-5, -11.4);
  ctx.lineTo(-7.6, -10 + flutter * 0.7);
  ctx.stroke();

  // Digging claw / weapon arm.
  if (pose.aim !== null && pose.heldWeapon !== null) {
    const a = (-pose.aim * Math.PI) / 180;
    ctx.save();
    ctx.translate(2, -6.5);
    ctx.rotate(a);
    drawHeldWeapon(ctx, pose.heldWeapon);
    ctx.restore();
  }
  ctx.fillStyle = PINK;
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.ellipse(4, -4.5, 1.7, 1.1, 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** Weapon silhouette held along +x (rotated by aim). Ids follow `WeaponId`. */
function drawHeldWeapon(ctx: CanvasRenderingContext2D, weapon: number): void {
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = OUTLINE;
  switch (weapon) {
    case 0: // launcher
      ctx.fillStyle = '#4f6b3a';
      ctx.fillRect(-3, -1.4, 11, 2.8);
      ctx.strokeRect(-3, -1.4, 11, 2.8);
      ctx.fillStyle = '#2b3a20';
      ctx.fillRect(7, -1.8, 1.5, 3.6);
      return;
    case 3: // shotgun
      ctx.fillStyle = '#5a3a22';
      ctx.fillRect(-3, -0.8, 4, 1.8);
      ctx.fillStyle = '#555';
      ctx.fillRect(1, -0.9, 8, 1.2);
      return;
    case 1:
    case 2:
    case 4:
      ctx.fillStyle = weapon === 4 ? '#c22' : weapon === 2 ? '#3a5f2a' : '#2f4f2a';
      ctx.beginPath();
      if (weapon === 4) ctx.rect(2, -1, 2.2, 4);
      else ctx.arc(4, 0, 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      return;
    case 6: // mallet for the whack
      ctx.fillStyle = '#8a5a2b';
      ctx.fillRect(0, -0.5, 7, 1);
      ctx.fillStyle = '#6b6b6b';
      ctx.fillRect(6, -2.2, 3, 4.4);
      ctx.strokeRect(6, -2.2, 3, 4.4);
      return;
    case 7: // drill
      ctx.fillStyle = '#c9a227';
      ctx.beginPath();
      ctx.moveTo(1, -2);
      ctx.lineTo(9, 0);
      ctx.lineTo(1, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      return;
    default:
      ctx.fillStyle = '#ddd';
      ctx.fillRect(1, -1, 5, 2);
  }
}

export function drawGrave(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  style: GraveStyle = 'cross',
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = '#2a2b31';
  ctx.lineWidth = 0.8;
  switch (style) {
    case 'rip':
      ctx.fillStyle = '#9a9ca6';
      ctx.fillRect(-5, -11, 10, 11);
      ctx.strokeRect(-5, -11, 10, 11);
      ctx.fillStyle = color;
      ctx.font = 'bold 3.6px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('RIP', 0, -5);
      break;
    case 'shovel':
      ctx.fillStyle = '#7a4a22';
      ctx.fillRect(-0.7, -13, 1.4, 9);
      ctx.fillStyle = '#b7bcc6';
      ctx.beginPath();
      ctx.moveTo(-3, -4);
      ctx.lineTo(3, -4);
      ctx.lineTo(0, 1);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(-2, -14, 4, 1.5);
      break;
    case 'flowerpot':
      ctx.fillStyle = '#c0642c';
      ctx.beginPath();
      ctx.moveTo(-3.5, -5);
      ctx.lineTo(3.5, -5);
      ctx.lineTo(2.5, 0);
      ctx.lineTo(-2.5, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#3a8a2c';
      ctx.beginPath();
      ctx.moveTo(0, -5);
      ctx.lineTo(0, -10);
      ctx.stroke();
      ctx.fillStyle = color;
      for (let k = 0; k < 5; k += 1) {
        const a = (k / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * 1.6, -11 + Math.sin(a) * 1.6, 1.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffe24d';
      ctx.beginPath();
      ctx.arc(0, -11, 0.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    case 'cheese':
      ctx.fillStyle = '#ffd24d';
      ctx.beginPath();
      ctx.moveTo(-5, 0);
      ctx.lineTo(5, 0);
      ctx.lineTo(5, -6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#d9a520';
      ctx.beginPath();
      ctx.arc(2.5, -2, 0.9, 0, Math.PI * 2);
      ctx.arc(0, -1, 0.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = color;
      ctx.fillRect(4.4, -10, 0.6, 4);
      ctx.fillRect(4.4, -10, 3, 1.6);
      break;
    case 'molehill':
      ctx.fillStyle = '#5b3a1e';
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 4, 0, Math.PI, 0);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(-0.4, -9, 0.8, 6);
      ctx.fillRect(0.4, -9, 3, 2);
      break;
    default:
      ctx.fillStyle = '#8d8f99';
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.lineTo(-4, -8);
      ctx.arc(0, -8, 4, Math.PI, 0);
      ctx.lineTo(4, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.fillRect(-0.6, -10.5, 1.2, 6);
      ctx.fillRect(-2.2, -9, 4.4, 1.2);
      ctx.fillStyle = '#5a5c66';
      ctx.fillRect(-5, -0.8, 10, 1.4);
  }
  ctx.restore();
}

/** World-pixel position of a mole's feet. */
export function moleFeet(m: Mole): { x: number; y: number } {
  return { x: subToPx(m.x), y: subToPx(m.y) };
}
