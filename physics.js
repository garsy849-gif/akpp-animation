/* ============================================================
   2D Ragdoll Physics — Verlet integration
   Кости (distance constraints), суставы (angle limits),
   самоколлизии (point vs capsule), коллизии с миром, грабинг.
   ============================================================ */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory();
  else root.RagdollPhysics = factory();
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const DEG = Math.PI / 180;

  /* ---------------- Point ---------------- */
  class Point {
    constructor(x, y, mass, radius, name) {
      this.x = x; this.y = y;
      this.px = x; this.py = y;
      this.ax = 0; this.ay = 0;
      this.mass = mass;
      this.invMass = mass > 0 ? 1 / mass : 0;
      this.radius = radius || 8;
      this.name = name || 'p';
      this.onGround = false;
      this.impact = 0; // сила последнего удара (для визуальных эффектов)
      this.corrMax = 14; // кап разовой коррекции, масштабируется с рагдоллом
    }
    vx() { return this.x - this.px; }
    vy() { return this.y - this.py; }
    speed() { return Math.hypot(this.x - this.px, this.y - this.py); }
    // Сдвиг с частичным подавлением паразитной скорости: правки
    // констрейнтов не должны превращаться в импульс целиком.
    // Ограничение разовой коррекции гасит «взрывы» при жёстких ударах.
    move(nx, ny, keep) {
      let dx = nx - this.x, dy = ny - this.y;
      const cap = this.corrMax || 14;
      const d2 = dx * dx + dy * dy;
      if (d2 > cap * cap) {
        const s = cap / Math.sqrt(d2);
        dx *= s; dy *= s;
        nx = this.x + dx; ny = this.y + dy;
      }
      const k = keep === undefined ? 0.95 : keep;
      this.px += dx * k;
      this.py += dy * k;
      this.x = nx; this.y = ny;
    }
  }

  /* ---------------- Bone (distance constraint) ---------------- */
  class Bone {
    constructor(p1, p2, stiffness) {
      this.p1 = p1; this.p2 = p2;
      this.len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      this.stiffness = stiffness === undefined ? 1 : stiffness;
      this.radius = 6;          // радиус капсулы для коллизий
      this.name = '';
    }
    solve() {
      const dx = this.p2.x - this.p1.x;
      const dy = this.p2.y - this.p1.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const diff = (d - this.len) / d * this.stiffness;
      const w = this.p1.invMass + this.p2.invMass;
      if (w === 0) return;
      const f1 = this.p1.invMass / w;
      const f2 = this.p2.invMass / w;
      this.p1.move(this.p1.x + dx * diff * f1, this.p1.y + dy * diff * f1);
      this.p2.move(this.p2.x - dx * diff * f2, this.p2.y - dy * diff * f2);
    }
  }

  /* ---------------- Joint (angle constraint at vertex j) ----------------
     Ограничивает угол между лучами j->a и j->b.
     min/max — в градусах. preferSign: если задан (+1/-1), то изгиб
     «не в ту сторону» ограничивается wrongWayMax (мягче).           */
  class Joint {
    constructor(a, j, b, minDeg, maxDeg, opts) {
      this.a = a; this.j = j; this.b = b;
      this.min = minDeg * DEG;
      this.max = maxDeg * DEG;
      this.stiffness = (opts && opts.stiffness) || 0.9;
      this.preferSign = opts && opts.preferSign || 0;
      this.wrongWayMax = ((opts && opts.wrongWayMax) || 60) * DEG;
      this.name = (opts && opts.name) || '';
    }
    solve() {
      const a = this.a, j = this.j, b = this.b;
      let ax = a.x - j.x, ay = a.y - j.y;
      let bx = b.x - j.x, by = b.y - j.y;
      const al = Math.hypot(ax, ay), bl = Math.hypot(bx, by);
      if (al < 1e-6 || bl < 1e-6) return;
      ax /= al; ay /= al; bx /= bl; by /= bl;
      let dot = ax * bx + ay * by;
      dot = Math.max(-1, Math.min(1, dot));
      const ang = Math.acos(dot);
      const cross = ax * by - ay * bx;
      const sign = cross >= 0 ? 1 : -1;

      let min = this.min, max = this.max, stiff = this.stiffness;
      if (this.preferSign !== 0 && sign !== this.preferSign) {
        // изгиб не вPreferred сторону — жёстче ограничиваем
        max = Math.min(max, this.wrongWayMax);
        stiff = Math.min(stiff, 0.75);
      }
      let target = 0;
      if (ang < min) target = min;
      else if (ang > max) target = max;
      else return;
      const diff = (target - ang) * stiff * sign;

      // Поворачиваем b вокруг j и слегка a в противофазе,
      // взвешенно по обратным массам. Вращение сохраняет длины костей.
      const w = a.invMass + b.invMass;
      if (w === 0) return;
      const shareB = b.invMass / w;
      const shareA = a.invMass / w;
      this._rotate(b, j, diff * shareB);
      this._rotate(a, j, -diff * shareA);
    }
    _rotate(p, j, ang) {
      const cos = Math.cos(ang), sin = Math.sin(ang);
      const dx = p.x - j.x, dy = p.y - j.y;
      p.move(j.x + dx * cos - dy * sin, j.y + dx * sin + dy * cos);
    }
    angleDeg() {
      const a = this.a, j = this.j, b = this.b;
      let ax = a.x - j.x, ay = a.y - j.y;
      let bx = b.x - j.x, by = b.y - j.y;
      const al = Math.hypot(ax, ay), bl = Math.hypot(bx, by);
      if (al < 1e-6 || bl < 1e-6) return 0;
      let dot = (ax * bx + ay * by) / (al * bl);
      dot = Math.max(-1, Math.min(1, dot));
      return Math.acos(dot) / DEG;
    }
  }

  /* ---------------- Ragdoll factory ---------------- */
  const PROPORTIONS = {
    headR: 13.5, neckLen: 9, shoulderHalf: 23,
    upperArm: 37, forearm: 34, handR: 7,
    torso: 94, hipHalf: 15,
    thigh: 49, shin: 46, footLen: 17,
  };

  function createRagdoll(x, y, scale) {
    const s = scale || 1;
    const P = PROPORTIONS;
    const r = (v) => v * s;

    const pt = (dx, dy, mass, rad, name) =>
      new Point(x + dx * s, y + dy * s, mass, r(rad), name);

    // Точки (координаты относительно верхней точки: голова)
    const head    = pt(0, 0,            4.5, P.headR, 'head');
    const neck    = pt(0, r(P.headR + P.neckLen), 4, 7, 'neck');
    const shL     = pt(-r(P.shoulderHalf), r(P.headR + P.neckLen + 4), 2.5, 8, 'shoulderL');
    const shR     = pt(r(P.shoulderHalf),  r(P.headR + P.neckLen + 4), 2.5, 8, 'shoulderR');
    const elbL    = pt(-r(P.shoulderHalf + 6), r(P.headR + P.neckLen + 4 + P.upperArm), 1.6, 6.5, 'elbowL');
    const elbR    = pt(r(P.shoulderHalf + 6),  r(P.headR + P.neckLen + 4 + P.upperArm), 1.6, 6.5, 'elbowR');
    const handL   = pt(-r(P.shoulderHalf + 10), r(P.headR + P.neckLen + 4 + P.upperArm + P.forearm), 0.9, P.handR, 'handL');
    const handR   = pt(r(P.shoulderHalf + 10),  r(P.headR + P.neckLen + 4 + P.upperArm + P.forearm), 0.9, P.handR, 'handR');
    const pelvis  = pt(0, r(P.headR + P.neckLen + P.torso), 6, 10, 'pelvis');
    const hipL    = pt(-r(P.hipHalf), r(P.headR + P.neckLen + P.torso), 2.2, 8, 'hipL');
    const hipR    = pt(r(P.hipHalf),  r(P.headR + P.neckLen + P.torso), 2.2, 8, 'hipR');
    const kneeL   = pt(-r(P.hipHalf), r(P.headR + P.neckLen + P.torso + P.thigh), 2.2, 7, 'kneeL');
    const kneeR   = pt(r(P.hipHalf),  r(P.headR + P.neckLen + P.torso + P.thigh), 2.2, 7, 'kneeR');
    const footL   = pt(-r(P.hipHalf), r(P.headR + P.neckLen + P.torso + P.thigh + P.shin), 1.3, 8, 'footL');
    const footR   = pt(r(P.hipHalf),  r(P.headR + P.neckLen + P.torso + P.thigh + P.shin), 1.3, 8, 'footR');

    const points = [head, neck, shL, shR, elbL, elbR, handL, handR,
                    pelvis, hipL, hipR, kneeL, kneeR, footL, footR];

    const bone = (p1, p2, name, radius, stiff) => {
      const b = new Bone(p1, p2, stiff === undefined ? 1 : stiff);
      b.name = name; b.radius = radius * s;
      return b;
    };

    const bones = [
      bone(neck, head,    'neckBone', 7),
      bone(neck, shL,     'clavicleL', 8),
      bone(neck, shR,     'clavicleR', 8),
      bone(shL,  shR,     'shoulders', 9),
      bone(neck, pelvis,  'spine', 11),
      bone(pelvis, hipL,  'pelvisL', 8),
      bone(pelvis, hipR,  'pelvisR', 8),
      bone(hipL,  hipR,   'hips', 8),
      bone(shL,  pelvis,  'torsoL', 10),
      bone(shR,  pelvis,  'torsoR', 10),
      bone(shL,  elbL,    'upperArmL', 6.5),
      bone(elbL, handL,   'forearmL', 5.5),
      bone(shR,  elbR,    'upperArmR', 6.5),
      bone(elbR, handR,   'forearmR', 5.5),
      bone(hipL, kneeL,   'thighL', 8),
      bone(kneeL, footL,  'shinL', 6.5),
      bone(hipR, kneeR,   'thighR', 8),
      bone(kneeR, footR,  'shinR', 6.5),
    ];

    const joints = [
      new Joint(pelvis, neck, head, 115, 245, { name: 'neck', stiffness: 0.85 }),
      new Joint(pelvis, shL, elbL, 0, 178, { name: 'shoulderL', stiffness: 0.85 }),
      new Joint(pelvis, shR, elbR, 0, 178, { name: 'shoulderR', stiffness: 0.85 }),
      new Joint(shL, elbL, handL, 14, 176, { name: 'elbowL', preferSign: -1, wrongWayMax: 42 }),
      new Joint(shR, elbR, handR, 14, 176, { name: 'elbowR', preferSign: 1, wrongWayMax: 42 }),
      new Joint(shL, hipL, kneeL, 30, 202, { name: 'hipL', stiffness: 0.85 }),
      new Joint(shR, hipR, kneeR, 30, 202, { name: 'hipR', stiffness: 0.85 }),
      new Joint(hipL, kneeL, footL, 22, 177, { name: 'kneeL', preferSign: -1, wrongWayMax: 40 }),
      new Joint(hipR, kneeR, footR, 22, 177, { name: 'kneeR', preferSign: 1, wrongWayMax: 40 }),
    ];

    // Стартовая поза — в пределах лимитов: слегка согнутые
    // локти и колени (иначе солвер с силой гнёт их при спавне)
    for (const p of points) p.corrMax = 14 * s;

    const bend = (p, jv, deg) => {
      const cos = Math.cos(deg * DEG), sin = Math.sin(deg * DEG);
      const dx = p.x - jv.x, dy = p.y - jv.y;
      p.x = jv.x + dx * cos - dy * sin;
      p.y = jv.y + dx * sin + dy * cos;
    };
    bend(handL, elbL, 8); bend(handR, elbR, -8);
    bend(footL, kneeL, 7); bend(footR, kneeR, -7);
    for (const p of points) { p.px = p.x; p.py = p.y; }

    // Соседство для исключения самоколлизий смежных частей
    const adjacency = new Map();
    for (const p of points) adjacency.set(p, new Set([p]));
    for (const b of bones) {
      adjacency.get(b.p1).add(b.p2);
      adjacency.get(b.p2).add(b.p1);
    }

    return {
      points, bones, joints, adjacency,
      headR: P.headR * s,
      meta: { scale: s },
      collisionPoints: [head, handL, handR, footL, footR],
      collisionBones: bones.filter(b =>
        ['spine', 'torsoL', 'torsoR', 'upperArmL', 'upperArmR',
         'forearmL', 'forearmR', 'thighL', 'thighR', 'shinL', 'shinR'].includes(b.name)),
    };
  }

  /* ---------------- World ---------------- */
  class World {
    constructor(opts) {
      opts = opts || {};
      this.gravity = opts.gravity === undefined ? 2300 : opts.gravity;
      this.damping = opts.damping === undefined ? 0.995 : opts.damping;
      this.iterations = opts.iterations === undefined ? 10 : opts.iterations;
      this.substeps = opts.substeps === undefined ? 3 : opts.substeps;
      this.bounds = {
        left: opts.left === undefined ? 0 : opts.left,
        right: opts.right === undefined ? 900 : opts.right,
        top: opts.top === undefined ? 0 : opts.top,
        floor: opts.floor === undefined ? 600 : opts.floor,
      };
      this.frictionFloor = 0.88;
      this.frictionWall = 0.35;
      this.maxVel = 42;
      this.ragdolls = [];
      this.grab = null; // {point, x, y, strength}
      this.onImpact = null;
      this.time = 0;
    }

    addRagdoll(rd) {
      this.ragdolls.push(rd);
      // Кап скорости на подшаг — пропорционально размеру тела:
      // слишком быстрый полёт относительно размера взрывает констрейнты
      const s = rd.meta.scale || 1;
      this.maxVel = Math.min(this.maxVel, Math.max(14, 35 * s));
      return rd;
    }

    allPoints() {
      const out = [];
      for (const rd of this.ragdolls) for (const p of rd.points) out.push(p);
      return out;
    }

    grabAt(x, y, maxDist) {
      let best = null, bestD = (maxDist || 40) * (maxDist || 40);
      for (const p of this.allPoints()) {
        const d = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y);
        const reach = Math.max(bestD, 26 * 26);
        if (d < reach && d < bestD + 400) { bestD = d; best = p; }
      }
      if (best) {
        best._baseInvMass = best.invMass;
        best.invMass = best.invMass * 0.04;
        this.grab = { point: best, x, y };
      }
      return best;
    }
    moveGrab(x, y) { if (this.grab) { this.grab.x = x; this.grab.y = y; } }
    releaseGrab() {
      if (this.grab && this.grab.point._baseInvMass !== undefined) {
        this.grab.point.invMass = this.grab.point._baseInvMass;
        this.grab.point._baseInvMass = undefined;
      }
      this.grab = null;
    }

    explode(x, y, radius, power) {
      for (const p of this.allPoints()) {
        const dx = p.x - x, dy = p.y - y;
        const d = Math.hypot(dx, dy) || 1e-6;
        if (d < radius) {
          const f = power * (1 - d / radius);
          p.px -= (dx / d) * f;
          p.py -= (dy / d) * f - f * 0.35;
        }
      }
    }

    step(dt) {
      dt = dt || 1 / 60;
      const n = this.substeps;
      const h = dt / n;
      this.time += dt;
      for (let s = 0; s < n; s++) this._substep(h);
    }

    _substep(h) {
      const g = this.gravity;
      const B = this.bounds;

      for (const p of this.allPoints()) {
        if (p.invMass === 0) continue;
        let vx = (p.x - p.px) * this.damping;
        let vy = (p.y - p.py) * this.damping;
        // Дополнительное гашение при малых скоростях — убивает
        // ползучий дрейф и микродрожь в покое
        if (Math.abs(vx) + Math.abs(vy) < 3.5) { vx *= 0.88; vy *= 0.88; }
        const v = Math.hypot(vx, vy);
        if (v > this.maxVel) { vx *= this.maxVel / v; vy *= this.maxVel / v; }
        p.px = p.x; p.py = p.y;
        p.x += vx;
        p.y += vy + g * h * h;
        p.onGround = false;
      }

      // Грабинг — точка временно «тяжёлая», тело следует за курсором
      if (this.grab) {
        const p = this.grab.point;
        const k = 0.45;
        const nx = p.x + (this.grab.x - p.x) * k;
        const ny = p.y + (this.grab.y - p.y) * k;
        p.px = p.x - (nx - p.x) * 0.25;
        p.py = p.y - (ny - p.y) * 0.25;
        p.x = nx; p.y = ny;
      }

      // Базовая скорость на этот подшаг: констрейнты ниже не вправе
      // её увеличивать — только двигать точки позиционно.
      // Это полностью убивает накачку энергии при жёстких ударах.
      for (const p of this.allPoints()) {
        p._vmax = Math.hypot(p.x - p.px, p.y - p.py);
      }

      for (let it = 0; it < this.iterations; it++) {
        for (const rd of this.ragdolls) {
          for (const b of rd.bones) b.solve();
        }
        for (const rd of this.ragdolls) {
          for (const j of rd.joints) j.solve();
        }
        for (const rd of this.ragdolls) this._selfCollide(rd);
        // Повторный проход костей: коллизии сдвигают концы и растягивают
        // кости — восстанавливаем длины перед клампом границ
        for (const rd of this.ragdolls) {
          for (const b of rd.bones) b.solve();
          for (const j of rd.joints) j.solve();
        }
        this._worldCollide();
        // Финальный проход: кламп границ растягивает кости (угол стены),
        // поэтому в последней итерации констрейнты решаются ещё раз
        if (it === this.iterations - 1) {
          for (const rd of this.ragdolls) {
            for (const b of rd.bones) b.solve();
            for (const j of rd.joints) j.solve();
            this._selfCollide(rd);
            for (const b of rd.bones) b.solve();
          }
          this._worldCollide();
        }
      }

      // Кап скорости: не выше базовой (плюс маленький допуск на гравитацию)
      for (const p of this.allPoints()) {
        const vx = p.x - p.px, vy = p.y - p.py;
        const v = Math.hypot(vx, vy);
        const lim = (p._vmax || 0) + 0.08;
        if (v > lim && v > 1e-6) {
          const s = lim / v;
          p.px = p.x - vx * s;
          p.py = p.y - vy * s;
        }
      }
    }

    _selfCollide(rd) {
      for (const p of rd.collisionPoints) {
        const adj = rd.adjacency.get(p);
        for (const bone of rd.collisionBones) {
          if (adj.has(bone.p1) && adj.has(bone.p2)) continue;
          if (bone.p1 === p || bone.p2 === p) continue;
          this._pointVsCapsule(p, bone);
        }
        // голова против головы-точки не нужна (один рагдолл),
        // но голова как капсула: точки рук/ног против головы
      }
      // руки/ноги против головы (голова как сфера)
      const head = rd.points[0];
      for (const p of [rd.collisionPoints[1], rd.collisionPoints[2], rd.collisionPoints[3], rd.collisionPoints[4]]) {
        const dx = p.x - head.x, dy = p.y - head.y;
        const d = Math.hypot(dx, dy);
        const minD = p.radius + rd.headR;
        if (d < minD && d > 1e-6) {
          const push = (minD - d);
          const w = head.invMass + p.invMass;
          if (w > 0) {
            const c = push * 0.8 / w;
            const ux = dx / d, uy = dy / d;
            head.move(head.x - ux * c * head.invMass, head.y - uy * c * head.invMass);
            p.move(p.x + ux * c * p.invMass, p.y + uy * c * p.invMass);
          }
        }
      }
    }

    _pointVsCapsule(p, bone) {
      const ax = bone.p1.x, ay = bone.p1.y;
      const bx = bone.p2.x, by = bone.p2.y;
      const abx = bx - ax, aby = by - ay;
      const ab2 = abx * abx + aby * aby || 1e-6;
      let t = ((p.x - ax) * abx + (p.y - ay) * aby) / ab2;
      t = Math.max(0, Math.min(1, t));
      const cx = ax + abx * t, cy = ay + aby * t;
      let dx = p.x - cx, dy = p.y - cy;
      const d = Math.hypot(dx, dy);
      const minD = p.radius + bone.radius;
      if (d >= minD) return;
      const d2 = d < 1e-6 ? 1 : d;
      if (d < 1e-6) { dx = 0; dy = -1; }
      const push = (minD - d2);
      // PBD-отклик с барицентрическим распределением:
      // точно сохраняет импульс (COM не ползёт)
      const wp = p.invMass;
      const w1 = bone.p1.invMass, w2 = bone.p2.invMass;
      const w = wp + (1 - t) * (1 - t) * w1 + t * t * w2;
      if (w === 0) return;
      const c = push / w;
      const ux = dx / d2, uy = dy / d2;
      p.move(p.x + ux * c * wp, p.y + uy * c * wp);
      bone.p1.move(bone.p1.x - ux * c * (1 - t) * w1, bone.p1.y - uy * c * (1 - t) * w1);
      bone.p2.move(bone.p2.x - ux * c * t * w2, bone.p2.y - uy * c * t * w2);
    }

    _worldCollide() {
      const B = this.bounds;
      for (const p of this.allPoints()) {
        const prevVx = p.x - p.px;

        if (p.y + p.radius > B.floor) {
          const impact = p.y - p.py;
          if (impact > 6 && this.onImpact) this.onImpact(p, impact);
          p.y = B.floor - p.radius;
          p.py = p.y + (p.y - p.py) * 0.12;
          p.px = p.x - prevVx * (1 - this.frictionFloor);
          p.onGround = true;
        }
        if (p.y - p.radius < B.top) {
          p.y = B.top + p.radius;
          p.py = p.y - (p.py - p.y) * 0.1;
        }
        if (p.x - p.radius < B.left) {
          p.x = B.left + p.radius;
          p.px = p.x + (p.px - p.x) * (1 - this.frictionWall);
        }
        if (p.x + p.radius > B.right) {
          p.x = B.right - p.radius;
          p.px = p.x + (p.px - p.x) * (1 - this.frictionWall);
        }
      }
    }
  }

  return { Point, Bone, Joint, World, createRagdoll, PROPORTIONS, DEG };
});
