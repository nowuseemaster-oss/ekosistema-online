// =====================================================================
//  Заметки: общий движок блокнота и пробковой доски.
//  Один и тот же код — в Экосистеме Мастера и на странице игрока.
//  Доска хранит { notes: [...], threads: [...] }; правки собираются в «черновик»
//  и при сохранении накладываются на свежую доску из облака (чужие правки не затираются).
//  Блокноты: рисунок хранится компактной строкой, при сохранении в облако — сверка версий и слияние постранично.
// =====================================================================
var EkNotes = (function () {
  const W0 = 4200, H0 = 2800;
  const PAPER = { y: ['#f6e27a', 'Жёлтый'], p: ['#f4b6c8', 'Розовый'], b: ['#a9d4f2', 'Голубой'], g: ['#b9e3a1', 'Зелёный'], w: ['#f3efe6', 'Белый'] };
  const THR = { r: ['#d8323f', 'Красная'], u: ['#3c7be0', 'Синяя'], g: ['#3fae5a', 'Зелёная'], y: ['#e8b62a', 'Жёлтая'] };
  const MAXN = 400, MAXT = 6000;
  const h = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const uid = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const fmtD = (t) => new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));
  // ---------- данные доски ----------
  function fixBoard(B) {
    B = B && typeof B === 'object' ? B : {};
    B.notes = (Array.isArray(B.notes) ? B.notes : []).filter((n) => n && n.id).slice(-MAXN).map((n) => ({
      id: String(n.id), x: Math.round(Math.max(0, Math.min(W0 - 130, +n.x || 0))), y: Math.round(Math.max(0, Math.min(H0 - 110, +n.y || 0))),
      w: Math.round(Math.max(130, Math.min(900, +n.w || 210))), h: Math.round(Math.max(110, Math.min(900, +n.h || 180))),
      tx: String(n.tx || '').slice(0, MAXT), c: PAPER[n.c] ? n.c : 'y', by: String(n.by || 'main'), t: +n.t || Date.now(), r: Math.max(-4, Math.min(4, +n.r || 0)) }));
    const ids = new Set(B.notes.map((n) => n.id));
    B.threads = (Array.isArray(B.threads) ? B.threads : []).filter((t) => t && ids.has(t.a) && ids.has(t.b) && t.a !== t.b).map((t) => ({ id: String(t.id || uid()), a: t.a, b: t.b, c: THR[t.c] ? t.c : 'r' }));
    return B;
  }
  const sig = (n) => [n.x, n.y, n.w, n.h, n.tx, n.c, n.r].join('\u0001');
  // что поменялось в черновике относительно последней сохранённой доски
  function diff(base, cur) {
    const bn = new Map((base.notes || []).map((n) => [n.id, n])), cn = new Map((cur.notes || []).map((n) => [n.id, n]));
    const ops = { add: [], del: [], mod: [], tadd: [], tdel: [] };
    cn.forEach((n, id) => { const b = bn.get(id); if (!b) ops.add.push(clone(n)); else if (sig(b) !== sig(n)) ops.mod.push(clone(n)); });
    bn.forEach((n, id) => { if (!cn.has(id)) ops.del.push(id); });
    const tk = (t) => [t.a, t.b].sort().join('|') + '|' + t.c;
    const bt = new Set((base.threads || []).map(tk)), ct = new Set((cur.threads || []).map(tk));
    (cur.threads || []).forEach((t) => { if (!bt.has(tk(t))) ops.tadd.push(clone(t)); });
    (base.threads || []).forEach((t) => { if (!ct.has(tk(t))) ops.tdel.push(tk(t)); });
    ops.n = ops.add.length + ops.del.length + ops.mod.length + ops.tadd.length + ops.tdel.length;
    return ops;
  }
  // наложить свои правки на свежую доску
  function apply(doc, ops) {
    const D = fixBoard(clone(doc));
    const tk = (t) => [t.a, t.b].sort().join('|') + '|' + t.c;
    ops.del.forEach((id) => { D.notes = D.notes.filter((n) => n.id !== id); });
    ops.mod.forEach((n) => { const i = D.notes.findIndex((q) => q.id === n.id); if (i >= 0) D.notes[i] = clone(n); else D.notes.push(clone(n)); });
    ops.add.forEach((n) => { if (!D.notes.some((q) => q.id === n.id)) D.notes.push(clone(n)); });
    const del = new Set(ops.tdel); D.threads = D.threads.filter((t) => !del.has(tk(t)));
    ops.tadd.forEach((t) => { if (!D.threads.some((q) => tk(q) === tk(t))) D.threads.push(clone(t)); });
    return fixBoard(D);
  }
  // ---------- рисунок поверх страницы ----------
  //  Штрих: { b: кисть, c: цвет, w: толщина (доли ширины страницы ×10000), o: непрозрачность 0–100, z: точки }.
  //  Точки — [x0, y0, dx, dy, …] в долях ширины ×2000, записанные строкой (см. zEnc): так штрих в облаке
  //  в 8–10 раз легче, чем массив чисел. Старые штрихи с массивом p переводятся в строку сами.
  //  Слой лежит над текстом и прокручивается вместе с ним; ластик стирает только рисунок.
  const PALETTE = ['#111111', '#444444', '#888888', '#c8c8c8', '#ffffff', '#f3ecdc', '#5a0610', '#c0262d', '#ff3a46', '#ff8a96', '#ffc2d1', '#d81b60',
    '#e65100', '#ff8a1e', '#ffb74d', '#ffd54f', '#fff176', '#c9a227', '#1b5e20', '#2e7d32', '#43a047', '#9ccc65', '#26a69a', '#00838f',
    '#0d47a1', '#1f4fb0', '#42a5f5', '#90caf9', '#311b92', '#5e35b1', '#9575cd', '#ce93d8', '#3e2723', '#6d4c41', '#a1887f', '#d7b899'];
  const BRUSH = { pen: ['✒', 'Ручка', 4, 100], pencil: ['✏', 'Карандаш', 3, 85], marker: ['▮', 'Маркер', 18, 45], brush: ['🖌', 'Кисть', 10, 95], neon: ['✦', 'Неон', 6, 100], spray: ['∴', 'Баллончик', 16, 80], eraser: ['◌', 'Ластик', 24, 100] };
  const OKCOL = /^#[0-9a-f]{6}$/i;
  const seeded = (n) => { let x = (n | 0) * 2654435761 >>> 0 || 1; return () => { x ^= x << 13; x >>>= 0; x ^= x >> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; };
  const LSI = { get(k, d) { try { const v = localStorage.getItem('ek_ink_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('ek_ink_' + k, JSON.stringify(v)); } catch (e) {} } };
  // число → «зигзаг» → группы по 5 бит: младшие группы — с флагом продолжения (буквы 32–63), последняя — без него (0–31)
  const ZA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', ZI = new Int8Array(128).fill(-1);
  for (let i = 0; i < 64; i++) ZI[ZA.charCodeAt(i)] = i;
  const ZOK = /^[A-Za-z0-9_-]+$/;
  function zEnc(a) {
    const o = [];
    for (let i = 0; i < a.length; i++) { let v = Math.round(a[i]) || 0; v = v < 0 ? -v * 2 - 1 : v * 2; while (v >= 32) { o.push(ZA[32 + (v % 32)]); v = Math.floor(v / 32); } o.push(ZA[v]); }
    return o.join('');
  }
  function zDec(s) {
    const out = []; let v = 0, m = 1;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i), d = c < 128 ? ZI[c] : -1; if (d < 0) return null;
      if (d >= 32) { v += (d - 32) * m; m *= 32; } else { v += d * m; out.push(v % 2 ? -(v + 1) / 2 : v / 2); v = 0; m = 1; }
    }
    return m === 1 ? out : null;
  }
  function inkFix(a) {
    return (Array.isArray(a) ? a : []).filter((q) => q && BRUSH[q.b] && (typeof q.z === 'string' ? q.z.length >= 2 && q.z.length <= 160000 && ZOK.test(q.z) : Array.isArray(q.p) && q.p.length >= 2 && q.p.length <= 40000)).slice(0, 3000).map((q) => {
      const c = OKCOL.test(q.c) ? q.c : '#111111', w = Math.max(1, Math.min(2000, q.w | 0)), o = Math.max(5, Math.min(100, q.o | 0));
      if (typeof q.z === 'string') return q.c === c && q.w === w && q.o === o && Object.keys(q).length === 5 ? q : { b: q.b, c, w, o, z: q.z };
      return { b: q.b, c, w, o, z: zEnc(q.p) };
    });
  }
  // точки штриха — один раз на штрих: абсолютные координаты и рамка (в долях ×2000)
  const SD = new WeakMap();
  function sdata(q) {
    let d = SD.get(q); if (d && (q.z != null || d.len === q.p.length)) return d;   // линия, которую ведут сейчас, растёт — пересчёт, только если добавились точки
    const a = q.z != null ? zDec(q.z) || [] : q.p || [], n = a.length >> 1, P = new Int32Array(n * 2);
    let x = 0, y = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i++) { x += a[2 * i]; y += a[2 * i + 1]; P[2 * i] = x; P[2 * i + 1] = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    d = { P, n, bb: [x0, y0, x1, y1], seed: a.length * 31 + (a[0] | 0) * 7 + (a[1] | 0), len: q.z != null ? -1 : a.length };
    SD.set(q, d);
    return d;
  }
  // упростить линию (точки, лежащие почти на прямой, — лишние): только для кистей, где вид не зависит от шага точек
  function simplify(p, eps) {
    const n = p.length >> 1; if (n < 4) return p;
    const X = new Float64Array(n), Y = new Float64Array(n); let x = 0, y = 0;
    for (let i = 0; i < n; i++) { x += p[2 * i]; y += p[2 * i + 1]; X[i] = x; Y[i] = y; }
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [0, n - 1];
    while (st.length) {
      const b = st.pop(), a = st.pop(), dx = X[b] - X[a], dy = Y[b] - Y[a], L2 = dx * dx + dy * dy; let md = 0, mi = -1;
      for (let i = a + 1; i < b; i++) {
        let t = L2 ? ((X[i] - X[a]) * dx + (Y[i] - Y[a]) * dy) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = X[a] + dx * t - X[i], ey = Y[a] + dy * t - Y[i], d = ex * ex + ey * ey; if (d > md) { md = d; mi = i; }
      }
      if (md > eps * eps) { keep[mi] = 1; st.push(a, mi, mi, b); }
    }
    const o = []; let px = 0, py = 0;
    for (let i = 0; i < n; i++) if (keep[i]) { o.push(X[i] - px, Y[i] - py); px = X[i]; py = Y[i]; }
    return o;
  }
  // готовый штрих: в строку (и сразу в кэш точек, чтобы не разбирать её обратно)
  function finish(q) {
    const p = q.b === 'brush' || q.b === 'spray' ? q.p : simplify(q.p, 1.6), f = { b: q.b, c: q.c, w: q.w, o: q.o, z: zEnc(p) };
    const d = Object.assign({}, p === q.p ? sdata(q) : sdata({ p }), { len: -1 }); SD.set(f, d); return f;
  }
  function inkPts(q, W, offY) { const d = sdata(q), k = W / 2000, P = d.P, out = new Array(d.n); for (let i = 0; i < d.n; i++) out[i] = [P[2 * i] * k, P[2 * i + 1] * k - offY]; return out; }
  function inkPath(c, P) {
    c.beginPath(); c.moveTo(P[0][0], P[0][1]);
    if (P.length === 1) { c.lineTo(P[0][0] + 0.01, P[0][1]); return; }
    for (let i = 1; i < P.length - 1; i++) c.quadraticCurveTo(P[i][0], P[i][1], (P[i][0] + P[i + 1][0]) / 2, (P[i][1] + P[i + 1][1]) / 2);
    c.lineTo(P[P.length - 1][0], P[P.length - 1][1]);
  }
  // зерно грифеля: узор в точках экрана, для каждого цвета — свой (постоянный, без мерцания при перерисовке)
  const GRAIN = new Map();
  function grain(t, col, dens, k) {
    const key = col + '|' + dens + '|' + k; let pt = GRAIN.get(key); if (pt) return pt;
    const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), im = g.createImageData(N, N), d = im.data;
    const n = parseInt(col.slice(1), 16), r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255, rnd = seeded(n + dens * 977 + 13);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4, u = rnd(), streak = 0.12 * Math.sin((x * 0.9 + y * 0.35) * 1.7 + rnd() * 0.6);
      const a = dens ? (u < 0.18 ? 0 : 0.45 + 0.55 * rnd()) : (u < 0.34 ? rnd() * 0.18 : 0.38 + 0.5 * rnd() + streak);
      d[i] = r; d[i + 1] = gg; d[i + 2] = b; d[i + 3] = Math.round(Math.max(0, Math.min(1, a)) * 255);
    }
    g.putImageData(im, 0, 0); pt = t.createPattern(c, 'repeat'); GRAIN.set(key, pt); if (GRAIN.size > 120) GRAIN.delete(GRAIN.keys().next().value); return pt;
  }
  // рамка штриха на холсте (в точках CSS), с запасом на толщину, свечение неона и разброс баллончика
  function inkBox(q, W, offY) {
    const d = sdata(q), k = W / 2000, w = Math.max(0.6, q.w * W / 10000), pad = (q.b === 'neon' ? w * 3.6 : q.b === 'spray' || q.b === 'brush' ? w * 1.3 : w) + 3;
    return [d.bb[0] * k - pad, d.bb[1] * k - offY - pad, d.bb[2] * k + pad, d.bb[3] * k - offY + pad];
  }
  function inkShape(t, q, W, H, offY, col) {
    const bx = inkBox(q, W, offY); if (bx[3] < 0 || bx[1] > H) return false;
    const P = inkPts(q, W, offY); if (!P.length) return false;
    const w = Math.max(0.6, q.w * W / 10000), cc = col || q.c;
    t.save(); t.lineCap = t.lineJoin = 'round'; t.strokeStyle = t.fillStyle = cc;
    const rnd = seeded(sdata(q).seed);
    if (q.b === 'pen' || q.b === 'marker' || q.b === 'eraser') { t.lineWidth = w; inkPath(t, P); t.stroke(); }
    else if (q.b === 'pencil') {
      // грифель: одна линия, залитая зерном (точки разной плотности и просветы «зубчиков» бумаги); середина плотнее краёв
      const k = t.getTransform ? t.getTransform().a : 1, pat = (sh, dens) => { const g = grain(t, cc, dens, k); try { g.setTransform(new DOMMatrix().scale(1 / k).translate(sh, sh * 0.6)); } catch (e) {} return g; };
      t.strokeStyle = pat(0, w <= 3.2 ? 1 : 0); t.lineWidth = Math.max(1, w); inkPath(t, P); t.stroke();
      if (w > 2.5) { t.strokeStyle = pat(37, 1); t.lineWidth = Math.max(1, w * 0.55); inkPath(t, P); t.stroke(); }
    }
    else if (q.b === 'brush') {
      let pw = w;
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)], b = P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), tw = w * Math.max(0.35, Math.min(1.25, 1.25 - d / (w * 2.5)));
        const steps = Math.max(1, Math.ceil(d / Math.max(0.6, w * 0.18)));
        t.beginPath();
        for (let s2 = 1; s2 <= steps; s2++) { const u = s2 / steps, r = (pw + (tw - pw) * u) / 2, cx = a[0] + (b[0] - a[0]) * u, cy = a[1] + (b[1] - a[1]) * u; t.moveTo(cx + r, cy); t.arc(cx, cy, r, 0, Math.PI * 2); }
        if (i === 0) { t.moveTo(b[0] + tw / 2, b[1]); t.arc(b[0], b[1], tw / 2, 0, Math.PI * 2); }
        t.fill();
        pw = pw + (tw - pw) * 0.6;
      }
    }
    else if (q.b === 'neon') { t.shadowColor = cc; t.shadowBlur = w * 2.4; t.lineWidth = w; inkPath(t, P); t.stroke(); t.stroke(); t.shadowBlur = 0; t.strokeStyle = col ? cc : 'rgba(255,255,255,.85)'; t.lineWidth = Math.max(0.6, w * 0.32); inkPath(t, P); t.stroke(); }
    else if (q.b === 'spray') {
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)], b = P[i], d = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(4, Math.round((d / Math.max(1, w * 0.3) + 1) * w * 0.5));
        for (let k = 0; k < n; k++) { const u = rnd(), an = rnd() * Math.PI * 2, rr = Math.sqrt(rnd()) * w; t.fillRect(a[0] + (b[0] - a[0]) * u + Math.cos(an) * rr, a[1] + (b[1] - a[1]) * u + Math.sin(an) * rr, 1.1, 1.1); }
      }
    }
    t.restore(); return true;
  }
  // работа с прямоугольником в точках устройства: очистить и наложить только там, где штрих (а не весь холст)
  const devR = (c, r) => { const k = c.getTransform ? c.getTransform().a : 1, x = Math.max(0, Math.floor(r[0] * k) - 1), y = Math.max(0, Math.floor(r[1] * k) - 1); return [x, y, Math.min(c.canvas.width, Math.ceil(r[2] * k) + 1) - x, Math.min(c.canvas.height, Math.ceil(r[3] * k) + 1) - y]; };
  const tClear = (t, r) => { const d = r ? devR(t, r) : null; t.save(); t.setTransform(1, 0, 0, 1, 0, 0); if (d) { if (d[2] > 0 && d[3] > 0) t.clearRect(d[0], d[1], d[2], d[3]); } else t.clearRect(0, 0, t.canvas.width, t.canvas.height); t.restore(); };
  const compose = (m, t, o, r) => { const d = devR(t, r); if (d[2] <= 0 || d[3] <= 0) return; m.save(); m.globalAlpha = o / 100; m.setTransform(1, 0, 0, 1, 0, 0); m.drawImage(t.canvas, d[0], d[1], d[2], d[3], d[0], d[1], d[2], d[3]); m.restore(); };
  const uni = (a, b) => (a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b.slice());
  function inkErase(m, q, W, H, offY) { m.save(); m.globalCompositeOperation = 'destination-out'; inkShape(m, q, W, H, offY, '#000000'); m.restore(); }
  // все штрихи страницы: маркер — на своём слое («умножение» поверх текста, как настоящий текстовыделитель),
  //  проходы одного цвета сливаются в одну заливку — без тёмных полос на нахлёстах.
  //  Непрозрачные штрихи рисуются сразу, полупрозрачные — через вспомогательный холст, но только в своей рамке.
  function inkRender(mc, kc, tA, tB, list, W, H, offY, skip, ya, yb) {
    let run = null; if (ya == null) { ya = 0; yb = H; }
    const flush = () => { if (run) { if (run.r) { compose(kc, tA, run.o, run.r); tClear(tA, run.r); } run = null; } };
    list.forEach((q, i) => {
      if (skip && skip.has(i)) return;
      if (q.b === 'marker' && run && (run.c !== q.c || run.o !== q.o)) flush();
      const r = inkBox(q, W, offY); if (r[3] < ya || r[1] > yb) return;
      if (q.b === 'eraser') { flush(); inkErase(mc, q, W, H, offY); inkErase(kc, q, W, H, offY); return; }
      if (q.b === 'marker') { if (!run) run = { c: q.c, o: q.o, r: null }; if (inkShape(tA, q, W, H, offY)) run.r = uni(run.r, r); return; }
      if (q.o >= 100) { inkShape(mc, q, W, H, offY); return; }
      if (inkShape(tB, q, W, H, offY)) { compose(mc, tB, q.o, r); tClear(tB, r); }
    });
    flush();
  }
  // маркер, которым сейчас ведут, сливается с предыдущими проходами того же цвета
  function markerRun(list, c, o) { const S2 = new Set(); for (let i = list.length - 1; i >= 0; i--) { const q = list[i]; if (q.b === 'eraser') break; if (q.b !== 'marker') continue; if (q.c === c && q.o === o) S2.add(i); else break; } return S2; }
  // слой рисунка над текстом страницы.
  //  Готовые штрихи рисуются один раз в «полосу» (экран с запасом сверху и снизу); при прокрутке полоса
  //  только сдвигается, а перерисовывается заново, лишь когда текст уехал за её край.
  function inkLayer(host, ed, p, live, ctl) {
    const cvK = h('canvas', 'nb-ink nb-ink-mk'), cv = h('canvas', 'nb-ink');
    const base = document.createElement('canvas'), baseK = document.createElement('canvas'), tA = document.createElement('canvas'), tB = document.createElement('canvas');
    const mc = cv.getContext('2d'), kc = cvK.getContext('2d'), bc = base.getContext('2d'), bk2 = baseK.getContext('2d'), ta = tA.getContext('2d'), tb2 = tB.getContext('2d');
    host.appendChild(cvK); host.appendChild(cv);
    let W = 0, H = 0, OY = 0, dpr = 1, cur = null, raf = 0, dirty = true, baseSkip = '', BH = 0, bandY = 0, dead = false;
    function place() {
      if (dead) return false;
      // слой — на всю страницу (заголовок и поля тоже), отсчёт — от начала текста
      const nw = ed.offsetWidth, nh = host.clientHeight; if (!nw || !nh) return false;
      if (OY !== ed.offsetTop) { OY = ed.offsetTop; dirty = true; }
      [cv, cvK].forEach((c) => { c.style.left = ed.offsetLeft + 'px'; c.style.top = '0px'; c.style.width = nw + 'px'; c.style.height = nh + 'px'; });
      const nd = Math.min(2, window.devicePixelRatio || 1);
      if (nw !== W || nh !== H || nd !== dpr) {
        W = nw; H = nh; dpr = nd;
        BH = Math.max(H, Math.min(Math.round(H * 1.8), Math.floor(7600 / dpr), Math.floor(2.4e7 / (W * dpr * dpr))));
        [cv, cvK].forEach((c) => { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
        [base, baseK, tA, tB].forEach((c) => { c.width = Math.round(W * dpr); c.height = Math.round(BH * dpr); });
        [mc, kc, bc, bk2, ta, tb2].forEach((c) => c.setTransform(dpr, 0, 0, dpr, 0, 0)); dirty = true;
      }
      return true;
    }
    const top0 = () => ed.scrollTop - OY;   // какая высота текста сейчас у верхнего края слоя
    const snap = (y) => Math.round(y * dpr) / dpr;   // полоса сдвигается на целые точки устройства — без швов
    function rebase(skip) {
      bandY = snap(top0() - (BH - H) / 2); tClear(bc); tClear(bk2);
      inkRender(bc, bk2, ta, tb2, p.ink || [], W, BH, bandY, skip);
      dirty = false; baseSkip = skip ? [...skip].join(',') : '';
    }
    // прокрутили немного — полоса едет вместе с текстом: готовая часть переносится как картинка,
    //  дорисовывается только открывшаяся узкая полоска (вместо всех штрихов разом — без рывков)
    function shiftBand(skip) {
      const ny = snap(top0() - (BH - H) / 2), d = ny - bandY, dd = Math.round(d * dpr);
      if (!dd) return;
      if (Math.abs(d) > BH * 0.7) { rebase(skip); return; }
      [[bc, base], [bk2, baseK]].forEach(([c, src]) => {
        tClear(ta); ta.save(); ta.setTransform(1, 0, 0, 1, 0, 0); ta.drawImage(src, 0, 0); ta.restore();
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, src.width, src.height); c.drawImage(tA, 0, -dd); c.restore(); tClear(ta);
      });
      bandY = ny;
      const y0 = d > 0 ? BH - d : 0, y1 = d > 0 ? BH : -d, ctx = [bc, bk2, ta, tb2];
      ctx.forEach((c) => { c.save(); c.beginPath(); c.rect(0, y0, W, y1 - y0); c.clip(); });
      inkRender(bc, bk2, ta, tb2, p.ink || [], W, BH, bandY, skip, y0 - 1, y1 + 1);
      ctx.forEach((c) => c.restore());
    }
    // новый штрих — сразу в полосу (полная перерисовка всех штрихов не нужна)
    function addToBand(q, run) {
      if (dirty) return false;
      const ink = p.ink || [];
      if (q.b === 'marker') {
        if (baseSkip !== (run ? [...run].join(',') : '')) return false;
        let r = null; [...(run || [])].sort((x, y) => x - y).map((i) => ink[i]).concat([q]).forEach((s2) => { if (inkShape(ta, s2, W, BH, bandY)) r = uni(r, inkBox(s2, W, bandY)); });
        if (r) { compose(bk2, ta, q.o, r); tClear(ta, r); } baseSkip = ''; return true;
      }
      if (baseSkip) return false;
      if (q.b === 'eraser') { inkErase(bc, q, W, BH, bandY); inkErase(bk2, q, W, BH, bandY); }
      else if (q.o >= 100) inkShape(bc, q, W, BH, bandY);
      else { const r = inkBox(q, W, bandY); if (inkShape(tb2, q, W, BH, bandY)) { compose(bc, tb2, q.o, r); tClear(tb2, r); } }
      return true;
    }
    // Пока ведут линию, перерисовывается только прямоугольник вокруг неё, а не вся страница —
    //  на телефонах и слабых ноутбуках линия идёт за пальцем без задержки.
    let fullNext = true;
    function frame() {
      raf = 0; if (dead || (!W && !place())) return;
      const ink = p.ink || [], run = cur && cur.b === 'marker' ? markerRun(ink, cur.c, cur.o) : null, key = run ? [...run].join(',') : '', t0 = top0();
      let full = fullNext || !cur;
      if (dirty || baseSkip !== key || t0 < bandY || t0 + H > bandY + BH) { rebase(run); full = true; }
      else if (Math.abs(t0 - bandY - (BH - H) / 2) > H * 0.12) { shiftBand(run); full = true; }
      fullNext = false;
      let rx = 0, ry = 0, rw = W, rh = H;
      if (!full && cur && cur.bb) {
        const k = W / 2000, pad = Math.max(0.6, cur.w * W / 10000) * (cur.b === 'neon' ? 3.6 : 1.4) + 6;
        rx = Math.max(0, Math.floor(cur.bb[0] * k - pad)); ry = Math.max(0, Math.floor(cur.bb[1] * k - t0 - pad));
        rw = Math.min(W, Math.ceil(cur.bb[2] * k + pad)) - rx; rh = Math.min(H, Math.ceil(cur.bb[3] * k - t0 + pad)) - ry;
        if (rw <= 0 || rh <= 0) return;
      }
      // прокрученный текст уходит под заголовок — рисунок вместе с ним
      const cut = ed.scrollTop > 0 ? OY : 0;
      if (ry < cut) { rh -= cut - ry; ry = cut; }
      const dx = Math.floor(rx * dpr), dw = Math.min(cv.width - dx, Math.ceil(rw * dpr) + 2);
      const dy = Math.floor(ry * dpr), dh = Math.max(0, Math.min(cv.height - dy, Math.ceil(rh * dpr) + 2)), sy = dy + Math.round((t0 - bandY) * dpr);
      const blit = (c, src) => { c.save(); c.setTransform(1, 0, 0, 1, 0, 0); if (full) c.clearRect(0, 0, c.canvas.width, c.canvas.height); else c.clearRect(dx, dy, dw, dh); const h2 = Math.min(dh, src.height - sy); if (dw > 0 && h2 > 0 && sy >= 0) c.drawImage(src, dx, sy, dw, h2, dx, dy, dw, h2); c.restore(); };
      blit(mc, base); blit(kc, baseK);
      if (!cur || cur.p.length < 2) return;
      const box = [rx, ry, rx + rw, ry + rh], clip = (c) => { c.beginPath(); c.rect(rx, ry, rw, rh); c.clip(); };
      mc.save(); kc.save(); clip(mc); clip(kc);
      if (cur.b === 'eraser') { inkErase(mc, cur, W, H, t0); inkErase(kc, cur, W, H, t0); }
      else if (cur.b === 'marker') { tClear(ta, box); ta.save(); clip(ta); [...run].sort((x, y) => x - y).forEach((i) => inkShape(ta, ink[i], W, H, t0)); inkShape(ta, cur, W, H, t0); ta.restore(); compose(kc, ta, cur.o, box); tClear(ta, box); }
      else if (cur.o >= 100) inkShape(mc, cur, W, H, t0);
      else { tClear(tb2, box); tb2.save(); clip(tb2); const ok = inkShape(tb2, cur, W, H, t0); tb2.restore(); if (ok) compose(mc, tb2, cur.o, box); tClear(tb2, box); }
      mc.restore(); kc.restore();
    }
    const redraw = (full) => { if (full) dirty = true; if (!raf && !dead) raf = requestAnimationFrame(frame); };
    const ro = window.ResizeObserver ? new ResizeObserver(() => { if (place()) redraw(true); }) : null; if (ro) { ro.observe(ed); ro.observe(host); }
    const onScroll = () => redraw(); ed.addEventListener('scroll', onScroll);
    requestAnimationFrame(() => { if (place()) redraw(true); });
    // слой больше не нужен (страницу перевернули) — отпускаем наблюдателя и память холстов
    const destroy = () => { if (dead) return; dead = true; if (raf) cancelAnimationFrame(raf); raf = 0; if (ro) ro.disconnect(); ed.removeEventListener('scroll', onScroll); [base, baseK, tA, tB].forEach((c) => { c.width = c.height = 0; }); };
    if (!live) return { redraw, setMode() {}, cv, destroy, drawing: () => false };
    // ввод: одним пальцем/пером/мышью — рисовать; двумя пальцами — листать страницу
    const ptrs = new Map(); let lastX = 0, lastY = 0, two = null;
    const toN = (e, r) => { r = r || cv.getBoundingClientRect(); return [(e.clientX - r.left) / W * 2000, (e.clientY - r.top - OY + ed.scrollTop) / W * 2000]; };
    const grow = (q, x, y) => { const b = q.bb || (q.bb = [x, y, x, y]); if (x < b[0]) b[0] = x; if (y < b[1]) b[1] = y; if (x > b[2]) b[2] = x; if (y > b[3]) b[3] = y; };
    let held = false; const holdBg = (v) => { if (v === held) return; held = v; try { if (window.EkTheme && window.EkTheme.hold) window.EkTheme.hold(v); } catch (e) {} };
    cv.addEventListener('pointerdown', (e) => {
      if (!cv.classList.contains('on') || (e.button && e.button !== 0)) return;
      e.preventDefault(); e.stopPropagation(); try { cv.setPointerCapture(e.pointerId); } catch (er) {}
      ctl.down && ctl.down();
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (ptrs.size >= 2) { cur = null; holdBg(false); two = { y: [...ptrs.values()].reduce((s2, v) => s2 + v[1], 0) / ptrs.size, st: ed.scrollTop }; redraw(); return; }
      if (!W) place();
      const st = ctl.state(), [x, y] = toN(e);
      cur = { b: st.b, c: st.c, w: Math.max(1, Math.round(st.w / W * 10000)), o: st.b === 'eraser' ? 100 : st.o, p: [Math.round(x), Math.round(y)] };
      lastX = Math.round(x); lastY = Math.round(y); grow(cur, lastX, lastY); fullNext = true; holdBg(true); redraw();
    });
    cv.addEventListener('pointermove', (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (two) { const y = [...ptrs.values()].reduce((s2, v) => s2 + v[1], 0) / ptrs.size; ed.scrollTop = two.st - (y - two.y); return; }
      if (!cur) return;
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e], rc = cv.getBoundingClientRect();
      (evs.length ? evs : [e]).forEach((ev) => { const [x, y] = toN(ev, rc), X = Math.round(x), Y = Math.round(y); if (Math.hypot(X - lastX, Y - lastY) * W / 2000 < 1.2) return; cur.p.push(X - lastX, Y - lastY); lastX = X; lastY = Y; grow(cur, X, Y); });
      redraw();
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return; ptrs.delete(e.pointerId);
      if (ptrs.size) return;
      holdBg(false);
      const q = cur; cur = null;
      if (two || !q) { two = null; ctl.end && ctl.end(); redraw(); return; }
      if (q.p.length === 2) q.p.push(1, 0);   // точка
      const run = q.b === 'marker' ? markerRun(p.ink || [], q.c, q.o) : null, f = finish(q), ok = ctl.add(f); ctl.end && ctl.end();
      if (ok && !addToBand(f, run)) dirty = true;
      fullNext = true; redraw();
    };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    return { redraw, cv, destroy, drawing: () => !!cur || ptrs.size > 0, setMode(on) { cv.classList.toggle('on', !!on); } };
  }
  // ---------- блокнот ----------
  //  Полка: { books: [{ id, name, c, bt, pages: [{ id, ti, html, t, ink }], at }], cur }.
  //  Старый формат { pages, at } (простой текст) переносится в первый блокнот сам; старое поле tx (копия текста) больше не хранится.
  const COVER = { r: ['#7a1f24', 'Алый'], b: ['#1f3f7a', 'Синий'], g: ['#2a5a33', 'Зелёный'], v: ['#4a2a6a', 'Фиолетовый'], k: ['#2a2622', 'Чёрный'], o: ['#8a5a1a', 'Охра'] };
  const MARK = { y: ['#fff176', 'Жёлтый маркер'], g: ['#a5f0a0', 'Зелёный маркер'], p: ['#ffb3d1', 'Розовый маркер'], b: ['#9fd8ff', 'Голубой маркер'] };
  const INK = { r: ['#c0262d', 'Красные чернила'], u: ['#1f4fb0', 'Синие чернила'], k: ['#2a2418', 'Обычные чернила'] };
  const escH = (t) => String(t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const txt2html = (t) => escH(t).replace(/\n/g, '<br>');
  // разрешено только своё оформление: жирный, курсив, подчёркивание, зачёркивание, маркер, цвет, заголовок, список
  const OKTAG = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, STRIKE: 1, DEL: 1, BR: 1, DIV: 1, P: 1, SPAN: 1, UL: 1, OL: 1, LI: 1, MARK: 1, H3: 1, FONT: 1 };
  const OKCSS = /^(background-color|color|text-decoration|text-decoration-line|font-weight|font-style)$/;
  const OKVAL = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|transparent|bold|bolder|normal|italic|underline|line-through|underline line-through|line-through underline|none|[1-9]00)$/i;
  // Чистка разбирает текст в <template>: там ничего не грузится и не запускается (чужая страница не может подсунуть скрипт).
  function clean(html) {
    const tp = document.createElement('template'); tp.innerHTML = String(html || '');
    (function walk(n) {
      [...n.childNodes].forEach((c) => {
        if (c.nodeType === 3) return;
        if (c.nodeType !== 1 || !OKTAG[c.tagName]) { if (c.nodeType === 1 && !/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|svg|SVG|IMG|VIDEO|AUDIO|TEMPLATE|MATH|math)$/.test(c.tagName)) { walk(c); while (c.firstChild) n.insertBefore(c.firstChild, c); } c.remove(); return; }
        let el = c;
        if (c.tagName === 'FONT') { el = c.ownerDocument.createElement('span'); const col = c.getAttribute('color'); if (col && OKVAL.test(col)) el.style.color = col; while (c.firstChild) el.appendChild(c.firstChild); n.replaceChild(el, c); }
        const keep = [];
        if (el.style) for (let i = 0; i < el.style.length; i++) { const k = el.style[i], v = el.style.getPropertyValue(k).trim(); if (OKCSS.test(k) && OKVAL.test(v)) keep.push(k + ': ' + v); }
        [...el.attributes].forEach((at) => el.removeAttribute(at.name));
        if (keep.length) el.setAttribute('style', keep.join('; '));
        walk(el);
      });
    })(tp.content);
    return tp.innerHTML.slice(0, 120000);
  }
  const blankPage = () => ({ id: uid(), ti: '', html: '', t: Date.now() });
  function normShelf(S) {
    S = S && typeof S === 'object' ? S : {};
    if (!Array.isArray(S.books)) { const old = Array.isArray(S.pages) && S.pages.length ? { id: 'b1', name: 'Блокнот', c: 'r', pages: S.pages, at: S.at | 0 } : null; S = { books: old ? [old] : [], cur: old ? 'b1' : null }; }
    S.books = S.books.filter((b) => b && typeof b === 'object').slice(0, 30);
    if (!S.books.length) S.books.push({ id: uid(), name: 'Блокнот', c: 'r', pages: [], at: 0 });
    S.books.forEach((b) => {
      b.id = String(b.id || uid()); b.name = String(b.name || 'Блокнот').slice(0, 40); if (!COVER[b.c]) b.c = 'r';
      b.pages = (Array.isArray(b.pages) ? b.pages : []).filter((p) => p && typeof p === 'object').slice(0, 300);
      b.pages.forEach((p) => {
        p.id = String(p.id || uid()); p.ti = String(p.ti || '').slice(0, 80);
        if (p.html == null) p.html = txt2html(p.tx); else if (typeof p.html !== 'string') p.html = String(p.html);
        if ('tx' in p) delete p.tx;
        p.t = +p.t || Date.now();
        if (p.ink != null) { p.ink = inkFix(p.ink); if (!p.ink.length) delete p.ink; }
      });
      if (!b.pages.length) b.pages.push(blankPage());
      b.at = Math.max(0, Math.min(b.pages.length - 1, b.at | 0));
    });
    if (!S.books.some((b) => b.id === S.cur)) S.cur = S.books[0].id;
    if ('rev' in S) delete S.rev;
    return S;
  }
  // копия полки: блокноты и страницы — свои, штрихи — общие (их никто не меняет, только добавляет и убирает целиком)
  const isO = (x) => !!x && typeof x === 'object';
  const cloneShelf = (S) => (isO(S) && Array.isArray(S.books) ? { books: S.books.filter(isO).map((b) => Object.assign({}, b, { pages: (Array.isArray(b.pages) ? b.pages : []).filter(isO).map((p) => { const q = Object.assign({}, p); if (Array.isArray(p.ink)) q.ink = p.ink.slice(); return q; }) })), cur: S.cur } : normShelf(clone(S)));
  // то, что уходит в облако: только нужные поля
  const pack = (S) => ({ books: S.books.map((b) => { const o = { id: b.id, name: b.name, c: b.c, at: b.at | 0, pages: b.pages.map((p) => { const q = { id: p.id, ti: p.ti || '', html: p.html || '', t: +p.t || 0 }; if (p.ink && p.ink.length) q.ink = p.ink.slice(); return q; }) }; if (b.bt) o.bt = b.bt; return o; }), cur: S.cur });
  // Сколько полка займёт в облаке. Облако (jsonb) берёт за каждое поле и число чуть больше, чем текст JSON,
  //  поэтому к байтам текста добавляется запас на каждую страницу и каждый штрих. Предел строки в облаке — 600 000 байт.
  const LIMIT = 560000;
  function sizeOf(S) {
    const P = S && S.books ? pack(S) : S, s = JSON.stringify(P); let n = 0, st = 0, pg = 0;
    if (window.TextEncoder) n = new TextEncoder().encode(s).length; else for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 ? 2 : c >= 0xd800 && c < 0xdc00 ? (i++, 4) : 3; }
    (P.books || []).forEach((b) => b.pages.forEach((p) => { pg++; st += p.ink ? p.ink.length : 0; }));
    return n + st * 40 + pg * 48 + 256;
  }
  const shelfT = (S) => Math.max(0, ...normShelf(S).books.map((b) => Math.max(0, ...b.pages.map((p) => +p.t || 0))));
  // «отпечаток» содержимого полки: без того, какая страница открыта, — чтобы не слать облаку простое листание
  const shelfSig = (S) => { try { return JSON.stringify((S && S.books || []).map((b) => [b.id, b.name, b.c, b.bt || 0, b.pages.map((p) => [p.id, p.ti, p.html, p.t, p.ink ? p.ink.length : 0])])); } catch (e) { return String(Math.random()); } };
  // Два человека писали в один блокнот одновременно (игрок и Мастер): сливаем постранично.
  //  base — версия из облака, от которой начинали обе стороны (если известна): по ней видно, что кто-то выбросил.
  //  Страница: побеждает та, что правили позже. Вырванная страница не возвращается, если её с тех пор никто не трогал;
  //  а если другой успел в ней что-то написать — остаётся (написанное дороже).
  //  Название и цвет переплёта — у того, кто менял их позже. Новые блокноты и страницы обеих сторон сохраняются.
  function merge3(base, mine, cloud) {
    const B = base ? normShelf(cloneShelf(base)) : null, A = normShelf(cloneShelf(mine)), O = normShelf(cloneShelf(cloud));
    const bB = new Map(B ? B.books.map((b) => [b.id, b]) : []);
    const tOf = (b) => Math.max(b.bt || 0, ...b.pages.map((p) => +p.t || 0));
    const touched = (b, bb) => !bb || tOf(b) > tOf(bb) || b.pages.length !== bb.pages.length || b.pages.some((p, i) => p.id !== bb.pages[i].id);
    const later = (p, b0) => !b0 || (+p.t || 0) > (+b0.t || 0);
    // куда вставить своё новое: сразу за тем, что стояло перед ним у меня
    const after = (list, my, i) => { for (let j = i - 1; j >= 0; j--) { const k = list.findIndex((x) => x.id === my[j].id); if (k >= 0) return k + 1; } return 0; };
    const books = [];
    O.books.forEach((ob) => {
      const ab = A.books.find((x) => x.id === ob.id), bb = bB.get(ob.id);
      if (!ab) { if (bb && !touched(ob, bb)) return; books.push(ob); return; }   // я выбросил блокнот, а там с тех пор не писали — не возвращаем
      if ((ab.bt || 0) > (ob.bt || 0)) { ob.name = ab.name; ob.c = ab.c; ob.bt = ab.bt; }
      const bp = new Map(bb ? bb.pages.map((p) => [p.id, p]) : []), pages = [];
      ob.pages.forEach((op) => { const ap = ab.pages.find((x) => x.id === op.id); if (!ap) { if (bp.has(op.id) && !later(op, bp.get(op.id))) return; pages.push(op); return; } pages.push((+ap.t || 0) > (+op.t || 0) ? ap : op); });
      ab.pages.forEach((ap, i) => { if (ob.pages.some((x) => x.id === ap.id)) return; if (bp.has(ap.id) && !later(ap, bp.get(ap.id))) return; pages.splice(after(pages, ab.pages, i), 0, ap); });
      ob.pages = pages.length ? pages : [blankPage()];
      const cp = ab.pages[ab.at] && ab.pages[ab.at].id, ci = ob.pages.findIndex((x) => x.id === cp);
      ob.at = ci >= 0 ? ci : Math.max(0, Math.min(ob.pages.length - 1, ab.at | 0));
      books.push(ob);
    });
    A.books.forEach((ab, i) => { if (O.books.some((x) => x.id === ab.id)) return; const bb = bB.get(ab.id); if (bb && !touched(ab, bb)) return; books.splice(after(books, A.books, i), 0, ab); });
    O.books = books.slice(0, 30);
    O.cur = O.books.some((b) => b.id === A.cur) ? A.cur : O.cur;
    return normShelf(O);
  }
  const mergeShelf = (mine, cloud) => merge3(null, mine, cloud);
  // «скелет» версии для слияния: какие блокноты и страницы были и когда их правили (без текста и рисунков — его можно хранить на устройстве)
  const skel = (S) => (S && Array.isArray(S.books) ? { books: S.books.map((b) => ({ id: b.id, bt: b.bt || 0, pages: (b.pages || []).map((p) => ({ id: p.id, t: +p.t || 0 })) })) } : null);
  // Переложить содержимое S в полку T, не меняя её блокноты и страницы как объекты:
  //  открытая страница, в которую сейчас пишут, остаётся той же — набранное не теряется.
  function adopt(T, S) {
    S = normShelf(cloneShelf(S));   // своя копия: живая полка не должна делить объекты ни с облачной версией, ни с «базой»
    const bm = new Map((T.books || []).map((b) => [b.id, b]));
    const sync = (t, s) => { if (t === s) return t; Object.keys(t).forEach((k) => { if (!(k in s)) delete t[k]; }); return Object.assign(t, s); };
    T.books = S.books.map((sb) => {
      const tb = bm.get(sb.id); if (!tb) return sb;
      const pm = new Map((tb.pages || []).map((p) => [p.id, p]));
      const pages = sb.pages.map((sp) => { const tp = pm.get(sp.id); return tp ? sync(tp, sp) : sp; });
      return sync(tb, Object.assign({}, sb, { pages }));
    });
    T.cur = S.cur; if ('rev' in T) delete T.rev;
    return T;
  }
  //  o: { book: полка, onChange(), confirm(text, opts) → Promise<bool>, prompt(text, val) → Promise<string|null>, rustle(len, hi), hint, color,
  //       limit: предел облака в байтах (для блокнотов, которые живут в облаке) }
  //  Возвращает { refresh(), busy(), destroy() }: refresh перерисовывает по данным (не трогая того, кто пишет), destroy — снять всё при закрытии.
  function mountBook(B, o) {
    const SH = normShelf(o.book);
    if (SH !== o.book) { Object.keys(o.book).forEach((k) => delete o.book[k]); Object.assign(o.book, SH); }
    const shelf = o.book;
    const AC = window.AbortController ? new AbortController() : null, LO = AC ? { signal: AC.signal } : undefined, LOC = AC ? { signal: AC.signal, capture: true } : true;
    let stroking = false, dead = false;
    const save = () => { if (o.onChange) o.onChange(); capSoon(); };
    const rustle = o.rustle || (() => {});
    const ask = o.prompt || ((t, v) => Promise.resolve(window.prompt(t, v)));
    let bk = shelf.books.find((b) => b.id === shelf.cur);
    // полка: блокноты
    const bar = h('div', 'nb-shelf');
    B.appendChild(bar);
    function paintShelf() {
      bar.innerHTML = '';
      shelf.books.forEach((b) => {
        const t = h('button', 'nb-bk' + (b === bk ? ' on' : '')); t.type = 'button'; t.style.setProperty('--bc', COVER[b.c][0]);
        t.appendChild(h('i')); t.appendChild(h('span', '', b.name)); t.title = b.name + ' · страниц: ' + b.pages.length;
        t.addEventListener('click', () => { if (b === bk) return; endTurn(); bk = b; shelf.cur = b.id; rustle(0.25, 2200); save(); paintShelf(); show(); });
        bar.appendChild(t);
      });
      const nw = h('button', 'nb-bk add', '+ Блокнот'); nw.type = 'button'; nw.title = 'Новый блокнот';
      nw.addEventListener('click', async () => {
        if (shelf.books.length >= 30) return;
        const name = await ask('Как назвать новый блокнот?', 'Блокнот ' + (shelf.books.length + 1)); if (name == null) return;
        const keys = Object.keys(COVER), b = { id: uid(), name: String(name).trim().slice(0, 40) || 'Блокнот', c: keys[shelf.books.length % keys.length], pages: [blankPage()], at: 0, bt: Date.now() };
        endTurn(); shelf.books.push(b); bk = b; shelf.cur = b.id; rustle(0.3, 2000); save(); paintShelf(); show();
      });
      bar.appendChild(nw);
      const ed = h('span', 'nb-bked');
      const rn = h('button', 'nb-ic', '✎'); rn.type = 'button'; rn.title = 'Переименовать блокнот';
      rn.addEventListener('click', async () => { const n = await ask('Новое название блокнота', bk.name); if (n == null) return; bk.name = String(n).trim().slice(0, 40) || bk.name; bk.bt = Date.now(); save(); paintShelf(); });
      const cc = h('span', 'nb-cc'); Object.keys(COVER).forEach((c) => { const b = h('button', c === bk.c ? 'on' : ''); b.type = 'button'; b.title = COVER[c][1] + ' переплёт'; b.style.background = COVER[c][0]; b.addEventListener('click', () => { bk.c = c; bk.bt = Date.now(); save(); paintShelf(); wrap.style.setProperty('--bc', COVER[c][0]); }); cc.appendChild(b); });
      const dl = h('button', 'nb-ic', '🗑'); dl.type = 'button'; dl.title = 'Выбросить блокнот';
      dl.addEventListener('click', async () => {
        const has = bk.pages.some((p) => !empty(p));
        if (!(await o.confirm(shelf.books.length > 1 ? 'Выбросить блокнот «' + bk.name + '»' + (has ? ' со всеми страницами' : '') + '?' : 'Это последний блокнот — очистить его?', { title: 'Блокнот', ok: shelf.books.length > 1 ? 'Выбросить' : 'Очистить' }))) return;
        rustle(0.5, 1400); endTurn();
        if (shelf.books.length > 1) { shelf.books.splice(shelf.books.indexOf(bk), 1); bk = shelf.books[0]; shelf.cur = bk.id; }
        else { bk.pages = [blankPage()]; bk.at = 0; }
        save(); paintShelf(); show();
      });
      ed.append(rn, cc, dl); bar.appendChild(ed);
    }
    // панель оформления: кнопки не забирают фокус у страницы, выделение не теряется
    const tb = h('div', 'nb-tb');
    let saved = null, edEl = null;
    const keepSel = () => { if (!tb.isConnected) return; try { const s = window.getSelection(); if (s.rangeCount && edEl && edEl.contains(s.anchorNode)) saved = s.getRangeAt(0).cloneRange(); } catch (e) {} };
    document.addEventListener('selectionchange', keepSel, LO);
    const tool = (label, title, fn, cls) => { const b = h('button', 'nb-tl' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.title = title; b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('mousedown', (e) => e.preventDefault()); b.addEventListener('click', () => run(fn)); tb.appendChild(b); return b; };
    function run(fn) {
      if (!edEl) return;
      if (document.activeElement !== edEl) { edEl.focus(); if (saved) { try { const s = window.getSelection(); s.removeAllRanges(); s.addRange(saved); } catch (e) {} } }
      try { document.execCommand('styleWithCSS', false, true); } catch (e) {}
      fn(); edEl.dispatchEvent(new Event('input')); keepSel(); paintState();
    }
    const ex = (c, v) => () => { try { document.execCommand(c, false, v); } catch (e) {} };
    const tB = tool('Ж', 'Жирный', ex('bold'), 'b'), tI = tool('К', 'Курсив', ex('italic'), 'i'), tU = tool('Ч', 'Подчеркнуть', ex('underline'), 'u'), tS = tool('З', 'Зачеркнуть', ex('strikeThrough'), 's');
    tb.appendChild(h('i', 'nb-sep'));
    Object.keys(MARK).forEach((k) => { const b = tool('', MARK[k][1], () => { const cur = document.queryCommandValue('hiliteColor') || document.queryCommandValue('backColor'); const same = cur && cur.replace(/\s/g, '') === hexRgb(MARK[k][0]); ex(document.queryCommandSupported('hiliteColor') ? 'hiliteColor' : 'backColor', same ? 'transparent' : MARK[k][0])(); }, 'mk'); b.style.setProperty('--mk', MARK[k][0]); });
    tb.appendChild(h('i', 'nb-sep'));
    Object.keys(INK).forEach((k) => { const b = tool('А', INK[k][1], ex('foreColor', INK[k][0]), 'ink'); b.style.color = INK[k][0]; });
    tb.appendChild(h('i', 'nb-sep'));
    tool('H', 'Заголовок', () => { const v = String(document.queryCommandValue('formatBlock') || '').toLowerCase(); ex('formatBlock', v === 'h3' ? 'div' : 'h3')(); }, 'h');
    tool('•', 'Список', ex('insertUnorderedList'), 'li');
    tool('⌫', 'Убрать оформление', () => { ex('removeFormat')(); ex(document.queryCommandSupported('hiliteColor') ? 'hiliteColor' : 'backColor', 'transparent')(); }, 'cl');
    tb.appendChild(h('i', 'nb-sep'));
    tool('↶', 'Отменить', ex('undo'), 'un'); tool('↷', 'Вернуть', ex('redo'), 'un');
    function hexRgb(x) { const n = parseInt(x.slice(1), 16); return 'rgb(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ')'; }
    function paintState() { try { [[tB, 'bold'], [tI, 'italic'], [tU, 'underline'], [tS, 'strikeThrough']].forEach(([b, c]) => b.classList.toggle('on', !!document.queryCommandState(c))); } catch (e) {} }
    document.addEventListener('selectionchange', () => { if (tb.isConnected && edEl && document.activeElement === edEl) paintState(); }, LO);
    // ---- рисование: своя панель вместо панели текста ----
    const IP = Object.assign({ b: 'pen', c: '#c0262d', w: {}, o: {}, rec: [] }, LSI.get('prefs', {}));
    Object.keys(BRUSH).forEach((k) => { if (!(IP.w[k] > 0)) IP.w[k] = BRUSH[k][2]; if (!(IP.o[k] > 0)) IP.o[k] = BRUSH[k][3]; });
    if (!BRUSH[IP.b]) IP.b = 'pen'; if (!OKCOL.test(IP.c)) IP.c = '#c0262d'; if (!BRUSH[IP.lastB] || IP.lastB === 'eraser') IP.lastB = IP.b === 'eraser' ? 'pen' : IP.b;
    const saveIP = () => LSI.set('prefs', IP);
    let drawing = false, L = null;
    const HIST = new Map(); const hist = (p) => { if (!HIST.has(p.id)) HIST.set(p.id, { u: [], r: [] }); return HIST.get(p.id); };
    const ctlInk = {
      down() { stroking = true; if (!pal.hidden) { pal.hidden = true; paintDraw(); } },
      end() { stroking = false; },
      state: () => ({ b: IP.b, c: IP.c, w: IP.w[IP.b], o: IP.o[IP.b] }),
      add(q) {
        const p = bk.pages[bk.at]; p.ink = p.ink || [];
        if (p.ink.reduce((n, s2) => n + s2.z.length + 40, 0) > 200000) { flash('Страница уже сплошь изрисована — начни новую'); return false; }
        if (capFull && q.b !== 'eraser') { flash('Места в облаке больше нет — сотри старые рисунки или вырви ненужные страницы'); return false; }
        p.ink.push(q); const H = hist(p); H.u.push({ t: 'add' }); H.r = []; p.t = Date.now(); save(); paintDraw(); return true;
      }
    };
    const dtb = h('div', 'nb-tb nb-dtb'); dtb.hidden = true;
    const dbtn = (label, title, fn, cls) => { const b = h('button', 'nb-tl' + (cls ? ' ' + cls : ''), label); b.type = 'button'; b.title = title; b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('click', fn); dtb.appendChild(b); return b; };
    const toDraw = tool('🖌', 'Рисовать поверх страницы (B)', () => {}, 'dr');
    toDraw.replaceWith(toDraw.cloneNode(true)); const drB = tb.querySelector('.nb-tl.dr'); drB.addEventListener('click', () => setDraw(true)); tb.insertBefore(drB, tb.firstChild);
    dbtn('Aa', 'Вернуться к тексту (Esc)', () => setDraw(false), 'dr on');
    dtb.appendChild(h('i', 'nb-sep'));
    const bBtns = {}; Object.keys(BRUSH).forEach((k, i) => { bBtns[k] = dbtn(BRUSH[k][0], BRUSH[k][1] + (k === 'eraser' ? ' — стирает только рисунок (E)' : ' (' + (i + 1) + ')'), () => setBrush(k), 'br'); });
    function setBrush(k) { if (!BRUSH[k]) return; if (k !== 'eraser') IP.lastB = k; IP.b = k; saveIP(); paintDraw(); }
    dtb.appendChild(h('i', 'nb-sep'));
    const colB = dbtn('', 'Цвет (C)', () => { pal.hidden = !pal.hidden; paintDraw(); }, 'col');
    const sz = h('label', 'nb-rg'); sz.title = 'Толщина ([ и ])'; const szD = h('i', 'nb-dot'); const szR = h('input'); szR.type = 'range'; szR.min = 1; szR.max = 48; szR.step = 1; sz.append(szD, szR); dtb.appendChild(sz);
    szR.addEventListener('input', () => { IP.w[IP.b] = +szR.value; saveIP(); paintDraw(); });
    const op = h('label', 'nb-rg'); op.title = 'Непрозрачность (- и =)'; const opT = h('small', '', ''); const opR = h('input'); opR.type = 'range'; opR.min = 5; opR.max = 100; opR.step = 5; op.append(opT, opR); dtb.appendChild(op);
    opR.addEventListener('input', () => { IP.o[IP.b] = +opR.value; saveIP(); paintDraw(); });
    dtb.appendChild(h('i', 'nb-sep'));
    const uB = dbtn('↶', 'Отменить штрих (Ctrl+Z)', () => inkUndo(), 'un'), rB = dbtn('↷', 'Вернуть штрих (Ctrl+Y или Ctrl+Shift+Z)', () => inkRedo(), 'un');
    const cB = dbtn('🗑', 'Стереть весь рисунок на странице', async () => { const p = bk.pages[bk.at]; if (!p.ink || !p.ink.length) return; if (!(await o.confirm('Стереть весь рисунок на этой странице? Текст останется. Вернуть можно кнопкой ↶.', { title: 'Рисунок', ok: 'Стереть' }))) return; const H = hist(p); H.u.push({ t: 'clear', list: p.ink }); H.r = []; p.ink = []; p.t = Date.now(); save(); if (L) L.redraw(true); paintDraw(); }, 'cl');
    // палитра: строится один раз — выбор цвета её не пересобирает (свой цвет не закрывается, меню не прыгает)
    const pal = h('div', 'nb-pal'); pal.hidden = true;
    const pg2 = h('div', 'nb-pg'), sw = {};
    PALETTE.forEach((c) => { const b = h('button'); b.type = 'button'; b.style.background = c; b.title = c; b.addEventListener('click', () => { pick(c); pal.hidden = true; paintDraw(); }); pg2.appendChild(b); sw[c.toLowerCase()] = b; });
    const prow = h('div', 'nb-pr'), own = h('label', 'nb-own'), ci = h('input'); ci.type = 'color';
    own.append(h('span', '', 'Свой цвет'), ci);
    const recBox = h('span', 'nb-recs');
    const closeP = h('button', 'nb-tl nb-pclose', 'Готово'); closeP.type = 'button'; closeP.addEventListener('click', () => { pal.hidden = true; paintDraw(); });
    prow.append(own, recBox, closeP); pal.append(pg2, prow);
    ci.addEventListener('input', () => pick(ci.value));
    ci.addEventListener('change', () => { pick(ci.value); addRec(IP.c); });
    function addRec(c) { IP.rec = [c].concat(IP.rec.filter((x) => x !== c)).slice(0, 8); saveIP(); paintRec(); }
    function paintRec() { recBox.innerHTML = ''; if (!IP.rec.length) return; recBox.appendChild(h('small', '', 'Недавние:')); IP.rec.forEach((c) => { const b = h('button', 'rec'); b.type = 'button'; b.style.background = c; b.title = c; b.addEventListener('click', () => pick(c)); recBox.appendChild(b); }); }
    function paintPal() { Object.keys(sw).forEach((c) => sw[c].classList.toggle('on', c === IP.c)); if (document.activeElement !== ci) ci.value = IP.c; }
    function pick(c) { if (!OKCOL.test(c)) return; IP.c = c.toLowerCase(); if (IP.b === 'eraser') IP.b = IP.lastB || 'pen'; if (!PALETTE.some((x) => x.toLowerCase() === IP.c) && !IP.rec.includes(IP.c)) {} saveIP(); paintDraw(); }
    paintRec();
    const flashEl = h('div', 'nb-flash'); let flT = 0; function flash(t) { flashEl.textContent = t; flashEl.classList.add('on'); clearTimeout(flT); flT = setTimeout(() => flashEl.classList.remove('on'), 2600); }
    function inkUndo() { const p = bk.pages[bk.at], H = hist(p); const a = H.u.pop(); if (a && a.t === 'clear') { H.r.push({ t: 'clear', list: a.list }); p.ink = a.list; } else if (p.ink && p.ink.length) { H.r.push({ t: 'add', s: p.ink.pop() }); } else return; p.t = Date.now(); save(); if (L) L.redraw(true); paintDraw(); }
    function inkRedo() { const p = bk.pages[bk.at], H = hist(p); const a = H.r.pop(); if (!a) return; if (a.t === 'add') { p.ink = p.ink || []; p.ink.push(a.s); H.u.push({ t: 'add' }); } else { H.u.push({ t: 'clear', list: p.ink || [] }); p.ink = []; } p.t = Date.now(); save(); if (L) L.redraw(true); paintDraw(); }
    function paintDraw() {
      const p = bk && bk.pages[bk.at], H = p ? hist(p) : { u: [], r: [] };
      Object.keys(bBtns).forEach((k) => bBtns[k].classList.toggle('on', IP.b === k));
      colB.style.setProperty('--ic', IP.c); colB.classList.toggle('dim', IP.b === 'eraser');
      szR.value = IP.w[IP.b]; opR.value = IP.o[IP.b]; opR.disabled = IP.b === 'eraser'; opT.textContent = (IP.b === 'eraser' ? 100 : IP.o[IP.b]) + '%';
      const d = Math.max(3, Math.min(26, IP.w[IP.b])); szD.style.width = szD.style.height = d + 'px'; szD.style.background = IP.b === 'eraser' ? 'transparent' : IP.c; szD.style.opacity = IP.b === 'eraser' ? 1 : IP.o[IP.b] / 100;
      uB.disabled = !(H.u.length || (p && p.ink && p.ink.length)); rB.disabled = !H.r.length; cB.disabled = !(p && p.ink && p.ink.length);
      if (!pal.hidden) paintPal();
      colB.classList.toggle('on', !pal.hidden);
    }
    function setDraw(on) {
      drawing = !!on; tb.hidden = drawing; dtb.hidden = !drawing; pal.hidden = true; keys.hidden = !drawing || !matchMedia('(hover: hover)').matches; wrap.classList.toggle('drawing', drawing);
      if (drawing && document.activeElement && page.contains(document.activeElement)) document.activeElement.blur();
      if (L) L.setMode(drawing); paintDraw();
    }
    const keys = h('p', 'nb-keys', 'Клавиши: Ctrl+Z — отменить · Ctrl+Y — вернуть · 1–6 — кисти · E — ластик · [ ] — толщина · − = — прозрачность · C — палитра · Esc или B — к тексту'); keys.hidden = true;
    B.appendChild(tb); B.appendChild(dtb); B.appendChild(pal); B.appendChild(keys); B.appendChild(flashEl);
    // горячие клавиши (по физическим клавишам — работают и в русской раскладке)
    const typing = () => { const a = document.activeElement; return a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) && a.type !== 'range' && a.type !== 'color'; };
    const onKey = (e) => {
      if (!tb.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
      if (dead) return;
      if (!wrap.offsetParent) return;
      const c = e.code, mod = e.ctrlKey || e.metaKey;
      let done = true;
      if (drawing) {
        if (mod && c === 'KeyZ' && !e.shiftKey) inkUndo();
        else if (mod && (c === 'KeyY' || (c === 'KeyZ' && e.shiftKey))) inkRedo();
        else if (mod || e.altKey) done = false;
        else if (c === 'Escape') { if (!pal.hidden) { pal.hidden = true; paintDraw(); } else setDraw(false); }
        else if (typing()) done = false;
        else if (/^Digit[1-6]$/.test(c)) setBrush(Object.keys(BRUSH)[+c.slice(5) - 1]);
        else if (c === 'KeyE' || c === 'Digit0') setBrush('eraser');
        else if (c === 'KeyC') { pal.hidden = !pal.hidden; paintDraw(); }
        else if (c === 'BracketLeft' || c === 'BracketRight') { IP.w[IP.b] = Math.max(1, Math.min(48, IP.w[IP.b] + (c === 'BracketRight' ? 1 : -1) * (e.shiftKey ? 5 : 1))); saveIP(); paintDraw(); }
        else if (c === 'Minus' || c === 'Equal') { if (IP.b !== 'eraser') { IP.o[IP.b] = Math.max(5, Math.min(100, IP.o[IP.b] + (c === 'Equal' ? 5 : -5))); saveIP(); paintDraw(); } }
        else if (c === 'KeyB') setDraw(false);
        else done = false;
      } else if (!typing() && !mod && !e.altKey && c === 'KeyB') setDraw(true);
      else done = false;
      if (done) { e.preventDefault(); e.stopImmediatePropagation(); }
    };
    window.addEventListener('keydown', onKey, LOC);
    const wrap = h('div', 'nb-wrap'); if (o.color) wrap.style.setProperty('--pc', o.color);
    const cover = h('div', 'nb-cover');
    const rings = h('div', 'nb-rings'); for (let i = 0; i < 11; i++) rings.appendChild(h('i'));
    const stack = h('div', 'nb-stack'), page = h('div', 'nb-page');
    cover.append(stack, page, rings); wrap.appendChild(cover); B.appendChild(wrap);
    const nav = h('div', 'nb-nav');
    const prev = h('button', 'btn ghost', '◀'), nx = h('button', 'btn ghost', '▶'), num = h('span', 'nb-num'), add = h('button', 'btn', '+ Страница'), del = h('button', 'btn ghost nb-del', '🗑 Вырвать');
    [prev, nx, add, del].forEach((b) => { b.type = 'button'; });
    prev.title = 'Предыдущая страница'; nx.title = 'Следующая страница'; del.title = 'Вырвать страницу';
    nav.append(prev, num, nx, add, del); B.appendChild(nav);
    // сколько места в облаке занято (показывается, когда занято больше половины)
    const cap = h('p', 'nb-hint nb-cap'); cap.hidden = true; B.appendChild(cap);
    let capFull = false, capT = 0;
    function capPaint() {
      capT = 0; if (dead || !o.limit) return;
      const u = sizeOf(shelf) / o.limit, pc = Math.round(u * 100); capFull = u >= 1;
      cap.hidden = u < 0.5; if (cap.hidden) return;
      cap.style.color = u >= 0.9 ? '#ff8a7a' : u >= 0.75 ? '#f2c66a' : '';
      cap.textContent = u >= 1 ? 'Блокноты переполнены (' + pc + '% места в облаке) — новое не сохранится, пока не сотрёшь старые рисунки или не вырвешь ненужные страницы.'
        : 'Занято ' + pc + '% места в облаке' + (u >= 0.85 ? ' — скоро закончится: старые рисунки и пустые страницы можно убрать.' : '.');
    }
    function capSoon() { if (o.limit && !capT) capT = setTimeout(capPaint, 700); }
    if (o.hint) B.appendChild(h('p', 'nb-hint', o.hint));
    const empty = (p) => !p.ti && !(p.ink && p.ink.length) && !(p.html || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim();
    function fill(el, p, i, live) {
      el.innerHTML = '';
      const hd = h('div', 'nb-ph'), ti = h('input', 'nb-ti'); ti.placeholder = 'Без названия'; ti.maxLength = 80; ti.value = p.ti || '';
      hd.append(ti, h('small', 'nb-date', fmtD(p.t)));
      const tx = h('div', 'nb-tx nb-ed'); tx.contentEditable = live ? 'true' : 'false'; tx.spellcheck = false; tx.innerHTML = clean(p.html); tx.dataset.ph = i === 0 && empty(p) ? 'Пиши здесь — всё сохранится само…' : '';
      if (live && F && F.ly) F.ly.destroy();
      el.append(hd, tx, h('div', 'nb-pf', '— ' + (i + 1) + ' —'));
      const ly = inkLayer(el, tx, p, live, ctlInk);
      const curl = h('button', 'nb-curl'); curl.type = 'button'; curl.title = i < bk.pages.length - 1 ? 'Перевернуть страницу' : 'Новая страница'; el.appendChild(curl);
      curl.addEventListener('click', () => (i < bk.pages.length - 1 ? turn(1) : newPage()));
      if (!live) return { ti, tx, ly };
      ti.addEventListener('input', () => { p.ti = ti.value; p.t = Date.now(); del.disabled = bk.pages.length <= 1 && empty(p); save(); });
      ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); tx.focus(); try { const r = document.createRange(); r.selectNodeContents(tx); r.collapse(true); const sl = window.getSelection(); sl.removeAllRanges(); sl.addRange(r); } catch (er) {} } });   // Enter в названии — к тексту
      tx.addEventListener('input', () => { p.html = clean(tx.innerHTML); p.t = Date.now(); tx.dataset.ph = ''; del.disabled = bk.pages.length <= 1 && empty(p); save(); });
      // вставка — только текстом, без чужого оформления
      tx.addEventListener('paste', (e) => { const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (t == null) return; e.preventDefault(); try { document.execCommand('insertText', false, t); } catch (er) {} });
      tx.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && /^[biu]$/i.test(e.key)) { e.preventDefault(); run(ex({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()])); } });
      edEl = tx; saved = null; L = ly; ly.setMode(drawing);
      return { ti, tx, ly };
    }
    let F = null;
    function show() {
      if (!bk || !shelf.books.includes(bk)) bk = shelf.books.find((b) => b.id === shelf.cur) || shelf.books[0];
      if (!bk.pages.length) bk.pages.push(blankPage());
      bk.at = Math.max(0, Math.min(bk.pages.length - 1, bk.at | 0));
      wrap.style.setProperty('--bc', (COVER[bk.c] || COVER.r)[0]);
      const p = bk.pages[bk.at]; F = fill(page, p, bk.at, true);
      num.textContent = 'стр. ' + (bk.at + 1) + ' из ' + bk.pages.length;
      prev.disabled = bk.at <= 0; nx.disabled = bk.at >= bk.pages.length - 1; del.disabled = bk.pages.length <= 1 && empty(p);
      stack.style.setProperty('--n', Math.min(6, bk.pages.length - 1 - bk.at));
      paintDraw();
    }
    // Перелистывание: поверх страницы пролетает лист. У каждого листа своё «готово» — раньше запоздавший запасной
    //  таймер прошлого листа сбрасывал следующий, и тот оставался висеть поверх страницы со старым текстом.
    let busy = false, turnEnd = null;
    function turn(d, target) {
      const to = target != null ? target : bk.at + d;
      if (busy || to < 0 || to >= bk.pages.length || to === bk.at) return false;
      busy = true; rustle(0.38);
      const B0 = bk, leaf = h('div', 'nb-page nb-leaf ' + (d > 0 ? 'fwd' : 'back'));
      let lf, fin = false;
      if (d > 0) { lf = fill(leaf, bk.pages[bk.at], bk.at, false); bk.at = to; show(); } else lf = fill(leaf, bk.pages[to], to, false);
      leaf.querySelectorAll('input,button,[contenteditable]').forEach((e) => { e.tabIndex = -1; e.setAttribute('aria-hidden', 'true'); });
      cover.appendChild(leaf);
      const done = () => {
        if (fin) return; fin = true; turnEnd = null;
        if (d < 0 && bk === B0 && !dead) { bk.at = to; show(); }   // пока лист летел, выбрали другой блокнот — его страницу не трогаем
        if (lf && lf.ly) lf.ly.destroy(); leaf.remove(); busy = false; if (!dead) save();
      };
      turnEnd = done;
      leaf.addEventListener('animationend', (e) => { if (e.target === leaf) done(); }); setTimeout(done, 1100);
      return true;
    }
    const endTurn = () => { if (turnEnd) turnEnd(); };   // закончить начатое перелистывание сразу (выбрали блокнот, добавили или вырвали страницу)
    let newAt = 0;
    function newPage() {
      if (Date.now() - newAt < 900) return;   // двойной щелчок — одна новая страница, а не две
      newAt = Date.now();
      endTurn(); const B0 = bk; bk.pages.push(blankPage()); save();
      if (!turn(1, bk.pages.length - 1)) show();
      setTimeout(() => { try { if (!dead && bk === B0) F.tx.focus(); } catch (e) {} }, 750);
    }
    prev.addEventListener('click', () => turn(-1)); nx.addEventListener('click', () => turn(1)); add.addEventListener('click', newPage);
    del.addEventListener('click', async () => {
      endTurn();   // лист ещё летел — сначала долистать: вырываем ту страницу, что видно
      const p = bk.pages[bk.at];
      if (!empty(p) && !(await o.confirm('Вырвать страницу «' + (p.ti || 'без названия') + '»? Написанное пропадёт.', { title: 'Вырвать страницу', ok: 'Вырвать' }))) return;
      endTurn(); if (dead || bk.pages[bk.at] !== p) return;   // пока спрашивали, страница сменилась — ничего не вырываем
      rustle(0.5, 1400);
      if (bk.pages.length <= 1) bk.pages[0] = blankPage();
      else { bk.pages.splice(bk.at, 1); bk.at = Math.min(bk.at, bk.pages.length - 1); }
      if (F && F.tx) { F.tx.contentEditable = 'false'; F.ti.disabled = true; }   // вырванная страница больше не принимает текст
      busy = true; page.classList.add('torn');
      setTimeout(() => { busy = false; page.classList.remove('torn'); if (dead) return; show(); save(); }, 380);
    });
    wrap.addEventListener('pointerdown', (e) => e.stopPropagation());
    const inText = (t) => t.closest && t.closest('.nb-ed, input');
    // Колесо прокручивает текст страницы, а когда он кончился — окно (страницы колесом больше не листаются:
    //  из-за этого нельзя было спуститься вниз к кнопкам). Листает жест тачпада в сторону или Shift + колесо —
    //  один жест, одна страница.
    let wheelT = 0, wheelHold = false;
    wrap.addEventListener('wheel', (e) => {
      const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0), dy = e.shiftKey ? 0 : e.deltaY;
      if (Math.abs(dx) > Math.abs(dy)) {
        e.preventDefault(); clearTimeout(wheelT); wheelT = setTimeout(() => { wheelHold = false; }, 280);
        if (wheelHold || Math.abs(dx) < 25) return;
        wheelHold = true; turn(dx > 0 ? 1 : -1); return;
      }
      // рисуют: колесо прокручивает текст под рисунком; текст кончился — дальше едет окно
      if (drawing && e.target.classList && e.target.classList.contains('nb-ink')) { const ed = page.querySelector('.nb-ed'); if (ed) { const st = ed.scrollTop; ed.scrollTop += dy; if (ed.scrollTop !== st) e.preventDefault(); } }
    }, { passive: false });
    // на телефоне — листать пальцем: влево — дальше, вправо — назад (пока не пишешь)
    let tsw = null;
    wrap.addEventListener('touchstart', (e) => { const t = e.touches[0], typing = document.activeElement && page.contains(document.activeElement) && inText(e.target); tsw = e.touches.length === 1 && !typing && !drawing ? [t.clientX, t.clientY, Date.now()] : null; }, { passive: true });
    wrap.addEventListener('touchend', (e) => { if (!tsw) return; const t = e.changedTouches[0], dx = t.clientX - tsw[0], dy = t.clientY - tsw[1], ok = Date.now() - tsw[2] < 650 && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.6; tsw = null; if (ok) turn(dx < 0 ? 1 : -1); }, { passive: true });
    paintShelf(); show(); capPaint();
    // занят ли блокнот: печатают, ведут линию или листают — тогда чужую правку покажем чуть позже
    const typingHere = () => { const a = document.activeElement; return !!(a && (page.contains(a) || bar.contains(a)) && (a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName))); };
    const isBusy = () => !dead && (busy || stroking || typingHere() || !!(F && F.ly && F.ly.drawing()));
    // чужая правка (с другого устройства) — перерисовать, оставив открытую страницу, прокрутку и режим рисования
    return {
      busy: isBusy,
      refresh() {
        if (dead) return true;
        if (isBusy()) return false;
        const S2 = normShelf(o.book); if (S2 !== o.book) Object.assign(o.book, S2);
        const pid = bk && bk.pages[bk.at] && bk.pages[bk.at].id, st = F && F.tx ? F.tx.scrollTop : 0;
        bk = shelf.books.find((b) => b.id === shelf.cur) || shelf.books[0]; paintShelf(); show();
        if (pid && bk.pages[bk.at] && bk.pages[bk.at].id === pid && F && F.tx) F.tx.scrollTop = st;
        capPaint(); return true;
      },
      destroy() { if (dead) return; dead = true; endTurn(); if (AC) AC.abort(); else window.removeEventListener('keydown', onKey, true); if (F && F.ly) F.ly.destroy(); clearTimeout(capT); clearTimeout(flT); }
    };
  }
  // ---------- доска ----------
  //  o: { doc: () => доска, view: {z,x,y}, onChange(), onView(), nm(k), col(k), authors: [ключи] | null, author: () => ключ, setAuthor(k),
  //       confirm, rustle, prefs: { get(k, d), set(k, v) }, extra: [элементы для панели], hint }
  function mountBoard(B, o) {
    const V = o.view, P = o.prefs || { get: (k, d) => d, set() {} };
    const changed = () => o.onChange && o.onChange();
    const viewed = () => o.onView && o.onView();
    const rustle = o.rustle || (() => {});
    let thr = null, thrA = null, paperC = P.get('paper', 'y');
    const D = () => o.doc();
    const tools = h('div', 'bd-tools');
    const addB = h('button', 'btn', '+ Листочек'); addB.type = 'button';
    const pc = h('div', 'bd-sw'); Object.keys(PAPER).forEach((c) => { const b = h('button', c === paperC ? 'on' : ''); b.type = 'button'; b.title = PAPER[c][1] + ' листочек'; b.style.background = PAPER[c][0]; b.addEventListener('click', () => { paperC = c; P.set('paper', c); pc.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); }); pc.appendChild(b); });
    tools.append(addB, pc);
    if (o.authors && o.authors.length > 1) { const au = h('select', 'bd-au'); o.authors.forEach((k) => { const op = h('option', '', 'Пишет: ' + o.nm(k)); op.value = k; au.appendChild(op); }); au.value = o.author(); au.addEventListener('change', () => o.setAuthor(au.value)); tools.appendChild(au); }
    const th = h('div', 'bd-thr'); th.appendChild(h('span', '', 'Нитка:'));
    Object.keys(THR).forEach((c) => { const b = h('button'); b.type = 'button'; b.title = THR[c][1] + ' нитка — нажми листочек, потом второй'; b.style.setProperty('--tc', THR[c][0]); b.addEventListener('click', () => { thr = thr === c ? null : c; thrA = null; paintThrUI(); }); th.appendChild(b); });
    const zm = h('div', 'bd-zoom'), zo = h('button', '', '−'), zv = h('span'), zi = h('button', '', '+'), fit = h('button', '', '⤢ Всё');
    [zo, zi, fit].forEach((b) => { b.type = 'button'; }); zo.title = 'Отдалить'; zi.title = 'Приблизить'; fit.title = 'Показать все листочки';
    zm.append(zo, zv, zi, fit);
    tools.append(th, zm); (o.extra || []).forEach((e) => tools.appendChild(e)); B.appendChild(tools);
    const view = h('div', 'bd-view'), world = h('div', 'bd-world'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    world.style.width = W0 + 'px'; world.style.height = H0 + 'px';
    svg.setAttribute('class', 'bd-svg'); svg.setAttribute('width', W0); svg.setAttribute('height', H0); svg.setAttribute('viewBox', '0 0 ' + W0 + ' ' + H0);
    world.appendChild(svg); view.appendChild(world); B.appendChild(view);
    const hint = h('p', 'nb-hint'); B.appendChild(hint);
    const clampV = () => { const r = view.getBoundingClientRect(), z = V.z; if (!r.width) return; V.x = Math.min(r.width * 0.6, Math.max(r.width * 0.4 - W0 * z, V.x)); V.y = Math.min(r.height * 0.6, Math.max(r.height * 0.4 - H0 * z, V.y)); };
    // ручки и крестики не мельчают при отдалении: --iz = 1/масштаб (не больше ×2,4)
    let lastZ = V.z;
    const applyV = () => { clampV(); world.style.transform = `translate(${V.x}px,${V.y}px) scale(${V.z})`; world.style.setProperty('--iz', Math.max(1, Math.min(2.4, 1 / V.z)).toFixed(3)); zv.textContent = Math.round(V.z * 100) + '%'; view.classList.toggle('far', V.z < 0.45); if (Math.abs(lastZ - V.z) > 0.05 && svg.childNodes.length) { lastZ = V.z; drawThreads(); } };
    const zoomAt = (z, cx, cy) => { const r = view.getBoundingClientRect(); const px = cx - r.left, py = cy - r.top; z = Math.max(0.2, Math.min(2.5, z)); const wx = (px - V.x) / V.z, wy = (py - V.y) / V.z; V.z = z; V.x = px - wx * z; V.y = py - wy * z; applyV(); viewed(); };
    const center = () => { const r = view.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    zo.addEventListener('click', () => zoomAt(V.z / 1.25, ...center())); zi.addEventListener('click', () => zoomAt(V.z * 1.25, ...center()));
    function fitAll() {
      const r = view.getBoundingClientRect(), N = D().notes; if (!N.length) { V.z = 0.55; V.x = r.width / 2 - W0 * V.z / 2; V.y = r.height / 2 - H0 * V.z / 2; applyV(); viewed(); return; }
      const x0 = Math.min(...N.map((n) => n.x)) - 60, y0 = Math.min(...N.map((n) => n.y)) - 60, x1 = Math.max(...N.map((n) => n.x + n.w)) + 60, y1 = Math.max(...N.map((n) => n.y + n.h)) + 60;
      V.z = Math.max(0.2, Math.min(1.4, Math.min(r.width / (x1 - x0), r.height / (y1 - y0)))); V.x = r.width / 2 - (x0 + x1) / 2 * V.z; V.y = r.height / 2 - (y0 + y1) / 2 * V.z; applyV(); viewed();
    }
    fit.addEventListener('click', fitAll);
    view.addEventListener('wheel', (e) => { if (e.target.closest('textarea') && document.activeElement === e.target && e.target.scrollHeight > e.target.clientHeight) return; e.preventDefault(); zoomAt(V.z * Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    // никакого выделения текста, пока что-то тянут
    const noSel = (on) => { document.documentElement.classList.toggle('bd-dragging', on); if (on) { try { const s = window.getSelection(); if (s && s.rangeCount) s.removeAllRanges(); } catch (e) {} } };
    const isBg = (t) => t === view || t === world || t === svg;
    // перетаскивание доски (и щипок двумя пальцами)
    const ptrs = new Map(); let pinch = null;
    view.addEventListener('pointerdown', (e) => {
      e.stopPropagation();   // иначе вместе с доской поедет всё окно (окна Экосистемы таскаются за пустое место)
      if (!isBg(e.target)) return;
      e.preventDefault();    // без этого браузер начинает выделять текст на листочках
      if (document.activeElement && document.activeElement.blur && world.contains(document.activeElement)) document.activeElement.blur();
      if (thr) { thrA = null; paintThrUI(); }
      ptrs.set(e.pointerId, [e.clientX, e.clientY]); try { view.setPointerCapture(e.pointerId); } catch (er) {}
      noSel(true); view.classList.add('pan');
      if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z: V.z }; return; }
      const sx = e.clientX, sy = e.clientY, ox = V.x, oy = V.y;
      const mv = (ev) => {
        if (!ptrs.has(ev.pointerId)) return; ptrs.set(ev.pointerId, [ev.clientX, ev.clientY]);
        if (pinch && ptrs.size >= 2) { const [a, b] = [...ptrs.values()]; zoomAt(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return; }
        if (ev.pointerId !== e.pointerId) return;
        V.x = ox + ev.clientX - sx; V.y = oy + ev.clientY - sy; applyV();
      };
      const up = (ev) => { ptrs.delete(ev.pointerId); if (ptrs.size) return; pinch = null; view.removeEventListener('pointermove', mv); view.removeEventListener('pointerup', up); view.removeEventListener('pointercancel', up); view.classList.remove('pan'); noSel(false); viewed(); };
      view.addEventListener('pointermove', mv); view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    });
    view.addEventListener('dblclick', (e) => { if (!isBg(e.target)) return; const r = view.getBoundingClientRect(); addNote((e.clientX - r.left - V.x) / V.z - 100, (e.clientY - r.top - V.y) / V.z - 20); });
    addB.addEventListener('click', () => { const r = view.getBoundingClientRect(); addNote((r.width / 2 - V.x) / V.z - 100 + (Math.random() - 0.5) * 80, (r.height / 2 - V.y) / V.z - 90 + (Math.random() - 0.5) * 60); });
    const EL = {};
    function addNote(x, y) {
      const doc = D(); if (doc.notes.length >= MAXN) return;
      const n = { id: uid(), x: Math.round(Math.max(10, Math.min(W0 - 210, x))), y: Math.round(Math.max(10, Math.min(H0 - 180, y))), w: 210, h: 180, tx: '', c: paperC, by: o.author(), t: Date.now(), r: +((Math.random() - 0.5) * 5).toFixed(1) };
      doc.notes.push(n); changed(); rustle(0.22, 3000);
      const el = noteEl(n); el.classList.add('new'); setTimeout(() => { try { el.querySelector('textarea').focus(); } catch (e) {} }, 60);
    }
    const pinOf = (n) => [n.x + n.w / 2, n.y + 12];
    function drawThreads() {
      svg.innerHTML = ''; const doc = D();
      doc.threads = doc.threads.filter((t) => doc.notes.some((n) => n.id === t.a) && doc.notes.some((n) => n.id === t.b));
      doc.threads.forEach((t) => {
        const A = doc.notes.find((n) => n.id === t.a), Bn = doc.notes.find((n) => n.id === t.b), [x1, y1] = pinOf(A), [x2, y2] = pinOf(Bn);
        const d = Math.hypot(x2 - x1, y2 - y1), sag = Math.min(120, 18 + d * 0.12), mx = (x1 + x2) / 2, my = (y1 + y2) / 2 + sag, path = `M${x1},${y1} Q${mx},${my} ${x2},${y2}`;
        const g = document.createElementNS(svg.namespaceURI, 'g'); g.setAttribute('class', 'bd-t');
        g.innerHTML = `<path d="${path}" transform="translate(3,5)" stroke="rgba(0,0,0,.35)" stroke-width="4" fill="none"/><path d="${path}" stroke="${(THR[t.c] || THR.r)[0]}" stroke-width="3.2" fill="none" stroke-linecap="round"/><path class="hit" d="${path}" stroke="transparent" stroke-width="${Math.round(18 * Math.max(1, Math.min(2.4, 1 / V.z)))}" fill="none"/>`;
        g.querySelector('.hit').addEventListener('click', async (e) => { e.stopPropagation(); if (!(await o.confirm('Снять эту нитку?', { title: 'Нитка', ok: 'Снять' }))) return; const d2 = D(); d2.threads = d2.threads.filter((q) => q.id !== t.id); changed(); drawThreads(); });
        [[x1, y1, A], [x2, y2, Bn]].forEach(([x, y, n]) => { const c = o.col(n.by); g.insertAdjacentHTML('beforeend', `<circle cx="${x + 2}" cy="${y + 4}" r="7" fill="rgba(0,0,0,.35)"/><circle cx="${x}" cy="${y}" r="7" fill="${c}"/><circle cx="${x - 2.2}" cy="${y - 2.4}" r="2.2" fill="rgba(255,255,255,.75)"/>`); });
        svg.appendChild(g);
      });
    }
    const find = (id) => D().notes.find((q) => q.id === id);
    function noteEl(n) {
      const id = n.id, el = h('div', 'bd-n'); EL[id] = el; el.dataset.id = id;
      const pin = h('i', 'bd-pin');
      const hd = h('div', 'bd-nh'), by = h('span', 'bd-by');
      const cs = h('span', 'bd-cs'); Object.keys(PAPER).forEach((c) => { const b = h('button'); b.type = 'button'; b.style.background = PAPER[c][0]; b.title = PAPER[c][1]; b.addEventListener('click', () => { const q = find(id); if (!q) return; q.c = c; el.style.setProperty('--paper', PAPER[c][0]); changed(); }); cs.appendChild(b); });
      const x = h('button', 'bd-x', '×'); x.type = 'button'; x.title = 'Снять листочек';
      hd.append(by, cs, x);
      const tx = h('textarea', 'bd-tx'); tx.placeholder = 'Напиши что-нибудь…'; tx.spellcheck = false; tx.maxLength = MAXT;
      tx.addEventListener('input', () => { const q = find(id); if (!q) return; q.tx = tx.value; q.t = Date.now(); changed(); });
      const rs = h('span', 'bd-rs'); rs.title = 'Потяни, чтобы изменить размер';
      el.append(pin, hd, tx, rs); world.insertBefore(el, svg);
      el.__sync = () => {
        const q = find(id); if (!q) return;
        el.style.setProperty('--paper', (PAPER[q.c] || PAPER.y)[0]); el.style.setProperty('--r', (q.r || 0) + 'deg');
        el.style.left = q.x + 'px'; el.style.top = q.y + 'px'; el.style.width = q.w + 'px'; el.style.height = q.h + 'px';
        pin.style.setProperty('--tc', o.col(q.by)); by.textContent = o.nm(q.by); by.style.color = o.col(q.by);
        if (document.activeElement !== tx && tx.value !== (q.tx || '')) tx.value = q.tx || '';
      };
      el.__sync();
      x.addEventListener('click', async () => { const q = find(id); if (!q) return; if (q.tx && !(await o.confirm('Снять листочек? Текст пропадёт.', { title: 'Листочек', ok: 'Снять' }))) return; rustle(0.3, 1600); const d2 = D(); d2.notes = d2.notes.filter((z) => z.id !== id); el.classList.add('gone'); setTimeout(() => el.remove(), 260); delete EL[id]; changed(); drawThreads(); });
      // перетаскивание и размер (в координатах доски — с учётом приближения)
      const drag = (e, mode, sx0, sy0) => {
        const q = find(id); if (!q) return;
        const sx = sx0 == null ? e.clientX : sx0, sy = sy0 == null ? e.clientY : sy0, ob = { x: q.x, y: q.y, w: q.w, h: q.h };
        try { el.setPointerCapture(e.pointerId); } catch (er) {}
        el.classList.add(mode === 'move' ? 'lift' : 'sizing'); noSel(true);
        // наверх стопки — только когда отпустят: перестановка узла посреди перетаскивания обрывает захват указателя
        const d2 = D(); d2.notes.splice(d2.notes.indexOf(q), 1); d2.notes.push(q);
        let moved = false;
        const mv = (ev) => { if (ev.pointerId !== e.pointerId) return; const dx = (ev.clientX - sx) / V.z, dy = (ev.clientY - sy) / V.z; moved = true;
          if (mode === 'move') { q.x = Math.round(Math.max(0, Math.min(W0 - q.w, ob.x + dx))); q.y = Math.round(Math.max(0, Math.min(H0 - q.h, ob.y + dy))); }
          else { q.w = Math.round(Math.max(130, Math.min(900, ob.w + dx))); q.h = Math.round(Math.max(110, Math.min(900, ob.h + dy))); }
          el.__sync(); drawThreads(); };
        const up = (ev) => { if (ev.pointerId !== e.pointerId) return; el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.classList.remove('lift', 'sizing'); noSel(false);
          const act = document.activeElement; if (!el.contains(act)) { world.appendChild(el); world.appendChild(svg); }
          if (moved || mode === 'move') changed(); };
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
        if (sx0 != null) mv(e);
      };
      el.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (thr) { e.preventDefault(); linkClick(id); return; }
        if (e.button && e.button !== 0) return;
        if (e.target === rs || e.target.closest('.bd-rs')) { e.preventDefault(); return drag(e, 'size'); }
        if (e.target.closest('button')) return;
        // текст: если листочек не в работе — тянется весь; короткое нажатие без движения — начать писать
        if (e.target === tx && (document.activeElement !== tx || view.classList.contains('far'))) {
          e.preventDefault();
          const sx = e.clientX, sy = e.clientY;
          let gone = false;
          const mv = (ev) => { if (ev.pointerId !== e.pointerId || gone) return; if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) { gone = true; off(); drag(ev, 'move', sx, sy); } };
          const up = (ev) => { if (ev.pointerId !== e.pointerId || gone) return; gone = true; off();
            if (view.classList.contains('far')) { const r = view.getBoundingClientRect(), q = find(id); if (q) { V.z = 0.95; V.x = r.width / 2 - (q.x + q.w / 2) * V.z; V.y = r.height / 2 - (q.y + q.h / 2) * V.z; applyV(); drawThreads(); viewed(); } return; }
            tx.focus(); try { const L = tx.value.length; tx.setSelectionRange(L, L); } catch (er) {} };
          const off = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
          try { el.setPointerCapture(e.pointerId); } catch (er) {}
          el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
          return;
        }
        if (e.target === tx) return;     // в работе — обычное выделение текста внутри листочка
        e.preventDefault();
        if (document.activeElement === tx) tx.blur();
        drag(e, 'move');
      });
      return el;
    }
    function linkClick(id) {
      if (!thrA) { thrA = id; paintThrUI(); return; }
      if (thrA === id) { thrA = null; paintThrUI(); return; }
      const a = thrA, b = id, doc = D(); thrA = null;
      if (!doc.threads.some((t) => t.c === thr && ((t.a === a && t.b === b) || (t.a === b && t.b === a)))) { doc.threads.push({ id: uid(), a, b, c: thr }); changed(); rustle(0.12, 4200); }
      drawThreads(); paintThrUI();
    }
    function paintThrUI() {
      th.querySelectorAll('button').forEach((b, i) => b.classList.toggle('on', Object.keys(THR)[i] === thr));
      view.classList.toggle('linking', !!thr);
      Object.keys(EL).forEach((id) => EL[id].classList.toggle('pick', id === thrA));
      hint.textContent = thr ? (thrA ? THR[thr][1] + ' нитка: теперь нажми второй листочек. Нажми на пустую доску — отмена.' : THR[thr][1] + ' нитка: нажми первый листочек. Нажми ту же кнопку ещё раз — выйти.')
        : (o.hint || 'Тяни доску мышкой, колёсико — приблизить. Двойной щелчок по доске — новый листочек. Листочек тянется за любое место, размер — за уголок. Нажми на листочек — писать. Нажми на нитку — снять её.');
    }
    // перерисовать по данным (после чужих правок): листочек, в котором печатают, не трогаем
    function refresh() {
      const doc = D(), ids = new Set(doc.notes.map((n) => n.id));
      Object.keys(EL).forEach((id) => { if (!ids.has(id)) { if (EL[id].contains(document.activeElement)) return; EL[id].remove(); delete EL[id]; } });
      doc.notes.forEach((n) => { if (!EL[n.id]) noteEl(n); else EL[n.id].__sync(); });
      const act = document.activeElement, order = doc.notes.map((n) => EL[n.id]).filter(Boolean);
      const cur = [...world.children].filter((e) => e.classList && e.classList.contains('bd-n') && !e.classList.contains('gone'));
      if (order.some((e, i) => cur[i] !== e)) { order.forEach((e) => { if (!e.contains(act)) world.appendChild(e); }); world.appendChild(svg); }
      drawThreads(); paintThrUI();
    }
    D().notes.forEach(noteEl);
    drawThreads(); paintThrUI();
    requestAnimationFrame(applyV);
    return { refresh, view, hint, fit: fitAll };
  }
  return { W0, H0, PAPER, THR, COVER, LIMIT, uid, clone, fixBoard, diff, apply, mountBook, mountBoard, normShelf, cloneShelf, pack, sizeOf, shelfT, shelfSig, mergeShelf, merge3, adopt, skel, clean, inkFix, zEnc, zDec };
})();
