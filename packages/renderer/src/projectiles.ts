import { TICKS_PER_SECOND, type Projectile } from '@burrow-brawl/engine';
import { subToPx } from './units.js';

/** Draws an in-flight projectile in world pixels, oriented along its velocity. */
export function drawProjectile(ctx: CanvasRenderingContext2D, p: Projectile, time: number): void {
  const x = subToPx(p.x);
  const y = subToPx(p.y);
  const angle = Math.atan2(p.vy, p.vx);
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 0.6;
  ctx.strokeStyle = '#120a06';
  switch (p.kind) {
    case 'bazooka':
    case 'missile': {
      ctx.rotate(angle);
      ctx.fillStyle = p.kind === 'missile' ? '#c9c9d6' : '#6a8a3e';
      ctx.beginPath();
      ctx.moveTo(4, 0);
      ctx.lineTo(1, -1.5);
      ctx.lineTo(-3.5, -1.5);
      ctx.lineTo(-3.5, 1.5);
      ctx.lineTo(1, 1.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#c33';
      ctx.fillRect(-4.5, -2.2, 1.6, 4.4);
      // Exhaust flicker
      ctx.fillStyle = Math.floor(time * 30) % 2 === 0 ? '#ffd23a' : '#ff7a1a';
      ctx.beginPath();
      ctx.moveTo(-4.5, -1);
      ctx.lineTo(-7.5 - Math.random() * 2, 0);
      ctx.lineTo(-4.5, 1);
      ctx.fill();
      break;
    }
    case 'grenade':
    case 'cluster':
    case 'bomblet': {
      const r = p.kind === 'bomblet' ? 1.3 : 2.1;
      ctx.rotate(p.age * 0.25);
      ctx.fillStyle = p.kind === 'cluster' ? '#3d6b8a' : p.kind === 'bomblet' ? '#333' : '#3f6b2a';
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      if (p.kind !== 'bomblet') {
        ctx.fillStyle = '#999';
        ctx.fillRect(-0.6, -r - 1, 1.2, 1.2);
      }
      break;
    }
    case 'dynamite': {
      ctx.fillStyle = '#d42a2a';
      ctx.fillRect(-1.4, -4, 2.8, 4);
      ctx.strokeRect(-1.4, -4, 2.8, 4);
      ctx.strokeStyle = '#3a2a1a';
      ctx.beginPath();
      ctx.moveTo(0, -4);
      ctx.quadraticCurveTo(1.5, -5.5, 1, -6.5);
      ctx.stroke();
      ctx.fillStyle = Math.floor(time * 20) % 2 === 0 ? '#fff6a0' : '#ff9a2a';
      ctx.beginPath();
      ctx.arc(1, -6.8, 0.9, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
  // Fuse countdown above timed explosives.
  if (p.fuse > 0 && p.kind !== 'bomblet') {
    const secs = Math.ceil(p.fuse / TICKS_PER_SECOND);
    ctx.save();
    ctx.font = 'bold 6px "Trebuchet MS", Verdana, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#000';
    ctx.strokeText(String(secs), x, y - 7);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(secs), x, y - 7);
    ctx.restore();
  }
}
