'use strict';
const RP = require('./physics.js');

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log('  OK  ' + name);
  else { console.log('  FAIL ' + name + (extra ? '  -> ' + extra : '')); failures++; }
}

const W = 900, H = 600, FLOOR = 560;
const world = new RP.World({ left: 0, right: W, right2: 0, top: -200, floor: FLOOR, iterations: 10, substeps: 3 });
world.bounds.right = W;
const rd = RP.createRagdoll(W / 2, 100, 1.2);
world.addRagdoll(rd);
world.onImpact = (p, power) => { if (power > 30) console.log('  big impact at', p.name, power.toFixed(1)); };

const DT = 1 / 60;

function sim(seconds, label) {
  const n = Math.round(seconds / DT);
  for (let i = 0; i < n; i++) world.step(DT);
  console.log(label || ('sim ' + seconds + 's') + ' done');
}

function assertSane(label) {
  let nan = 0, oob = 0, maxSpeed = 0;
  for (const p of world.allPoints()) {
    if (!isFinite(p.x) || !isFinite(p.y)) nan++;
    if (p.x < -30 || p.x > W + 30 || p.y > FLOOR + 30) oob++;
    maxSpeed = Math.max(maxSpeed, p.speed());
  }
  check(label + ': нет NaN', nan === 0, nan + ' точек NaN');
  check(label + ': в границах', oob === 0, oob + ' точек вне');
  check(label + ': скорость ограничена', maxSpeed < 1000, 'max ' + maxSpeed.toFixed(1));
}

function jointViolations() {
  const bad = [];
  for (const j of rd.joints) {
    const a = j.angleDeg();
    if (a < j.min / RP.DEG - 3 || a > j.max / RP.DEG + 3) bad.push(j.name + '=' + a.toFixed(1));
  }
  return bad;
}
function boneStretch() {
  return boneStretchOn(rd, 5);
}
function boneStretchOn(rdX, pct) {
  const bad = [];
  for (const b of rdX.bones) {
    const d = Math.hypot(b.p2.x - b.p1.x, b.p2.y - b.p1.y);
    if (Math.abs(d - b.len) / b.len > pct / 100) bad.push(b.name + ':' + ((d / b.len - 1) * 100).toFixed(1) + '%');
  }
  return bad;
}
function jointViolationsOn(rdX) {
  const bad = [];
  for (const j of rdX.joints) {
    const a = j.angleDeg();
    if (a < j.min / RP.DEG - 3 || a > j.max / RP.DEG + 3) bad.push(j.name + '=' + a.toFixed(1));
  }
  return bad;
}

console.log('--- 1. Падение с высоты и успокоение ---');
sim(2.0, 'падение 2с');
assertSane('падение');
console.log('  нарушений суставов:', jointViolations().join(', ') || 'нет');
console.log('  растяжений костей:', boneStretch().join(', ') || 'нет');

sim(3.0, 'успокоение ещё 3с');
assertSane('успокоение');
console.log('  нарушений суставов:', jointViolations().join(', ') || 'нет');

const totalEnergy = () => world.allPoints().reduce((s, p) => s + 0.5 * p.mass * (p.speed() * 60) ** 2, 0);
const e1 = totalEnergy();
sim(1.0);
const e2 = totalEnergy();
const restSpeed = Math.max(...world.allPoints().map(p => p.speed()));
check('тело успокоилось (дрожь < 72 px/s)', restSpeed < 1.2, 'maxSpeed=' + restSpeed.toFixed(2) + ' px/подшаг, e1=' + e1.toFixed(0) + ' e2=' + e2.toFixed(0));

// лежит на полу?
const minY = Math.min(...rd.points.map(p => p.y));
const maxY = Math.max(...rd.points.map(p => p.y));
check('тело лежит на полу', maxY <= FLOOR + 2 && maxY > FLOOR - 200, 'maxY=' + maxY.toFixed(0) + ' floor=' + FLOOR);

console.log('--- 2. Мощный взрыв ---');
world.explode(W / 2, 300, 600, 60);
sim(1.5, 'после взрыва 1.5с');
assertSane('взрыв');
console.log('  нарушений суставов:', jointViolations().join(', ') || 'нет');
console.log('  растяжений костей:', boneStretch().join(', ') || 'нет');
sim(3.0);
assertSane('взрыв+успокоение');

console.log('--- 3. Грабинг и бросок ---');
const head = rd.points[0];
const hx0 = head.x, hy0 = head.y;
world.grabAt(hx0, hy0, 60);
check('грабинг схватил голову', world.grab && world.grab.point === head, 'grab=' + (world.grab && world.grab.point.name));
// Тянем от ближайшей стены, к центру и вверх
const dirX = hx0 > W - 350 ? -1 : 1;
const targetX = dirX === 1 ? Math.min(hx0 + 236, W - 350) : Math.max(hx0 - 236, 350);
const spanX = Math.abs(targetX - hx0);
for (let i = 0; i < 60; i++) {
  world.moveGrab(hx0 + (targetX - hx0) * (i / 59), hy0 - i * 3);
  world.step(DT);
}
check('таскается за курсором', Math.abs(head.x - targetX) < 90, 'dx=' + (head.x - hx0).toFixed(0) + ' из ' + spanX.toFixed(0) + ' (dir=' + dirX + ')');
check('голова поднята', head.y < hy0 - 100, 'dy=' + (head.y - hy0).toFixed(0));
world.releaseGrab();
sim(2.0, 'после броска 2с');
assertSane('бросок');
console.log('  нарушений суставов:', jointViolations().join(', ') || 'нет');
console.log('  растяжений костей:', boneStretch().join(', ') || 'нет');

console.log('--- 3b. Падение в угол стены (заклинивание) ---');
{
  const rd2 = RP.createRagdoll(W - 120, 100, 1.2);
  world.ragdolls.length = 0;
  world.addRagdoll(rd2);
  sim(2.0, 'падение в угол 2с');
  sim(3.0, 'успокоение 3с');
  assertSane('угол');
  const bad = boneStretchOn(rd2, 8);
  check('растяжения костей < 8% в углу', bad.length === 0, bad.join(', ') || 'нет');
  const jb = jointViolationsOn(rd2);
  check('суставы в лимитах в углу', jb.length === 0, jb.join(', ') || 'нет');
  // вернём основной рагдолл
  world.ragdolls.length = 0;
  world.addRagdoll(rd);
}

console.log('--- 4. Долгий стресс-тест 60с ---');
for (let k = 0; k < 20; k++) {
  world.explode(100 + Math.random() * 700, 100 + Math.random() * 400, 400, 10 + Math.random() * 40);
  sim(3.0, 'итерация ' + (k + 1) + '/20');
  assertSane('стресс ' + (k + 1));
}
console.log('  финальные нарушения суставов:', jointViolations().join(', ') || 'нет');
console.log('  финальные растяжения костей:', boneStretch().join(', ') || 'нет');

console.log(failures === 0 ? '\nВСЕ ТЕСТЫ ПРОЙДЕНЫ' : '\nПРОВАЛОВ: ' + failures);
process.exit(failures === 0 ? 0 : 1);
