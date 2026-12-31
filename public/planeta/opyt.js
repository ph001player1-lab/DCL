// Логика опыта «Картинка» (версия 1.2): порядок проб, геометрия палочки, подсчёт. Без графики и без шлема —
// поэтому проверяется обычными тестами (test/planeta.test.mjs).

export const VERSION = '1.2';
export const STROKE_SECONDS = 25; // сколько секунд палочка реально водится по руке в каждой пробе
export const NEAR_GAP = 0.06; // в пробе «рядом» палочка не подходит к руке ближе 6 см

// Виды проб. gap — ближе какого расстояния к коже палочка не подходит, hand — видна ли левая рука.
export const KINDS = {
  touch: { title: 'палочка касается руки', gap: 0, hand: true, count: 8 },
  near: { title: 'палочка проходит рядом', gap: NEAR_GAP, hand: true, count: 8 },
  hidden: { title: 'касается, но руки не видно', gap: 0, hand: false, count: 4 },
};

export const QUALITIES = ['Покалывание', 'Ветерок', 'Тепло', 'Холод', 'Давление', 'Щекотка', 'Электричество', 'Другое'];
export const PLACES = ['Ладонь', 'Пальцы', 'Кончики пальцев', 'Тыльная сторона', 'Вся кисть', 'Другое место'];

// ---------- Порядок проб ----------
export function shuffle(list, rnd = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Случайный порядок без трёх одинаковых проб подряд: иначе порядок легко угадать.
export function makeOrder(rnd = Math.random) {
  const all = Object.entries(KINDS).flatMap(([k, v]) => Array(v.count).fill(k));
  for (let n = 0; n < 500; n++) {
    const a = shuffle(all, rnd);
    if (!a.some((k, i) => i > 1 && a[i - 1] === k && a[i - 2] === k)) return a;
  }
  return shuffle(all, rnd);
}

// ---------- Геометрия руки: цепочка капсул между суставами ----------
const FINGERS = ['thumb', 'index-finger', 'middle-finger', 'ring-finger', 'pinky-finger'];
export const JOINTS = ['wrist', ...FINGERS.flatMap((f) => (f === 'thumb'
  ? ['metacarpal', 'phalanx-proximal', 'phalanx-distal', 'tip']
  : ['metacarpal', 'phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal', 'tip']).map((s) => `${f}-${s}`))];

export const BONES = FINGERS.flatMap((f) => {
  const chain = ['wrist', ...JOINTS.filter((j) => j.startsWith(`${f}-`))];
  return chain.slice(1).map((j, i) => [chain[i], j]);
}).concat([
  // перемычки, чтобы между костями ладони не было щелей
  ['index-finger-phalanx-proximal', 'middle-finger-phalanx-proximal'],
  ['middle-finger-phalanx-proximal', 'ring-finger-phalanx-proximal'],
  ['ring-finger-phalanx-proximal', 'pinky-finger-phalanx-proximal'],
  ['thumb-phalanx-proximal', 'index-finger-phalanx-proximal'],
]);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);

// joints: { имя: { p: [x,y,z], r: радиус, up: [x,y,z] } }. Возвращает расстояние от точки до кожи.
export function surface(point, joints) {
  let best = null;
  for (const [an, bn] of BONES) {
    const a = joints[an];
    const b = joints[bn];
    if (!a || !b) continue;
    const ab = sub(b.p, a.p);
    const t = Math.min(1, Math.max(0, dot(sub(point, a.p), ab) / (dot(ab, ab) || 1e-9)));
    const c = add(a.p, ab, t);
    const v = sub(point, c);
    const l = len(v);
    const d = l - (a.r + (b.r - a.r) * t);
    if (!best || d < best.d) best = { d, c, v, l, joint: t > 0.5 ? bn : an, up: (t > 0.5 ? b : a).up };
  }
  return best;
}

// Кончик палочки движется к желаемой точке, но не входит в руку ближе gap: скользит по поверхности.
export function slideTip(from, to, joints, gap) {
  let p = from;
  const steps = Math.min(200, Math.max(1, Math.ceil(len(sub(to, from)) / 0.005)));
  const stride = len(sub(to, from)) / steps; // шаг не длиннее 5 мм: иначе быстрый взмах проскочит сквозь руку
  for (let i = 0; i < steps; i++) {
    const rest = sub(to, p);
    const l = len(rest);
    p = l <= stride ? to : add(p, rest, stride / l);
    for (let k = 0; k < 4; k++) {
      const s = surface(p, joints);
      if (!s || s.d >= gap - 1e-5) break;
      const n = s.l > 1e-6 ? [s.v[0] / s.l, s.v[1] / s.l, s.v[2] / s.l] : (s.up || [0, 1, 0]);
      p = add(p, n, gap - s.d);
    }
  }
  return p;
}

// Какую часть кисти сейчас трогает палочка.
export function zone(s) {
  if (!s) return null;
  if (/tip$/.test(s.joint)) return 'tips';
  if (/phalanx/.test(s.joint)) return 'fingers';
  return s.up && dot(s.v, s.up) > 0 ? 'back' : 'palm'; // у суставов WebXR ось Y смотрит из тыльной стороны
}

// Настоящие руки слишком близко: человек мог задеть себя, такую пробу засчитывать нельзя.
export function handsClose(left, right, margin = 0.015) {
  for (const a of Object.values(left)) {
    for (const b of Object.values(right)) if (len(sub(a.p, b.p)) < a.r + b.r + margin) return true;
  }
  return false;
}

// ---------- Подсчёт ----------
function logFact(n) {
  let s = 0;
  for (let i = 2; i <= n; i++) s += Math.log(i);
  return s;
}
const logC = (n, k) => logFact(n) - logFact(k) - logFact(n - k);

// Точный критерий Фишера, односторонний: насколько легко такая разница получается случайно.
export function fisher(yesA, nA, yesB, nB) {
  const yes = yesA + yesB;
  let p = 0;
  for (let k = yesA; k <= Math.min(nA, yes); k++) {
    if (yes - k > nB) continue;
    p += Math.exp(logC(nA, k) + logC(nB, yes - k) - logC(nA + nB, yes));
  }
  return Math.min(1, p);
}

const top = (list) => {
  const m = new Map();
  for (const x of list) if (x) m.set(x, (m.get(x) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

export function summarize(sessions) {
  const trials = sessions.flatMap((s) => s.trials).filter((t) => !t.excluded);
  const by = {};
  for (const k of Object.keys(KINDS)) {
    const list = trials.filter((t) => t.kind === k);
    const yes = list.filter((t) => t.felt);
    by[k] = {
      n: list.length, yes: yes.length,
      strength: yes.length ? yes.reduce((s, t) => s + (t.strength || 0), 0) / yes.length : 0,
      qualities: top(yes.map((t) => t.quality)), places: top(yes.map((t) => t.place)),
    };
  }
  const p = fisher(by.touch.yes, by.touch.n, by.near.yes, by.near.n);
  return { by, p, sessions: sessions.length, trials: trials.length, excluded: sessions.flatMap((s) => s.trials).length - trials.length, ...verdict(by, p) };
}

function verdict(by, p) {
  const { touch, near } = by;
  if (touch.n < 8 || near.n < 8) return { code: 'few', text: 'Данных пока мало. Пройдите сеанс до конца.' };
  if (p < 0.05) return { code: 'works', text: 'Похоже, работает именно картинка: при касании вы чувствовали заметно чаще, чем когда палочка шла рядом.' };
  if (touch.yes === 0) return { code: 'none', text: 'При касании ощущения не было ни разу. Значит, одной картинки мало, переходим к звуку и току.' };
  if (touch.n >= 24) return { code: 'same', text: 'После трёх сеансов разницы не видно: ощущение возникает и без касания. Переходим к звуку и току.' };
  return { code: 'unclear', text: 'Ощущения есть, но отличить их от ожидания пока нельзя. Нужен ещё один сеанс в другой день.' };
}

// Короткий текст, который удобно скопировать и прислать.
export function report(sessions) {
  const r = summarize(sessions);
  const line = (k) => {
    const b = r.by[k];
    const extra = b.yes ? `; сила ${b.strength.toFixed(1)} из 10; ${b.qualities.map(([q, n]) => `${q.toLowerCase()} ${n}`).join(', ')}; ${b.places.map(([q, n]) => `${q.toLowerCase()} ${n}`).join(', ')}` : '';
    return `— ${KINDS[k].title}: почувствовал ${b.yes} из ${b.n}${extra}`;
  };
  return [
    `Прекрасная зелёная планета, опыт ${VERSION} «Картинка»`,
    `Сеансов: ${r.sessions}, проб: ${r.trials}, отброшено: ${r.excluded}`,
    ...Object.keys(KINDS).map(line),
    `Вероятность, что разница случайна: ${r.p < 0.001 ? 'меньше 0,1' : (r.p * 100).toFixed(1).replace('.', ',')}%`,
    r.text,
  ].join('\n');
}

export function csv(sessions) {
  const head = ['session', 'trial', 'kind', 'felt', 'quality', 'place', 'strength', 'stroke_s', 'palm_s', 'fingers_s', 'tips_s', 'back_s', 'answer_s', 'excluded'];
  const rows = sessions.flatMap((s) => s.trials.map((t, i) => [
    s.startedAt, i + 1, t.kind, t.felt ? 1 : 0, t.quality || '', t.place || '', t.strength ?? '', t.stroke.toFixed(1),
    ...['palm', 'fingers', 'tips', 'back'].map((z) => (t.zones[z] || 0).toFixed(1)), t.answerSeconds.toFixed(1), t.excluded || '',
  ]));
  return [head, ...rows].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}
