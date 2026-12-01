// Nav icons that morph into the Sirocco mark on hover.
// Every icon piece is resampled into a ring of points, matched to one piece of the mark
// (bottom petal, S band, top petal), and interpolated point by point while the icon turns once.

const NS = 'http://www.w3.org/2000/svg';
const N = 160;                      // points per ring
const TERRA = [194, 85, 45];        // #C2552D, the mark colour
const DUR_IN = 880, DUR_OUT = 620;  // ms

// which mark piece each icon piece becomes (index in the icon's path order)
// mark pieces: 0 = lensBL (bottom left petal), 1 = band, 2 = lensTR (top right petal)
// a source is a path index, or a synthetic shape: { rect: [x, y, w, h, r] } or { line: [x0, y0, x1, y1, w] }
const PLAN = {
  amplify:   [[0, 0], [{ line: [9.6, 14.6, 14.2, 10, 0.5] }, 1], [1, 2]],   // petals to the corners, the band grows between them
  reserve:   [[0, 2], [1, 1], [2, 0]],                                       // top layer, middle layer, bottom layer
  climb:     [[{ rect: [2, 15.8, 7, 6.2, 1.2] }, 0], [{ rect: [8.5, 9.6, 7.1, 12.4, 1.2] }, 1], [{ rect: [15.1, 3.4, 7, 18.6, 1.6] }, 2]], // one column per step
  portfolio: [[0, 0], [1, 1], [2, 2]],                                       // fan: left, centre, right
};

const ease = {
  inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  inOutQuint: (t) => (t < 0.5 ? 16 * t ** 5 : 1 - Math.pow(-2 * t + 2, 5) / 2),
};
const clamp = (v) => Math.max(0, Math.min(1, v));
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- geometry ----------
function sampleRing(path, root) {
  // points of a path in root (24 x 24) coordinates, evenly spaced along the outline
  const L = path.getTotalLength();
  const m = root.getScreenCTM().inverse().multiply(path.getScreenCTM());
  const pts = [];
  for (let i = 0; i < N; i++) {
    const p = path.getPointAtLength((L * i) / N);
    pts.push([m.a * p.x + m.c * p.y + m.e, m.b * p.x + m.d * p.y + m.f]);
  }
  // consistent winding (clockwise in screen space)
  let area = 0;
  for (let i = 0; i < N; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % N]; area += x0 * y1 - x1 * y0; }
  if (area < 0) pts.reverse();
  return pts;
}
function align(a, b) {
  // rotate ring b so its points sit closest to ring a (least squared distance)
  let best = 0, bestD = Infinity;
  for (let k = 0; k < N; k++) {
    let d = 0;
    for (let i = 0; i < N; i += 4) { const p = a[i], q = b[(i + k) % N]; d += (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2; if (d > bestD) break; }
    if (d < bestD) { bestD = d; best = k; }
  }
  return a.map((_, i) => b[(i + best) % N]);
}
function ringPath(a, b, t) {
  // smooth closed curve through the interpolated points (Catmull Rom to cubic Bezier)
  const P = new Array(N);
  for (let i = 0; i < N; i++) P[i] = [lerp(a[i][0], b[i][0], t), lerp(a[i][1], b[i][1], t)];
  let d = `M${P[0][0].toFixed(3)} ${P[0][1].toFixed(3)}`;
  for (let i = 0; i < N; i++) {
    const p0 = P[(i - 1 + N) % N], p1 = P[i], p2 = P[(i + 1) % N], p3 = P[(i + 2) % N];
    d += `C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(3)} ${(p1[1] + (p2[1] - p0[1]) / 6).toFixed(3)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(3)} ${(p2[1] - (p3[1] - p1[1]) / 6).toFixed(3)} ${p2[0].toFixed(3)} ${p2[1].toFixed(3)}`;
  }
  return d + 'Z';
}
function synthRing(spec) {
  // evenly spaced points on a rounded rectangle or a thin capsule, clockwise
  const pts = [];
  if (spec.rect) {
    const [x, y, w, h, r] = spec.rect;
    const segs = []; // straight runs and quarter arcs
    const P = 2 * (w + h - 4 * r) + 2 * Math.PI * r;
    for (let i = 0; i < N; i++) {
      let d = (P * i) / N;
      const runs = [
        ['l', x + r, y, x + w - r, y], ['a', x + w - r, y + r, -Math.PI / 2], ['l', x + w, y + r, x + w, y + h - r], ['a', x + w - r, y + h - r, 0],
        ['l', x + w - r, y + h, x + r, y + h], ['a', x + r, y + h - r, Math.PI / 2], ['l', x, y + h - r, x, y + r], ['a', x + r, y + r, Math.PI],
      ];
      for (const s of runs) {
        const len = s[0] === 'l' ? Math.hypot(s[3] - s[1], s[4] - s[2]) : (Math.PI / 2) * r;
        if (d <= len) {
          if (s[0] === 'l') { const t = len ? d / len : 0; pts.push([lerp(s[1], s[3], t), lerp(s[2], s[4], t)]); }
          else { const a = s[3] + d / r; pts.push([s[1] + r * Math.cos(a), s[2] + r * Math.sin(a)]); }
          break;
        }
        d -= len;
      }
    }
  } else {
    const [x0, y0, x1, y1, w] = spec.line;
    const L = Math.hypot(x1 - x0, y1 - y0), ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy * w / 2, ny = ux * w / 2;
    for (let i = 0; i < N; i++) {
      const t = i / N, k = t < 0.5 ? t * 2 : 2 - t * 2, side = t < 0.5 ? 1 : -1;
      pts.push([x0 + (x1 - x0) * k + nx * side, y0 + (y1 - y0) * k + ny * side]);
    }
  }
  let area = 0;
  for (let i = 0; i < N; i++) { const [a, b] = pts[i], [c, d] = pts[(i + 1) % N]; area += a * d - c * b; }
  if (area < 0) pts.reverse();
  return pts;
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb = (c) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;

// ---------- mark (target) ----------
async function loadMark() {
  const parts = await (await fetch('assets/mark-parts.json')).json();
  const order = [parts.lensBL, parts.band, parts.lensTR];
  // fit the mark (bbox 19.27,19.36 to 259.11,317.71) into the 24 box, 21.4 high, centred
  const bx = 19.27, by = 19.36, bw = 239.84, bh = 298.35, H = 21.4, s = H / bh;
  const tx = 12 - (bw * s) / 2, ty = 12 - H / 2;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', 24); svg.setAttribute('height', 24);
  svg.style.cssText = 'position:absolute;left:-999px;top:0;';
  document.body.append(svg);
  const rings = order.map((d) => {
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d);
    p.setAttribute('transform', `translate(${tx} ${ty}) scale(${s}) translate(${-bx} ${-by})`);
    svg.append(p); return sampleRing(p, svg);
  });
  const exact = order.map((d) => ({ d, transform: `translate(${tx} ${ty}) scale(${s}) translate(${-bx} ${-by})` }));
  svg.remove();
  return { rings, exact };
}

// ---------- one icon ----------
async function mountIcon(img, mark) {
  const name = img.src.match(/icons\/(\w+)\.svg/)[1];
  const plan = PLAN[name]; if (!plan) return;
  const text = await (await fetch(img.src)).text();
  const holder = document.createElement('span');
  holder.className = 'pill__ic morph';
  holder.innerHTML = text;
  const svg = holder.querySelector('svg');
  svg.removeAttribute('width'); svg.removeAttribute('height');
  svg.setAttribute('aria-hidden', 'true');
  img.replaceWith(holder);

  const src = [...svg.querySelectorAll('path')];
  const srcRings = src.map((p) => sampleRing(p, svg));
  // colours of each source piece (two gradient stops, or a flat fill)
  const stops = src.map((p) => {
    const f = p.getAttribute('fill') || '';
    const id = (f.match(/url\(#([^)]+)\)/) || [])[1];
    if (!id) return [hex(f), hex(f)];
    const st = svg.querySelectorAll(`#${CSS.escape(id)} stop`);
    return [hex(st[0].getAttribute('stop-color')), hex(st[1].getAttribute('stop-color'))];
  });
  const opac = src.map((p) => +(p.getAttribute('opacity') || 1));

  // morph layer: one path + one gradient per plan entry, drawn above the original pieces
  const layer = document.createElementNS(NS, 'g');
  const defs = svg.querySelector('defs') || svg.insertBefore(document.createElementNS(NS, 'defs'), svg.firstChild);
  const pieces = plan.map(([from, to], i) => {
    const synth = typeof from === 'object';
    const ringA = synth ? synthRing(from) : srcRings[from];
    // a synthetic source borrows the colours of the nearest real piece
    const ci = synth ? 0 : from;
    const g = document.createElementNS(NS, 'linearGradient');
    const id = `${name}-m${i}`; g.id = id;
    if (synth && from.rect) {
      // columns cut from one shape share the shape's gradient so the split shows no colour jump
      const sg = svg.querySelector('linearGradient');
      g.setAttribute('gradientUnits', 'userSpaceOnUse');
      g.setAttribute('x1', 2 + 20 * +sg.getAttribute('x1')); g.setAttribute('y1', 2 + 20 * +sg.getAttribute('y1'));
      g.setAttribute('x2', 2 + 20 * +sg.getAttribute('x2')); g.setAttribute('y2', 2 + 20 * +sg.getAttribute('y2'));
    } else { g.setAttribute('x1', '0.15'); g.setAttribute('y1', '0.1'); g.setAttribute('x2', '0.85'); g.setAttribute('y2', '0.9'); }
    g.innerHTML = '<stop/><stop offset="1"/>';
    defs.append(g);
    const p = document.createElementNS(NS, 'path'); p.setAttribute('fill', `url(#${id})`);
    layer.append(p);
    return { from, to, a: ringA, b: align(ringA, mark.rings[to]), el: p, st: g.children, c: stops[ci], op: synth && from.line ? 0 : opac[ci], line: synth && !!from.line };
  });
  const base = document.createElementNS(NS, 'g');
  while (svg.lastChild && svg.lastChild !== defs) base.prepend(svg.lastChild);
  const spin = document.createElementNS(NS, 'g');
  spin.append(base, layer);
  svg.append(spin);
  layer.style.display = 'none';

  // ---------- animation state ----------
  let p = 0, target = 0, last = 0, raf = 0;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  function render() {
    if (p <= 0) { base.style.display = ''; layer.style.display = 'none'; spin.removeAttribute('transform'); return; }
    base.style.display = 'none'; layer.style.display = '';
    const n = pieces.length;
    pieces.forEach((pc, i) => {
      // small stagger between pieces, all finish together at p = 1
      const lag = (i / Math.max(1, n - 1)) * 0.12;
      const t = ease.inOutCubic(clamp((p - lag) / (1 - 0.12)));
      pc.el.setAttribute('d', ringPath(pc.a, pc.b, t));
      pc.st[0].setAttribute('stop-color', rgb(pc.c[0].map((v, k) => lerp(v, TERRA[k], t))));
      pc.st[1].setAttribute('stop-color', rgb(pc.c[1].map((v, k) => lerp(v, TERRA[k], t))));
      pc.el.setAttribute('opacity', pc.line ? clamp(t * 2.5) : lerp(pc.op, 1, t));
    });
    // one full turn, with a soft breath in scale around the middle of the morph
    const r = reduce.matches ? 0 : 360 * ease.inOutQuint(p);
    const s = reduce.matches ? 1 : 1 - 0.14 * Math.sin(Math.PI * p);
    spin.setAttribute('transform', `translate(12 12) rotate(${r.toFixed(2)}) scale(${s.toFixed(4)}) translate(-12 -12)`);
  }
  function tick(now) {
    const dt = last ? now - last : 16; last = now;
    const dur = target > p ? DUR_IN : DUR_OUT;
    p = target > p ? Math.min(target, p + dt / dur) : Math.max(target, p - dt / dur);
    render();
    if (p !== target) raf = requestAnimationFrame(tick); else { raf = 0; last = 0; }
  }
  function go(t) { target = t; if (!raf) { last = 0; raf = requestAnimationFrame(tick); } }
  const host = holder.closest('a, button') || holder;
  host.addEventListener('pointerenter', () => go(1));
  host.addEventListener('pointerleave', () => go(0));
  host.addEventListener('focus', () => go(1));
  host.addEventListener('blur', () => go(0));
  // test hook
  holder._set = (v) => { p = v; target = v; render(); };
}

export async function initNavIcons() {
  const imgs = [...document.querySelectorAll('img.pill__ic')];
  if (!imgs.length) return;
  const mark = await loadMark();
  await Promise.all(imgs.map((img) => (img.complete ? null : new Promise((r) => img.addEventListener('load', r, { once: true })))));
  for (const img of imgs) await mountIcon(img, mark);
}
