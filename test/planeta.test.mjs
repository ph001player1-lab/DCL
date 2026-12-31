import test from 'node:test';
import assert from 'node:assert/strict';
import { JOINTS, KINDS, NEAR_GAP, csv, fisher, handsClose, len, makeOrder, report, slideTip, summarize, surface, zone } from '../public/planeta/opyt.js';

// Плоская левая кисть: запястье в начале координат, пальцы вдоль −Z, тыльная сторона вверх (+Y).
function hand(dx = 0, dy = 0) {
  const j = {};
  const xs = { thumb: 0.045, 'index-finger': 0.025, 'middle-finger': 0.005, 'ring-finger': -0.015, 'pinky-finger': -0.035 };
  for (const n of JOINTS) {
    const f = Object.keys(xs).find((k) => n.startsWith(k));
    const depth = { metacarpal: 0.03, 'phalanx-proximal': 0.09, 'phalanx-intermediate': 0.13, 'phalanx-distal': 0.155, tip: 0.175 };
    const part = f ? n.slice(f.length + 1) : null;
    j[n] = { p: [dx + (f ? xs[f] : 0), dy, part ? -depth[part] : 0], r: 0.01, up: [0, 1, 0] };
  }
  return j;
}

test('порядок: нужное число проб каждого вида и никогда три одинаковые подряд', () => {
  for (let i = 0; i < 200; i++) {
    const o = makeOrder();
    for (const [k, v] of Object.entries(KINDS)) assert.equal(o.filter((x) => x === k).length, v.count);
    assert.ok(!o.some((k, n) => n > 1 && o[n - 1] === k && o[n - 2] === k), o.join());
  }
});

test('палочка в пробе «касается» ложится на кожу, а не проходит сквозь руку', () => {
  const h = hand();
  const tip = slideTip([0.005, 0.1, -0.06], [0.005, -0.1, -0.06], h, 0);
  const s = surface(tip, h);
  assert.ok(Math.abs(s.d) < 0.002, `расстояние ${s.d}`);
  assert.ok(tip[1] > 0, 'осталась на той же стороне');
  assert.equal(zone(s), 'back');
});

test('снизу — это ладонь', () => {
  const h = hand();
  const tip = slideTip([0.005, -0.1, -0.05], [0.005, 0, -0.05], h, 0);
  assert.equal(zone(surface(tip, h)), 'palm');
});

test('в пробе «рядом» палочка нигде не подходит ближе 6 см', () => {
  const h = hand();
  let p = [0.1, 0.12, 0.05];
  let min = 1;
  for (let i = 0; i < 400; i++) {
    const to = [0.08 * Math.sin(i / 7), 0.05 * Math.cos(i / 11), -0.09 + 0.12 * Math.sin(i / 5)];
    p = slideTip(p, to, h, NEAR_GAP);
    min = Math.min(min, surface(p, h).d);
  }
  assert.ok(min > NEAR_GAP - 0.004, `минимум ${min}`);
});

test('далеко от руки палочка идёт точно туда, куда ведут', () => {
  const to = [0.3, 0.4, 0.2];
  assert.ok(len(slideTip([0.3, 0.5, 0.2], to, hand(), 0).map((v, i) => v - to[i])) < 1e-6);
});

test('сближение настоящих рук замечается', () => {
  assert.equal(handsClose(hand(), hand(0, 0.3)), false);
  assert.equal(handsClose(hand(), hand(0, 0.03)), true);
});

test('критерий Фишера совпадает с известными значениями', () => {
  assert.ok(Math.abs(fisher(8, 8, 4, 8) - 0.0385) < 0.0005);
  assert.ok(Math.abs(fisher(3, 4, 1, 4) - 0.2429) < 0.0005);
  assert.equal(fisher(0, 8, 0, 8), 1);
});

const session = (yes) => ({
  startedAt: '2026-12-31T00:00:00.000Z',
  trials: Object.entries(KINDS).flatMap(([kind, v]) => Array.from({ length: v.count }, (_, i) => ({
    kind, felt: i < (yes[kind] || 0), quality: 'Покалывание', place: 'Ладонь', strength: 4, stroke: 25, zones: { palm: 20 }, answerSeconds: 6,
  }))),
});

test('вывод: картинка работает, не работает, неясно', () => {
  assert.equal(summarize([session({ touch: 7, near: 1 })]).code, 'works');
  assert.equal(summarize([session({ touch: 0, near: 0 })]).code, 'none');
  assert.equal(summarize([session({ touch: 5, near: 4 })]).code, 'unclear');
  assert.equal(summarize(Array(3).fill(session({ touch: 5, near: 5 }))).code, 'same');
  assert.equal(summarize([{ ...session({}), trials: session({}).trials.slice(0, 3) }]).code, 'few');
});

test('отброшенные пробы не считаются', () => {
  const s = session({ touch: 8 });
  s.trials[0].excluded = 'руки близко';
  const r = summarize([s]);
  assert.equal(r.by.touch.n, 7);
  assert.equal(r.excluded, 1);
});

test('отчёт и таблица собираются', () => {
  const s = [session({ touch: 7, near: 1 })];
  assert.match(report(s), /почувствовал 7 из 8/);
  assert.equal(csv(s).split('\r\n').length, 21);
});
