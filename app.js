const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = matchMedia('(pointer: fine)').matches;
const fmt = (n, d = 0) => n.toLocaleString('cs-CZ', {minimumFractionDigits: d, maximumFractionDigits: d});
const price = n => fmt(n, n >= 1000 ? 0 : 2);
const pct = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n), 1) + ' %';
// shortcut: chybějící prvek vrátí prázdný div, takže moduly jiných stránek tiše nic nedělají
const $ = s => document.querySelector(s) || document.createElement('div');
const ROOT = document.body.dataset.root || '';
const RUNCOL = ['#c6ff3d', '#19e3a5', '#5fb8ff', '#ff9f5a', '#d58bff'];
const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
const when = (s, iv) => new Date(s + 'Z').toLocaleString('cs-CZ', iv === '1h'
  ? {timeZone: 'UTC', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit'}
  : {timeZone: 'UTC', day: 'numeric', month: 'numeric', year: 'numeric'});

/* ---------- data z Kronosu (data/forecasts.json zapisuje scripts/predict.py) ---------- */
const DATA = fetch(ROOT + 'data/forecasts.json').then(r => r.json());
const JOURNAL = fetch(ROOT + 'data/journal.json').then(r => r.json()).catch(() => []);

// souhrn jednoho trhu: dopředná předpověď a zpětný test
function summary(m) {
  const c = m.candles.ohlc, s = m.backtest.start;
  const fwEnds = m.forward.runs.map(r => r.at(-1)), btEnds = m.backtest.runs.map(r => r.at(-1));
  const last = m.forward.last_close, btFrom = c[s - 1][3], btReal = c.at(-1)[3], btMean = mean(btEnds);
  return {
    last, fwMean: mean(fwEnds), fwMin: Math.min(...fwEnds), fwMax: Math.max(...fwEnds),
    fwChg: (mean(fwEnds) / last - 1) * 100,
    btFrom, btReal, btMean, btMin: Math.min(...btEnds), btMax: Math.max(...btEnds),
    btRealChg: (btReal / btFrom - 1) * 100, btMeanChg: (btMean / btFrom - 1) * 100,
    btHit: Math.sign(btMean - btFrom) === Math.sign(btReal - btFrom),
    btErr: Math.abs(btMean - btReal) / btReal * 100,
    btInside: btReal >= Math.min(...btEnds) && btReal <= Math.max(...btEnds)
  };
}
// self-check: souhrn na umělém trhu
(() => {
  const m = {candles: {ohlc: [[1, 1, 1, 100], [1, 1, 1, 110]]}, backtest: {start: 1, runs: [[105], [115]]}, forward: {last_close: 110, runs: [[120], [100]]}};
  const s = summary(m);
  console.assert(s.btHit && s.btInside && s.btMean === 110 && s.fwMean === 110 && s.fwChg === 0, 'summary() nesedí');
})();

/* ---------- svíčkový graf v SVG ---------- */
// mode 'forward': svíčky + běhy do budoucna; 'backtest': svíčky do startu, realita odkrytá podle opts.reveal (0–1)
function drawChart(box, m, opts = {}) {
  const {mode = 'forward', reveal = 1, runs = true, band = true, avg = true, kronos = true, from = 0} = opts;
  const W = 1000, H = 430, L = 8, R = 74, T = 14, B = 30;
  const c = m.candles.ohlc, t = m.candles.t, ahead = m.ahead;
  let candles, fut, futT, base;
  if (mode === 'forward') {
    candles = c.slice(from); fut = m.forward.runs; futT = m.forward.t; base = c.length - 1 - from;
  } else {
    const s = m.backtest.start;
    const shown = Math.round(ahead * reveal);
    candles = c.slice(from, s + shown); fut = m.backtest.runs; futT = t.slice(s); base = s - 1 - from;
  }
  const n = base + 1 + ahead; // počet slotů na ose x
  const vals = candles.flatMap(k => [k[1], k[2]]);
  if (mode === 'backtest') vals.push(...c.slice(m.backtest.start).flatMap(k => [k[1], k[2]]));
  if (kronos) vals.push(...fut.flat());
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * .06; lo -= pad; hi += pad;
  const x = i => L + (i + .5) * (W - L - R) / n, y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const cw = Math.max(1.2, (W - L - R) / n * .62);
  let g = '<g class="grid">';
  for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4; g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text class="ax" x="${W - R + 8}" y="${y(v) + 4}">${price(v)}</text>`; }
  g += '</g>';
  const tl = mode === 'forward' ? t.slice(from) : t.slice(from, m.backtest.start);
  const ticks = [0, Math.round(base / 2), base].map(i => `<text class="ax" x="${x(i)}" y="${H - 8}" text-anchor="${i ? 'middle' : 'start'}">${when(tl[i], m.interval)}</text>`).join('');
  const futEnd = futT.at(-1);
  g += ticks + `<text class="ax" x="${x(n - 1)}" y="${H - 8}" text-anchor="end">${when(futEnd, m.interval)}</text>`;
  // zóna předpovědi
  const zx = x(base + .5);
  g += `<rect class="${mode === 'backtest' ? 'hide' : ''}" x="${zx}" y="${T}" width="${W - R - zx}" height="${H - T - B}" fill="${mode === 'forward' ? 'rgba(47,107,255,.07)' : ''}" rx="10"/>`;
  if (mode === 'backtest' && reveal < 1) g += `<text class="q" x="${(zx + W - R) / 2 + (W - R - zx) * reveal / 2}" y="${(T + H - B) / 2 + 22}" text-anchor="middle">?</text>`;
  g += `<line class="now" x1="${zx}" x2="${zx}" y1="${T}" y2="${H - B}"/>`;
  // svíčky
  g += candles.map((k, i) => {
    const [o, h, l, cl] = k, col = cl >= o ? '#19e3a5' : '#ff4d5e', yt = y(Math.max(o, cl)), hh = Math.max(1, Math.abs(y(o) - y(cl)));
    return `<line class="wick" stroke="${col}" x1="${x(i)}" x2="${x(i)}" y1="${y(h)}" y2="${y(l)}"/><rect fill="${col}" x="${x(i) - cw / 2}" y="${yt}" width="${cw}" height="${hh}" rx="1"/>`;
  }).join('');
  // běhy Kronosu
  if (kronos) {
    const start = mode === 'forward' ? c.at(-1)[3] : c[m.backtest.start - 1][3];
    const pts = r => [[base, start], ...r.map((v, i) => [base + 1 + i, v])];
    const line = r => 'M' + pts(r).map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L');
    if (band) {
      const mx = fut[0].map((_, i) => Math.max(...fut.map(r => r[i]))), mn = fut[0].map((_, i) => Math.min(...fut.map(r => r[i])));
      g += `<path class="band" d="${line(mx)}L${pts(mn).reverse().map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L')}Z"/>`;
    }
    if (runs) g += fut.map((r, k) => `<path class="run" stroke="${RUNCOL[k % 5]}" d="${line(r)}"/>`).join('');
    if (avg) g += `<path class="mean" d="${line(fut[0].map((_, i) => mean(fut.map(r => r[i]))))}"/>`;
  }
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Svíčkový graf ${m.name} s předpovědí Kronos">${g}<line class="cross" stroke="rgba(255,255,255,.35)" y1="${T}" y2="${H - B}" x1="-10" x2="-10"/></svg><div class="tip"></div>`;
  // tooltip
  const svg = box.querySelector('svg'), tip = box.querySelector('.tip'), cross = svg.querySelector('.cross');
  svg.addEventListener('pointermove', e => {
    const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.floor((sx - L) / ((W - L - R) / n))));
    let html;
    if (i < candles.length && (mode === 'forward' || i <= base || reveal > 0)) {
      const k = candles[i], ts = (mode === 'forward' ? t.slice(from) : t.slice(from))[i];
      html = `<b>${when(ts, m.interval)}</b><br>Otevření ${price(k[0])} · Max ${price(k[1])}<br>Min ${price(k[2])} · <b>Zavření ${price(k[3])}</b>`;
    } else if (i > base && kronos) {
      const j = i - base - 1, v = fut.map(r => r[j]);
      html = `<b>${when(futT[j], m.interval)}</b> · Kronos<br>průměr ${price(mean(v))}<br>rozpětí ${price(Math.min(...v))} – ${price(Math.max(...v))}`;
    } else html = '<b>Schované</b><br>tady je budoucnost';
    tip.innerHTML = html; tip.style.opacity = 1;
    tip.style.left = Math.min(r.width - 90, Math.max(90, e.clientX - r.left)) + 'px'; tip.style.top = (e.clientY - r.top) + 'px';
    cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i));
  });
  svg.addEventListener('pointerleave', () => { tip.style.opacity = 0; cross.setAttribute('x1', -10); cross.setAttribute('x2', -10); });
}

// malý sparkline pro karty a hero
function spark(m, w = 300, h = 60) {
  const cl = m.candles.ohlc.map(k => k[3]).slice(-60), fw = m.forward.runs.map(r => r.slice(0, 24));
  const all = [...cl, ...fw.flat()], lo = Math.min(...all), hi = Math.max(...all), n = cl.length + 24;
  const x = i => i / (n - 1) * w, y = v => h - (v - lo) / (hi - lo || 1) * h;
  const p = cl.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L');
  const runs = fw.map((r, k) => `<path d="M${x(cl.length - 1)},${y(cl.at(-1))}L${r.map((v, i) => `${x(cl.length + i).toFixed(1)},${y(v).toFixed(1)}`).join('L')}" stroke="${RUNCOL[k]}" stroke-width="1.5" fill="none" opacity=".8"/>`).join('');
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="M${p}" stroke="currentColor" stroke-width="2" fill="none"/>${runs}</svg>`;
}

/* ---------- kawai: blur-in po písmenkách ---------- */
document.querySelectorAll('.split').forEach(el => {
  el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
  let i = 0;
  const wrap = node => [...node.childNodes].forEach(ch => {
    if (ch.nodeType !== 3) return wrap(ch);
    const frag = document.createDocumentFragment();
    ch.textContent.split(/(\s+)/).forEach(part => {
      if (!part) return;
      if (/^\s+$/.test(part)) { frag.append(part.includes(' ') ? ' ' : ' '); return; }
      const w = document.createElement('span'); w.className = 'w'; w.setAttribute('aria-hidden', 'true');
      [...part].forEach(c => { const s = document.createElement('span'); s.className = 'c'; s.style.setProperty('--i', i++); s.textContent = c; w.append(s); });
      frag.append(w);
    });
    ch.replaceWith(frag);
  });
  wrap(el);
});

/* ---------- kawai: typewriter ---------- */
(function typer() {
  const el = $('#typed'); if (!el.isConnected) return;
  const WORDS = (el.dataset.words || '').split('|');
  if (RM) { el.textContent = WORDS[0]; return; }
  let w = 0, n = 0, del = false;
  (function tick() {
    const word = WORDS[w]; n += del ? -1 : 1; el.textContent = word.slice(0, n);
    let wait = del ? 35 : 70;
    if (!del && n === word.length) { del = true; wait = 1700; } else if (del && n === 0) { del = false; w = (w + 1) % WORDS.length; wait = 300; }
    setTimeout(tick, wait);
  })();
})();

/* ---------- kawai: shuffle / binary decode čísel ---------- */
function shuffle(el) {
  const final = el.dataset.final ?? (el.dataset.final = el.textContent);
  if (RM) return;
  const G = el.hasAttribute('data-binary') ? '01' : '0123456789#%@&*+=';
  const start = performance.now(), dur = 1100;
  const tick = now => {
    const p = Math.min(1, (now - start) / dur), keep = Math.floor(p * final.length);
    el.textContent = [...final].map((c, k) => k < keep || /[\s.,%−+]/.test(c) ? c : G[Math.random() * G.length | 0]).join('');
    if (p < 1) requestAnimationFrame(tick); else el.textContent = final;
  };
  requestAnimationFrame(tick);
}

/* ---------- objevení při scrollu ---------- */
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return;
  const t = e.target;
  t.classList.add('in', 'go');
  t.querySelectorAll('[data-shuffle]').forEach(shuffle);
  if (t.matches('[data-shuffle]')) shuffle(t);
  io.unobserve(t);
}), {threshold: .15});
const observe = root => root.querySelectorAll('.reveal,.split,.block,[data-shuffle]').forEach(el => io.observe(el));
observe(document);
document.querySelectorAll('[data-auto]').forEach(e => e.classList.add('go'));

/* ---------- progress čtení + parallax blobů ---------- */
const blobs = [...document.querySelectorAll('.blob')];
let ticking = false;
addEventListener('scroll', () => {
  if (ticking) return; ticking = true;
  requestAnimationFrame(() => {
    const max = document.documentElement.scrollHeight - innerHeight;
    $('#progress').style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    if (!RM) blobs.forEach(b => { const r = b.parentElement.getBoundingClientRect(); b.style.transform = `translateY(${r.top * +b.dataset.speed}px)`; });
    ticking = false;
  });
}, {passive: true});

/* ---------- světlo za kurzorem, magnetická tlačítka, 3D tilt + spotlight ---------- */
function interactive(root = document) {
  if (!FINE || RM) return;
  root.querySelectorAll('.mag').forEach(b => {
    b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .3}px,${(e.clientY - r.top - r.height / 2) * .4}px)`; });
    b.addEventListener('pointerleave', () => { b.style.transform = ''; });
  });
  root.querySelectorAll('.tilt').forEach(c => {
    c.addEventListener('pointermove', e => {
      const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      c.style.setProperty('--x', x + 'px'); c.style.setProperty('--y', y + 'px');
      c.style.transform = `rotateX(${(y / r.height - .5) * -10}deg) rotateY(${(x / r.width - .5) * 12}deg) translateY(-4px)`;
    });
    c.addEventListener('pointerleave', () => { c.style.transform = ''; });
  });
}
if (FINE && !RM) addEventListener('pointermove', e => { $('#glow').style.transform = `translate(${e.clientX}px,${e.clientY}px)`; });
interactive();

/* ---------- částice: konfety + jiskry po kliknutí (originkit Click Effects / Coinburst) ---------- */
const FX = [];
let fxRun = false;
const COLS = ['#c6ff3d', '#19e3a5', '#2f6bff', '#ff6a1a', '#ffffff'];
function fxLoop() {
  const c = $('#confetti'); if (!c.getContext) return;
  const ctx = c.getContext('2d');
  if (c.width !== innerWidth || c.height !== innerHeight) { c.width = innerWidth; c.height = innerHeight; }
  ctx.clearRect(0, 0, c.width, c.height);
  for (let i = FX.length - 1; i >= 0; i--) {
    const p = FX[i];
    p.vy += p.g; p.vx *= p.drag; p.vy *= p.drag; p.x += p.vx; p.y += p.vy; p.life -= p.decay; p.r += p.vr;
    if (p.life <= 0 || p.y > c.height + 30) { FX.splice(i, 1); continue; }
    ctx.globalAlpha = Math.min(1, p.life); ctx.fillStyle = p.c;
    if (p.kind === 'conf') { ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore(); }
    else if (p.kind === 'candle') { ctx.fillRect(p.x - 2, p.y - p.s, 4, p.s * 2); ctx.fillRect(p.x - .5, p.y - p.s * 1.6, 1, p.s * 3.2); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.s * p.life, 0, 7); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  if (FX.length) requestAnimationFrame(fxLoop); else fxRun = false;
}
function emit(list) {
  if (RM) return;
  FX.push(...list); if (FX.length > 900) FX.splice(0, FX.length - 900);
  if (!fxRun) { fxRun = true; requestAnimationFrame(fxLoop); }
}
const part = o => ({vx: 0, vy: 0, g: 0, drag: 1, life: 1, decay: .02, r: 0, vr: 0, s: 3, kind: 'dot', c: COLS[Math.random() * 5 | 0], ...o});
function confetti(x = innerWidth / 2, y = innerHeight / 2) {
  emit(Array.from({length: 150}, (_, i) => part({x, y, kind: i % 3 ? 'conf' : 'candle', c: i % 3 ? COLS[i % 5] : (i % 2 ? '#19e3a5' : '#ff4d5e'), vx: (Math.random() - .5) * 16, vy: -Math.random() * 16 - 4, g: .45, drag: .99, decay: .006, r: Math.random() * 6.3, vr: (Math.random() - .5) * .4, s: 6 + Math.random() * 6})));
}
function burst(x, y, n = 12, speed = 4.5) {
  emit(Array.from({length: n}, (_, i) => { const a = i / n * 6.283 + Math.random() * .3, v = speed * (.6 + Math.random() * .6); return part({x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, drag: .92, decay: .035, s: 2.6, c: COLS[i % 4]}); }));
}
addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' || e.isPrimary) burst(e.clientX, e.clientY); }, {passive: true});
document.querySelectorAll('[data-confetti]').forEach(b => b.addEventListener('click', e => confetti(e.clientX, e.clientY)));
$('#share').addEventListener('click', async e => {
  confetti(e.clientX, e.clientY);
  const url = location.href.split('#')[0];
  try {
    if (navigator.share) { await navigator.share({title: document.title, url}); $('#shared').textContent = '🎉 Díky za sdílení!'; }
    else { await navigator.clipboard.writeText(url); $('#shared').textContent = '✓ Odkaz zkopírován, pošli ho dál!'; }
  } catch { $('#shared').textContent = url; }
});
/* vlna po kliknutí na tlačítko (21st ripple) */
document.addEventListener('pointerdown', e => {
  const b = e.target.closest('.btn'); if (!b || RM) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height), s = document.createElement('span');
  s.className = 'rip'; s.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
  b.append(s); setTimeout(() => s.remove(), 700);
});

/* ---------- pomocník: canvas s DPR, běží jen když je vidět ---------- */
function loop(canvas, draw) {
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, vis = false, raf = 0;
  const fit = () => {
    const d = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth; h = canvas.clientHeight;
    canvas.width = w * d; canvas.height = h * d; ctx.setTransform(d, 0, 0, d, 0, 0);
    if (RM || !vis) draw(ctx, w, h, 0);
  };
  const frame = t => { draw(ctx, w, h, t); if (vis && !RM) raf = requestAnimationFrame(frame); };
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; cancelAnimationFrame(raf); if (vis && !RM) raf = requestAnimationFrame(frame); }).observe(canvas);
  return {redraw: () => draw(ctx, w, h, performance.now())};
}

/* ---------- 21st Interactive Contour Lines: vrstevnice v hero reagují na myš ---------- */
(function contour() {
  const c = $('#contour');
  const gl = c.getContext && c.getContext('webgl', {antialias: false, alpha: false});
  if (!gl) return; // zůstane CSS gradient
  const vs = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
  const fs = `precision mediump float;uniform vec2 r;uniform float t;uniform vec2 m;
  float h(vec2 p){return sin(p.x*1.3+t*.15)*cos(p.y*1.1-t*.12)+.6*sin(p.x*.6-p.y*.9+t*.1)+.35*cos(length(p-vec2(1.,.3))*2.4-t*.3);}
  void main(){vec2 uv=(gl_FragCoord.xy-.5*r)/r.y;vec2 p=uv*3.2;
    vec2 d=p-m*vec2(3.2*r.x/r.y,3.2);float bump=1.4*exp(-dot(d,d)*.9);
    float v=h(p)+bump;float f=fract(v*4.);float line=smoothstep(.0,.06,f)*smoothstep(.16,.08,f);
    float glow=exp(-dot(d,d)*.6);
    vec3 base=mix(vec3(.01,.09,.1),vec3(.03,.22,.2),.5+.5*v*.5);
    vec3 col=mix(vec3(.18,.42,1.),vec3(.78,1.,.24),smoothstep(-1.,1.6,v));
    vec3 c=base+col*line*(.35+glow*.9);
    c*=smoothstep(1.9,.3,length(uv*vec2(.6,1.)));
    gl_FragColor=vec4(c,1.);}`;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uR = gl.getUniformLocation(pr, 'r'), uT = gl.getUniformLocation(pr, 't'), uM = gl.getUniformLocation(pr, 'm');
  const mouse = {x: .2, y: .1, tx: .2, ty: .1};
  addEventListener('pointermove', e => { mouse.tx = e.clientX / innerWidth - .5; mouse.ty = .5 - e.clientY / innerHeight; });
  let vis = true;
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; if (vis && !RM) requestAnimationFrame(f); }).observe(c);
  const fit = () => { c.width = c.clientWidth * .7; c.height = c.clientHeight * .7; gl.viewport(0, 0, c.width, c.height); };
  new ResizeObserver(() => { fit(); f(performance.now()); }).observe(c);
  function f(now) {
    mouse.x += (mouse.tx - mouse.x) * .05; mouse.y += (mouse.ty - mouse.y) * .05;
    gl.uniform2f(uR, c.width, c.height); gl.uniform1f(uT, RM ? 8 : now / 1000); gl.uniform2f(uM, mouse.x, mouse.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (vis && !RM) requestAnimationFrame(f);
  }
  fit(); requestAnimationFrame(f);
})();

/* ---------- úvod: hero karta se svítícími drahami (supahero Unified Logistics), statistiky, marquee, mini grafy ---------- */
DATA.then(d => {
  const by = Object.fromEntries(d.markets.map(m => [m.id, m]));
  const upd = when(d.updated, '1h');
  document.querySelectorAll('[data-updated]').forEach(e => { e.textContent = upd; });
  // hero karta
  const tr = $('#trail');
  if (tr.isConnected && by.btc) {
    const m = by.btc, s = summary(m), W = 500, H = 430;
    const cl = m.candles.ohlc.map(k => k[3]).slice(-72), runs = m.forward.runs;
    const all = [...cl, ...runs.flat()], lo = Math.min(...all), hi = Math.max(...all), n = cl.length + m.ahead;
    const x = i => 24 + i / (n - 1) * (W - 48), y = v => 70 + (hi - v) / (hi - lo) * (H - 130);
    const hist = cl.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L');
    const paths = runs.map((r, k) => {
      const pts = [[cl.length - 1, cl.at(-1)], ...r.map((v, i) => [cl.length + i, v])];
      let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(x(pts[i][0]) - x(pts[i - 1][0]), y(pts[i][1]) - y(pts[i - 1][1]));
      return `<path class="run" style="--len:${Math.ceil(len)};animation-delay:${.6 + k * .25}s;color:${RUNCOL[k]}" d="M${pts.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('L')}" stroke="${RUNCOL[k]}" stroke-width="2.2" fill="none"/>`;
    }).join('');
    tr.innerHTML = `<div class="tag"><span>Bitcoin · příštích ${m.ahead} h</span><b class="${s.fwChg >= 0 ? 'up' : 'down'}" data-shuffle>${pct(s.fwChg)}</b></div>
      <svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><line x1="${x(cl.length - 1)}" x2="${x(cl.length - 1)}" y1="60" y2="${H - 50}" stroke="rgba(198,255,61,.5)" stroke-dasharray="4 4"/>
      <path d="M${hist}" stroke="#eafff4" stroke-width="2" fill="none" opacity=".85"/>${paths}
      <circle cx="${x(cl.length - 1)}" cy="${y(cl.at(-1))}" r="5" fill="#c6ff3d"><animate attributeName="r" values="5;9;5" dur="1.6s" repeatCount="indefinite"/></circle></svg>
      <div class="foot">${d.runs} běhů Kronos-small z posledních ${d.lookback} hodinových svíček · ${upd} UTC · papírově</div>`;
    tr.setAttribute('aria-label', `Bitcoin: Kronos v průměru ${d.runs} běhů čeká ${pct(s.fwChg)} za ${m.ahead} hodin. Jen ukázka, ne rada.`);
    observe(tr);
  }
  // statistiky v hero
  $('#stats').innerHTML = [
    [d.markets.length, 'trhů, na které Kronos každý den kouká'],
    [d.runs + '×', 'předpověď pro každý trh, pokaždé jiná cesta'],
    [fmt(d.lookback), 'svíček čte model, než předpoví další'],
    [fmt(d.markets.filter(m => summary(m).btHit).length) + '/' + d.markets.length, 'trefený směr v posledním zpětném testu']
  ].map(([v, t]) => `<div class="stat reveal"><b class="num" data-shuffle>${v}</b><span>${t}</span></div>`).join('');
  observe($('#stats'));
  // marquee s živými čísly
  const items = d.markets.map(m => { const s = summary(m); return `${m.name} ${s.fwChg >= 0 ? '📈' : '📉'} ${pct(s.fwChg)}`; });
  const mq = (id, arr) => { const h = arr.map(x => `<span>${x}</span><span>✦</span>`).join(''); $(id).innerHTML = h + h; };
  mq('#mq1', items);
  mq('#mq2', ['🕯️ svíčka = token', '🎲 každý běh jiná cesta', '🧪 jen papírově', '🔁 obnova každý den', '🧠 Kronos-small, MIT', '📊 předpověď vs realita']);
  // mini grafy v kartách
  document.querySelectorAll('[data-spark]').forEach(el => { const m = by[el.dataset.spark]; if (m) el.innerHTML = spark(m); });
});

/* ---------- Předpověď: hlavní graf ---------- */
(function forecast() {
  const box = $('#chart'); if (!box.isConnected || box.dataset.mode === 'backtest') return;
  DATA.then(d => {
    let cur = d.markets[0];
    const opt = {runs: true, band: true, avg: true};
    const tabs = $('#tabs');
    tabs.innerHTML = d.markets.map((m, i) => `<button type="button" data-i="${i}" aria-pressed="${i === 0}">${m.name}<small>${m.interval === '1h' ? 'hodiny' : 'dny'}</small></button>`).join('');
    const render = () => {
      drawChart(box, cur, {mode: 'forward', ...opt, from: Math.max(0, cur.candles.ohlc.length - 100)});
      const s = summary(cur), unit = cur.interval === '1h' ? 'hodin' : 'obchodních dní';
      $('#k1').textContent = price(s.last); $('#k2').textContent = price(s.fwMean);
      $('#k3').textContent = pct(s.fwChg); $('#k3').className = s.fwChg >= 0 ? 'up' : 'down';
      $('#k4').textContent = `${price(s.fwMin)} – ${price(s.fwMax)}`;
      ['#k1', '#k2', '#k3'].forEach(k => shuffle($(k)));
      document.querySelectorAll('.kpi b').forEach(b => delete b.dataset.final);
      const spread = (s.fwMax - s.fwMin) / s.last * 100;
      $('#say').innerHTML = `Za <b>${cur.ahead} ${unit}</b> končí ${d.runs} běhů Kronosu pro <b>${cur.name}</b> mezi <b>${price(s.fwMin)}</b> a <b>${price(s.fwMax)}</b>. Rozptyl běhů je <b>${fmt(spread, 1)} %</b> ceny: ${spread > 15 ? 'model si je hodně nejistý.' : spread > 6 ? 'model si není moc jistý.' : 'běhy se docela shodují, ale shoda není jistota.'} Kronos vidí jen svíčky, ne zprávy, výsledky firem ani nic dalšího.`;
    };
    tabs.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      cur = d.markets[+b.dataset.i];
      tabs.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
      render();
    });
    document.querySelectorAll('[data-opt]').forEach(b => b.addEventListener('click', () => {
      opt[b.dataset.opt] = !opt[b.dataset.opt]; b.setAttribute('aria-pressed', opt[b.dataset.opt]); render();
    }));
    $('#replay').addEventListener('click', e => { burst(e.clientX, e.clientY, 24, 6); box.classList.remove('play'); void box.offsetWidth; render(); box.classList.add('play'); });
    render();
  });
})();

/* ---------- Hra: Ty vs Kronos ---------- */
(function game() {
  const box = $('#gchart'); if (!box.isConnected) return;
  const KEY = 'kronosScore';
  let score; try { score = JSON.parse(localStorage.getItem(KEY)) || {you: 0, kronos: 0, rounds: 0}; } catch { score = {you: 0, kronos: 0, rounds: 0}; }
  const paint = () => { $('#sYou').textContent = score.you; $('#sKr').textContent = score.kronos; $('#sRounds').textContent = `odehraná kola: ${score.rounds}`; };
  DATA.then(d => {
    let i = 0, guessed = null;
    const markets = d.markets;
    const show = reveal => drawChart(box, markets[i], {mode: 'backtest', reveal, kronos: guessed !== null, band: true, from: Math.max(0, markets[i].backtest.start - 90)});
    const round = () => {
      guessed = null; const m = markets[i];
      $('#gname').textContent = `${m.name} · ${m.interval === '1h' ? 'hodinové' : 'denní'} svíčky`;
      $('#gq').textContent = `Půjde ${m.name} za dalších ${m.ahead} ${m.interval === '1h' ? 'hodin' : 'obchodních dní'} nahoru, nebo dolů?`;
      $('#verdict').textContent = ''; $('#slider').value = 0; $('#slider').disabled = true;
      document.querySelectorAll('[data-guess]').forEach(b => { b.disabled = false; });
      $('#gnext').hidden = true;
      show(0);
    };
    document.querySelectorAll('[data-guess]').forEach(b => b.addEventListener('click', e => {
      if (guessed !== null) return;
      guessed = b.dataset.guess === 'up';
      document.querySelectorAll('[data-guess]').forEach(x => { x.disabled = true; });
      const s = summary(markets[i]), realUp = s.btReal > s.btFrom, krUp = s.btMean > s.btFrom;
      // odkrytí reality animací
      const t0 = performance.now(), dur = RM ? 0 : 1800;
      (function step(now) {
        const p = dur ? Math.min(1, (now - t0) / dur) : 1;
        show(p); $('#slider').value = p * 100;
        if (p < 1) return requestAnimationFrame(step);
        $('#slider').disabled = false;
        const you = guessed === realUp, kr = krUp === realUp;
        score.you += you; score.kronos += kr; score.rounds++;
        try { localStorage.setItem(KEY, JSON.stringify(score)); } catch {}
        paint();
        $('#verdict').innerHTML = `Realita: <span class="${realUp ? 'up' : 'down'}">${realUp ? '📈 nahoru' : '📉 dolů'} ${pct(s.btRealChg)}</span>. Ty ${you ? '✓ trefa' : '✗ vedle'}, Kronos ${kr ? '✓ trefa' : '✗ vedle'} (průměr běhů ${pct(s.btMeanChg)}).`;
        if (you && !kr) confetti(e.clientX, e.clientY); else burst(e.clientX, e.clientY, 30, 7);
        $('#gnext').hidden = false;
      })(t0);
    }));
    $('#slider').addEventListener('input', e => show(e.target.value / 100));
    $('#gnext').addEventListener('click', () => { i = (i + 1) % markets.length; round(); });
    $('#greset').addEventListener('click', () => { score = {you: 0, kronos: 0, rounds: 0}; try { localStorage.removeItem(KEY); } catch {} paint(); });
    paint(); round();
  });
})();

/* ---------- Realita: zpětný test + papírový deník ---------- */
(function reality() {
  const tb = $('#bt'); if (!tb.isConnected) return;
  Promise.all([DATA, JOURNAL]).then(([d, j]) => {
    const by = Object.fromEntries(d.markets.map(m => [m.id, m]));
    const rows = d.markets.map(m => ({m, s: summary(m)}));
    tb.innerHTML = rows.map(({m, s}) => `<tr><td><b>${m.name}</b><br><small class="updated">${m.ahead} ${m.interval === '1h' ? 'h' : 'dní'}</small></td>
      <td class="r num">${price(s.btFrom)}</td><td class="r num ${s.btRealChg >= 0 ? 'up' : 'down'}">${price(s.btReal)}<br><small>${pct(s.btRealChg)}</small></td>
      <td class="r num ${s.btMeanChg >= 0 ? 'up' : 'down'}">${price(s.btMean)}<br><small>${pct(s.btMeanChg)}</small></td>
      <td class="r num">${fmt(s.btErr, 1)} %</td>
      <td><span class="pill ${s.btHit ? 'ok' : 'no'}">${s.btHit ? '✓ směr' : '✗ směr'}</span> <span class="pill ${s.btInside ? 'ok' : 'no'}">${s.btInside ? '✓ v rozpětí' : '✗ mimo rozpětí'}</span></td></tr>`).join('');
    const hits = rows.filter(r => r.s.btHit).length, inside = rows.filter(r => r.s.btInside).length;
    $('#r1').textContent = `${hits}/${rows.length}`; $('#r2').textContent = `${inside}/${rows.length}`;
    $('#r3').textContent = fmt(mean(rows.map(r => r.s.btErr)), 1) + ' %';
    // graf zpětného testu
    const box = $('#chart');
    let cur = d.markets[0];
    const draw = () => drawChart(box, cur, {mode: 'backtest', reveal: 1, from: Math.max(0, cur.backtest.start - 90)});
    $('#tabs').innerHTML = d.markets.map((m, i) => `<button type="button" data-i="${i}" aria-pressed="${i === 0}">${m.name}</button>`).join('');
    $('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cur = d.markets[+b.dataset.i]; $('#tabs').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); draw(); });
    draw();
    // deník
    const done = j.filter(e => e.real_end !== null);
    const jHit = done.filter(e => Math.sign(e.mean_end - e.last_close) === Math.sign(e.real_end - e.last_close)).length;
    $('#r4').textContent = done.length ? `${jHit}/${done.length}` : '0 zatím';
    $('#journal').innerHTML = j.slice().reverse().map(e => {
      const m = by[e.id], iv = m ? m.interval : '1d', chg = (e.mean_end / e.last_close - 1) * 100;
      let st;
      if (e.real_end === null) st = `<span class="pill wait">⏳ čeká do ${when(e.until, iv)}</span>`;
      else { const ok = Math.sign(e.mean_end - e.last_close) === Math.sign(e.real_end - e.last_close); st = `<span class="pill ${ok ? 'ok' : 'no'}">${ok ? '✓' : '✗'} realita ${price(e.real_end)}</span>`; }
      return `<tr><td>${when(e.made, '1h')}</td><td><b>${m ? m.name : e.id}</b></td><td class="r num">${price(e.last_close)}</td><td class="r num ${chg >= 0 ? 'up' : 'down'}">${price(e.mean_end)}<br><small>${pct(chg)}</small></td><td>${st}</td></tr>`;
    }).join('') || '<tr><td colspan="5">Deník je zatím prázdný.</td></tr>';
  });
})();

/* ---------- originkit Predictive Arc: tečkovaná vlna v hlavičce Reality ---------- */
(function arc() {
  const c = $('#arc'); if (!c.getContext) return;
  loop(c, (ctx, w, h, t) => {
    ctx.clearRect(0, 0, w, h);
    const cols = Math.round(w / 9), rows = 22;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const u = i / cols, v = j / rows;
      const wave = Math.sin(u * 7 + t * .0012) * .5 + Math.sin(u * 13 - t * .0007 + j * .3) * .25;
      const y = h * (.55 + v * .45) - wave * 40 * (1 - v);
      const a = Math.max(0, .9 - v * 1.1) * (.4 + .6 * (wave + .75) / 1.5);
      ctx.fillStyle = u > .62 ? `rgba(47,107,255,${a})` : `rgba(198,255,61,${a})`;
      ctx.fillRect(i * 9, y, 2, 2);
    }
  });
})();

/* ---------- Jak to funguje: scrollytelling svíčka → token → další svíčka → víc cest ---------- */
let stepNow = 0;
(function steps() {
  const lis = [...document.querySelectorAll('#steps li')]; if (!lis.length) return;
  const set = i => { stepNow = i; lis.forEach((l, k) => l.classList.toggle('active', k === i)); $('#stagelabel').textContent = `krok ${i + 1} ze ${lis.length}`; const b = lis[i].querySelector('[data-binary]'); if (b) { delete b.dataset.final; shuffle(b); } };
  // aktivní je krok nejblíž středu obrazovky (IntersectionObserver by při rychlém skoku krok přeskočil)
  const pick = () => {
    const mid = innerHeight / 2;
    const i = lis.reduce((b, l, k) => { const r = l.getBoundingClientRect(), d = Math.abs(r.top + r.height / 2 - mid); return d < b[1] ? [k, d] : b; }, [0, 1e9])[0];
    if (i !== stepNow || !lis[i].classList.contains('active')) set(i);
  };
  addEventListener('scroll', pick, {passive: true});
  set(0); pick();
})();
(function tokenStage() {
  const c = $('#stage'); if (!c.getContext) return;
  let K = Array.from({length: 24}, (_, i) => { const o = 100 + Math.sin(i * .7) * 8 + i * .6, cl = o + Math.sin(i * 1.9) * 5; return [o, Math.max(o, cl) + 3, Math.min(o, cl) - 3, cl]; });
  DATA.then(d => { const m = d.markets[0]; K = m.candles.ohlc.slice(-24); });
  const paths = Array.from({length: 5}, (_, k) => Array.from({length: 8}, (_, i) => (Math.sin(i * .9 + k * 2) * .6 + (k - 2) * .35) * (i + 1) * .5));
  let s = 0, last = 0;
  loop(c, (ctx, w, h, t) => {
    const dt = last ? Math.min(500, t - last) : 16; last = t;
    s += (stepNow - s) * (RM ? 1 : Math.min(1, dt * .004)); // časové tlumení: stejně rychlé při 30 i 120 fps
    ctx.clearRect(0, 0, w, h);
    const n = K.length, lo = Math.min(...K.map(k => k[2])), hi = Math.max(...K.map(k => k[1])), rng = hi - lo || 1;
    const x0 = w * .08, cw = w * .55 / n, y = v => h * .2 + (hi - v) / rng * h * .45;
    const tokenise = Math.min(1, Math.max(0, s - .3));     // krok 2: svíčky → bloky bitů
    const predict = Math.min(1, Math.max(0, s - 1.3));      // krok 3: šipky pozornosti + nová svíčka
    const sample = Math.min(1, Math.max(0, s - 2.3));       // krok 4: víc cest
    K.forEach((k, i) => {
      const [o, hh, l, cl] = k, up = cl >= o, cx = x0 + i * cw + cw / 2;
      ctx.globalAlpha = 1 - tokenise * .65;
      ctx.strokeStyle = ctx.fillStyle = up ? '#19e3a5' : '#ff4d5e';
      ctx.beginPath(); ctx.moveTo(cx, y(hh)); ctx.lineTo(cx, y(l)); ctx.stroke();
      ctx.fillRect(cx - cw * .3, y(Math.max(o, cl)), cw * .6, Math.max(1.5, Math.abs(y(o) - y(cl))));
      if (tokenise > 0) { // token: hrubá část (limetková) + jemná část (modrá)
        ctx.globalAlpha = tokenise;
        const ty = h * .74 + Math.sin(i + t * .002) * 2 * tokenise;
        ctx.fillStyle = '#c6ff3d'; ctx.fillRect(cx - cw * .38, ty, cw * .76, cw * .7);
        ctx.fillStyle = '#2f6bff'; ctx.fillRect(cx - cw * .38, ty + cw * .78, cw * .76, cw * .45);
      }
    });
    ctx.globalAlpha = 1;
    const lx = x0 + n * cw, lastC = K.at(-1)[3];
    if (predict > 0) { // pozornost: oblouky od starších tokenů k dalšímu
      ctx.strokeStyle = `rgba(198,255,61,${.35 * predict})`; ctx.lineWidth = 1;
      for (let i = 0; i < n; i += 2) { const cx = x0 + i * cw + cw / 2; ctx.beginPath(); ctx.moveTo(cx, h * .74); ctx.quadraticCurveTo((cx + lx) / 2, h * (.6 - .1 * (n - i) / n), lx + cw / 2, h * .74); ctx.stroke(); }
      const pulse = RM ? 1 : .7 + .3 * Math.sin(t * .006);
      ctx.fillStyle = `rgba(198,255,61,${predict * pulse})`; ctx.fillRect(lx + cw * .12, h * .74, cw * .76, cw * .7);
      ctx.fillStyle = `rgba(47,107,255,${predict * pulse})`; ctx.fillRect(lx + cw * .12, h * .74 + cw * .78, cw * .76, cw * .45);
      ctx.globalAlpha = predict; ctx.fillStyle = '#fff'; ctx.font = `700 ${Math.max(12, w * .028)}px Satoshi, sans-serif`; ctx.fillText('?', lx + cw * .3, h * .7);
      ctx.globalAlpha = 1;
    }
    if (sample > 0) { // víc vzorkovaných cest
      const sx = lx, sy = y(lastC), step = (w * .9 - sx) / 8;
      paths.forEach((p, k) => {
        ctx.strokeStyle = RUNCOL[k]; ctx.lineWidth = 2; ctx.globalAlpha = sample * .9; ctx.beginPath(); ctx.moveTo(sx, sy);
        const upto = Math.ceil(8 * Math.min(1, sample * 1.2));
        for (let i = 0; i < upto; i++) ctx.lineTo(sx + (i + 1) * step, sy - p[i] * h * .035);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
  });
})();

/* ---------- Návod: kopírování kódu ---------- */
document.querySelectorAll('.copy').forEach(b => b.addEventListener('click', async e => {
  const pre = b.closest('.code').querySelector('pre');
  let ok = false;
  try { await navigator.clipboard.writeText(pre.innerText); ok = true; } catch {
    // záloha, když prohlížeč nepustí Clipboard API: označit text a zkopírovat postaru
    getSelection().selectAllChildren(pre); try { ok = document.execCommand('copy'); } catch {}
  }
  b.textContent = ok ? '✓ Zkopírováno' : 'Označeno, stiskni ⌘C';
  b.classList.add('ok'); burst(e.clientX, e.clientY, 14, 4);
  setTimeout(() => { b.textContent = 'Kopírovat'; b.classList.remove('ok'); }, 1800);
}));

/* ---------- tmavý / světlý režim ---------- */
(function theme() {
  const b = document.querySelector('.theme'); if (!b) return;
  const set = dark => { document.documentElement.classList.toggle('dark', dark); b.textContent = dark ? '☀️' : '🌙'; b.setAttribute('aria-label', dark ? 'Přepnout na světlý režim' : 'Přepnout na tmavý režim'); };
  let dark = false; try { dark = localStorage.getItem('kronosDark') === '1'; } catch {}
  set(dark);
  b.addEventListener('click', () => { dark = !dark; set(dark); b.classList.remove('spin'); void b.offsetWidth; b.classList.add('spin'); try { localStorage.setItem('kronosDark', dark ? '1' : '0'); } catch {} });
})();

/* ---------- menu ☰ ---------- */
(function menu() {
  const b = document.querySelector('.menu-btn'), nav = document.getElementById('nav'); if (!b) return;
  b.addEventListener('click', () => { const o = nav.classList.toggle('open'); b.setAttribute('aria-expanded', o); b.textContent = o ? '✕' : '☰'; });
  addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) b.click(); });
})();

/* ---------- šipky ← → mezi stránkami (ne v polích) ---------- */
addEventListener('keydown', e => {
  if (e.altKey || e.metaKey || e.ctrlKey || e.target.closest('input,textarea,select,[contenteditable]')) return;
  const a = document.querySelector(e.key === 'ArrowRight' ? '[data-key=next]' : e.key === 'ArrowLeft' ? '[data-key=prev]' : null);
  if (a) location.href = a.href;
});
const quiet = vt => vt && [vt.ready, vt.finished, vt.updateCallbackDone].forEach(p => p && p.catch(() => {}));
addEventListener('pageswap', e => quiet(e.viewTransition));
addEventListener('pagereveal', e => quiet(e.viewTransition));

/* ---------- intro: svíčky vyrostou (jen první návštěva v relaci) ---------- */
(function intro() {
  const el = document.getElementById('intro');
  if (!el || !document.documentElement.classList.contains('intro')) { el && el.remove(); return; }
  const n = document.getElementById('introN'), t0 = performance.now(), dur = 1100;
  let done = false;
  const finish = () => {
    if (done) return; done = true;
    try { sessionStorage.setItem('introSeen', '1'); } catch {}
    n.textContent = '100 %'; el.classList.add('out');
    setTimeout(() => { el.remove(); document.documentElement.classList.remove('intro'); }, 700);
  };
  (function tick(now) { if (done) return; const p = Math.min(1, (now - t0) / dur); n.textContent = Math.round((1 - (1 - p) ** 2) * 100) + ' %'; p < 1 ? requestAnimationFrame(tick) : finish(); })(t0);
  el.addEventListener('click', finish);
  addEventListener('keydown', finish, {once: true});
})();

/* ---------- marquee reaguje na rychlost scrollu (21st scroll-velocity) ---------- */
(function velocity() {
  const tracks = [...document.querySelectorAll('.marquee .track')];
  if (!tracks.length || RM) return;
  const st = tracks.map((t, i) => ({t, x: 0, dir: i % 2 ? 1 : -1}));
  let lastY = scrollY, v = 0;
  tracks.forEach(t => { t.style.animation = 'none'; });
  (function f() {
    const dy = scrollY - lastY; lastY = scrollY;
    v += (Math.max(-60, Math.min(60, dy)) - v) * .1;
    for (const o of st) {
      const half = o.t.scrollWidth / 2; if (!half) continue;
      o.x += o.dir * (1.1 + Math.abs(v) * .5);
      if (o.x < -half) o.x += half; if (o.x > 0) o.x -= half;
      o.t.style.transform = `translateX(${o.x}px) skewX(${v * -.35}deg)`;
    }
    requestAnimationFrame(f);
  })();
})();

/* ---------- patička: wordmark se rozsvítí pod myší ---------- */
document.querySelectorAll('.wordmark').forEach(w => w.parentElement.addEventListener('pointermove', e => {
  const r = w.getBoundingClientRect();
  w.style.setProperty('--x', e.clientX - r.left + 'px'); w.style.setProperty('--y', e.clientY - r.top + 'px');
}));
