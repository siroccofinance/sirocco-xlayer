// Sirocco app front. One page: the market column swaps every box without a page change.
import { STOCK_LOGOS } from './stock-logos.js';
import { initNavIcons } from './nav-icons.js';
import { ICONS, EMPTY, ensureIconDefs } from './detail-icons.js';

const MARK = 'assets/sirocco-mark-terracotta.svg';

// Demo data only. Prices and stats are placeholders until the app reads the chain.
const MARKETS = [
  { id: 'nvdax', ticker: 'NVDAx', name: 'NVIDIA', logo: 'nvidia', price: 182.4, chg: 1.86, vol: 0.031, drift: 0.0016, risk: 3,
    about: 'NVDAx is a tokenized share of NVIDIA Corporation, backed one to one by the underlying stock. With Amplify you hold up to four times your NVIDIA exposure from a single deposit. There is no liquidation: if the price falls, the most you can lose is the amount you put in.' },
  { id: 'tslax', ticker: 'TSLAx', name: 'Tesla', logo: 'tesla', price: 412.05, chg: -0.94, vol: 0.038, drift: 0.0009, risk: 3,
    about: 'TSLAx is a tokenized share of Tesla, Inc., backed one to one by the underlying stock. Amplify lets you hold up to four times your Tesla exposure from a single deposit, with no liquidation. Your deposit is the most you can ever lose.' },
  { id: 'aaplx', ticker: 'AAPLx', name: 'Apple', logo: 'apple', price: 236.12, chg: 0.42, vol: 0.016, drift: 0.0007, risk: 2,
    about: 'AAPLx is a tokenized share of Apple Inc., backed one to one by the underlying stock. Amplify lets you hold up to four times your Apple exposure from a single deposit, with no liquidation. Your deposit is the most you can ever lose.' },
  { id: 'amdx', ticker: 'AMDx', name: 'AMD', logo: 'amd', price: 164.8, chg: 2.31, vol: 0.034, drift: 0.0012, risk: 3,
    about: 'AMDx is a tokenized share of Advanced Micro Devices, backed one to one by the underlying stock. Amplify lets you hold up to four times your AMD exposure from a single deposit, with no liquidation. Your deposit is the most you can ever lose.' },
  { id: 'spyx', ticker: 'SPYx', name: 'S&P 500', short: 'S&P', price: 682.3, chg: 0.28, vol: 0.009, drift: 0.0005, risk: 1, text: 'S&P', bg: '#1f3b73',
    about: 'SPYx is a tokenized share of the SPDR S&P 500 ETF, which follows the 500 largest US companies. It is the calmest market on Sirocco. Amplify lets you hold up to four times your S&P 500 exposure from a single deposit, with no liquidation.' },
];
const SOON = [
  { ticker: 'MSTRx', text: 'MSTR', bg: '#d9480f' },
  { ticker: 'GOOGLx', text: 'G', bg: '#4285f4' },
  { ticker: 'XAUt', text: 'Au', bg: '#c9a227' },
];

const $ = (s) => document.querySelector(s);
const fmtUsd = (v, d = 2) => '$' + v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPct = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + '%';

// ---------- coin icons ----------
// Brand coloured coins with the official vector mark in white, like a token icon.
const BRAND = { nvidia: '#76B900', tesla: '#E31937', apple: '#0B0B0C', amd: '#0B0B0C' };
const MARK_SCALE = { nvidia: 0.6, tesla: 0.54, apple: 0.5, amd: 0.5 };
// AMD arrow alone reads better than the wordmark at icon size
const AMD_ARROW = 'M4 3h17v17l-4.6-4.6V7.6H8.6zM8.6 9H15v6.4L10.4 20H4v-6.4z';
function coin(m, size, { lev = '' } = {}) {
  const el = document.createElement('span');
  el.className = 'coin';
  el.style.width = el.style.height = size + 'px';
  const L = m.logo && STOCK_LOGOS[m.logo];
  const bg = L ? BRAND[m.logo] : m.bg;
  el.style.setProperty('--c', bg);
  if (L) {
    const k = Math.round(MARK_SCALE[m.logo] * 100);
    const dy = m.logo === 'apple' ? -0.03 : 0;
    el.innerHTML = `<svg class="logo-svg" style="width:${k}%;height:${k}%;transform:translateY(${dy * size}px)" viewBox="${L.viewBox.join(' ')}"><path fill="#fff" d="${m.logo === 'amd' ? AMD_ARROW : L.path}"/></svg>`;
  } else {
    el.innerHTML = `<span class="coin__text" style="font-size:${Math.round(size * (m.text.length > 3 ? 0.24 : m.text.length > 2 ? 0.27 : 0.4))}px">${m.text}</span>`;
  }
  if (lev) el.insertAdjacentHTML('beforeend', `<span class="coin__lev">${lev}</span>`);
  return el;
}

// ---------- market column ----------
const list = $('#markets');
function buildMarkets() {
  list.innerHTML = '';
  for (const m of MARKETS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mkt';
    b.setAttribute('role', 'tab');
    b.dataset.id = m.id;
    const big = coin(m, 40); big.classList.add('mkt__big');
    const row = document.createElement('span'); row.className = 'mkt__row';
    const ico = coin(m, 28); ico.classList.add('mkt__ico');
    row.append(ico);
    row.insertAdjacentHTML('beforeend', `<span class="mkt__name">${m.ticker}</span><span class="mkt__chg" style="color:${m.chg >= 0 ? 'var(--up)' : 'var(--down)'}">${fmtPct(m.chg)}</span>`);
    b.append(big, row);
    b.addEventListener('click', () => select(m.id, true));
    list.append(b);
  }
  const soon = $('#soon');
  for (const s of SOON) {
    const d = document.createElement('div'); d.className = 'mkt';
    const row = document.createElement('span'); row.className = 'mkt__row';
    row.append(coin(s, 28));
    row.insertAdjacentHTML('beforeend', `<span class="mkt__name">${s.ticker}</span><span class="mkt__chg">Soon</span>`);
    d.append(row); soon.append(d);
  }
  $('#moreBtn').addEventListener('click', (e) => {
    const open = e.currentTarget.getAttribute('aria-expanded') !== 'true';
    e.currentTarget.setAttribute('aria-expanded', open); soon.hidden = !open;
  });
}

// ---------- hero wind lines (Spark style line art, drawn as wind) ----------
// Hero wind lines, light on the terracotta box
const WIND = { lines: ['#ffe6a8', '#ffd2b0', '#fff2e4'], lo: .55, glow: ['#f6cf5a', .25] };
function drawWind() {
  const svg = $('#wind');
  const v = WIND;
  const [la, lb, lc] = v.lines;
  const W = 1086, H = 320;
  let s = `<defs>
    <linearGradient id="wl" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${la}" stop-opacity="0"/>
      <stop offset=".45" stop-color="${lb}" stop-opacity=".55"/>
      <stop offset="1" stop-color="${lc}" stop-opacity=".9"/>
    </linearGradient>
    <radialGradient id="glow" cx=".86" cy=".95" r=".55"><stop offset="0" stop-color="${v.glow[0]}" stop-opacity="${v.glow[1]}"/><stop offset="1" stop-color="${v.glow[0]}" stop-opacity="0"/></radialGradient>
  </defs><rect width="${W}" height="${H}" fill="url(#glow)"/><g opacity="${v.lo}">`;
  // lines fan from the top and right edges and converge low on the right, like a gust
  const fx = 930, fy = 360;
  const n = 15;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const sx = 560 + t * 560, sy = -20 - Math.sin(t * Math.PI) * 10;
    const c1x = sx + (fx - sx) * 0.15 - 40 * (1 - t), c1y = 120 + 40 * t;
    const c2x = fx - 60 + 120 * t, c2y = 230;
    s += `<path d="M${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${(fx + (t - .5) * 60).toFixed(1)} ${fy}" fill="none" stroke="url(#wl)" stroke-width="${(0.8 + 0.5 * Math.sin(t * Math.PI)).toFixed(2)}" opacity="${(0.45 + 0.5 * Math.sin(t * Math.PI)).toFixed(2)}"/>`;
  }
  // long horizontal gusts across the middle
  for (let i = 0; i < 4; i++) {
    const y = 150 + i * 26;
    s += `<path d="M ${380 + i * 40} ${y + 50} C 620 ${y + 20}, 820 ${y - 20}, 1120 ${y - 70 - i * 10}" fill="none" stroke="url(#wl)" stroke-width=".8" opacity="${0.35 - i * 0.05}"/>`;
  }
  svg.innerHTML = s + '</g>';
}
// ---------- chart ----------
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
const RANGES = { '1W': { n: 56, step: 3 * 3600e3 }, '1M': { n: 60, step: 864e5 / 2 }, '1Y': { n: 104, step: 3.5 * 864e5 }, All: { n: 120, step: 15 * 864e5 } };
const SCALE = { '1W': 0.35, '1M': 1, '1Y': 2.6, All: 4 };
function series(m, range) {
  const { n, step } = RANGES[range];
  const r = rng([...m.id + range].reduce((a, c) => a * 31 + c.charCodeAt(0), 7));
  const sc = SCALE[range];
  const pts = [m.price];
  for (let i = 1; i < n; i++) {
    const prev = pts[i - 1];
    pts.push(prev / (1 + (m.drift * sc * 30) / n + (m.vol * Math.sqrt(sc) / Math.sqrt(n)) * 1.1 * gauss(r)));
  }
  pts.reverse();
  const now = Date.UTC(2026, 11, 1, 16);
  return pts.map((v, i) => ({ v, t: now - (n - 1 - i) * step }));
}
function amplified(pts, lev) {
  const p0 = pts[0].v;
  return pts.map((p) => ({ t: p.t, v: Math.max(-100, lev * (p.v / p0 - 1) * 100) }));
}

const state = { id: 'nvdax', mode: 'price', range: '1M', lev: 4 };
let plotData = [];

function drawChart() {
  const m = MARKETS.find((x) => x.id === state.id);
  const base = series(m, state.range);
  const amp = state.mode === 'amp';
  plotData = amp ? amplified(base, state.lev) : base;
  const svg = $('#plotSvg');
  const box = svg.getBoundingClientRect();
  const W = Math.max(200, box.width), H = Math.max(160, box.height);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const vs = plotData.map((p) => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (amp) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const pad = (hi - lo) * 0.12 || 1;
  lo -= pad; hi += pad;
  const X = (i) => (i / (plotData.length - 1)) * W;
  const Y = (v) => H - ((v - lo) / (hi - lo)) * H;
  // smooth path (monotone-ish cardinal)
  const P = plotData.map((p, i) => [X(i), Y(p.v)]);
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 1; i < P.length; i++) {
    const [x0, y0] = P[i - 1], [x1, y1] = P[i];
    const [xm, ym] = P[i - 2] || P[i - 1], [xp, yp] = P[i + 1] || P[i];
    const c1x = x0 + (x1 - xm) / 6, c1y = y0 + (y1 - ym) / 6, c2x = x1 - (xp - x0) / 6, c2y = y1 - (yp - y0) / 6;
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  const up = plotData.at(-1).v >= plotData[0].v;
  const col = '#c2552d';
  const zero = amp ? `<line x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="rgba(120,70,45,.28)" stroke-dasharray="3 5"/>` : '';
  svg.innerHTML = `<defs><linearGradient id="fillg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${zero}
    <path d="${d} L${W} ${H} L0 ${H} Z" fill="url(#fillg)"/>
    <path class="ln" d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <g id="hov" style="display:none"><line id="hl" y1="0" y2="${H}" stroke="rgba(43,33,26,.25)" stroke-dasharray="3 4"/><circle id="hc" r="5" fill="#fff" stroke="${col}" stroke-width="2"/></g>
    <circle cx="${P.at(-1)[0]}" cy="${P.at(-1)[1]}" r="4" fill="${col}"/><circle cx="${P.at(-1)[0]}" cy="${P.at(-1)[1]}" r="9" fill="${col}" opacity=".15"/>`;
  // line draw-in
  const ln = svg.querySelector('.ln');
  const len = ln.getTotalLength();
  ln.style.strokeDasharray = len; ln.style.strokeDashoffset = len;
  ln.getBoundingClientRect();
  ln.style.transition = 'stroke-dashoffset .9s cubic-bezier(.22,.61,.36,1)';
  ln.style.strokeDashoffset = 0;
  // header numbers
  const first = base[0].v, last = base.at(-1).v;
  const rangeChg = (last / first - 1) * 100;
  if (amp) {
    const v = plotData.at(-1).v;
    $('#chartLabel').textContent = `Return at ${state.lev}x, ${state.range === 'All' ? 'all time' : 'last ' + state.range}`;
    $('#chartBig').textContent = fmtPct(v);
    $('#chartChg').textContent = `${m.ticker} ${fmtPct(rangeChg)} over the same period`;
    $('#chartChg').className = 'chg ' + (rangeChg >= 0 ? 'up' : 'down');
  } else {
    $('#chartLabel').textContent = `${m.name} price`;
    $('#chartBig').textContent = fmtUsd(m.price);
    $('#chartChg').textContent = fmtPct(m.chg) + ' today';
    $('#chartChg').className = 'chg ' + (m.chg >= 0 ? 'up' : 'down');
  }
  svg._geo = { W, H, X, Y, P };
}

function hookPlot() {
  const plot = $('#plot'), tip = $('#tip');
  plot.addEventListener('pointermove', (e) => {
    const g = $('#plotSvg')._geo; if (!g) return;
    const r = plot.getBoundingClientRect();
    const i = Math.max(0, Math.min(plotData.length - 1, Math.round(((e.clientX - r.left) / r.width) * (plotData.length - 1))));
    const [x, y] = g.P[i];
    const hov = document.getElementById('hov'); if (!hov) return;
    hov.style.display = '';
    document.getElementById('hl').setAttribute('x1', x); document.getElementById('hl').setAttribute('x2', x);
    document.getElementById('hc').setAttribute('cx', x); document.getElementById('hc').setAttribute('cy', y);
    const p = plotData[i];
    $('#tipV').textContent = state.mode === 'amp' ? fmtPct(p.v) : fmtUsd(p.v);
    const dt = new Date(p.t);
    $('#tipD').textContent = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(state.range === '1W' ? { hour: 'numeric' } : {}), ...(state.range === 'All' || state.range === '1Y' ? { year: 'numeric' } : {}) });
    tip.hidden = false;
    const px = (x / g.W) * r.width;
    tip.style.left = Math.max(50, Math.min(r.width - 50, px)) + 'px';
    tip.style.top = Math.max(0, (y / g.H) * r.height - 52) + 'px';
  });
  plot.addEventListener('pointerleave', () => { tip.hidden = true; const h = document.getElementById('hov'); if (h) h.style.display = 'none'; });
}

// ---------- boxes content ----------
ensureIconDefs();
const RISK_T = ['', 'Low', 'Medium', 'High'];

function fillBoxes(m) {
  $('#heroTitle').innerHTML = `Deposit your ${m.ticker}<br>and amplify it up to <span class="grad">4x</span>`;
  const flow = $('#flow'); flow.innerHTML = '';
  flow.append(coin(m, 32));
  flow.insertAdjacentHTML('beforeend', '<svg class="flow__arrow" viewBox="0 0 16 16"><path d="m4 4 4 4-4 4M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  flow.append(coin(m, 32, { lev: '4x' }));
  $('#heroText').textContent = `Hold up to four times your ${m.name} exposure from a single deposit. There is no liquidation, so your stake is the most you can ever lose.`;

  const badge = $('#actBadge'); badge.innerHTML = '';
  badge.append(coin(m, 20)); badge.append(`Amplify ${m.ticker}`);
  $('#actTitle').textContent = `Amplify ${m.name} up to 4x`;
  $('#actText').textContent = `Pick your leverage and deposit ${m.ticker} or USDC. The extra exposure is funded by the Sirocco Reserve, and you can close at any time.`;
  $('#actCta').textContent = `Amplify ${m.ticker}`;

  const row = (ic, k, v) => `<div class="row"><span class="row__ic">${ICONS[ic].svg}</span><span>${k}</span>${v}</div>`;
  const risk = `<span class="risk">${[1, 2, 3].map((i) => `<i class="${i <= m.risk ? 'on' : ''}"></i>`).join('')}</span><span class="risk__t">${RISK_T[m.risk]}</span>`;
  const left = [
    row('price', 'Price', `<b>${fmtUsd(m.price)}</b>`),
    row('exposure', 'Max exposure', '<b>4x</b>'),
    row('maxloss', 'Max loss', '<b>Your stake</b>'),
    row('risk', 'Risk scale', risk),
  ];
  const right = [
    row('change', '24h change', `<b style="color:${m.chg >= 0 ? 'var(--up)' : 'var(--down)'}">${fmtPct(m.chg)}</b>`),
    row('liquidation', 'Liquidation', '<b>None</b>'),
    row('reserve', 'Leverage funded by', '<b>Sirocco Reserve</b>'),
    row('trading', 'Trading', '<b>24/7</b>'),
  ];
  $('#details').innerHTML = `<div>${left.join('')}</div><div>${right.join('')}</div>`;
  $('#about').textContent = m.about;
  const e = $('#emptyIc'); if (e && !e.firstChild) e.outerHTML = EMPTY;
  updateLev();
}

function updateLev() {
  $('#expV').textContent = fmtUsd(1000 * state.lev, 0);
  $('#lossV').textContent = fmtUsd(1000, 0);
  const amp = document.querySelector('#modeSeg [data-v="amp"]');
  amp.textContent = `At ${state.lev}x`;
}

// ---------- selection ----------
let swapping = false;
function select(id, animate) {
  if (!MARKETS.some((m) => m.id === id)) id = MARKETS[0].id;
  const changed = id !== state.id;
  state.id = id;
  const m = MARKETS.find((x) => x.id === id);
  for (const b of list.children) { const on = b.dataset.id === id; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on); }
  const cur = [...list.children].find((b) => b.dataset.id === id);
  if (cur && list.scrollWidth > list.clientWidth) list.scrollTo({ left: cur.offsetLeft - 4, behavior: animate ? 'smooth' : 'auto' });
  if (location.hash !== '#' + id) history.replaceState(null, '', '#' + id);
  document.title = `${m.ticker} | Sirocco`;
  const main = $('#main');
  if (animate && changed && !swapping) {
    swapping = true;
    main.classList.add('is-swapping');
    setTimeout(() => { fillBoxes(m); drawChart(); main.classList.remove('is-swapping'); swapping = false; }, 200);
  } else { fillBoxes(m); drawChart(); }
}

function seg(sel, key, after) {
  const el = $(sel);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    for (const x of el.children) x.classList.toggle('is-on', x === b);
    state[key] = key === 'lev' ? +b.dataset.v : b.dataset.v;
    after();
  });
}

let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------- menu ----------
function initMenu() {
  const btn = $('#menuBtn'), panel = $('#menuPanel');
  const items = () => [...panel.querySelectorAll('a')].filter((a) => a.offsetParent);
  const open = (v, focus) => {
    btn.setAttribute('aria-expanded', v); panel.hidden = !v;
    if (v && focus) items()[0]?.focus();
    if (!v && focus) btn.focus();
  };
  btn.addEventListener('click', (e) => { e.stopPropagation(); open(panel.hidden, e.detail === 0); });
  document.addEventListener('click', (e) => { if (!panel.hidden && !panel.contains(e.target)) open(false); });
  document.addEventListener('keydown', (e) => {
    if (panel.hidden) return;
    if (e.key === 'Escape') open(false, true);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault(); const l = items(); const i = l.indexOf(document.activeElement);
      l[(i + (e.key === 'ArrowDown' ? 1 : -1) + l.length) % l.length]?.focus();
    }
  });
}

// ---------- boot ----------
initMenu();
initNavIcons();
buildMarkets();
drawWind();
hookPlot();
seg('#modeSeg', 'mode', drawChart);
seg('#rangeSeg', 'range', drawChart);
seg('#levSeg', 'lev', () => { updateLev(); if (state.mode === 'amp') drawChart(); });
document.querySelectorAll('.js-connect').forEach((b) => b.addEventListener('click', () => toast('Wallet connection opens with the testnet launch.')));
select(location.hash.slice(1) || 'nvdax', false);
addEventListener('hashchange', () => select(location.hash.slice(1), true));
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(drawChart, 120); });
