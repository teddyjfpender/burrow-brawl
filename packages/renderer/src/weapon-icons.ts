import { WeaponId } from '@burrow-brawl/engine';

/** Draws a weapon icon centred in a `size`×`size` box at (`x`, `y`). */
export function drawWeaponIcon(
  ctx: CanvasRenderingContext2D,
  id: WeaponId,
  x: number,
  y: number,
  size: number,
): void {
  const s = size / 24;
  ctx.save();
  ctx.translate(x + size / 2, y + size / 2);
  ctx.scale(s, s);
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = '#111';
  ctx.lineJoin = 'round';
  switch (id) {
    case WeaponId.Bazooka:
      ctx.rotate(-0.5);
      ctx.fillStyle = '#5f8a3a';
      ctx.fillRect(-10, -3, 18, 6);
      ctx.strokeRect(-10, -3, 18, 6);
      ctx.fillStyle = '#c33';
      ctx.beginPath();
      ctx.moveTo(8, -3);
      ctx.lineTo(11, 0);
      ctx.lineTo(8, 3);
      ctx.fill();
      break;
    case WeaponId.Grenade:
    case WeaponId.Cluster:
      ctx.fillStyle = id === WeaponId.Cluster ? '#3d6b8a' : '#3f6b2a';
      ctx.beginPath();
      ctx.arc(0, 2, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#999';
      ctx.fillRect(-2.5, -8, 5, 4);
      ctx.strokeRect(-2.5, -8, 5, 4);
      if (id === WeaponId.Cluster) {
        ctx.fillStyle = '#ffd24d';
        for (const [dx, dy] of [
          [-3, 1],
          [3, 1],
          [0, 5],
        ] as const) {
          ctx.beginPath();
          ctx.arc(dx, dy, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      break;
    case WeaponId.Shotgun:
      ctx.rotate(-0.35);
      ctx.fillStyle = '#6b4226';
      ctx.fillRect(-11, -2, 8, 5);
      ctx.fillStyle = '#777';
      ctx.fillRect(-4, -2.5, 15, 3);
      ctx.strokeRect(-11, -2.5, 22, 5.5);
      break;
    case WeaponId.Dynamite:
      ctx.fillStyle = '#d42a2a';
      ctx.fillRect(-4, -6, 8, 14);
      ctx.strokeRect(-4, -6, 8, 14);
      ctx.strokeStyle = '#3a2a1a';
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.quadraticCurveTo(4, -10, 3, -11);
      ctx.stroke();
      ctx.fillStyle = '#ffd23a';
      ctx.beginPath();
      ctx.arc(3, -11, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    case WeaponId.AirStrike:
      ctx.fillStyle = '#c9c9d6';
      ctx.beginPath();
      ctx.moveTo(-11, -2);
      ctx.lineTo(9, -2);
      ctx.lineTo(11, 0);
      ctx.lineTo(9, 2);
      ctx.lineTo(-11, 2);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(-2, -2);
      ctx.lineTo(-6, -9);
      ctx.lineTo(-1, -9);
      ctx.lineTo(3, -2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#333';
      for (const dx of [-6, 0, 6]) {
        ctx.beginPath();
        ctx.arc(dx, 7, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    case WeaponId.Whack:
      ctx.rotate(-0.6);
      ctx.fillStyle = '#8a5a2b';
      ctx.fillRect(-10, -1.5, 15, 3);
      ctx.fillStyle = '#8a8a8a';
      ctx.fillRect(4, -6, 7, 12);
      ctx.strokeRect(4, -6, 7, 12);
      break;
    case WeaponId.Burrow:
      ctx.fillStyle = '#c9a227';
      ctx.beginPath();
      ctx.moveTo(-6, -8);
      ctx.lineTo(6, -8);
      ctx.lineTo(0, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#7a5f12';
      for (let k = -4; k < 8; k += 4) {
        ctx.beginPath();
        ctx.moveTo(-5 + (k + 8) * 0.3, k);
        ctx.lineTo(5 - (k + 8) * 0.3, k + 2);
        ctx.stroke();
      }
      break;
    case WeaponId.Teleport:
      ctx.strokeStyle = '#b48cff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let t = 0; t < 4 * Math.PI; t += 0.2) {
        const r = t * 0.8;
        const px = Math.cos(t) * r;
        const py = Math.sin(t) * r;
        if (t === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    case WeaponId.Skip:
      ctx.fillStyle = '#eee';
      ctx.font = 'bold 11px "Trebuchet MS", Verdana, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Zz', 0, 0);
      break;
  }
  ctx.restore();
}
