// Когнитивный паспорт: тест, паспорт, сравнение двух людей, экспорт в SVG и PNG.
// Без сервера: ответы и паспорта хранятся в браузере, приглашение передаёт код в части ссылки после «#».
// Вопросы, шкалы и правила текстов — в /passport/data/*.json.

const $hc = document.getElementById('hc');
const $tip = document.getElementById('hc-tip');
const $toast = document.getElementById('hc-toast');
let C; // конфигурация: каналы, параметры, блоки, вопросы, шкалы, правила, шаблоны

// ---------- мелочи ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => (v === null || v === undefined ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ','));
const fill = (tpl, o) => tpl.replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ''));
const LS = {
  get(k, d = null) { try { const v = localStorage.getItem('hc.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { if (v === null) localStorage.removeItem('hc.' + k); else localStorage.setItem('hc.' + k, JSON.stringify(v)); } catch {} },
};
function toast(t) { $toast.textContent = t; $toast.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), 2400); }
async function copy(text, done = 'Скопировано') {
  try { await navigator.clipboard.writeText(text); toast(done); } catch { prompt('Скопируйте:', text); }
}
const ch = (id) => C.channels.find((c) => c.id === id);
const par = (id) => C.params.find((p) => p.id === id);
const qById = (id) => C.questions.find((q) => q.id === id);
const optionsOf = (q) => q.options || C.scales[q.scale];
const fmtDate = (t) => new Date(t).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });

// ---------- код: HC1-342-101-… (12 каналов × M I T; 0–4, x — «не знаю», _ — не спрашивали) ----------
function encode(answers) {
  return `${C.version}-` + C.channels.map((c) => C.params.map((p) => {
    const v = answers[`${c.id}.${p.id}`];
    return v === undefined ? '_' : v === 'x' ? 'x' : String(v);
  }).join('')).join('-');
}
function decode(code) {
  const s = String(code || '').replace(/\s+/g, '').toUpperCase();
  const m = s.match(/^HC1-((?:[0-4X_]{3}-){11}[0-4X_]{3})$/);
  if (!m) return null;
  const g = m[1].split('-'), a = {};
  C.channels.forEach((c, i) => C.params.forEach((p, j) => { const k = g[i][j]; if (k !== '_') a[`${c.id}.${p.id}`] = k === 'X' ? 'x' : Number(k); }));
  return Object.keys(a).length ? a : null;
}

// ---------- расчёт профиля ----------
function profile(answers) {
  const cell = (id) => (typeof answers[id] === 'number' ? answers[id] : null);
  const mean = (a) => { const n = a.filter((v) => v !== null); return n.length ? n.reduce((s, v) => s + v, 0) / n.length : null; };
  const score = Object.fromEntries(C.channels.map((c) => [c.id, mean(C.params.map((p) => cell(`${c.id}.${p.id}`)))]));
  const pmean = Object.fromEntries(C.params.map((p) => {
    const v = C.channels.map((c) => cell(`${c.id}.${p.id}`)).filter((x) => x !== null);
    return [p.id, v.length >= 4 ? v.reduce((s, x) => s + x, 0) / v.length : null];
  }));
  const block = Object.fromEntries(C.blocks.map((b) => [b.id, mean(C.channels.filter((c) => c.block === b.id).map((c) => score[c.id]))]));
  const full = C.channels.every((c) => C.params.every((p) => answers[`${c.id}.${p.id}`] !== undefined));
  return { answers, cell, score, pmean, block, full };
}

// «почему»: из каких ответов следует утверждение
function whyCell(P, id) {
  const [c, p] = id.split('.');
  const v = P.answers[id], q = qById(id);
  const label = `${ch(c).name} · ${par(p).lower}`;
  if (v === 'x') return { label, value: 'не знаю' };
  if (typeof v !== 'number') return null;
  return { label, value: `${v} из 4 — «${optionsOf(q)[v]}»` };
}
function whyScore(P, c) { return C.params.map((p) => whyCell(P, `${c}.${p.id}`)).filter(Boolean); }

const CMP = { '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '<': (a, b) => a < b };
/** Условие из rules.json → { ok, why[] } */
function test(P, cond) {
  const [k, ...a] = cond;
  const ok = (v, op, n) => v !== null && v !== undefined && CMP[op](v, n);
  if (k === 'all') { const r = a[0].map((x) => test(P, x)); return { ok: r.every((x) => x.ok), why: r.flatMap((x) => x.why) }; }
  if (k === 'any') { const r = a[0].map((x) => test(P, x)).filter((x) => x.ok); return { ok: r.length > 0, why: r.flatMap((x) => x.why) }; }
  if (k === 'c') return { ok: ok(P.cell(a[0]), a[1], a[2]), why: [whyCell(P, a[0])].filter(Boolean) };
  if (k === 's') return { ok: ok(P.score[a[0]], a[1], a[2]), why: [{ label: `${ch(a[0]).name} в среднем`, value: `${num(P.score[a[0]])} из 4` }, ...whyScore(P, a[0])] };
  if (k === 'p') return { ok: ok(P.pmean[a[0]], a[1], a[2]), why: [{ label: `${par(a[0]).name} по всем каналам`, value: `${num(P.pmean[a[0]])} из 4` }] };
  if (k === 'd') {
    const x = P.pmean[a[0]], y = P.pmean[a[1]];
    return { ok: x !== null && y !== null && CMP[a[2]](x - y, a[3]), why: [{ label: par(a[0]).name, value: `${num(x)} из 4` }, { label: par(a[1]).name, value: `${num(y)} из 4` }] };
  }
  if (k === 'b') {
    const x = P.block[a[0]], y = P.block[a[1]];
    const bn = (id) => C.blocks.find((b) => b.id === id).name;
    return { ok: x !== null && y !== null && CMP[a[2]](x - y, a[3]), why: [{ label: `Блок «${bn(a[0])}»`, value: `${num(x)} из 4` }, { label: `Блок «${bn(a[1])}»`, value: `${num(y)} из 4` }] };
  }
  return { ok: false, why: [] };
}

// ---------- тексты паспорта ----------
function cellsBy(P, param, pred) {
  return C.channels.map((c) => ({ c, v: P.cell(`${c.id}.${param}`), id: `${c.id}.${param}` })).filter((x) => x.v !== null && pred(x.v)).sort((a, b) => b.v - a.v);
}
const listOf = (items) => items.map((x) => `${x.c.list} — ${num(x.v)}`).join('; ');
function topChannels(P, min = 2.5, n = 3) {
  return C.channels.map((c) => ({ c, v: P.score[c.id] })).filter((x) => x.v !== null && x.v >= min).sort((a, b) => b.v - a.v).slice(0, n);
}
/** Главный формат мышления: наибольшее T, иначе наибольший канал */
function mainChannel(P) {
  const t = cellsBy(P, 'T', () => true);
  if (t.length && t[0].v >= 2) return { c: t[0].c, v: t[0].v };
  const s = topChannels(P, 0, 1);
  return s[0] || null;
}

function buildSections(P) {
  const T = C.templates;
  const S = Object.fromEntries(C.sections.map((s) => [s.id, []]));
  const add = (sec, text, why = []) => S[sec].push({ text, why });
  // архитектура мышления
  const topT = cellsBy(P, 'T', (v) => v >= 3);
  if (topT.length) add('arch', fill(T.arch_top, { list: listOf(topT) }), topT.map((x) => whyCell(P, x.id)));
  else if (cellsBy(P, 'T', () => true).length >= 4) add('arch', T.arch_none, cellsBy(P, 'T', () => true).map((x) => whyCell(P, x.id)));
  // память и воображение
  const topM = cellsBy(P, 'M', (v) => v >= 3), lowM = cellsBy(P, 'M', (v) => v <= 1).reverse();
  if (topM.length) add('memory', fill(T.mem_top, { list: listOf(topM) }), topM.map((x) => whyCell(P, x.id)));
  if (lowM.length) add('memory', fill(T.mem_low, { list: listOf(lowM) }), lowM.map((x) => whyCell(P, x.id)));
  const topI = cellsBy(P, 'I', (v) => v >= 3), lowI = cellsBy(P, 'I', (v) => v <= 1).reverse();
  if (topI.length) add('imagination', fill(T.img_top, { list: listOf(topI) }), topI.map((x) => whyCell(P, x.id)));
  if (lowI.length) add('imagination', fill(T.img_low, { list: listOf(lowI) }), lowI.map((x) => whyCell(P, x.id)));
  // каналы
  const topS = topChannels(P, 3, 4);
  if (topS.length) add('channels', fill(T.ch_top, { list: topS.map((x) => `${x.c.name.toLowerCase()} — ${num(x.v)}`).join(', ') }), topS.map((x) => ({ label: `${x.c.name} в среднем`, value: `${num(x.v)} из 4` })));
  const lowS = C.channels.map((c) => ({ c, v: P.score[c.id] })).filter((x) => x.v !== null && x.v <= 1).sort((a, b) => a.v - b.v);
  if (lowS.length) add('channels', fill(T.ch_low, { list: lowS.map((x) => `${x.c.name.toLowerCase()} — ${num(x.v)}`).join(', ') }), lowS.map((x) => ({ label: `${x.c.name} в среднем`, value: `${num(x.v)} из 4` })));
  if (C.blocks.every((b) => P.block[b.id] !== null)) {
    add('channels', fill(T.ch_blocks, Object.fromEntries(C.blocks.map((b) => [b.id, num(P.block[b.id])]))));
  }
  // правила из rules.json
  for (const r of C.rules) { const t = test(P, r.when); if (t.ok) add(r.section, r.text, t.why); }
  // форматы
  const fmt = topChannels(P, 2.5, 3);
  if (fmt.length) {
    add('formats', fill(T.formats, { list: fmt.map((x) => x.c.format).join('; ') }), fmt.map((x) => ({ label: `${x.c.name} в среднем`, value: `${num(x.v)} из 4` })));
    add('formats', T.formats_check);
  }
  // обучение: сравнить лучший формат с форматом из другого блока
  const best = topChannels(P, 2, 1)[0];
  if (best) {
    const other = C.channels.filter((c) => c.block !== best.c.block && P.score[c.id] !== null && ['VIS', 'AUD', 'KIN', 'VRB', 'SPA', 'SYM', 'SEM', 'EMO'].includes(c.id))
      .sort((a, b) => P.score[b.id] - P.score[a.id])[0];
    if (other) add('learning', fill(T.learn_try, { best: best.c.format.split(',')[0], other: other.format.split(',')[0] }),
      [{ label: `${best.c.name} в среднем`, value: `${num(best.v)} из 4` }, { label: `${other.name} в среднем`, value: `${num(P.score[other.id])} из 4` }]);
  }
  add('learning', T.learn_note);
  add('people', T.people_base); add('people', T.people_invite);
  return C.sections.map((s) => ({ ...s, items: S[s.id].length ? S[s.id] : (s.id === 'ai' ? [] : [{ text: T.empty, why: [] }]) }));
}

/** Готовая инструкция для ИИ — из сильных каналов и правил */
function aiPrompt(P) {
  const lines = [];
  const seen = new Set();
  const push = (s) => { if (s && !seen.has(s)) { seen.add(s); lines.push(s); } };
  if (P.cell('SEM.T') >= 3) push(ch('SEM').ai);
  cellsBy(P, 'T', (v) => v >= 3).slice(0, 3).forEach((x) => push(x.c.ai));
  topChannels(P, 2.5, 3).forEach((x) => push(x.c.ai));
  if (P.cell('VIS.I') !== null && P.cell('VIS.I') <= 1) push('не проси меня «представить» картинку — лучше схема, текст или пример из жизни');
  if (P.cell('EMO.T') >= 3) push(ch('EMO').ai);
  if (!lines.length) push('объясняй коротко и с примерами, а потом спроси, какой формат мне удобнее');
  return [C.templates.ai_head, ...lines.slice(0, 5).map((l) => `— ${l};`), C.templates.ai_tail].join('\n');
}

// ---------- диаграммы (SVG; цвета — CSS-переменные с запасным hex для выгрузки) ----------
const V = (name, hex) => `var(--${name}, ${hex})`;
const LEVEL = [['hc-l0', '#e3eefb', 'hc-k0', '#191919'], ['hc-l1', '#9dc8f7', 'hc-k1', '#191919'], ['hc-l2', '#519ced', 'hc-k2', '#0b2545'],
  ['hc-l3', '#2370cd', 'hc-k3', '#ffffff'], ['hc-l4', '#0f4a96', 'hc-k4', '#ffffff']];
const SERIES = [['hc-s1', '#257de0'], ['hc-s2', '#f47230']];
const INK = V('ink', '#1c2220'), MUTED = V('muted', '#626a66'), GRID = V('hc-grid', '#d8d3c8'), AXIS = V('hc-axis', '#c3bdb0');
const FONT = 'font-family="system-ui, -apple-system, Segoe UI, Roboto, sans-serif"';
/** На странице цвета — через style (CSS-переменные темы); в выгрузке — обычные hex из запасных значений */
const inlineVars = (svg) => svg.replace(/<[a-z]+\b[^>]*>/gi, (tag) => {
  const props = [];
  const t = tag.replace(/\s(fill|stroke)="(var\([^"]+\))"/g, (_, k, v) => { props.push(`${k}:${v}`); return ''; });
  return props.length ? t.replace(/^(<[a-z]+)/i, `$1 style="${props.join(';')}"`) : t;
});
const flatVars = (svg) => svg.replace(/var\(--[\w-]+,\s*(#[0-9a-fA-F]{3,8})\)/g, '$1');

/** Круговая диаграмма: 12 каналов, средняя выраженность 0–4; до двух профилей */
function radarSVG(list, { size = 380, standalone = false } = {}) {
  const cx = size / 2, cy = size / 2, R = size * 0.32, n = C.channels.length;
  const pt = (i, r) => { const a = (-90 + (360 / n) * i) * Math.PI / 180; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
  const ring = (k) => C.channels.map((_, i) => pt(i, (R * k) / 4).map((v) => v.toFixed(1)).join(',')).join(' ');
  const pad = Math.round(size * 0.14);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} 0 ${size + 2 * pad} ${size}" ${standalone ? `width="${size}" height="${size}"` : ''} role="img" aria-label="Круговая диаграмма каналов" ${FONT}>`;
  for (let k = 1; k <= 4; k++) s += `<polygon points="${ring(k)}" fill="none" stroke="${GRID}" stroke-width="1"/>`;
  C.channels.forEach((c, i) => {
    const [x, y] = pt(i, R), [lx, ly] = pt(i, R + size * 0.075);
    const anchor = Math.abs(lx - cx) < 4 ? 'middle' : lx > cx ? 'start' : 'end';
    s += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${AXIS}" stroke-width="1"/>`;
    s += `<text x="${lx.toFixed(1)}" y="${(ly + 4).toFixed(1)}" font-size="${(size * 0.031).toFixed(1)}" font-weight="600" fill="${INK}" text-anchor="${anchor}">${esc(c.name)}</text>`;
  });
  [1, 2, 3, 4].forEach((k) => { const [x, y] = pt(0, (R * k) / 4); s += `<text x="${(x + 4).toFixed(1)}" y="${(y - 2).toFixed(1)}" font-size="${(size * 0.024).toFixed(1)}" fill="${MUTED}">${k}</text>`; });
  list.forEach((pr, j) => {
    const [vn, hex] = SERIES[j];
    const color = V(vn, hex);
    const pts = C.channels.map((c, i) => pt(i, (R * (pr.P.score[c.id] ?? 0)) / 4));
    s += `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="${color}" fill-opacity="${j ? 0.1 : 0.16}" stroke="${color}" stroke-width="2.5" ${j ? 'stroke-dasharray="7 5"' : ''} stroke-linejoin="round"/>`;
    C.channels.forEach((c, i) => {
      const v = pr.P.score[c.id], [x, y] = pts[i];
      const tip = `${pr.name}: ${c.name} — ${v === null ? 'нет ответа' : `${num(v)} из 4`}`;
      s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${v === null ? 3.5 : 4.5}" fill="${v === null ? V('hc-sheet', '#fbfaf6') : color}" stroke="${v === null ? color : V('hc-sheet', '#fbfaf6')}" stroke-width="2" data-tip="${esc(tip)}"><title>${esc(tip)}</title></circle>`;
    });
  });
  return s + '</svg>';
}

/** Матрица M/I/T: вертикальная (12 строк) для страницы, горизонтальная (12 столбцов) для выгрузки */
function matrixSVG(P, { horizontal = false, standalone = false } = {}) {
  const cellBox = (x, y, w, h, id, fs = 14) => {
    const ty = (y + h / 2 + fs * 0.36).toFixed(1);
    const v = P.answers[id], [c, p] = id.split('.');
    const label = `${ch(c).name} · ${par(p).lower}`;
    if (v === undefined) return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="${GRID}" stroke-dasharray="4 3"><title>${esc(label)}: не спрашивали</title></rect>
      <text x="${x + w / 2}" y="${ty}" font-size="${fs}" fill="${MUTED}" text-anchor="middle">—</text>`;
    if (v === 'x') return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${V('hc-unk', '#e6e3dc')}" data-tip="${esc(label)}: не знаю"><title>${esc(label)}: не знаю</title></rect>
      <text x="${x + w / 2}" y="${ty}" font-size="${fs}" font-weight="700" fill="${MUTED}" text-anchor="middle">?</text>`;
    const [fv, fh, kv, kh] = LEVEL[v];
    const tip = `${label}: ${v} из 4 — «${optionsOf(qById(id))[v]}»`;
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${V(fv, fh)}" data-tip="${esc(tip)}"><title>${esc(tip)}</title></rect>
      <text x="${x + w / 2}" y="${ty}" font-size="${fs}" font-weight="700" fill="${V(kv, kh)}" text-anchor="middle" font-family="ui-monospace, Menlo, monospace" pointer-events="none">${v}</text>`;
  };
  if (!horizontal) {
    const LW = 118, CW = 54, RH = 28, GAP = 2, HEAD = 30, BH = 22;
    const W = LW + 3 * (CW + GAP);
    let y = HEAD, body = '';
    C.blocks.forEach((b) => {
      body += `<text x="0" y="${y + 15}" font-size="11" font-weight="700" letter-spacing="1.2" fill="${MUTED}">${esc(b.name.toUpperCase())}</text>`;
      y += BH;
      C.channels.filter((c) => c.block === b.id).forEach((c) => {
        body += `<text x="0" y="${y + RH / 2 + 5}" font-size="13" fill="${INK}">${esc(c.name)}</text>`;
        C.params.forEach((p, j) => { body += cellBox(LW + j * (CW + GAP), y, CW, RH, `${c.id}.${p.id}`); });
        y += RH + GAP;
      });
      y += 4;
    });
    const head = C.params.map((p, j) => `<text x="${LW + j * (CW + GAP) + CW / 2}" y="18" font-size="11" font-weight="700" fill="${MUTED}" text-anchor="middle">${esc(p.name.slice(0, 5))}${p.name.length > 5 ? '.' : ''}</text>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${y}" ${standalone ? `width="${W}" height="${y}"` : ''} role="img" aria-label="Матрица память, воображение, мышление" ${FONT}>${head}${body}</svg>`;
  }
  const LW = 150, CW = 70, RH = 56, GAP = 3, HEAD = 120;
  const W = LW + C.channels.length * (CW + GAP);
  let s = '';
  C.channels.forEach((c, i) => {
    const x = LW + i * (CW + GAP) + CW / 2;
    s += `<text x="${x}" y="${HEAD - 10}" font-size="17" font-weight="600" fill="${INK}" transform="rotate(-38 ${x} ${HEAD - 10})">${esc(c.name)}</text>`;
  });
  C.params.forEach((p, j) => {
    const y = HEAD + j * (RH + GAP);
    s += `<text x="0" y="${y + RH / 2 + 6}" font-size="19" font-weight="700" fill="${INK}">${esc(p.name)}</text>`;
    C.channels.forEach((c, i) => { s += cellBox(LW + i * (CW + GAP), y, CW, RH, `${c.id}.${p.id}`, 22); });
  });
  const H = HEAD + 3 * (RH + GAP);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" ${FONT}>${s}</svg>`;
}


// ---------- стеклянная фигура: каналы светятся там, откуда приходят ----------
// Координаты — в пикселях картинки 1024×1536 (видимая область 1024×1490)
const FIG = {
  m: { src: '/passport/img/man.webp', eyes: [[491, 460], [530, 460]], ears: [[461, 478], [557, 480]], nose: [510, 480], mouth: [513, 498], hand: [322, 585], heart: [548, 650], belly: [505, 790], legs: [[448, 1130], [560, 1130]], top: 389 },
  w: { src: '/passport/img/woman.webp', eyes: [[490, 469], [529, 469]], ears: [[459, 492], [552, 488]], nose: [510, 492], mouth: [510, 509], hand: [323, 588], heart: [540, 660], belly: [505, 780], legs: [[447, 1130], [556, 1130]], top: 395 },
};
const FIG_H = 1490;
const HEX = LEVEL.map((l) => l[1]), HEXK = LEVEL.map((l) => l[3]);
const THINK = [['VRB', 150], ['SEM', 372], ['SYM', 600], ['SPA', 852]];
const FIG_CAP = { '': 'Среднее по памяти, воображению и мышлению', M: 'Память: что возвращается ярко, когда вы вспоминаете', I: 'Воображение: что получается создать в голове с нуля', T: 'Мышление: в каком формате идут мысли' };

function figureSVG(P, { param = '', fig = 'm', labels = true, img = null, uid = 'f' } = {}) {
  const F = FIG[fig] || FIG.m;
  const raw = (c, p) => P.answers[`${c}.${p}`];
  const val = (c) => {
    if (param) return raw(c, param);
    if (P.score[c] !== null) return Math.round(P.score[c] * 10) / 10;
    return C.params.some((p) => raw(c, p.id) === 'x') ? 'x' : undefined;
  };
  const L = (c) => { const v = val(c); return typeof v === 'number' ? Math.round(v) : 0; };
  const tip = (c) => `${ch(c).name}: ${C.params.map((p) => { const v = raw(c, p.id); return `${p.lower} ${v === undefined ? '—' : v === 'x' ? '?' : v}`; }).join(' · ')}`;
  const badge = (x, y, c) => {
    const v = val(c), l = L(c);
    const t = v === undefined ? '—' : v === 'x' ? '?' : num(v);
    const w = t.length > 1 && t !== '—' ? 74 : 48;
    const fl = v === undefined ? '#fbfaf6' : v === 'x' ? '#e6e3dc' : HEX[l], col = v === undefined || v === 'x' ? '#626a66' : HEXK[l];
    return { w, svg: `<rect x="${x}" y="${y}" width="${w}" height="46" rx="10" fill="${fl}" stroke="#fbfaf6" stroke-width="4"/><text x="${x + w / 2}" y="${y + 33}" font-size="30" font-weight="700" text-anchor="middle" fill="${col}" font-family="ui-monospace, Menlo, monospace">${t}</text>` };
  };
  const label = (x, y, c) => { const b = badge(x, y - 34, c); return `<g data-tip="${esc(tip(c))}">${b.svg}<text x="${x + b.w + 12}" y="${y}" font-size="38" font-weight="650" fill="#1c2220" stroke="#fbfaf6" stroke-width="9" stroke-linejoin="round" paint-order="stroke">${esc(ch(c).name)}</text></g>`; };
  const lead = (pts) => `<polyline points="${pts}" fill="none" stroke="#fbfaf6" stroke-width="6" stroke-linecap="round" opacity=".9"/><polyline points="${pts}" fill="none" stroke="#7d857f" stroke-width="2" stroke-linecap="round"/>`;
  const glow = (c, [cx, cy], rx, ry = rx) => { const l = L(c); if (!l) return ''; const k = 1 + l * 0.22; return `<ellipse cx="${cx}" cy="${cy}" rx="${Math.round(rx * k)}" ry="${Math.round(ry * k)}" fill="url(#${uid}g${l})"/>`; };
  const hit = (c, [cx, cy], rx, ry = rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#000" fill-opacity="0" data-tip="${esc(tip(c))}"/>`;
  const href = img || F.src;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1024 ${FIG_H}" role="img" aria-label="Фигура человека: какие каналы ярче" ${FONT}>
  <defs>${[1, 2, 3, 4].map((l) => `<radialGradient id="${uid}g${l}"><stop offset="0" stop-color="${HEX[l]}" stop-opacity="${0.75 + l * 0.05}"/><stop offset=".45" stop-color="${HEX[l]}" stop-opacity="${0.35 + l * 0.08}"/><stop offset="1" stop-color="${HEX[l]}" stop-opacity="0"/></radialGradient>`).join('')}</defs>
  <image href="${href}" xlink:href="${href}" x="0" y="0" width="1024" height="1536" preserveAspectRatio="xMidYMin slice"/>
  <g style="mix-blend-mode:multiply">`;
  s += glow('VIS', F.eyes[0], 20) + glow('VIS', F.eyes[1], 20) + glow('AUD', F.ears[0], 18, 30) + glow('AUD', F.ears[1], 18, 30);
  s += glow('OLF', F.nose, 18, 22) + glow('GST', F.mouth, 26, 16) + glow('TAC', F.hand, 62, 78) + glow('EMO', F.heart, 66) + glow('INT', F.belly, 78, 66);
  s += glow('KIN', F.legs[0], 56, 250) + glow('KIN', F.legs[1], 56, 250) + '</g>';
  // облако мыслей
  s += `<rect x="36" y="40" width="952" height="292" rx="146" fill="#ffffff" fill-opacity=".5" stroke="#ffffff" stroke-width="3"/>
    <circle cx="566" cy="${F.top - 37}" r="15" fill="#ffffff" fill-opacity=".6" stroke="#fff" stroke-width="2"/><circle cx="545" cy="${F.top - 12}" r="9" fill="#ffffff" fill-opacity=".6" stroke="#fff" stroke-width="2"/>`;
  THINK.forEach(([c, x]) => {
    const y = labels ? 150 : 186, l = L(c), col = l >= 3 ? '#ffffff' : l ? '#0b2545' : '#4a524e', R = labels ? 62 : 84;
    s += `<g data-tip="${esc(tip(c))}">`;
    if (l) s += `<circle cx="${x}" cy="${y}" r="${R + 4 + l * 10}" fill="url(#${uid}g${l})"/>`;
    s += `<circle cx="${x}" cy="${y}" r="${R}" fill="${l ? HEX[l] : '#ffffff'}" fill-opacity="${l ? 1 : 0.85}" stroke="${l ? 'none' : '#d8d3c8'}" stroke-width="3"/>`;
    const k = R / 62;
    s += `<g transform="translate(${x} ${y}) scale(${k.toFixed(3)})">`;
    if (c === 'VRB') s += `<text x="0" y="16" font-size="46" font-weight="700" text-anchor="middle" fill="${col}">Аа</text>`;
    if (c === 'SEM') s += `<circle cx="0" cy="-10" r="21" fill="none" stroke="${col}" stroke-width="6"/><path d="M-11,21 h22 M-8,32 h16" stroke="${col}" stroke-width="6" stroke-linecap="round"/>`;
    if (c === 'SYM') s += `<text x="0" y="17" font-size="50" font-weight="700" text-anchor="middle" fill="${col}" font-family="Georgia, serif" font-style="italic">x²</text>`;
    if (c === 'SPA') s += `<path d="M0,-32 l28,16 v32 l-28,16 l-28,-16 v-32 z M-28,-16 l28,16 l28,-16 M0,0 v32" fill="none" stroke="${col}" stroke-width="5" stroke-linejoin="round"/>`;
    s += '</g>';
    if (labels) s += badge(x + 26, y + 24, c).svg + `<text x="${x}" y="${y + 118}" font-size="35" font-weight="650" text-anchor="middle" fill="#1c2220">${esc(ch(c).name)}</text>`;
    s += '</g>';
  });
  // невидимые зоны для подсказок
  s += hit('VIS', [(F.eyes[0][0] + F.eyes[1][0]) / 2, F.eyes[0][1]], 42, 16) + hit('AUD', F.ears[0], 16, 26) + hit('AUD', F.ears[1], 16, 26) + hit('OLF', F.nose, 12, 12) + hit('GST', F.mouth, 22, 12);
  s += hit('TAC', F.hand, 50, 70) + hit('EMO', F.heart, 50) + hit('INT', F.belly, 60, 50) + hit('KIN', F.legs[0], 50, 240) + hit('KIN', F.legs[1], 50, 240);
  if (labels) {
    const [e2, a2, n, mo, h, he, b, l0] = [F.eyes[1], F.ears[1], F.nose, F.mouth, F.hand, F.heart, F.belly, F.legs[0]];
    s += lead(`${e2[0] + 10},${e2[1] - 2} 600,420 640,420`) + label(648, 432, 'VIS');
    s += lead(`${a2[0] + 9},${a2[1] + 2} 640,486`) + label(648, 498, 'AUD');
    s += lead(`${n[0] + 8},${n[1] + 6} 560,552 640,552`) + label(648, 564, 'OLF');
    s += lead(`${mo[0] + 13},${mo[1] + 4} 572,618 640,618`) + label(648, 630, 'GST');
    s += lead(`${he[0] + 38},${he[1] + 14} 700,700`) + label(708, 712, 'EMO');
    s += label(40, 468, 'TAC') + lead(`${h[0]},482 ${h[0]},${h[1] - 63}`);
    s += label(40, 802, 'INT') + lead(`392,${b[1]} ${b[0] - 53},${b[1]}`);
    s += label(40, 1142, 'KIN') + lead(`352,${l0[1]} ${l0[0] - 30},${l0[1]}`);
  }
  return s + '</svg>';
}
// картинка фигуры как data URI (JPEG) — для выгрузки в SVG/PNG
const figURI = {};
async function figDataURI(fig) {
  if (figURI[fig]) return figURI[fig];
  const im = new Image(); im.src = FIG[fig].src; await im.decode();
  const cv = Object.assign(document.createElement('canvas'), { width: im.naturalWidth, height: im.naturalHeight });
  cv.getContext('2d').drawImage(im, 0, 0);
  return (figURI[fig] = cv.toDataURL('image/jpeg', 0.88));
}
const figOf = () => (LS.get('fig') === 'w' ? 'w' : 'm');
let figParam = '';
function figControls(withSex = true) {
  return `<div class="hc-seg" role="group" aria-label="Что показать">${[['', 'Всё'], ['M', 'Память'], ['I', 'Воображение'], ['T', 'Мышление']].map(([p, t]) => `<button type="button" data-act="fig-p" data-p="${p}" class="${figParam === p ? 'on' : ''}">${t}</button>`).join('')}</div>`;
}
function sexToggle(cur, who = 'me') {
  return `<span class="hc-sex">${[['m', 'Он'], ['w', 'Она']].map(([f, t]) => `<button type="button" data-act="fig-sex" data-who="${who}" data-f="${f}" class="${cur === f ? 'on' : ''}">${t}</button>`).join('')}</span>`;
}
function drawFigures() {
  const ctx = window.__fig; if (!ctx) return;
  document.querySelectorAll('[data-act="fig-p"]').forEach((b) => b.classList.toggle('on', b.dataset.p === figParam));
  const cap = document.getElementById('hc-fig-cap'); if (cap) cap.textContent = FIG_CAP[figParam];
  ctx.items.forEach((it, i) => {
    const el = document.getElementById(`hc-fig-${i}`); if (!el) return;
    el.innerHTML = figureSVG(it.P, { param: figParam, fig: it.fig, labels: ctx.labels, uid: `f${i}` });
    el.parentElement.querySelectorAll('[data-act="fig-sex"]').forEach((b) => b.classList.toggle('on', b.dataset.f === it.fig));
  });
}

function legendHTML() {
  return `<div class="hc-legend">${[0, 1, 2, 3, 4].map((v) => `<span><i style="background:var(--${LEVEL[v][0]})"></i>${v}</span>`).join('')}
    <span><i style="background:var(--hc-unk)"></i>? не знаю</span><span>— не спрашивали</span><span>0 — нет, 4 — как наяву / почти всегда</span></div>`;
}

// ---------- выгрузка: карточка паспорта и сравнения ----------
const TR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' };
const translit = (s) => s.toLowerCase().split('').map((ch) => TR[ch] ?? ch).join('').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
const svgInner = (svg) => svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
const nestFig = (svg, x, y, w) => svg.replace('<svg ', `<svg x="${x}" y="${y}" width="${w}" height="${Math.round(w * FIG_H / 1024)}" `);
async function exportPassportSVG(me) { return flatVars(passportSVGRaw(me, await figDataURI(me.fig || 'm'))); }
function passportSVGRaw(me, img) {
  const P = profile(me.answers), code = encode(me.answers);
  const W = 1080, H = 1920;
  const mat = matrixSVG(P, { horizontal: true });
  const mw = 150 + 12 * 73, ms = 0.95;
  const lines = [];
  const t = cellsBy(P, 'T', (v) => v >= 3).slice(0, 3).map((x) => x.c.name.toLowerCase());
  if (t.length) lines.push(`Думает через: ${t.join(', ')}`);
  const top = topChannels(P, 3, 3).map((x) => x.c.name.toLowerCase());
  if (top.length) lines.push(`Сильные каналы: ${top.join(', ')}`);
  const fw = 812, fx = (W - fw) / 2, fy = 316, fh = Math.round(fw * FIG_H / 1024);
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>
    <defs><clipPath id="figclip"><rect x="${fx}" y="${fy}" width="${fw}" height="${fh}" rx="28"/></clipPath></defs>
    <rect width="${W}" height="${H}" fill="#fbfaf6"/>
    <rect width="${W}" height="64" fill="#1c2220"/>
    <text x="48" y="41" font-size="22" font-weight="700" letter-spacing="3" fill="#f6f4ef" font-family="ui-monospace, Menlo, monospace">КОГНИТИВНЫЙ ПАСПОРТ</text>
    <text x="${W - 48}" y="41" font-size="20" fill="#f6f4ef" text-anchor="end" font-family="ui-monospace, Menlo, monospace">${C.version} · ${fmtDate(me.date)}</text>
    <text x="48" y="126" font-size="40" font-weight="800" fill="#1c2220">${esc(me.name || 'Мой паспорт')}</text>
    <text x="48" y="166" font-size="21" fill="#626a66">${P.full ? 'Полный профиль · 36 вопросов' : 'Предварительный профиль · 12 вопросов'}</text>
    <text x="48" y="208" font-size="22" font-weight="700" fill="#1c2220" font-family="ui-monospace, Menlo, monospace">${esc(code)}</text>
    ${lines.map((l, i) => `<text x="48" y="${248 + i * 32}" font-size="23" fill="#1c2220">${esc(l)}</text>`).join('')}
    <g clip-path="url(#figclip)">${nestFig(figureSVG(P, { param: figParam, fig: me.fig || 'm', img, uid: 'x' }), fx, fy, fw)}</g>
    <text x="${W / 2}" y="${fy + fh + 40}" font-size="22" fill="#626a66" text-anchor="middle">Показано: ${esc(FIG_CAP[figParam].toLowerCase())} · 0 — нет, 4 — как наяву</text>
    <g transform="translate(${(W - mw * ms) / 2} ${fy + fh + 70}) scale(${ms})">${svgInner(mat)}</g>
    <text x="48" y="${H - 30}" font-size="20" fill="#626a66">dcl832.click/passport · Не кто ты по гороскопу, а как ты устроен</text>
  </svg>`;
}
async function exportCompareSVG(A, B) { return flatVars(compareSVGRaw(A, B, await figDataURI(A.fig || 'm'), await figDataURI(B.fig || 'm'))); }
function compareSVGRaw(A, B, imgA, imgB) {
  const W = 1080, H = 1760;
  const PA = profile(A.answers), PB = profile(B.answers);
  const radar = radarSVG([{ P: PA, name: A.name }, { P: PB, name: B.name }], { size: 760 });
  const fw = 500, fh = Math.round(fw * FIG_H / 1024), fy = 160;
  const pos = [26, W - 26 - fw];
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>
    <defs>${pos.map((x, i) => `<clipPath id="fc${i}"><rect x="${x}" y="${fy}" width="${fw}" height="${fh}" rx="24"/></clipPath>`).join('')}</defs>
    <rect width="${W}" height="${H}" fill="#fbfaf6"/>
    <rect width="${W}" height="64" fill="#1c2220"/>
    <text x="48" y="41" font-size="22" font-weight="700" letter-spacing="3" fill="#f6f4ef" font-family="ui-monospace, Menlo, monospace">СРАВНЕНИЕ КОГНИТИВНЫХ ПАСПОРТОВ</text>
    <line x1="${pos[0] + 10}" y1="122" x2="${pos[0] + 58}" y2="122" stroke="#257de0" stroke-width="6"/><text x="${pos[0] + 72}" y="131" font-size="28" font-weight="700" fill="#1c2220">${esc(A.name)}</text>
    <line x1="${pos[1] + 10}" y1="122" x2="${pos[1] + 58}" y2="122" stroke="#f47230" stroke-width="6" stroke-dasharray="12 8"/><text x="${pos[1] + 72}" y="131" font-size="28" font-weight="700" fill="#1c2220">${esc(B.name)}</text>
    <g clip-path="url(#fc0)">${nestFig(figureSVG(PA, { param: figParam, fig: A.fig || 'm', img: imgA, labels: false, uid: 'xa' }), pos[0], fy, fw)}</g>
    <g clip-path="url(#fc1)">${nestFig(figureSVG(PB, { param: figParam, fig: B.fig || 'm', img: imgB, labels: false, uid: 'xb' }), pos[1], fy, fw)}</g>
    <text x="${W / 2}" y="${fy + fh + 40}" font-size="22" fill="#626a66" text-anchor="middle">Показано: ${esc(FIG_CAP[figParam].toLowerCase())} · чем темнее, тем ярче канал</text>
    <g transform="translate(${(W - 760) / 2} ${fy + fh + 64})">${svgInner(radar)}</g>
    <text x="48" y="${H - 30}" font-size="20" fill="#626a66">dcl832.click/passport · Различия — не помеха, а разные инструменты</text>
  </svg>`;
}
async function saveFile(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Когнитивный паспорт' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
async function downloadSVG(svg, name) { await saveFile(new Blob([svg], { type: 'image/svg+xml' }), name + '.svg'); }
async function downloadPNG(svg, name) {
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const cv = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
  cv.getContext('2d').drawImage(img, 0, 0);
  URL.revokeObjectURL(url);
  const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
  await saveFile(blob, name + '.png');
}

// ---------- маршруты ----------
function route() {
  const h = new URLSearchParams(location.hash.slice(1));
  const name = [...h.keys()][0] || 'home';
  return { name, h };
}
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
const me = () => LS.get('me');
const others = () => LS.get('others', []);
function rememberOther(o) { LS.set('others', [o, ...others().filter((x) => x.code !== o.code)].slice(0, 10)); }

function render() {
  const { name, h } = route();
  $tip.style.opacity = 0;
  if (name === 'invite') {
    const code = h.get('invite'), a = decode(code);
    const inv = a ? { code: encode(a), name: (h.get('n') || '').slice(0, 40) || 'Ваш знакомый', f: h.get('f') === 'w' ? 'w' : 'm' } : null;
    const m = me();
    if (inv && m) {
      if (inv.code === encode(m.answers)) { history.replaceState(null, '', '/passport/#me'); toast('Это ссылка на ваш собственный паспорт'); return renderPassport(m, true); }
      const hash = `#compare=${encodeURIComponent(inv.code)}&n=${encodeURIComponent(inv.name)}&f=${inv.f}`;
      history.replaceState(null, '', '/passport/' + hash);
      return renderCompare(inv.code, inv.name, inv.f);
    }
    if (inv) LS.set('inviter', inv);
    history.replaceState(null, '', '/passport/');
    return renderHome();
  }
  if (name === 'test') return renderTest(h.get('test') === 'full' ? 'full' : 'quick');
  if (name === 'me') { const m = me(); return m ? renderPassport(m, true) : renderHome(); }
  if (name === 'view') { const a = decode(h.get('view')); return a ? renderPassport({ answers: a, name: h.get('n') || 'Паспорт', date: Date.now(), fig: h.get('f') }, false) : renderLoad('Код не распознан'); }
  if (name === 'load') return renderLoad();
  if (name === 'compare') return h.get('compare') ? renderCompare(h.get('compare'), h.get('n'), h.get('f')) : renderCompareStart();
  return renderHome();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

// ---------- главная ----------
function renderHome() {
  const m = me(), inv = LS.get('inviter');
  $hc.innerHTML = `
    ${inv ? `<div class="hc-banner"><p><b>${esc(inv.name)}</b> приглашает сравнить когнитивные паспорта. Пройдите тест — и увидите, в чём вы похожи и чем отличаетесь.</p>
      <div class="hc-row">${m ? `<button class="btn primary" data-act="cmp-inviter">Сравнить с моим паспортом</button>` : ''}
      <button class="btn ${m ? '' : 'primary'}" data-act="go" data-h="#test=quick">Быстрый тест · 12 вопросов</button>
      <button class="btn" data-act="go" data-h="#test=full">Полный · 36 вопросов</button>
      <button class="btn ghost" data-act="drop-inviter">Не сейчас</button></div></div>` : ''}
    <div>
      <p class="hc-eyebrow">Когнитивный паспорт · ${C.version}</p>
      <h1>Не кто ты по гороскопу, а <em>как ты устроен</em></h1>
    </div>
    <p class="hc-lead">Люди живут в одном мире, но представляют его по-разному: кто-то видит воспоминания как кино, кто-то думает словами, а кто-то — схемами или ощущениями. Тест покажет вашу конфигурацию по 12 каналам: как вы вспоминаете, представляете и думаете. Писать ничего не нужно — только нажимать.</p>
    <div class="hc-cta">
      <button class="primary" data-act="modes"><b>Определить мою конфигурацию</b><small>12 вопросов — 2 минуты, 36 — около 6</small></button>
      <a href="#load"><b>Загрузить готовую конфигурацию</b><small>Вставить код вида HC1-…</small></a>
      <a href="#compare"><b>Сравнить двух людей</b><small>Пригласить по ссылке или вставить код</small></a>
    </div>
    <div class="hc-modes" id="hc-modes" hidden>
      <a class="card" href="#test=quick" style="text-decoration:none;color:inherit"><h3 style="margin-top:0">Быстрый · 12 вопросов</h3><p>По одному вопросу на канал. Предварительный профиль.</p></a>
      <a class="card" href="#test=full" style="text-decoration:none;color:inherit"><h3 style="margin-top:0">Полный · 36 вопросов</h3><p>Память, воображение и мышление по каждому каналу отдельно.</p></a>
    </div>
    ${m ? `<div class="hc-dcl"><p><b>Ваш паспорт</b> · ${m.name ? esc(m.name) + ' · ' : ''}${fmtDate(m.date)}<br><span class="mono" style="font-size:.85rem;overflow-wrap:anywhere">${esc(encode(m.answers))}</span></p><a class="btn primary" href="#me">Открыть паспорт</a></div>` : ''}
    <section>
      <h2>12 каналов в трёх блоках</h2>
      <div class="hc-blocks">${C.blocks.map((b) => `<div class="card"><h3 style="margin-top:0">${esc(b.name)}</h3><ul>${C.channels.filter((c) => c.block === b.id).map((c) => `<li><b style="color:var(--ink)">${esc(c.name)}</b> — ${esc(c.list)}</li>`).join('')}</ul></div>`).join('')}</div>
      <p class="hc-note" style="margin-top:12px">В каждом канале — три параметра: <b>память</b> (насколько ярко возвращается пережитое), <b>воображение</b> (насколько получается создать новое) и <b>мышление</b> (как часто мысли идут в этом формате). Шкала от 0 до 4, на любой вопрос можно ответить «не знаю».</p>
    </section>
    <p class="hc-note">Это экспериментальный инструмент самоисследования, а не валидированный психологический тест. Он описывает, как вы сами оцениваете свои ощущения, — не точность памяти, не способности и не интеллект. Каждое утверждение в паспорте можно раскрыть и увидеть, из каких ответов оно следует.</p>`;
}

// ---------- тест ----------
function questionsFor(mode) {
  if (mode === 'quick') return C.quick.map(qById);
  return C.params.flatMap((p) => C.channels.map((c) => qById(`${c.id}.${p.id}`)));
}
function renderTest(mode) {
  const qs = questionsFor(mode);
  let d = LS.get('draft');
  if (!d || d.mode !== mode) { d = { mode, i: 0, answers: {} }; LS.set('draft', d); }
  const i = Math.min(d.i, qs.length - 1), q = qs[i];
  const [cid, pid] = q.id.split('.');
  const sel = d.answers[q.id];
  $hc.innerHTML = `<div class="hc-test">
    <div class="hc-test-top"><button class="hc-back" data-act="t-back" aria-label="Назад">←</button>
      <div class="hc-progress" role="progressbar" aria-valuemin="0" aria-valuemax="${qs.length}" aria-valuenow="${i}"><i style="width:${(i / qs.length) * 100}%"></i></div>
      <span class="hc-count">${i + 1} / ${qs.length}</span></div>
    <p class="hc-step">${esc(par(pid).name)} · ${esc(ch(cid).name)}</p>
    <h2 class="hc-q">${esc(q.text)}</h2>
    <div class="hc-opts">${optionsOf(q).map((o, v) => `<button class="hc-opt ${sel === v ? 'on' : ''}" data-act="t-ans" data-v="${v}"><b>${v}</b><span>${esc(o)}</span></button>`).join('')}
      <button class="hc-opt dk ${sel === 'x' ? 'on' : ''}" data-act="t-ans" data-v="x"><b>?</b><span>${esc(C.dontKnow)}</span></button></div>
    <p class="hc-note">${i === 0 ? 'Отвечайте по первому впечатлению — правильных ответов нет. ' : ''}${esc(C.intro[pid])}.</p>
  </div>`;
}
function answer(v) {
  const { h } = route();
  const mode = h.get('test') === 'full' ? 'full' : 'quick';
  const qs = questionsFor(mode);
  const d = LS.get('draft') || { mode, i: 0, answers: {} };
  d.answers[qs[Math.min(d.i, qs.length - 1)].id] = v === 'x' ? 'x' : Number(v);
  d.i++;
  if (d.i < qs.length) { LS.set('draft', d); renderTest(mode); return; }
  const prev = me();
  LS.set('me', { answers: d.answers, mode, date: Date.now(), name: prev?.name || '' });
  LS.set('draft', null);
  const inv = LS.get('inviter');
  if (inv) { LS.set('inviter', null); go(`#compare=${encodeURIComponent(inv.code)}&n=${encodeURIComponent(inv.name)}&f=${inv.f || 'm'}`); }
  else go('#me');
}

// ---------- паспорт ----------
function whyHTML(why) {
  const w = (why || []).filter(Boolean);
  if (!w.length) return '';
  const uniq = [...new Map(w.map((x) => [x.label + x.value, x])).values()];
  return `<details class="hc-why"><summary>почему</summary><ul>${uniq.map((x) => `<li><b>${esc(x.label)}</b>: ${esc(x.value)}</li>`).join('')}</ul></details>`;
}
function sectionsHTML(secs) {
  return `<div class="hc-secs">${secs.filter((s) => s.items.length).map((s) => `<section class="hc-sec"><h2>${esc(s.title)}</h2><ul>${s.items.map((it) => `<li><p>${esc(it.text)}</p>${whyHTML(it.why)}</li>`).join('')}</ul></section>`).join('')}</div>`;
}
function renderPassport(pp, own) {
  const P = profile(pp.answers), code = encode(pp.answers);
  const fig = own ? figOf() : (pp.fig === 'w' ? 'w' : 'm');
  const secs = buildSections(P);
  const prompt = aiPrompt(P);
  $hc.innerHTML = `
    <article class="hc-card">
      <div class="hc-card-head"><span>Когнитивный паспорт</span><span>${C.version} · ${fmtDate(pp.date)}</span></div>
      <div class="hc-meta">
        <div><small>Владелец</small>${own ? `<input class="hc-name" id="hc-name" maxlength="40" placeholder="Ваше имя (для сравнения)" value="${esc(pp.name || '')}">` : `<b>${esc(pp.name || 'Без имени')}</b>`}</div>
        <div><small>Профиль</small>${P.full ? 'полный · 36 вопросов' : 'предварительный · 12 вопросов'}</div>
        <div class="wide"><small>Когнитивный код</small><div class="hc-code"><code>${esc(code)}</code><button class="btn small" data-act="copy-code" data-code="${esc(code)}">Копировать</button></div></div>
      </div>
      <div class="hc-figwrap">
        ${figControls()}
        <figure class="hc-figure" id="hc-fig-0"></figure>
        <div class="hc-figfoot"><p id="hc-fig-cap"></p>${sexToggle(fig, own ? 'me' : 'view')}</div>
      </div>
      ${legendHTML()}
      <p class="hc-zones"><b>Смысл</b> — облако над головой · <b>Чувства</b> — глаза, уши, нос, губы, ладонь · <b>Тело</b> — сердце, живот, ноги. Нажмите на любую часть, чтобы увидеть ответы.</p>
      <details class="hc-more"><summary>Подробно: диаграмма и таблица</summary>
        <div class="hc-charts"><figure>${inlineVars(radarSVG([{ P, name: pp.name || (own ? 'Вы' : 'Паспорт') }]))}</figure><figure>${inlineVars(matrixSVG(P))}</figure></div>
      </details>
      ${P.full ? '' : `<p class="hc-quick">${esc(C.templates.quick_note)}</p>`}
    </article>
    <div class="hc-actions">
      ${own ? `<button class="btn primary" data-act="invite">Пригласить сравнить</button>` : `${me() ? `<a class="btn primary" href="#compare=${encodeURIComponent(code)}&n=${encodeURIComponent(pp.name || '')}&f=${fig}">Сравнить со мной</a>` : ''}<button class="btn" data-act="make-mine" data-code="${esc(code)}" data-name="${esc(pp.name || '')}">Это мой паспорт</button>`}
      <button class="btn" data-act="svg">Скачать SVG</button><button class="btn" data-act="png">Скачать PNG</button>
      ${own ? `${P.full ? '' : '<a class="btn" href="#test=full">Пройти полный тест</a>'}<button class="btn ghost" data-act="retake">Пройти заново</button>` : ''}
    </div>
    ${sectionsHTML(secs.filter((s) => s.id !== 'ai'))}
    <section class="hc-sec hc-ai"><h2>Настройка вашего ИИ</h2><p class="hc-note">${esc(C.templates.ai_intro)}</p>
      <textarea class="hc-input" id="hc-ai" readonly>${esc(prompt)}</textarea>
      <div class="hc-row" style="margin-top:10px"><button class="btn" data-act="copy-ai">Скопировать инструкцию</button></div></section>
    <div class="hc-dcl"><p><b>А что вы делаете в течение дня?</b> Приложение DCL-832 в случайные моменты спрашивает: хочу ли я это делать, согласен ли, можно ли — и показывает, где копится стресс.</p><a class="btn" href="/app/">Открыть DCL-832</a></div>`;
  window.__pp = { ...pp, fig };
  window.__fig = { labels: true, items: [{ P, fig }] };
  drawFigures();
}

// ---------- загрузка кода ----------
function renderLoad(error = '') {
  $hc.innerHTML = `<div class="hc-test">
    <h1 style="font-size:clamp(1.7rem,5vw,2.4rem)">Загрузить конфигурацию</h1>
    <p class="hc-lead">Вставьте когнитивный код — свой (например, с другого устройства) или чужой, чтобы сравнить.</p>
    <label class="hc-label" for="ld-code">Код</label><textarea class="hc-input mono" id="ld-code" rows="3" placeholder="HC1-342-101-…"></textarea>
    <label class="hc-label" for="ld-name">Имя (необязательно)</label><input class="hc-input" id="ld-name" maxlength="40" placeholder="Чей это паспорт">
    ${error ? `<p class="hc-note" style="color:var(--zero-ink, #a4461b)">${esc(error)}</p>` : ''}
    <div class="hc-row"><button class="btn primary" data-act="ld-view">Открыть паспорт</button>${me() ? '<button class="btn" data-act="ld-cmp">Сравнить со мной</button>' : ''}<button class="btn" data-act="ld-mine">Это мой паспорт</button></div>
  </div>`;
}

// ---------- сравнение ----------
function inviteLink(m) { return `${location.origin}/passport/#invite=${encode(m.answers)}&n=${encodeURIComponent(m.name || '')}&f=${figOf()}`; }
async function shareBack() {
  const m = me(), B = window.__cmp?.[1]; if (!m || !B) return;
  const inp = document.getElementById('sb-name');
  if (inp) { const n = inp.value.trim().slice(0, 40); if (!n) { inp.focus(); return toast('Напишите своё имя — его увидит собеседник'); } m.name = n; LS.set('me', m); }
  const url = inviteLink(m), text = `${m.name}: мой когнитивный паспорт готов. Откройте ссылку — увидите сравнение с вашим.`;
  if (navigator.share) { try { await navigator.share({ title: 'Сравнение когнитивных паспортов', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copy(url, `Ссылка скопирована — отправьте её: ${B.name}`);
}
async function shareInvite() {
  const m = me(); if (!m) return go('#test=quick');
  if (!m.name) {
    const n = prompt('Как вас подписать в приглашении? (имя увидит собеседник)', '');
    if (n === null) return;
    m.name = n.trim().slice(0, 40); LS.set('me', m);
  }
  const url = inviteLink(m), text = `${m.name || 'Я'} приглашает сравнить когнитивные паспорта: как мы вспоминаем, представляем и думаем.`;
  if (navigator.share) { try { await navigator.share({ title: 'Когнитивный паспорт', text, url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  copy(url, 'Ссылка-приглашение скопирована');
}
function renderCompareStart() {
  const m = me(), list = others();
  if (!m) {
    $hc.innerHTML = `<div class="hc-test"><h1 style="font-size:clamp(1.7rem,5vw,2.4rem)">Сравнить двух людей</h1>
      <p class="hc-lead">Сначала определите свою конфигурацию — потом пригласите другого человека или вставьте его код.</p>
      <div class="hc-row"><a class="btn primary" href="#test=quick">Быстрый тест · 12</a><a class="btn" href="#test=full">Полный · 36</a><a class="btn" href="#load">У меня уже есть код</a></div></div>`;
    return;
  }
  $hc.innerHTML = `<div class="hc-test">
    <h1 style="font-size:clamp(1.7rem,5vw,2.4rem)">Сравнить двух людей</h1>
    <section class="hc-sec"><h2>Пригласить по ссылке</h2><p class="hc-note">Собеседник пройдёт тест и сразу увидит сравнение с вами. Чтобы сравнение увидели и вы, он отправит вам ответную ссылку — кнопка «Отправить ссылку» будет у него на экране. Откройте её на этом же устройстве. Коды — в самих ссылках, на сервер они не попадают.</p>
      <div class="hc-row" style="margin-top:10px"><button class="btn primary" data-act="invite">Отправить приглашение</button></div></section>
    <section class="hc-sec"><h2>Вставить код другого человека</h2>
      <textarea class="hc-input mono" id="cm-code" rows="3" placeholder="HC1-…"></textarea>
      <input class="hc-input" id="cm-name" maxlength="40" placeholder="Имя" style="margin-top:8px">
      <div class="hc-row" style="margin-top:10px"><button class="btn" data-act="cm-go">Сравнить</button></div></section>
    ${list.length ? `<section class="hc-sec"><h2>Недавние</h2><div class="hc-recent">${list.map((o) => `<a class="btn" href="#compare=${encodeURIComponent(o.code)}&n=${encodeURIComponent(o.name)}&f=${o.f || 'm'}">${esc(o.name)} · ${fmtDate(o.date)}</a>`).join('')}</div></section>` : ''}
  </div>`;
}
function buildCompare(PA, PB) {
  const T = C.compare;
  const out = [];
  const sec = (title, items) => out.push({ title, items });
  const why = (c) => ({ label: c.name, value: `вы ${num(PA.score[c.id])} · собеседник ${num(PB.score[c.id])}` });
  const both = C.channels.filter((c) => PA.score[c.id] >= 3 && PB.score[c.id] >= 3);
  const bothT = C.channels.filter((c) => PA.cell(`${c.id}.T`) >= 3 && PB.cell(`${c.id}.T`) >= 3);
  const same = [];
  if (both.length) same.push({ text: fill(T.same, { list: both.map((c) => c.name.toLowerCase()).join(', ') }), why: both.map(why) });
  if (bothT.length) same.push({ text: fill(T.sameT, { list: bothT.map((c) => c.list).join(', ') }), why: bothT.map((c) => ({ label: `${c.name} · мышление`, value: `вы ${PA.cell(`${c.id}.T`)} · собеседник ${PB.cell(`${c.id}.T`)}` })) });
  sec('Совпадающие способы мышления', same.length ? same : [{ text: T.nosame }]);
  const diff = C.channels.filter((c) => PA.score[c.id] !== null && PB.score[c.id] !== null && Math.abs(PA.score[c.id] - PB.score[c.id]) >= 2)
    .sort((a, b) => Math.abs(PB.score[b.id] - PA.score[b.id]) - Math.abs(PB.score[a.id] - PA.score[a.id]));
  const pairs = (cs) => cs.map((c) => `${c.name.toLowerCase()} (${num(PA.score[c.id])} и ${num(PB.score[c.id])})`).join('; ');
  sec('Различия во внутреннем представлении', diff.length ? [{ text: fill(T.diff, { list: pairs(diff) }), why: diff.map(why) }, { text: T.diff_tip }] : [{ text: T.nodiff }]);
  const mA = mainChannel(PA), mB = mainChannel(PB), hard = [];
  if (mA && PB.score[mA.c.id] !== null && PB.score[mA.c.id] <= 1) hard.push({ text: fill(T.hardA, { list: mA.c.list, a: num(mA.v), b: num(PB.score[mA.c.id]) }), why: [why(mA.c)] });
  if (mB && PA.score[mB.c.id] !== null && PA.score[mB.c.id] <= 1) hard.push({ text: fill(T.hardB, { list: mB.c.list, b: num(mB.v), a: num(PA.score[mB.c.id]) }), why: [why(mB.c)] });
  sec('Возможные сложности коммуникации', hard.length ? hard : [{ text: T.nohard }]);
  const plus = C.channels.filter((c) => (PA.score[c.id] >= 3 && PB.score[c.id] !== null && PB.score[c.id] <= 1) || (PB.score[c.id] >= 3 && PA.score[c.id] !== null && PA.score[c.id] <= 1));
  const plusA = plus.filter((c) => PA.score[c.id] > PB.score[c.id]), plusB = plus.filter((c) => PB.score[c.id] > PA.score[c.id]);
  const pl = [];
  const one = (t, cs) => (cs.length === 1 ? t.replace('каналах', 'канале') : t);
  if (plusA.length) pl.push({ text: fill(one(T.plusA, plusA), { list: plusA.map((c) => c.name.toLowerCase()).join(', ') }), why: plusA.map(why) });
  if (plusB.length) pl.push({ text: fill(one(T.plusB, plusB), { list: plusB.map((c) => c.name.toLowerCase()).join(', ') }), why: plusB.map(why) });
  if (pl.length) pl.push({ text: T.plus });
  sec('Взаимодополняющие особенности', pl.length ? pl : [{ text: T.noplus }]);
  const tips = [{ text: T.tip_base }];
  if (mB) tips.push({ text: fill(T.tip_toB, { format: mB.c.format }), why: [{ label: `Главный формат собеседника`, value: `${mB.c.name} — ${num(mB.v)} из 4` }] });
  if (mA) tips.push({ text: fill(T.tip_toA, { format: mA.c.format }), why: [{ label: `Ваш главный формат`, value: `${mA.c.name} — ${num(mA.v)} из 4` }] });
  sec('Рекомендации по общению', tips);
  const ex = [{ text: T.ex_head }];
  if (mB) ex.push({ text: fill(T.ex_toB, { example: mB.c.example }) });
  if (mA) ex.push({ text: fill(T.ex_toA, { example: mA.c.example }) });
  sec('Как объяснять друг другу сложное', ex);
  return out;
}
function renderCompare(codeB, nameB, figB) {
  const m = me(), bAns = decode(codeB);
  if (!m) { LS.set('inviter', bAns ? { code: encode(bAns), name: nameB || 'Ваш знакомый', f: figB === 'w' ? 'w' : 'm' } : null); return renderHome(); }
  if (!bAns) return renderLoad('Код собеседника не распознан');
  const known = others().find((o) => o.code === encode(bAns));
  const fB = figB === 'w' || figB === 'm' ? figB : (known?.f || 'm');
  const A = { answers: m.answers, name: m.name || 'Вы', fig: figOf() }, B = { answers: bAns, name: (nameB || 'Собеседник').slice(0, 40), fig: fB };
  rememberOther({ code: encode(bAns), name: B.name, date: Date.now(), f: fB });
  const PA = profile(A.answers), PB = profile(B.answers);
  const secs = buildCompare(PA, PB);
  $hc.innerHTML = `
    <div class="hc-banner hc-reply"><p>Чтобы это сравнение появилось и у собеседника (<b>${esc(B.name)}</b>), отправьте ответную ссылку. Ваш код — в самой ссылке, на сервер он не попадает.</p>
      <div class="hc-row">${m.name ? '' : '<input class="hc-input" id="sb-name" maxlength="40" placeholder="Ваше имя" style="max-width:220px">'}<button class="btn primary" data-act="send-back">Отправить ссылку: ${esc(B.name)}</button></div></div>
    <article class="hc-card">
      <div class="hc-card-head"><span>Сравнение паспортов</span><span>${C.version}</span></div>
      <div class="hc-figwrap wide">
        ${figControls()}
        <div class="hc-pair">${[A, B].map((X, i) => `<div><div class="hc-who"><i class="line" style="border-color:var(--hc-s${i + 1});${i ? 'border-top-style:dashed' : ''}"></i><b>${esc(X.name)}</b>${sexToggle(X.fig, i ? 'b' : 'a')}</div><figure class="hc-figure" id="hc-fig-${i}"></figure></div>`).join('')}</div>
        <p class="hc-figcap" id="hc-fig-cap"></p>
      </div>
      ${legendHTML()}
      <div class="hc-charts" style="grid-template-columns:1fr"><figure style="max-width:520px;margin:0 auto;width:100%">${inlineVars(radarSVG([{ P: PA, name: A.name }, { P: PB, name: B.name }]))}</figure></div>
      <div class="hc-legend"><span><i class="line" style="border-color:var(--hc-s1)"></i>${esc(A.name)}</span><span><i class="line" style="border-color:var(--hc-s2);border-top-style:dashed"></i>${esc(B.name)}</span></div>
      <div style="padding:0 14px 14px;overflow-x:auto"><table class="hc-table"><tr><th>Канал</th><th>${esc(A.name)}</th><th>${esc(B.name)}</th><th>Разница</th></tr>
        ${C.channels.map((c) => { const a = PA.score[c.id], b = PB.score[c.id]; return `<tr><td>${esc(c.name)}</td><td>${num(a)}</td><td>${num(b)}</td><td>${a === null || b === null ? '—' : num(Math.abs(a - b))}</td></tr>`; }).join('')}</table></div>
    </article>
    <div class="hc-actions"><button class="btn" data-act="c-svg">Скачать SVG</button><button class="btn" data-act="c-png">Скачать PNG</button><a class="btn" href="#me">Мой паспорт</a><a class="btn" href="#view=${encodeURIComponent(encode(bAns))}&n=${encodeURIComponent(B.name)}&f=${B.fig}">Паспорт: ${esc(B.name)}</a></div>
    ${sectionsHTML(secs)}
    <p class="hc-note">${esc(C.compare.note)}</p>`;
  window.__cmp = [A, B];
  window.__fig = { labels: false, items: [{ P: PA, fig: A.fig }, { P: PB, fig: B.fig }] };
  drawFigures();
}

// ---------- события ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const act = el.dataset.act;
  if (act === 'go') return go(el.dataset.h);
  if (act === 'modes') { const m = document.getElementById('hc-modes'); m.hidden = !m.hidden; if (!m.hidden) m.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
  if (act === 't-ans') return answer(el.dataset.v);
  if (act === 't-back') {
    const d = LS.get('draft');
    if (d && d.i > 0) { d.i--; LS.set('draft', d); return render(); }
    return go('#');
  }
  if (act === 'fig-p') { figParam = el.dataset.p; return drawFigures(); }
  if (act === 'fig-sex') {
    const f = el.dataset.f === 'w' ? 'w' : 'm', who = el.dataset.who, ctx = window.__fig;
    if (who === 'me' || who === 'a') LS.set('fig', f);
    if (who === 'me' || who === 'view') { ctx.items[0].fig = f; window.__pp.fig = f; }
    if (who === 'a') { ctx.items[0].fig = f; window.__cmp[0].fig = f; }
    if (who === 'b') { ctx.items[1].fig = f; window.__cmp[1].fig = f; const B = window.__cmp[1]; rememberOther({ code: encode(B.answers), name: B.name, date: Date.now(), f }); }
    return drawFigures();
  }
  if (act === 'copy-code') return copy(el.dataset.code, 'Код скопирован');
  if (act === 'copy-ai') return copy(document.getElementById('hc-ai').value, 'Инструкция скопирована');
  if (act === 'invite') return shareInvite();
  if (act === 'send-back') return shareBack();
  if (act === 'retake') { if (confirm('Пройти тест заново? Текущий паспорт заменится новым.')) { LS.set('draft', null); go(`#test=${me()?.mode === 'full' ? 'full' : 'quick'}`); } return; }
  if (act === 'svg' || act === 'png') {
    const pp = window.__pp; if (!pp) return;
    const tn = translit(pp.name || ''), nm = `kognitivnyj-pasport${tn ? '-' + tn : ''}`;
    try { const svg = await exportPassportSVG(pp); act === 'svg' ? await downloadSVG(svg, nm) : await downloadPNG(svg, nm); } catch (er) { console.warn(er); toast('Не получилось сохранить файл'); }
    return;
  }
  if (act === 'c-svg' || act === 'c-png') {
    const [A, B] = window.__cmp || []; if (!A) return;
    try { const svg = await exportCompareSVG(A, B); act === 'c-svg' ? await downloadSVG(svg, 'sravnenie-pasportov') : await downloadPNG(svg, 'sravnenie-pasportov'); } catch (er) { console.warn(er); toast('Не получилось сохранить файл'); }
    return;
  }
  if (act === 'cmp-inviter') { const inv = LS.get('inviter'); LS.set('inviter', null); return go(`#compare=${encodeURIComponent(inv.code)}&n=${encodeURIComponent(inv.name)}&f=${inv.f || 'm'}`); }
  if (act === 'drop-inviter') { LS.set('inviter', null); return render(); }
  if (act === 'make-mine') {
    const a = decode(el.dataset.code); if (!a) return;
    if (me() && !confirm('Заменить ваш текущий паспорт этим?')) return;
    LS.set('me', { answers: a, mode: profile(a).full ? 'full' : 'quick', date: Date.now(), name: el.dataset.name || '' });
    toast('Сохранено как ваш паспорт'); return go('#me');
  }
  if (act === 'ld-view' || act === 'ld-cmp' || act === 'ld-mine') {
    const code = document.getElementById('ld-code').value, name = document.getElementById('ld-name').value.trim().slice(0, 40);
    const a = decode(code);
    if (!a) return renderLoad('Код не распознан. Он выглядит так: HC1-342-101-… — 12 групп по три знака.');
    const c = encode(a);
    if (act === 'ld-view') return go(`#view=${encodeURIComponent(c)}&n=${encodeURIComponent(name)}`);
    if (act === 'ld-cmp') return go(`#compare=${encodeURIComponent(c)}&n=${encodeURIComponent(name)}`);
    if (me() && !confirm('Заменить ваш текущий паспорт этим?')) return;
    LS.set('me', { answers: a, mode: profile(a).full ? 'full' : 'quick', date: Date.now(), name });
    return go('#me');
  }
  if (act === 'cm-go') {
    const a = decode(document.getElementById('cm-code').value);
    if (!a) return toast('Код не распознан');
    return go(`#compare=${encodeURIComponent(encode(a))}&n=${encodeURIComponent(document.getElementById('cm-name').value.trim().slice(0, 40))}`);
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'hc-name') { const m = me(); if (m) { m.name = e.target.value.trim().slice(0, 40); LS.set('me', m); window.__pp = m; toast('Имя сохранено'); } }
});
// подсказки при наведении на точки и клетки
document.addEventListener('pointermove', (e) => {
  const el = e.target.closest?.('[data-tip]');
  if (!el) { $tip.style.opacity = 0; return; }
  $tip.textContent = el.dataset.tip;
  $tip.style.left = Math.min(window.innerWidth - $tip.offsetWidth - 8, e.clientX + 12) + 'px';
  $tip.style.top = (e.clientY - 40) + 'px';
  $tip.style.opacity = 1;
});

document.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse') return;
  const el = e.target.closest?.('[data-tip]');
  if (!el) { $tip.style.opacity = 0; return; }
  $tip.textContent = el.dataset.tip;
  $tip.style.left = Math.max(8, Math.min(window.innerWidth - $tip.offsetWidth - 8, e.clientX - $tip.offsetWidth / 2)) + 'px';
  $tip.style.top = (e.clientY - 56) + 'px';
  $tip.style.opacity = 1;
  clearTimeout(window.__tipT); window.__tipT = setTimeout(() => { $tip.style.opacity = 0; }, 3000);
});

// ---------- запуск ----------
(async () => {
  const [a, b, c] = await Promise.all(['channels', 'questions', 'rules'].map((n) => fetch(`/passport/data/${n}.json`).then((r) => r.json())));
  C = { ...a, ...b, ...c };
  render();
})();
