'use strict';
/* Рендер кадров физики в Node через @napi-rs/canvas (без браузера) */
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const RP = require('./physics.js');
const RR = require('./render.js');

const W = 1100, H = 750, FLOOR = 630;
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

const world = new RP.World({ gravity: 2300, iterations: 10, substeps: 3 });
world.bounds = { left: 0, right: W, top: -400, floor: FLOOR };
const SCALE = 1.25;

let rd = RP.createRagdoll(W * 0.5, FLOOR - 330 * SCALE, SCALE);
rd.meta.lastImpact = -10; rd.meta.impactPower = 0;
world.addRagdoll(rd);
world.onImpact = (p, power) => {
  if (power > 7) { rd.meta.lastImpact = world.time; rd.meta.impactPower = Math.min(1, power / 22); }
};

const DT = 1 / 60;
const framesDir = path.join(__dirname, 'shots');
fs.mkdirSync(framesDir, { recursive: true });

function render(name) {
  ctx.clearRect(0, 0, W, H);
  RR.drawScene(ctx, W, H, FLOOR);
  RR.drawRagdoll(ctx, rd, SCALE, world);
  fs.writeFileSync(path.join(framesDir, name + '.png'), canvas.toBuffer('image/png'));
  console.log('shot:', name);
}

function sim(seconds) {
  for (let i = 0, n = Math.round(seconds / DT); i < n; i++) world.step(DT);
}

function grabDragThrow() {
  const hx = rd.points[0].x, hy = rd.points[0].y;
  world.grabAt(hx, hy, 60);
  for (let i = 0; i < 50; i++) {
    world.moveGrab(hx + i * 8, hy - i * 6);
    world.step(DT);
    if (i === 25) render('03_drag_mid');
  }
  render('04_drag_end');
  world.releaseGrab();
}

function sceneState() {
  let nan = 0, maxSpeed = 0;
  for (const p of world.allPoints()) {
    if (!isFinite(p.x) || !isFinite(p.y)) nan++;
    maxSpeed = Math.max(maxSpeed, p.speed());
  }
  return `nan=${nan} maxSpeed=${maxSpeed.toFixed(1)}`;
}

render('01_start');
sim(0.4); render('02_falling');
sim(1.2); render('05_landed');
sim(2.0); render('06_rest');
console.log('после приземления:', sceneState());

grabDragThrow();
sim(0.25); render('07_flying');
sim(1.2); render('08_thrown_landed');
console.log('после броска:', sceneState());

world.explode(W / 2, 300, 600, 60);
sim(0.2); render('09_boom');
sim(1.0); render('10_boom_mid');
sim(2.5); render('11_boom_rest');
console.log('после взрыва:', sceneState());

// лежит на полу?
const maxY = Math.max(...rd.points.map(p => p.y));
console.log('maxY=', maxY.toFixed(0), 'floor=', FLOOR);
