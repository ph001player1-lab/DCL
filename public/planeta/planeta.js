// Опыт «Картинка»: VR-сцена для Quest 3 (WebXR, отслеживание рук) и страница с результатом.
import * as T from './vendor/three.js';
import {
  JOINTS, KINDS, PLACES, QUALITIES, STROKE_SECONDS, VERSION,
  csv, handsClose, len, makeOrder, report, slideTip, summarize, surface, zone,
} from './opyt.js';

const $ = (id) => document.getElementById(id);
const STICK = 0.3; // длина палочки, м
const LOOK_SECONDS = 20; // привыкание к виртуальным рукам перед первой пробой
const REST_SECONDS = 4;
const KEY = 'planeta.kartinka.v1';

// ---------- Хранение ----------
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const store = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); return true; } catch { return false; } };

// ---------- Сцена ----------
const renderer = new T.WebGLRenderer({ antialias: true });
renderer.xr.enabled = true;
renderer.shadowMap.enabled = true; // тень палочки на руке помогает мозгу поверить в касание
renderer.shadowMap.type = T.PCFShadowMap;

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(70, 1, 0.02, 200);
scene.add(camera);

function buildWorld() {
  scene.fog = new T.Fog(0xdfeee6, 18, 90);
  const sky = new T.SphereGeometry(120, 32, 20);
  const pos = sky.attributes.position;
  const colors = [];
  const [low, high] = [new T.Color(0xe9f4ec), new T.Color(0x7fb6cf)];
  for (let i = 0; i < pos.count; i++) {
    const c = low.clone().lerp(high, Math.min(1, Math.max(0, pos.getY(i) / 80)));
    colors.push(c.r, c.g, c.b);
  }
  sky.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const dome = new T.Mesh(sky, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false }));
  dome.renderOrder = -3;
  scene.add(dome);

  // Земля рисуется раньше рук и не пишет глубину, поэтому никогда не закроет кисти и палочку.
  const field = new T.PlaneGeometry(200, 200, 100, 100);
  field.rotateX(-Math.PI / 2);
  const fp = field.attributes.position;
  const tint = [];
  const [dark, light] = [new T.Color(0x4f9159), new T.Color(0x74b077)];
  for (let i = 0; i < fp.count; i++) {
    const [x, z] = [fp.getX(i), fp.getZ(i)];
    const n = Math.sin(x * 0.9 + z * 0.35) * 0.3 + Math.sin(z * 1.3 - x * 0.5) * 0.3 + Math.random() * 0.4;
    const c = dark.clone().lerp(light, Math.min(1, Math.max(0, 0.5 + n * 0.5)));
    tint.push(c.r, c.g, c.b);
    fp.setY(i, Math.hypot(x, z) > 5 ? n * 0.12 : 0);
  }
  field.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  field.computeVertexNormals();
  const meadow = new T.Mesh(field, new T.MeshStandardMaterial({ vertexColors: true, roughness: 1, depthWrite: false }));
  meadow.renderOrder = -1;
  scene.add(meadow);
  for (const [x, z, r, c] of [[-24, -46, 20, 0x4f8c5b], [16, -58, 28, 0x568f60], [48, -30, 18, 0x4a8557], [-52, -8, 22, 0x55935f], [6, 52, 26, 0x4f8c5b]]) {
    const hill = new T.Mesh(new T.SphereGeometry(r, 32, 16), new T.MeshStandardMaterial({ color: c, roughness: 1 }));
    hill.position.set(x, -r * 0.62, z);
    hill.renderOrder = -2;
    scene.add(hill);
  }

  scene.add(new T.HemisphereLight(0xffffff, 0x7da387, 1.7));
  const sun = new T.DirectionalLight(0xfff4e2, 2.1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.bias = -0.0006;
  const c = sun.shadow.camera;
  c.left = c.bottom = -0.45; c.right = c.top = 0.45; c.near = 0.1; c.far = 3;
  scene.add(sun, sun.target);
  return sun;
}
const sun = buildWorld();

// Палочка
const stick = new T.Group();
{
  const body = new T.Mesh(new T.CylinderGeometry(0.0032, 0.0042, STICK, 16), new T.MeshStandardMaterial({ color: 0xc79a63, roughness: 0.6 }));
  body.position.y = -STICK / 2;
  const end = new T.Mesh(new T.SphereGeometry(0.0062, 20, 14), new T.MeshStandardMaterial({ color: 0x1d7a4c, roughness: 0.35 }));
  body.castShadow = end.castShadow = true;
  stick.add(body, end); // начало координат группы — кончик, ось Y смотрит к кончику
  stick.visible = false;
  scene.add(stick);
}

// ---------- Панели с текстом и кнопками ----------
class Panel {
  constructor(w, h, scale) {
    this.w = w; this.h = h;
    this.canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
    this.ctx = this.canvas.getContext('2d');
    this.texture = new T.CanvasTexture(this.canvas);
    this.texture.colorSpace = T.SRGBColorSpace;
    this.texture.minFilter = T.LinearFilter;
    this.texture.generateMipmaps = false;
    this.mesh = new T.Mesh(new T.PlaneGeometry(w * scale, h * scale), new T.MeshBasicMaterial({ map: this.texture, transparent: true, fog: false, toneMapped: false }));
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
    this.spec = null; this.hits = []; this.hover = null; this.drawn = '';
    scene.add(this.mesh);
  }

  show(spec) { this.spec = spec; this.mesh.visible = true; this.draw(); }

  hide() { this.mesh.visible = false; this.spec = null; this.hits = []; this.hover = null; }

  // Поставить перед глазами: distance вперёд, side вправо, down вниз.
  place(head, yaw, distance, side = 0, down = 0.08) {
    const turn = Math.atan2(side, distance);
    const r = Math.hypot(side, distance);
    this.mesh.position.set(head.x - Math.sin(yaw - turn) * r, head.y - down, head.z - Math.cos(yaw - turn) * r);
    this.mesh.lookAt(head.x, this.mesh.position.y, head.z);
  }

  draw() {
    const s = this.spec;
    if (!s) return;
    const sign = JSON.stringify([s, this.hover]);
    if (sign === this.drawn) return;
    this.drawn = sign;
    const { ctx: c, w, h } = this;
    const font = (px, weight = 500) => { c.font = `${weight} ${px}px system-ui, "Segoe UI", Roboto, sans-serif`; };
    c.clearRect(0, 0, w, h);
    c.fillStyle = s.quiet ? 'rgba(17,21,19,.72)' : '#111513';
    c.beginPath(); c.roundRect(0, 0, w, s.height || h, 44); c.fill();
    this.hits = [];
    const pad = s.pad || 64;
    let y = pad;
    const wrap = (text, px, weight, color, gap) => {
      font(px, weight);
      c.fillStyle = color; c.textAlign = 'left'; c.textBaseline = 'top';
      let row = '';
      for (const word of text.split(' ')) {
        const next = row ? `${row} ${word}` : word;
        if (c.measureText(next).width > w - pad * 2 && row) { c.fillText(row, pad, y); y += px * 1.3; row = word; } else row = next;
      }
      c.fillText(row, pad, y); y += px * 1.3 + gap;
    };
    if (s.small) wrap(s.small, 34, 600, '#7fcf9f', 12);
    if (s.title) wrap(s.title, 60, 700, '#eaeee9', 18);
    for (const t of s.lines || []) wrap(t, 40, 500, '#c4ccc6', 14);
    if (s.progress != null) {
      y += 8;
      c.fillStyle = '#2c3430'; c.beginPath(); c.roundRect(pad, y, w - pad * 2, 22, 11); c.fill();
      if (s.progress > 0.01) { c.fillStyle = '#48a678'; c.beginPath(); c.roundRect(pad, y, Math.max(22, (w - pad * 2) * s.progress), 22, 11); c.fill(); }
    }
    if (s.buttons) {
      const cols = s.cols || s.buttons.length;
      const rows = Math.ceil(s.buttons.length / cols);
      const gap = 24;
      const bh = s.buttonHeight || 128;
      const bw = (w - pad * 2 - gap * (cols - 1)) / cols;
      const top = h - pad - rows * bh - (rows - 1) * gap;
      s.buttons.forEach((b, i) => {
        const x = pad + (i % cols) * (bw + gap);
        const by = top + Math.floor(i / cols) * (bh + gap);
        const on = this.hover === b.id && !b.disabled;
        c.fillStyle = b.disabled ? '#1c2320' : on ? '#48a678' : b.primary ? '#24684b' : '#2c3632';
        c.beginPath(); c.roundRect(x, by, bw, bh, 28); c.fill();
        font(b.label.length > 14 && cols > 3 ? 32 : 42, 650);
        c.fillStyle = b.disabled ? '#6d7671' : on ? '#0d1411' : '#eaeee9';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(b.label, x + bw / 2, by + bh / 2 + 2, bw - 24);
        if (!b.disabled) this.hits.push({ id: b.id, x, y: by, w: bw, h: bh });
      });
    }
    this.texture.needsUpdate = true;
  }

  pick(uv) {
    const x = uv.x * this.w;
    const y = (1 - uv.y) * this.h;
    return this.hits.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)?.id ?? null;
  }
}
const main = new Panel(1400, 1000, 0.00062);
const exit = new Panel(520, 190, 0.00062);
const EXIT = { quiet: true, pad: 32, buttons: [{ id: 'off', label: 'Отключение' }], buttonHeight: 126 };

// ---------- Руки и лучи ----------
const hands = {}; // left / right → { group, joints }
const rays = [];
const sources = [0, 1].map((i) => {
  const hand = renderer.xr.getHand(i);
  scene.add(hand);
  const ctl = renderer.xr.getController(i);
  scene.add(ctl);
  const line = new T.Line(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute([0, 0, 0, 0, 0, -1], 3)), new T.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 }));
  line.visible = false;
  ctl.add(line);
  const src = { hand, ctl, line, side: null, models: {} };
  ctl.addEventListener('connected', (e) => { src.ray = true; src.side = e.data.handedness; src.isHand = !!e.data.hand; });
  ctl.addEventListener('disconnected', () => { src.ray = false; src.isHand = false; });
  ctl.addEventListener('selectstart', () => press(src));
  hand.addEventListener('connected', (e) => {
    const side = e.data.handedness;
    if (!e.data.hand || (side !== 'left' && side !== 'right')) return;
    for (const m of Object.values(src.models)) m.group.visible = false;
    if (!src.models[side]) {
      const group = new T.Group();
      hand.add(group);
      const model = new T.XRHandMeshModel(group, hand, new URL('./vendor/hands/', import.meta.url).href, side, null, (o) => {
        o.traverse((m) => { if (m.isMesh) m.material = new T.MeshStandardMaterial({ color: 0xd9a98a, roughness: 0.75 }); });
      });
      src.models[side] = { group, model };
    }
    src.active = src.models[side];
    src.active.group.visible = true;
    hands[side] = src;
  });
  hand.addEventListener('disconnected', () => {
    for (const k of ['left', 'right']) if (hands[k] === src) delete hands[k];
    src.active = null;
  });
  rays.push(src);
  return src;
});

// Суставы руки в мировых координатах; null, если шлем руку не видит.
const up = new T.Vector3();
function joints(side) {
  const h = hands[side]?.hand;
  if (!h?.visible || !h.joints.wrist?.visible) return null;
  const out = {};
  for (const n of JOINTS) {
    const j = h.joints[n];
    if (!j?.visible) return null;
    up.set(0, 1, 0).applyQuaternion(j.quaternion);
    out[n] = { p: [j.position.x, j.position.y, j.position.z], r: j.jointRadius || 0.009, up: [up.x, up.y, up.z] };
  }
  return out;
}

const caster = new T.Raycaster();
const q = new T.Quaternion();
let blockedUntil = 0; // защита от случайного двойного нажатия при смене экрана

// Луч — у правой руки. Левая берёт его на себя, только если правую не видно: иначе два луча мешают друг другу.
function aim(src) {
  if (!src.ray || !src.ctl.visible) return null;
  if (src.side === 'left' && rays.some((s) => s.side === 'right' && s.ray && s.ctl.visible)) return null;
  src.ctl.getWorldPosition(caster.ray.origin);
  caster.ray.direction.set(0, 0, -1).applyQuaternion(src.ctl.getWorldQuaternion(q));
  for (const p of [main, exit]) {
    if (!p.mesh.visible) continue;
    const hit = caster.intersectObject(p.mesh, false)[0];
    if (hit) return { panel: p, id: p.pick(hit.uv), distance: hit.distance };
  }
  return null;
}

function press(src) {
  if (performance.now() < blockedUntil) return;
  const a = aim(src);
  if (!a?.id) return;
  if (a.id === 'off') { renderer.xr.getSession()?.end(); return; }
  run?.answer?.(a.id);
}

// ---------- Ход опыта ----------
let run = null; // текущий сеанс
let phase = null; // { name, tick(dt) }

function setPhase(name, spec, { tick, answer, distance = 1, side = 0, down = -0.03, keep = false } = {}) {
  phase = { name, tick, t: 0 };
  run.answer = answer || null;
  blockedUntil = performance.now() + 450;
  if (spec) { main.show(spec); if (!keep) main.place(run.head, run.yaw, distance, side, down); } else main.hide();
  exit.show(EXIT);
  exit.place(run.head, run.yaw, 0.95, 0.72, 0.02);
}

const both = () => !!(joints('left') && joints('right'));

function begin(session, quick) {
  run = {
    quick, session, order: quick ? ['touch', 'near', 'hidden'] : makeOrder(), i: 0,
    stroke: quick ? 6 : STROKE_SECONDS, head: new T.Vector3(0, 1.2, 0), yaw: 0, tip: null, raw: null,
    data: { version: VERSION, startedAt: new Date().toISOString(), device: navigator.userAgent, finished: false, trials: [] },
  };
  phase = { name: 'wait', t: 0, tick: () => { if (phase.t > 0.6) intro(); } };
}

function intro() {
  const spec = () => ({
    small: run.quick ? 'Короткая проверка' : 'Опыт «Картинка»', title: both() ? 'Руки видны' : 'Поднимите обе руки перед собой',
    lines: both() ? ['Наведите луч на кнопку и сведите большой и указательный пальцы.']
      : [sources.some((s) => s.ray && !s.isHand) ? 'Отложите контроллеры: шлем переключится на руки.' : 'Держите ладони раскрытыми, чтобы шлем их увидел.'],
    buttons: [{ id: 'go', label: 'Дальше', primary: true, disabled: !both() }],
  });
  setPhase('intro', spec(), { tick: () => { main.spec = spec(); main.draw(); }, answer: () => look() });
}

function look() {
  const total = run.quick ? 5 : LOOK_SECONDS;
  const spec = () => ({ title: 'Рассмотрите свои руки', lines: ['Поверните ладони, пошевелите пальцами. Пусть мозг привыкнет, что эти руки ваши.'], progress: Math.round(Math.min(1, phase.t / total) * 100) / 100 });
  setPhase('look', { title: 'Рассмотрите свои руки', lines: [], progress: 0 }, { distance: 1.25, down: -0.12, tick: () => { main.spec = spec(); main.draw(); if (phase.t >= total) teach(); } });
}

function teach() {
  setPhase('teach', {
    title: 'Как водить палочкой',
    lines: [
      'Сложите пальцы правой руки, будто держите карандаш: в них появится палочка.',
      'Водите её кончиком по левой ладони и пальцам, медленно и плавно.',
      'Настоящие руки не должны касаться друг друга.',
    ],
    buttons: [{ id: 'go', label: 'Начать', primary: true }],
  }, { answer: () => trial() });
}

function trial() {
  const kind = run.order[run.i];
  const conf = KINDS[kind];
  const t = { kind, stroke: 0, zones: {}, close: 0, idle: 0, minGap: null };
  run.trial = t;
  run.tip = run.raw = null;
  const spec = (hint) => ({ quiet: true, height: 300, small: `Проба ${run.i + 1} из ${run.order.length}`, title: hint, progress: Math.round(Math.min(1, t.stroke / run.stroke) * 100) / 100 });
  setPhase('trial', spec('Водите палочкой по левой руке'), {
    distance: 1.35, down: -0.24,
    tick: (dt) => {
      const l = joints('left');
      const r = joints('right');
      if (hands.left?.active) hands.left.active.group.visible = conf.hand;
      if (!l || !r) { stick.visible = false; run.tip = run.raw = null; main.spec = spec(l ? 'Не вижу правую руку' : 'Не вижу левую руку'); main.draw(); return; }
      const s = moveStick(l, r, conf.gap, dt);
      const close = handsClose(l, r);
      if (close) t.close += dt;
      const working = s && s.d < conf.gap + 0.015 && run.speed > 0.015 && !close;
      if (s) t.minGap = Math.min(t.minGap ?? 9, s.d);
      if (working) { t.stroke += dt; t.idle = 0; const z = zone(s); t.zones[z] = (t.zones[z] || 0) + dt; } else t.idle += dt;
      main.spec = spec(close ? 'Руки слишком близко, отведите правую' : t.idle > 3 ? 'Подведите кончик палочки к левой руке' : 'Водите палочкой по левой руке');
      main.draw();
      if (t.stroke >= run.stroke) askFelt();
    },
  });
}

// Положение палочки: из щепотки правой руки вперёд, вдоль линии «запястье — пальцы».
const v = new T.Vector3();
const dir = new T.Vector3();
const UP = new T.Vector3(0, 1, 0);
function moveStick(l, r, gap, dt) {
  const a = r['thumb-tip'].p;
  const b = r['index-finger-tip'].p;
  const grip = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  dir.set(grip[0] - r.wrist.p[0], grip[1] - r.wrist.p[1], grip[2] - r.wrist.p[2]).normalize();
  const want = [grip[0] + dir.x * STICK, grip[1] + dir.y * STICK, grip[2] + dir.z * STICK];
  const k = run.raw ? 1 - Math.exp(-dt * 25) : 1; // лёгкое сглаживание дрожания
  run.raw = run.raw ? run.raw.map((x, i) => x + (want[i] - x) * k) : want;
  const before = run.tip;
  run.tip = slideTip(run.tip || run.raw, run.raw, l, gap);
  const speed = before && dt > 0 ? len(run.tip.map((x, i) => x - before[i])) / dt : 0;
  run.speed = (run.speed || 0) * 0.85 + speed * 0.15;
  v.set(run.tip[0] - grip[0], run.tip[1] - grip[1], run.tip[2] - grip[2]).normalize();
  stick.position.set(...run.tip);
  stick.quaternion.setFromUnitVectors(UP, v);
  stick.visible = true;
  return surface(run.tip, l);
}

function askFelt() {
  stick.visible = false;
  if (hands.left?.active) hands.left.active.group.visible = true;
  const t = run.trial;
  const asked = performance.now();
  const small = `Проба ${run.i + 1} из ${run.order.length}`;
  const done = () => {
    t.answerSeconds = (performance.now() - asked) / 1000;
    if (t.close > 0.5) t.excluded = 'настоящие руки были слишком близко';
    finishTrial(t);
  };
  setPhase('felt', {
    small, title: 'Вы почувствовали что-нибудь на левой руке?', lines: ['Настоящее ощущение, даже слабое. Не «увидел», а «почувствовал».'],
    buttons: [{ id: 'yes', label: 'Да' }, { id: 'no', label: 'Нет, ничего' }],
  }, {
    answer: (id) => {
      t.felt = id === 'yes';
      if (!t.felt) return done();
      pick(small, 'На что похоже?', QUALITIES, 2, (x) => {
        t.quality = x;
        pick(small, 'Где почувствовали?', PLACES, 2, (y) => {
          t.place = y;
          pick(small, 'Насколько сильно?', ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], 5, (z) => { t.strength = Number(z); done(); }, ['1 — едва заметно, 10 — как настоящее касание.']);
        });
      });
    },
  });
}

function pick(small, title, options, cols, next, lines) {
  setPhase('pick', { small, title, lines, cols, buttonHeight: options.length > 6 && cols === 2 ? 118 : 132, buttons: options.map((o) => ({ id: o, label: o })) }, { answer: next, keep: true });
}

function finishTrial(t) {
  delete t.idle;
  run.data.trials.push(t);
  // Испорченную пробу повторяем в конце, но не больше четырёх раз, чтобы сеанс не растягивался.
  if (t.excluded && run.order.length < 24 && !run.quick) run.order.push(t.kind);
  run.i++;
  save();
  if (run.i >= run.order.length) return finish();
  setPhase('rest', { quiet: true, height: 300, title: 'Отдохните', lines: ['Опустите руки и встряхните кистями.'] }, {
    distance: 1.35, down: -0.1, tick: () => { if (phase.t > (run.quick ? 1.5 : REST_SECONDS)) trial(); },
  });
}

function save() {
  if (run.quick) return;
  const list = load().filter((s) => s.startedAt !== run.data.startedAt);
  list.push(run.data);
  run.saved = store(list);
}

function finish() {
  run.data.finished = true;
  save();
  const r = summarize([run.data]);
  setPhase('done', run.quick
    ? { title: 'Всё работает', lines: ['Руки и палочка отслеживаются. Ответы этой проверки не сохранены.', 'Теперь можно пройти весь опыт.'], buttons: [{ id: 'end', label: 'Выйти', primary: true }] }
    : { title: 'Готово, спасибо', lines: [`Касание: почувствовали ${r.by.touch.yes} из ${r.by.touch.n}. Рядом: ${r.by.near.yes} из ${r.by.near.n}. Невидимая рука: ${r.by.hidden.yes} из ${r.by.hidden.n}.`, r.text], buttons: [{ id: 'end', label: 'Выйти', primary: true }] },
  { answer: () => renderer.xr.getSession()?.end() });
}

// ---------- Кадр ----------
let last = 0;
const headDir = new T.Vector3();
renderer.setAnimationLoop((now) => {
  if (!renderer.xr.isPresenting || !run) return;
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  const cam = renderer.xr.getCamera();
  run.head.setFromMatrixPosition(cam.matrixWorld);
  headDir.set(0, 0, -1).applyQuaternion(q.setFromRotationMatrix(cam.matrixWorld));
  if (Math.hypot(headDir.x, headDir.z) > 0.3) run.yaw = Math.atan2(-headDir.x, -headDir.z);

  for (const s of sources) if (s.active) s.active.model.updateMesh();
  phase.t += dt;
  phase.tick?.(dt);

  // Свет и тень следуют за левой рукой: так маленькая карта теней остаётся чёткой.
  const l = joints('left');
  if (l) { const p = l['middle-finger-metacarpal'].p; sun.target.position.set(...p); sun.position.set(p[0] + 0.35, p[1] + 1.4, p[2] + 0.35); }

  main.hover = exit.hover = null;
  for (const s of rays) {
    const a = aim(s);
    if (a?.id) a.panel.hover = a.id;
    s.line.visible = !!a && (phase.name !== 'trial' || !!a.id);
    if (a) s.line.scale.z = a.distance;
  }
  main.draw();
  exit.draw();
  renderer.render(scene, camera);
});

async function start(quick) {
  const status = $('status');
  let session;
  try {
    session = await navigator.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor', 'hand-tracking'] });
  } catch (e) {
    status.textContent = `Не получилось войти в VR. Проверьте, что в настройках шлема включено отслеживание рук и сайту разрешён доступ к нему. (${e.name})`;
    return;
  }
  renderer.xr.setReferenceSpaceType('local-floor');
  session.addEventListener('end', () => {
    const saved = run && !run.quick && run.data.trials.length;
    const failed = saved && run.saved === false;
    run = null; phase = null;
    main.hide(); exit.hide(); stick.visible = false;
    status.textContent = failed ? 'Браузер не дал сохранить ответы. Проверьте, не включён ли частный режим.' : saved ? 'Сеанс записан. Результат ниже.' : 'Сеанс закончен.';
    showResults();
  });
  begin(session, quick);
  await renderer.xr.setSession(session);
}

// ---------- Страница ----------
function showResults() {
  const list = load();
  $('results').hidden = !list.length;
  if (!list.length) return;
  const r = summarize(list);
  $('verdict').textContent = r.text;
  const rows = Object.entries(KINDS).map(([k, c]) => {
    const b = r.by[k];
    return [c.title, `${b.yes} из ${b.n}`, b.yes ? b.strength.toFixed(1).replace('.', ',') : '—', b.qualities.slice(0, 2).map(([x]) => x.toLowerCase()).join(', ') || '—', b.places.slice(0, 2).map(([x]) => x.toLowerCase()).join(', ') || '—'];
  });
  const cell = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text, className: cls || '' });
  const tr = (cells) => { const e = document.createElement('tr'); e.append(...cells); return e; };
  $('table').replaceChildren(tr(['Что было на картинке', 'Почувствовали', 'Сила, из 10', 'На что похоже', 'Где'].map((x) => cell('th', x))),
    ...rows.map((row) => tr(row.map((x, i) => cell('td', x, i === 1 || i === 2 ? 'num' : '')))));
  $('meta').textContent = `Сеансов: ${r.sessions}. Проб: ${r.trials}${r.excluded ? `, отброшено: ${r.excluded}` : ''}. Вероятность, что разница случайна: ${r.p < 0.001 ? 'меньше 0,1' : (r.p * 100).toFixed(1).replace('.', ',')}%.`;
}

function download(name, type, text) {
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

$('start').onclick = () => start(false);
$('quick').onclick = () => start(true);
$('copy').onclick = async (e) => {
  try { await navigator.clipboard.writeText(report(load())); e.target.textContent = 'Скопировано'; } catch { e.target.textContent = 'Не удалось скопировать'; }
  setTimeout(() => { e.target.textContent = 'Скопировать отчёт'; }, 2000);
};
$('csv').onclick = () => download('kartinka.csv', 'text/csv;charset=utf-8', `\ufeff${csv(load())}`);
$('json').onclick = () => download('kartinka.json', 'application/json', JSON.stringify(load(), null, 2));
$('wipe').onclick = () => { if (confirm('Удалить все записанные сеансы?')) { localStorage.removeItem(KEY); showResults(); } };

(async () => {
  const ok = await navigator.xr?.isSessionSupported('immersive-vr').catch(() => false);
  $('status').textContent = ok ? 'Можно начинать. Сначала советую короткую проверку.' : 'Здесь VR не поддерживается. Откройте эту страницу в браузере Quest 3.';
  $('start').disabled = $('quick').disabled = !ok;
})();
showResults();

// Для автоматической проверки в эмуляторе (страница открыта с #test).
if (location.hash === '#test') globalThis.opyt = { get run() { return run; }, get phase() { return phase; }, main, exit, stick, joints, surface, scene };
