import { PILES } from './build-spaces.mjs';

// Same amber cube on the plan, city overview and rotating minimap.
export function drawSupplies(ctx, project, radius = 0) {
  ctx.save();
  let nearest = Infinity, angle;
  for (const p of PILES) {
    const [x, y] = project(p.x, p.z);
    if (radius) {
      const distance = Math.hypot(x - radius, y - radius);
      if (distance < nearest) {
        nearest = distance;
        angle = Math.atan2(y - radius, x - radius);
      }
      if (distance > radius - 8) continue;
    }
    ctx.save();
    ctx.translate(x, y);
    if (radius) ctx.scale(0.8, 0.8);
    ctx.fillStyle = '#ffb748';
    ctx.strokeStyle = '#171425';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, -8); ctx.lineTo(7, -4); ctx.lineTo(7, 4);
    ctx.lineTo(0, 8); ctx.lineTo(-7, 4); ctx.lineTo(-7, -4);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-7, -4); ctx.lineTo(0, 0); ctx.lineTo(7, -4);
    ctx.moveTo(0, 0); ctx.lineTo(0, 8); ctx.stroke();
    ctx.restore();
  }
  if (radius && nearest > radius - 8) {
    ctx.translate(radius, radius);
    ctx.rotate(angle);
    ctx.fillStyle = '#ffb748';
    ctx.beginPath();
    ctx.moveTo(radius - 2, 0); ctx.lineTo(radius - 12, 6); ctx.lineTo(radius - 12, -6);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}
