/* ============================================================
   Рендер рагдолла и сцены. Работает и в браузере (Canvas2D),
   и в Node (@napi-rs/canvas) — для тестовых скриншотов.
   ============================================================ */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RagdollRender = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const COL = {
    skin:  { light: '#f9dcb8', base: '#e9b48c', dark: '#c07f55', line: 'rgba(96,54,32,0.4)' },
    shirt: { light: '#82b1dd', base: '#4a7fb5', dark: '#2f5683', line: 'rgba(20,40,65,0.45)' },
    pants: { light: '#71809b', base: '#4a5568', dark: '#313a49', line: 'rgba(15,20,30,0.5)' },
    shoe:  { light: '#4a505a', base: '#33383f', dark: '#1e2228', line: 'rgba(0,0,0,0.55)' },
    hair:  '#4a3423', hairLight: '#63482f',
  };

  const LIGHT = normalize(-0.55, -0.85);

  function normalize(x, y) { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; }
  function lerp(a, b, t) { return a + (b - a) * t; }

  /* ---------- Конусная конечность с объёмной подсветкой ---------- */
  function limb(ctx, p1, p2, w1, w2, col, alpha) {
    if (typeof col === 'string') col = { light: col, base: col, dark: col, line: col };
    const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
    // Добивка в суставы: капы перекрывают щели при сгибании
    const ov = Math.min(w1, w2) * 0.45;
    const e1x = p1.x - Math.cos(ang) * ov, e1y = p1.y - Math.sin(ang) * ov;
    const e2x = p2.x + Math.cos(ang) * ov, e2y = p2.y + Math.sin(ang) * ov;
    const g1x = p1.x + LIGHT.x * w1 * 1.2, g1y = p1.y + LIGHT.y * w1 * 1.2;
    const g2x = p1.x - LIGHT.x * w1 * 1.2, g2y = p1.y - LIGHT.y * w1 * 1.2;
    const grad = ctx.createLinearGradient(g1x, g1y, g2x, g2y);
    grad.addColorStop(0, col.light);
    grad.addColorStop(0.45, col.base);
    grad.addColorStop(1, col.dark);
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.beginPath();
    ctx.arc(e1x, e1y, w1, ang + Math.PI / 2, ang - Math.PI / 2);
    ctx.arc(e2x, e2y, w2, ang - Math.PI / 2, ang + Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 1.4; ctx.strokeStyle = col.line;
    ctx.lineCap = 'butt';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p1.x + LIGHT.x * w1 * 0.4, p1.y + LIGHT.y * w1 * 0.4);
    ctx.lineTo(p2.x + LIGHT.x * w2 * 0.4, p2.y + LIGHT.y * w2 * 0.4);
    ctx.strokeStyle = 'rgba(255,255,255,0.30)'; ctx.lineWidth = Math.max(1.2, w2 * 0.32);
    ctx.lineCap = 'round'; ctx.stroke();
    // Контровой тон тени с тёмной стороны
    ctx.beginPath();
    ctx.moveTo(p1.x - LIGHT.x * w1 * 0.7, p1.y - LIGHT.y * w1 * 0.7);
    ctx.lineTo(p2.x - LIGHT.x * w2 * 0.7, p2.y - LIGHT.y * w2 * 0.7);
    ctx.strokeStyle = 'rgba(30,15,5,0.18)'; ctx.lineWidth = Math.max(1.4, w2 * 0.4);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  function point(ctx, rd, name) { return rd.points.find(p => p.name === name); }

  /* --------------------------- Тени --------------------------- */
  function drawShadows(ctx, rd, FLOOR) {
    ctx.save();
    // общая мягкая тень под центром масс
    const cm = rd.points.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y, m: s.m + p.mass }), { x: 0, y: 0, m: 0 });
    const cxm = cm.x / rd.points.length;
    const hCm = Math.max(0, FLOOR - cm.y / rd.points.length);
    if (hCm < 400) {
      const kC = 1 - hCm / 400;
      const rx = 70 * (0.6 + hCm / 400) * (rd.meta.scale || 1);
      const g = ctx.createRadialGradient(cxm, FLOOR + 6, 0, cxm, FLOOR + 6, rx);
      g.addColorStop(0, 'rgba(8,10,14,' + (0.28 * kC * kC).toFixed(3) + ')');
      g.addColorStop(1, 'rgba(8,10,14,0)');
      ctx.save(); ctx.translate(cxm, FLOOR + 6); ctx.scale(1, 0.22); ctx.translate(-cxm, -(FLOOR + 6));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(cxm, FLOOR + 6, rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    for (const p of rd.points) {
      const h = FLOOR - p.y;
      if (h < -10 || h > 260) continue;
      const k = 1 - h / 260;
      const rx = p.radius * (2.1 + h * 0.004);
      const alpha = 0.45 * k * k;
      const g = ctx.createRadialGradient(p.x, FLOOR + 5, 0, p.x, FLOOR + 5, rx);
      g.addColorStop(0, 'rgba(10,12,16,' + alpha.toFixed(3) + ')');
      g.addColorStop(1, 'rgba(10,12,16,0)');
      ctx.save(); ctx.translate(p.x, FLOOR + 5); ctx.scale(1, 0.32); ctx.translate(-p.x, -(FLOOR + 5));
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(p.x, FLOOR + 5, rx, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /* --------------------------- Торс --------------------------- */
  function drawTorso(ctx, rd) {
    const neck = point(ctx, rd, 'neck'), shL = point(ctx, rd, 'shoulderL'), shR = point(ctx, rd, 'shoulderR');
    const hipL = point(ctx, rd, 'hipL'), hipR = point(ctx, rd, 'hipR'), pelvis = point(ctx, rd, 'pelvis');

    const g = ctx.createLinearGradient(shL.x, shL.y, shR.x, shR.y);
    g.addColorStop(0, COL.shirt.base); g.addColorStop(0.5, COL.shirt.light); g.addColorStop(1, COL.shirt.dark);
    const mx = (shL.x + shR.x) / 2;
    ctx.beginPath();
    ctx.moveTo(shL.x, shL.y - 4);
    ctx.quadraticCurveTo(mx, neck.y - 6, shR.x, shR.y - 4);
    ctx.quadraticCurveTo(shR.x + 9, lerp(shR.y, hipR.y, 0.5), hipR.x, hipR.y + 8);
    ctx.quadraticCurveTo((hipL.x + hipR.x) / 2, pelvis.y + 22, hipL.x, hipL.y + 8);
    ctx.quadraticCurveTo(shL.x - 9, lerp(shL.y, hipL.y, 0.5), shL.x, shL.y - 4);
    ctx.closePath();
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 1.6; ctx.strokeStyle = COL.shirt.line; ctx.stroke();

    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(0,0,0,0.10)'; ctx.lineWidth = 2;
    for (const t of [0.3, 0.55, 0.75]) {
      const x0 = lerp(shL.x, shR.x, t), y0 = lerp(shL.y, shR.y, 0.35);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(lerp(x0, pelvis.x, 0.5), y0 + 26, lerp(hipL.x, hipR.x, t), pelvis.y + 10);
      ctx.stroke();
    }
    const sg = ctx.createLinearGradient(shR.x, 0, shR.x + 20, 0);
    sg.addColorStop(0, 'rgba(0,0,0,0)'); sg.addColorStop(1, 'rgba(0,0,20,0.16)');
    ctx.fillStyle = sg;
    ctx.fillRect(shL.x - 20, neck.y - 10, shR.x - shL.x + 44, pelvis.y - neck.y + 40);
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(hipL.x, hipL.y + 8);
    ctx.quadraticCurveTo((hipL.x + hipR.x) / 2, pelvis.y + 22, hipR.x, hipR.y + 8);
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 2.4; ctx.stroke();

    ctx.beginPath();
    ctx.arc(neck.x, neck.y - 2, 8, 0, Math.PI * 2);
    ctx.fillStyle = COL.skin.base; ctx.fill();
    ctx.strokeStyle = COL.shirt.dark; ctx.lineWidth = 2.5; ctx.stroke();
  }

  /* --------------------------- Нога --------------------------- */
  function drawLeg(ctx, rd, side, scale) {
    const hip = point(ctx, rd, 'hip' + side), knee = point(ctx, rd, 'knee' + side), foot = point(ctx, rd, 'foot' + side);
    const s = side === 'L' ? -1 : 1;
    limb(ctx, hip, knee, 10.5 * scale, 8 * scale, COL.pants);
    limb(ctx, knee, foot, 8 * scale, 6 * scale, COL.pants);
    const sx = foot.x - knee.x, sy = foot.y - knee.y;
    const sl = Math.hypot(sx, sy) || 1;
    let nx = -sy / sl, ny = sx / sl;
    if (nx * s < 0) { nx = -nx; ny = -ny; }
    const toe = { x: foot.x + nx * 15 * scale + s * 2, y: foot.y + ny * 15 * scale + 3 };
    limb(ctx, foot, toe, 7 * scale, 5.4 * scale, COL.shoe);
    ctx.beginPath();
    ctx.arc(toe.x, toe.y + 2.5 * scale, 5.6 * scale, 0, Math.PI);
    ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill();
    limb(ctx, { x: foot.x - sx / sl * 4, y: foot.y - sy / sl * 4 }, foot, 5 * scale, 5 * scale, COL.skin);
  }

  /* --------------------------- Рука --------------------------- */
  function drawArm(ctx, rd, side, scale) {
    const sh = point(ctx, rd, 'shoulder' + side), elb = point(ctx, rd, 'elbow' + side), hand = point(ctx, rd, 'hand' + side);
    limb(ctx, sh, elb, 8.5 * scale, 6.5 * scale, COL.shirt);
    limb(ctx, { x: lerp(elb.x, hand.x, 0.76), y: lerp(elb.y, hand.y, 0.76) },
            { x: lerp(elb.x, hand.x, 0.9), y: lerp(elb.y, hand.y, 0.9) }, 6.7 * scale, 6.2 * scale,
            { light: '#3a6593', base: '#2f5683', dark: '#24466b', line: COL.shirt.line });
    limb(ctx, elb, hand, 6 * scale, 4.6 * scale, COL.skin);
    const g = ctx.createRadialGradient(hand.x - 2, hand.y - 2.5, 1, hand.x, hand.y, 7.5 * scale);
    g.addColorStop(0, COL.skin.light); g.addColorStop(0.7, COL.skin.base); g.addColorStop(1, COL.skin.dark);
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, 6.4 * scale, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 1.3; ctx.strokeStyle = COL.skin.line; ctx.stroke();
  }

  /* --------------------------- Голова --------------------------- */
  function drawHead(ctx, rd, scale, world) {
    const head = point(ctx, rd, 'head'), neck = point(ctx, rd, 'neck');
    const r = rd.headR;
    limb(ctx, neck, { x: head.x, y: head.y + r * 0.55 }, 6.5 * scale, 7 * scale, COL.skin);

    let ux = head.x - neck.x, uy = head.y - neck.y;
    const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const rot = Math.atan2(ux, -uy);
    const rx = -uy, ry = ux;

    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(head.x + rx * s * r * 0.92, head.y + ry * s * r * 0.92, r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = COL.skin.base; ctx.fill();
      ctx.lineWidth = 1.1; ctx.strokeStyle = COL.skin.line; ctx.stroke();
    }

    const g = ctx.createRadialGradient(
      head.x + LIGHT.x * r * 0.5, head.y + LIGHT.y * r * 0.5, r * 0.15,
      head.x, head.y, r * 1.25);
    g.addColorStop(0, COL.skin.light); g.addColorStop(0.55, COL.skin.base); g.addColorStop(1, COL.skin.dark);
    ctx.beginPath(); ctx.arc(head.x, head.y, r, 0, Math.PI * 2);
    ctx.fillStyle = g; ctx.fill();
    ctx.lineWidth = 1.3; ctx.strokeStyle = COL.skin.line; ctx.stroke();

    ctx.save();
    ctx.translate(head.x, head.y); ctx.rotate(rot);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();

    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 1.06, Math.PI * 0.92, Math.PI * 2.12);
    ctx.quadraticCurveTo(r * 0.5, -r * 0.28, r * 0.12, -r * 0.34);
    ctx.quadraticCurveTo(-r * 0.3, -r * 0.42, -r * 0.68, -r * 0.2);
    ctx.closePath();
    const hg = ctx.createLinearGradient(0, -r * 1.1, 0, 0);
    hg.addColorStop(0, COL.hairLight); hg.addColorStop(1, COL.hair);
    ctx.fillStyle = hg; ctx.fill();

    const sinceImpact = world ? world.time - (rd.meta.lastImpact || -10) : 99;
    const shocked = sinceImpact < 0.45 && rd.meta.impactPower > 0.25;
    const blink = !shocked && (world ? (world.time % 3.4) > 3.22 : false);
    const eyeY = -r * 0.02, eyeDX = r * 0.38;
    ctx.strokeStyle = COL.hair; ctx.lineWidth = r * 0.09; ctx.lineCap = 'round';
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * eyeDX - r * 0.14, eyeY - r * 0.3);
      ctx.quadraticCurveTo(s * eyeDX, eyeY - r * 0.4, s * eyeDX + r * 0.14, eyeY - r * 0.3);
      ctx.stroke();
    }
    for (const s of [-1, 1]) {
      if (shocked) {
        ctx.beginPath(); ctx.arc(s * eyeDX, eyeY, r * 0.16, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.arc(s * eyeDX, eyeY + r * 0.02, r * 0.07, 0, Math.PI * 2);
        ctx.fillStyle = '#2a2a30'; ctx.fill();
      } else if (blink) {
        ctx.beginPath();
        ctx.moveTo(s * eyeDX - r * 0.15, eyeY + r * 0.05);
        ctx.lineTo(s * eyeDX + r * 0.15, eyeY + r * 0.05);
        ctx.strokeStyle = COL.hair; ctx.lineWidth = r * 0.08; ctx.stroke();
      } else {
        ctx.beginPath(); ctx.ellipse(s * eyeDX, eyeY, r * 0.115, r * 0.15, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#fff'; ctx.fill();
        ctx.beginPath(); ctx.ellipse(s * eyeDX, eyeY + r * 0.03, r * 0.055, r * 0.075, 0, 0, Math.PI * 2);
        ctx.fillStyle = '#3a2e26'; ctx.fill();
      }
    }
    ctx.beginPath();
    ctx.moveTo(0, eyeY + r * 0.1);
    ctx.quadraticCurveTo(r * 0.08, eyeY + r * 0.32, 0, eyeY + r * 0.38);
    ctx.strokeStyle = 'rgba(140,80,50,0.7)'; ctx.lineWidth = r * 0.07; ctx.stroke();
    const mouthY = r * 0.52;
    if (shocked) {
      ctx.beginPath(); ctx.ellipse(0, mouthY, r * 0.14, r * 0.19, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#7c3b3b'; ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(0, mouthY - r * 0.18, r * 0.34, Math.PI * 0.25, Math.PI * 0.75);
      ctx.strokeStyle = '#8c4a44'; ctx.lineWidth = r * 0.09; ctx.stroke();
    }
    ctx.fillStyle = 'rgba(220,110,90,0.18)';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(s * r * 0.55, r * 0.28, r * 0.2, r * 0.12, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* --------------------------- Весь рагдолл --------------------------- */
  function drawRagdoll(ctx, rd, scale, world) {
    drawShadows(ctx, rd, world && world.bounds.floor);
    drawArm(ctx, rd, 'R', scale);
    drawLeg(ctx, rd, 'R', scale);
    drawTorso(ctx, rd);
    drawLeg(ctx, rd, 'L', scale);
    drawHead(ctx, rd, scale, world);
    drawArm(ctx, rd, 'L', scale);
  }

  /* --------------------------- Фон --------------------------- */
  function drawScene(ctx, W, H, FLOOR) {
    const wallG = ctx.createLinearGradient(0, 0, W * 0.35, FLOOR);
    wallG.addColorStop(0, '#3d4653'); wallG.addColorStop(0.55, '#4c5766'); wallG.addColorStop(1, '#5a6675');
    ctx.fillStyle = wallG; ctx.fillRect(0, 0, W, FLOOR);

    ctx.fillStyle = '#39414d'; ctx.fillRect(0, FLOOR - 12, W, 12);
    ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(0, FLOOR - 12, W, 2);

    const flG = ctx.createLinearGradient(0, FLOOR, 0, H);
    flG.addColorStop(0, '#6b5136'); flG.addColorStop(1, '#46331f');
    ctx.fillStyle = flG; ctx.fillRect(0, FLOOR, W, H - FLOOR);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
    const gap = 64;
    for (let x = ((-W * 0.2) % gap); x < W * 1.2; x += gap) {
      ctx.beginPath(); ctx.moveTo(x * 1.08, FLOOR); ctx.lineTo(x * 0.92 + W * 0.04, H); ctx.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const y = FLOOR + (H - FLOOR) * (i + 1) / 4;
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y);
      ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.stroke();
    }
    const spot = ctx.createRadialGradient(W * 0.42, FLOOR + 30, 10, W * 0.42, FLOOR + 30, W * 0.5);
    spot.addColorStop(0, 'rgba(255,240,210,0.10)'); spot.addColorStop(1, 'rgba(255,240,210,0)');
    ctx.fillStyle = spot; ctx.fillRect(0, FLOOR, W, H - FLOOR);

    const vg = ctx.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, H);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }

  /* --------------------------- Каркас --------------------------- */
  function drawDebug(ctx, rd) {
    const DEG = Math.PI / 180;
    ctx.save();
    ctx.lineWidth = 1.6; ctx.strokeStyle = 'rgba(80,255,120,0.9)';
    for (const b of rd.bones) {
      ctx.beginPath(); ctx.moveTo(b.p1.x, b.p1.y); ctx.lineTo(b.p2.x, b.p2.y); ctx.stroke();
    }
    for (const j of rd.joints) {
      const a = j.angleDeg();
      const ok = a >= j.min / DEG - 0.5 && a <= j.max / DEG + 0.5;
      ctx.fillStyle = ok ? 'rgba(80,255,120,0.9)' : 'rgba(255,90,90,0.95)';
      ctx.beginPath(); ctx.arc(j.j.x, j.j.y, 3.4, 0, Math.PI * 2); ctx.fill();
    }
    for (const p of rd.points) {
      ctx.strokeStyle = 'rgba(120,200,255,0.8)';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();
  }

  return { drawScene, drawRagdoll, drawDebug, COL };
});
