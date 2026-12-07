// Sirocco Amplify on X Layer. One page: the market column swaps every box without a page change.
// Everything shown is read from X Layer mainnet: Chainlink prices, Morpho markets, Sirocco's contracts.
import { STOCK_LOGOS } from './stock-logos.js';
import { initNavIcons } from './nav-icons.js';
import { ICONS, EMPTY, ensureIconDefs } from './detail-icons.js';
import { MARKETS as CONFIG, LEVERAGES, NO_3X, SHIELD_TRIGGERS, SHIELD_DEFAULT, FEE } from './config.js';
import * as chain from './chain.js';

const MARKETS = CONFIG.map((m) => ({ ...m, price: 0, chg: 0 }));
const SOON = [
  { ticker: 'TSLAx', img: 'assets/tokens/tslax.png' },
  { ticker: 'AAPLx', img: 'assets/tokens/aaplx.png' },
  { ticker: 'CRCLx', img: 'assets/tokens/crclx.png' },
];

const $ = (s) => document.querySelector(s);
const fmtUsd = (v, d = 2) => (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtPct = (v, d = 2) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + '%';
const fmtBig = (v) => v >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'k' : fmtUsd(v, 0);
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- coin icons ----------
const BRAND = { nvidia: '#76B900', tesla: '#E31937', apple: '#0B0B0C', amd: '#0B0B0C' };
const MARK_SCALE = { nvidia: 0.6, tesla: 0.54, apple: 0.5, amd: 0.5 };
function coin(m, size, { lev = '' } = {}) {
  const el = document.createElement('span');
  el.className = 'coin';
  el.style.width = el.style.height = size + 'px';
  const L = m.logo && STOCK_LOGOS[m.logo];
  el.style.setProperty('--c', L ? BRAND[m.logo] : m.bg || 'transparent');
  if (m.img) {
    // the xStocks' own token logos (as listed on CoinGecko)
    el.classList.add('coin--img');
    el.innerHTML = `<img src="${m.img}" alt="" width="${size}" height="${size}" decoding="async">`;
  } else if (L) {
    const k = Math.round(MARK_SCALE[m.logo] * 100);
    el.innerHTML = `<svg class="logo-svg" style="width:${k}%;height:${k}%" viewBox="${L.viewBox.join(' ')}"><path fill="#fff" d="${L.path}"/></svg>`;
  } else {
    el.innerHTML = `<span class="coin__text" style="font-size:${Math.round(size * (m.text.length > 3 ? 0.24 : m.text.length > 2 ? 0.27 : 0.4))}px">${m.text}</span>`;
  }
  if (lev) el.insertAdjacentHTML('beforeend', `<span class="coin__lev">${lev}</span>`);
  return el;
}

// ---------- state ----------
const state = { id: 'spyx', mode: 'price', range: '1W', lev: 2, amount: 100, shield: SHIELD_DEFAULT, live: {}, user: null, busy: false, decisions: [] };
const cur = () => MARKETS.find((x) => x.id === state.id);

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
    row.insertAdjacentHTML('beforeend', `<span class="mkt__name">${m.ticker}</span><span class="mkt__chg" data-chg="${m.id}">…</span>`);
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

function paintMarketChanges() {
  for (const m of MARKETS) {
    const el = document.querySelector(`[data-chg="${m.id}"]`);
    if (!el || state.live[m.id]?.chg == null) continue;
    const c = state.live[m.id].chg;
    el.textContent = fmtPct(c);
    el.style.color = c >= 0 ? 'var(--up)' : 'var(--down)';
  }
}

// ---------- hero wind lines ----------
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
  const fx = 930, fy = 360;
  const n = 15;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const sx = 560 + t * 560, sy = -20 - Math.sin(t * Math.PI) * 10;
    const c1x = sx + (fx - sx) * 0.15 - 40 * (1 - t), c1y = 120 + 40 * t;
    const c2x = fx - 60 + 120 * t, c2y = 230;
    s += `<path d="M${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${(fx + (t - .5) * 60).toFixed(1)} ${fy}" fill="none" stroke="url(#wl)" stroke-width="${(0.8 + 0.5 * Math.sin(t * Math.PI)).toFixed(2)}" opacity="${(0.45 + 0.5 * Math.sin(t * Math.PI)).toFixed(2)}"/>`;
  }
  for (let i = 0; i < 4; i++) {
    const y = 150 + i * 26;
    s += `<path d="M ${380 + i * 40} ${y + 50} C 620 ${y + 20}, 820 ${y - 20}, 1120 ${y - 70 - i * 10}" fill="none" stroke="url(#wl)" stroke-width=".8" opacity="${0.35 - i * 0.05}"/>`;
  }
  svg.innerHTML = s + '</g>';
}

// ---------- chart (Chainlink history) ----------
const RANGES = { '1D': 86_400, '1W': 7 * 86_400, '1M': 30 * 86_400, All: 120 * 86_400 };
const cache = new Map();
let plotData = [];
let refData = []; // the stock's own return, under a 2x / 3x curve
let chartSeq = 0;

async function loadHistory(m, range) {
  const k = m.id + range;
  if (cache.has(k) && Date.now() - cache.get(k).at < 60_000) return cache.get(k).pts;
  const pts = await chain.history(m, RANGES[range]);
  cache.set(k, { at: Date.now(), pts });
  return pts;
}

function amplified(pts, lev) {
  const p0 = pts[0].v;
  return pts.map((p) => ({ t: p.t, v: Math.max(-100, lev * (p.v / p0 - 1) * 100) }));
}

async function drawChart() {
  const seq = ++chartSeq;
  const m = cur();
  let base;
  try { base = await loadHistory(m, state.range); } catch { base = null; }
  if (seq !== chartSeq) return;
  const svg = $('#plotSvg');
  if (!base || base.length < 2) {
    svg.innerHTML = '';
    $('#chartLabel').textContent = `${m.name} price`;
    $('#chartBig').textContent = m.price ? fmtUsd(m.price) : '…';
    $('#chartChg').textContent = 'Loading the price history from Chainlink…';
    return;
  }
  // Price: the real price, from Chainlink. 2x / 3x: the return at that leverage, with the stock's own
  // return (1x) dashed underneath.
  const lev = state.mode === 'price' ? 0 : +state.mode;
  const amp = lev > 0;
  plotData = amp ? amplified(base, lev) : base;
  refData = amp ? amplified(base, 1) : [];
  const box = svg.getBoundingClientRect();
  const W = Math.max(200, box.width), H = Math.max(160, box.height);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const vs = plotData.concat(refData).map((p) => p.v);
  let lo = Math.min(...vs), hi = Math.max(...vs);
  if (amp) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const pad = (hi - lo) * 0.12 || 1;
  lo -= pad; hi += pad;
  const t0 = plotData[0].t, t1 = plotData.at(-1).t;
  const X = (i) => ((plotData[i].t - t0) / Math.max(1, t1 - t0)) * W;
  const Y = (v) => H - ((v - lo) / (hi - lo)) * H;
  const P = plotData.map((p, i) => [X(i), Y(p.v)]);
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 1; i < P.length; i++) d += ` L${P[i][0].toFixed(1)} ${P[i][1].toFixed(1)}`;
  const col = '#c2552d';
  let ref = '';
  if (amp) {
    ref = refData.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
    ref = `<path d="${ref}" fill="none" stroke="rgba(90,60,40,.45)" stroke-width="1.5" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>`;
  }
  const zero = amp ? `<line x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="rgba(120,70,45,.28)" stroke-dasharray="3 5"/>` : '';
  svg.innerHTML = `<defs><linearGradient id="fillg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    ${zero}
    <path d="${d} L${W} ${H} L0 ${H} Z" fill="url(#fillg)"/>
    ${ref}
    <path class="ln" d="${d}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <g id="hov" style="display:none"><line id="hl" y1="0" y2="${H}" stroke="rgba(43,33,26,.25)" stroke-dasharray="3 4"/><circle id="hc" r="5" fill="#fff" stroke="${col}" stroke-width="2"/></g>
    <circle cx="${P.at(-1)[0]}" cy="${P.at(-1)[1]}" r="4" fill="${col}"/><circle cx="${P.at(-1)[0]}" cy="${P.at(-1)[1]}" r="9" fill="${col}" opacity=".15"/>`;
  const ln = svg.querySelector('.ln');
  const len = ln.getTotalLength();
  ln.style.strokeDasharray = len; ln.style.strokeDashoffset = len;
  ln.getBoundingClientRect();
  ln.style.transition = 'stroke-dashoffset .9s cubic-bezier(.22,.61,.36,1)';
  ln.style.strokeDashoffset = 0;
  const first = base[0].v, last = base.at(-1).v;
  const rangeChg = (last / first - 1) * 100;
  const span = state.range === 'All' ? 'since launch' : 'last ' + state.range;
  if (amp) {
    $('#chartLabel').textContent = `Return at ${lev}x, ${span} (before borrow costs)`;
    $('#chartBig').textContent = fmtPct(plotData.at(-1).v);
    $('#chartChg').textContent = `${m.ticker} itself ${fmtPct(rangeChg)} (dashed) · now ${fmtUsd(m.price || last)}`;
    $('#chartChg').className = 'chg ' + (rangeChg >= 0 ? 'up' : 'down');
  } else {
    $('#chartLabel').textContent = `${m.name} price · Chainlink on X Layer`;
    $('#chartBig').textContent = fmtUsd(m.price || last);
    $('#chartChg').textContent = `${fmtPct(m.chg)} today · ${fmtPct(rangeChg)} ${span}`;
    $('#chartChg').className = 'chg ' + (m.chg >= 0 ? 'up' : 'down');
  }
  svg._geo = { W, H, P };
}

function hookPlot() {
  const plot = $('#plot'), tip = $('#tip');
  plot.addEventListener('pointermove', (e) => {
    const g = $('#plotSvg')._geo; if (!g || !plotData.length) return;
    const r = plot.getBoundingClientRect();
    const x0 = ((e.clientX - r.left) / r.width) * g.W;
    let i = 0, best = Infinity;
    g.P.forEach(([x], k) => { const dd = Math.abs(x - x0); if (dd < best) { best = dd; i = k; } });
    const [x, y] = g.P[i];
    const hov = document.getElementById('hov'); if (!hov) return;
    hov.style.display = '';
    document.getElementById('hl').setAttribute('x1', x); document.getElementById('hl').setAttribute('x2', x);
    document.getElementById('hc').setAttribute('cx', x); document.getElementById('hc').setAttribute('cy', y);
    const p = plotData[i];
    $('#tipV').textContent = state.mode === 'price' ? fmtUsd(p.v)
      : `${state.mode}x ${fmtPct(p.v)} · 1x ${fmtPct(refData[i]?.v ?? 0)} (${fmtUsd(cache.get(cur().id + state.range)?.pts[i]?.v ?? 0)})`;
    const dt = new Date(p.t);
    $('#tipD').textContent = dt.toLocaleString('en-US', { month: 'short', day: 'numeric', ...(state.range === '1D' || state.range === '1W' ? { hour: 'numeric', minute: '2-digit' } : {}) });
    tip.hidden = false;
    tip.style.left = Math.max(50, Math.min(r.width - 50, (x / g.W) * r.width)) + 'px';
    tip.style.top = Math.max(0, (y / g.H) * r.height - 52) + 'px';
  });
  plot.addEventListener('pointerleave', () => { tip.hidden = true; const h = document.getElementById('hov'); if (h) h.style.display = 'none'; });
}

// ---------- boxes ----------
ensureIconDefs();
const RISK_T = ['', 'Low', 'Medium', 'High'];

/** Numbers of a position opened now: size, debt, LTV, liquidation price. */
function simulate(m, amount, lev) {
  const size = amount * lev;
  const fee = size * FEE;
  const debt = amount * (lev - 1);
  const value = size - fee;
  const ltv = debt / value;
  const liqDrop = 1 - ltv / m.lltv; // the price may fall this much before Morpho can liquidate
  const trig = SHIELD_TRIGGERS[state.shield >= 0 ? state.shield : SHIELD_DEFAULT];
  const shieldDrop = 1 - ltv / (m.lltv * trig); // the price may fall this much before the Shield acts
  return { size, fee, debt, value, ltv, liqDrop, liqPrice: m.price * (1 - liqDrop), shieldDrop, shieldPrice: m.price * (1 - shieldDrop) };
}

function fillBoxes(m) {
  const max = m.maxLev;
  $('#heroTitle').innerHTML = `Deposit USDC<br>and amplify ${esc(m.name)} up to <span class="grad">${max}x</span>`;
  const flow = $('#flow'); flow.innerHTML = '';
  flow.append(coin(m, 32));
  flow.insertAdjacentHTML('beforeend', '<svg class="flow__arrow" viewBox="0 0 16 16"><path d="m4 4 4 4-4 4M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>');
  flow.append(coin(m, 32, { lev: max + 'x' }));
  $('#heroText').textContent = `One transaction: Sirocco buys ${m.ticker}, deposits it on Morpho in your name and borrows the extra USDC there. No Sirocco reserve, no custody, and TapeOut circuits on X Layer decide what is allowed.`;

  const badge = $('#actBadge'); badge.innerHTML = '';
  badge.append(coin(m, 20)); badge.append(`Amplify ${m.ticker}`);
  $('#actTitle').textContent = `Amplify ${m.name} up to ${max}x`;
  $('#actText').textContent = `Pick your leverage and deposit USDC. The extra exposure is borrowed from Morpho, and you can close at any time.`;

  paintLevButtons(m);
  paintModeButtons(m);

  fillDetails(m);
  $('#about').textContent = m.about;
  const e = $('#emptyIc'); if (e && !e.firstChild) e.outerHTML = EMPTY;
  updateLev();
}

/**
 * Leverage buttons: 1x (a plain buy), 2x, 3x. 3x is off where Morpho lends only 77%, and above 2x
 * is off while the stock market is closed.
 */
/** The contract's session rule (SiroccoOracle.sessionOpen): closed Saturday 00:00 to Monday 01:00 UTC. */
function sessionOpenNow() {
  const d = new Date(), day = d.getUTCDay();
  return !(day === 6 || day === 0 || (day === 1 && d.getUTCHours() < 1));
}

function paintLevButtons(m) {
  // the oracle's answer once it is read; until then, the clock (same rule as the contract)
  const fs = state.live[m.id]?.feedStatus;
  const closed = fs == null ? !sessionOpenNow() : fs === 1;
  const why = (l) => l > m.maxLev ? NO_3X : closed && l > 2 ? '2x max while the US stock market is closed: Chainlink\'s price rests, the pools do not' : '';
  if (why(state.lev)) state.lev = 2;
  $('#levSeg').innerHTML = LEVERAGES.map((l) => `<button type="button" data-v="${l}" class="${l === state.lev ? 'is-on' : ''}" ${why(l) ? `disabled title="${esc(why(l))}"` : ''}>${l}x</button>`).join('');
}

/** Chart buttons: Price, then the leverages this market offers. */
function paintModeButtons(m) {
  if (state.mode !== 'price' && +state.mode > m.maxLev) state.mode = 'price';
  for (const b of $('#modeSeg').children) {
    b.hidden = b.dataset.v !== 'price' && +b.dataset.v > m.maxLev;
    b.classList.toggle('is-on', b.dataset.v === state.mode);
  }
}

function fillDetails(m) {
  const live = state.live[m.id] || {};
  const row = (ic, k, v) => `<div class="row"><span class="row__ic">${ICONS[ic].svg}</span><span>${k}</span>${v}</div>`;
  const risk = `<span class="risk">${[1, 2, 3].map((i) => `<i class="${i <= m.risk ? 'on' : ''}"></i>`).join('')}</span><span class="risk__t">${RISK_T[m.risk]}</span>`;
  const status = live.pinned === false ? '<b style="color:var(--down)">TapeOut processor changed: opens and Shield off</b>'
    : live.tripped ? '<b style="color:var(--down)">Paused by its breaker</b>'
    : live.feedStatus === 1 ? '<b>Market closed · 2x max</b>' : '<b style="color:var(--up)">Open</b>';
  const left = [
    row('price', 'Price', `<b>${m.price ? fmtUsd(m.price) : '…'}</b>`),
    row('exposure', 'Max exposure', `<b>${m.maxLev}x</b>`),
    row('maxloss', 'Morpho liquidation at', `<b>${Math.round(m.lltv * 1000) / 10}% LTV</b>`),
    row('risk', 'Risk scale', risk),
    row('trading', 'TapeOut circuits', status),
  ];
  const right = [
    row('change', '24h change', `<b style="color:${m.chg >= 0 ? 'var(--up)' : 'var(--down)'}">${fmtPct(m.chg)}</b>`),
    row('liquidation', 'Shield', '<b>Deleverages before Morpho liquidates</b>'),
    row('reserve', 'Borrowable on Morpho', `<b>${live.liquidity != null ? fmtBig(live.liquidity) + ' USDC' : '…'}</b>`),
    row('reserve', 'Borrow rate', `<b>${live.apy != null ? live.apy.toFixed(2) + '% APY' : '…'}</b>`),
    row('trading', 'Trading', '<b>24/7, 2x max on weekends</b>'),
  ];
  $('#details').innerHTML = `<div>${left.join('')}</div><div>${right.join('')}</div>`;
}

function updateLev() {
  const m = cur();
  const s = simulate(m, state.amount || 0, state.lev);
  const plain = state.lev === 1;
  $('#expV').textContent = fmtUsd(plain ? state.amount || 0 : s.size, 0);
  $('#expK').textContent = `Exposure on ${fmtUsd(state.amount || 0, 0)}`;
  $('#lossV').textContent = plain ? 'Never' : m.price ? `−${(s.liqDrop * 100).toFixed(0)}%` : '…';
  for (const b of $('#shieldSeg').children) b.disabled = plain;
  $('#shieldSeg').title = plain ? 'Nothing is borrowed at 1x: there is nothing to protect' : '';
  if (plain) {
    $('#simLine').innerHTML = `A plain buy on Uniswap, straight to your wallet · <b>no borrow</b>, no liquidation, <b>no Sirocco fee</b> · pool fees only`;
    paintCta();
    return;
  }
  const lines = [
    `Borrowed from Morpho <b>${fmtUsd(s.debt, 0)}</b>`,
    `LTV <b>${(s.ltv * 100).toFixed(1)}%</b> of ${(m.lltv * 100).toFixed(1)}%`,
    `Fee <b>${fmtUsd(s.fee, 2)}</b>`,
  ];
  if (m.price && state.lev > 1) {
    lines.push(state.shield >= 0
      ? `Shield acts at <b>${fmtUsd(s.shieldPrice)}</b> (−${(s.shieldDrop * 100).toFixed(0)}%), Morpho would liquidate at <b>${fmtUsd(s.liqPrice)}</b>`
      : `No Shield: Morpho liquidates at <b>${fmtUsd(s.liqPrice)}</b> (−${(s.liqDrop * 100).toFixed(0)}%) with a ~7% penalty`);
  }
  $('#simLine').innerHTML = lines.join(' · ');
  paintCta();
}

function paintCta() {
  const m = cur();
  const b = $('#actCta');
  if (state.busy) return;
  if (!chain.wallet.account) { b.textContent = 'Connect Wallet'; b.disabled = false; return; }
  if (state.lev === 1) {
    const amt = state.amount || 0;
    b.disabled = !(amt > 0) || (state.user && amt > state.user.usdc);
    b.textContent = !(amt > 0) ? 'Enter an amount' : b.disabled ? 'Not enough USDC' : `Buy ${m.ticker} at 1x`;
    return;
  }
  if (!chain.deployment) { b.textContent = 'Opening soon on X Layer'; b.disabled = true; return; }
  const live = state.live[m.id];
  const s = simulate(m, state.amount || 0, state.lev);
  if (!state.amount || state.amount <= 0) { b.textContent = 'Enter an amount'; b.disabled = true; return; }
  if (state.user && state.amount > state.user.usdc) { b.textContent = 'Not enough USDC'; b.disabled = true; return; }
  if (live && s.debt > live.liquidity) { b.textContent = `Morpho has ${fmtBig(live.liquidity)} to lend here`; b.disabled = true; return; }
  if (live?.pinned === false) { b.textContent = 'Paused: TapeOut processor changed'; b.disabled = true; return; }
  if (live?.tripped) { b.textContent = 'Paused by the breaker'; b.disabled = true; return; }
  b.textContent = `Amplify ${m.ticker} ${state.lev}x`;
  b.disabled = false;
}

// ---------- positions ----------
function paintPositions() {
  const box = $('#positions');
  const u = state.user;
  const rows = u ? MARKETS.filter((m) => u.positions[m.id]?.collateral > 0) : [];
  // 1x holdings: the stock sitting in the wallet (bought at 1x, or received by closing to the stock)
  const held = u ? MARKETS.filter((m) => (u.positions[m.id]?.stock || 0) * m.price >= 0.01) : [];
  $('#empty').hidden = rows.length + held.length > 0;
  $('#emptyText').textContent = chain.wallet.account
    ? (chain.deployment ? 'Pick a market, a leverage and an amount to open your first one.' : 'Sirocco opens on X Layer soon.')
    : 'Connect your wallet to see and manage your positions.';
  $('#emptyCta').hidden = !!chain.wallet.account;
  box.innerHTML = rows.map((m) => {
    const p = u.positions[m.id];
    const equity = p.value - p.debt;
    const lev = equity > 0 ? p.value / equity : 0;
    const pnl = equity - p.net;
    const pnlPct = p.net > 0 ? (pnl / p.net) * 100 : 0;
    const health = p.ofLltv;
    const hc = health > 0.875 ? 'var(--down)' : health > 0.8 ? '#b8860b' : 'var(--up)';
    return `<div class="glass pos" data-id="${m.id}">
      <div class="pos__mkt"><span class="pos__coin"></span><div><b>${m.ticker}</b><span>${p.collateral.toFixed(4)} ${m.ticker}</span></div></div>
      <div><b>${lev.toFixed(2)}x</b><span>LTV ${(p.ltv * 100).toFixed(1)}%</span></div>
      <div><b>${fmtUsd(p.value)}</b><span>debt ${fmtUsd(p.debt)}</span></div>
      <div><b style="color:${pnl >= 0 ? 'var(--up)' : 'var(--down)'}">${fmtUsd(pnl)}</b><span>${fmtPct(pnlPct)}</span></div>
      <div class="pos__health"><i style="--w:${Math.min(100, health * 100).toFixed(0)}%;--c:${hc}"></i><span>${(health * 100).toFixed(0)}% of liquidation</span></div>
      <div class="pos__act">
        <label class="pos__shield">Shield <select class="pos__sel" data-act="shield" aria-label="Shield trigger">
          <option value="255" ${!p.shield ? 'selected' : ''}>Off</option>
          ${SHIELD_TRIGGERS.map((t, i) => `<option value="${i}" ${p.shield === i + 1 ? 'selected' : ''}>at ${(t * 100).toFixed(1)}%</option>`).join('')}
        </select></label>
        <label class="pos__stock" title="Receive ${m.ticker} instead of USDC"><input type="checkbox" data-stock> as ${m.ticker}</label>
        <button class="btn btn--dark pos__btn" data-act="close50">Close 50%</button>
        <button class="btn btn--warm pos__btn" data-act="close">Close</button>
      </div>
      <div class="pos__prices">
        <span>Price now <b>${fmtUsd(m.price)}</b></span>
        ${p.shield ? `<span>Shield acts at <b>${fmtUsd(m.price * health / SHIELD_TRIGGERS[p.shield - 1])}</b></span>` : '<span>Shield <b>off</b></span>'}
        <span>Morpho liquidates at <b>${fmtUsd(m.price * health)}</b></span>
        <span>Borrow rate <b>${(state.live[m.id]?.apy ?? 0).toFixed(2)}%</b></span>
      </div>
    </div>`;
  }).join('') + held.map((m) => {
    const p = u.positions[m.id];
    return `<div class="glass pos" data-id="${m.id}" data-kind="wallet">
      <div class="pos__mkt"><span class="pos__coin"></span><div><b>${m.ticker}</b><span>${p.stock.toFixed(4)} ${m.ticker}</span></div></div>
      <div><b>1x</b><span>in your wallet</span></div>
      <div><b>${fmtUsd(p.stock * m.price)}</b><span>no debt</span></div>
      <div><b>${fmtPct(m.chg)}</b><span>today</span></div>
      <div class="pos__health"><i style="--w:0%;--c:var(--up)"></i><span>No liquidation</span></div>
      <div class="pos__act">
        <button class="btn btn--dark pos__btn" data-act="sell50">Sell 50%</button>
        <button class="btn btn--warm pos__btn" data-act="sell">Sell</button>
      </div>
    </div>`;
  }).join('');
  for (const el of box.querySelectorAll('.pos')) {
    const m = MARKETS.find((x) => x.id === el.dataset.id);
    el.querySelector('.pos__coin').append(coin(m, 32));
  }
}

async function onPositionAction(e) {
  const t = e.target.closest('[data-act]'); if (!t || state.busy) return;
  if (t.tagName === 'SELECT' && e.type !== 'change') return;
  const m = MARKETS.find((x) => x.id === t.closest('.pos').dataset.id);
  const p = state.user.positions[m.id];
  try {
    state.busy = true;
    if (t.dataset.act === 'sell' || t.dataset.act === 'sell50') {
      const bps = t.dataset.act === 'sell50' ? 5000 : 10000;
      const h = await chain.sell(m, bps, (s) => toast(s + '…', true));
      done(`${bps === 10000 ? 'All your' : 'Half of your'} ${m.ticker} sold on Uniswap. The USDC is in your wallet.`, h);
    } else if (t.dataset.act === 'shield') {
      const v = Number(t.value);
      toast(v === 255 ? 'Turning the Shield off…' : 'Setting the Shield…', true);
      const h = await chain.setShield(m, v);
      done(v === 255 ? 'Shield off.' : `Shield on: a keeper deleverages from ${(SHIELD_TRIGGERS[v] * 100).toFixed(1)}% of the liquidation threshold.`, h);
    } else {
      const bps = t.dataset.act === 'close50' ? 5000 : 10000;
      const toStock = !!t.closest('.pos').querySelector('[data-stock]')?.checked;
      const h = await chain.close(m, bps, toStock, p, (s) => toast(s + '…', true));
      const where = toStock ? `The ${m.ticker} left is in your wallet.` : 'The USDC is in your wallet.';
      done(bps === 10000 ? `${m.ticker} position closed. ${where}` : `Half of the ${m.ticker} position closed. ${where}`, h);
    }
  } catch (err) {
    toast(chain.explain(err));
  } finally {
    state.busy = false;
    refreshUser();
  }
}

// ---------- TapeOut circuits ----------
const REASON_T = ['allowed', 'above the leverage cap', 'too close to liquidation', 'price too far above the oracle',
  'oracle stale', 'sequencer down', 'breaker tripped', '2x max while closed'];

async function paintCircuits() {
  const m = cur();
  const d = chain.deployment;
  const live = state.live[m.id] || {};
  let f = null;
  try { f = await chain.breakerFacts(m); } catch { /* not deployed */ }
  const yes = (b, good, bad) => `<b class="${b ? 'ok' : 'bad'}">${b ? good : bad}</b>`;
  const ids = d ? `processor <a href="${chain.addrUrl(d.processor)}" target="_blank" rel="noopener">${d.processor.slice(0, 8)}…</a>` : 'taped out at deployment';
  const last = state.decisions.find((x) => x.name === 'PolicyDecision');
  const lp = last && chain.decodePolicy(last.inputs, last.outputs);
  $('#circuits').innerHTML = `
    <div class="glass circ">
      <div class="circ__top"><span class="circ__name">Leverage policy</span><span class="circ__tag">${d ? '#' + d.policyCircuit + ' · ' : ''}227 gates</span></div>
      <p>Asked on every open, after the trade, with the real numbers. If it says no, the whole transaction is undone.</p>
      <ul>
        <li>Max leverage here <b>${m.maxLev}x${live.feedStatus === 1 ? ' (2x now: market closed)' : ''}</b></li>
        <li>Position after the trade <b>≤ 81% of the liquidation LTV</b></li>
        <li>Price paid vs Chainlink <b>≤ 0.5% to 1%</b></li>
        ${lp ? `<li>Your last open <b class="${lp.allow ? 'ok' : 'bad'}">${lp.lev}x, ${(lp.ratio * 100).toFixed(0)}% of liq., ${lp.impact.toFixed(1)}% → ${REASON_T[lp.reason]}</b></li>` : ''}
      </ul>
      <span class="circ__foot">${ids}</span>
    </div>
    <div class="glass circ">
      <div class="circ__top"><span class="circ__name">Shield</span><span class="circ__tag">${d ? '#' + d.shieldCircuit + ' · ' : ''}76 gates</span></div>
      <p>Asked on every rescue. A keeper may sell part of your stock only past your trigger (a few % before Morpho liquidates), only at a fair price (within 1% of Chainlink, 3% near liquidation), and only to bring you back to 84% of the threshold.</p>
      <ul>
        <li>Triggers <b>90.6% · 93.75% · 95.3% · 96.9%</b></li>
        <li>Keeper tip <b>0.5% of the debt repaid</b></li>
        <li>Morpho liquidation penalty <b>~7%</b></li>
      </ul>
      <span class="circ__foot">Anyone can run the keeper: scripts/keeper.mjs</span>
    </div>
    <div class="glass circ">
      <div class="circ__top"><span class="circ__name">${esc(m.ticker)} breaker</span><span class="circ__tag">${d ? '#' + d.breakerCircuit + ' · ' : ''}81 gates · 4 latches</span></div>
      <p>A circuit with memory, one per market. It trips at once on trouble and pauses new leverage; it resets only after 8 healthy checks 15 minutes apart. Closing always works.</p>
      ${f ? `<ul>
        <li>State ${yes(!f.tripped, 'healthy', 'tripped, ' + f.count + '/8 healthy beats')}</li>
        <li>Chainlink in session ${yes(!f.stale, 'fresh', 'stale')}</li>
        <li>Pool vs Chainlink (30 min) ${yes(!f.poolFar, 'within 3%', 'more than 3% away')}</li>
        <li>X Layer sequencer ${yes(!f.seqDown, 'up', 'down')}</li>
        <li>Morpho USDC to lend ${yes(!f.dry, 'available', 'dry')}</li>
      </ul>` : '<ul><li>Live facts <b>after deployment</b></li></ul>'}
      <span class="circ__foot">Anyone can beat it: guard.poke(${m.index})</span>
    </div>`;
}

// ---------- actions ----------
async function onCta() {
  if (state.busy) return;
  if (!chain.wallet.account) return connectWallet();
  const m = cur();
  const b = $('#actCta');
  try {
    state.busy = true; b.disabled = true;
    if (state.lev === 1) {
      const h = await chain.buy(m, state.amount, (s) => { b.textContent = s + '…'; });
      done(`${m.ticker} bought at 1x on Uniswap. It is in your wallet.`, h);
      return;
    }
    const shield = state.shield >= 0 ? state.shield + 1 : 255;
    const h = await chain.open(m, state.amount, state.lev, shield, (s) => { b.textContent = s + '…'; });
    state.decisions = chain.lastDecisions();
    paintCircuits();
    done(`${m.ticker} amplified ${state.lev}x${state.shield >= 0 ? ', Shield on' : ''}. Your position is on Morpho, in your name.`, h);
  } catch (err) {
    toast(chain.explain(err));
  } finally {
    state.busy = false;
    paintCta();
    refreshUser();
  }
}

async function connectWallet() {
  try { await chain.connect(); } catch (err) { toast(chain.explain(err)); }
}

function paintWallet() {
  const a = chain.wallet.account;
  for (const b of document.querySelectorAll('.js-connect')) {
    if (b.id === 'actCta') continue;
    if (b.closest('.wallet')) { b.textContent = a ? short(a) : 'Connect Wallet'; b.title = a ? 'Disconnect' : ''; }
    else b.hidden = !!a && b.closest('.hero') !== null ? false : b.hidden;
  }
  const heroBtn = document.querySelector('.hero .js-connect');
  if (heroBtn) heroBtn.textContent = a ? 'Amplify now' : 'Connect Wallet';
  $('#walletBal').textContent = a && state.user ? `${fmtUsd(state.user.usdc)} USDC` : '';
  paintCta();
  paintPositions();
}

async function refreshUser() {
  const a = chain.wallet.account;
  if (!a) { state.user = null; paintWallet(); return; }
  try { state.user = await chain.readUser(a); } catch { /* keep the last read */ }
  paintWallet();
}

// The last markets read, so a reload paints prices and changes at once and refreshes behind.
const LIVE_CACHE = 'sirocco.live.v1';
const LIVE_MAX_AGE = 6 * 3600_000;
function cachedLive() {
  try {
    const c = JSON.parse(localStorage.getItem(LIVE_CACHE) || 'null');
    return c && Date.now() - c.at < LIVE_MAX_AGE && !chain.LOCAL ? c.live : null;
  } catch { return null; }
}

function applyLive(live) {
  for (const m of MARKETS) {
    const l = live[m.id]; if (!l) continue;
    // a fast read has no change yet: keep the one we have until the full read lands
    if (l.chg == null) l.chg = state.live[m.id]?.chg ?? null;
  }
  state.live = live;
  for (const m of MARKETS) {
    const l = state.live[m.id]; if (!l) continue;
    m.price = l.price;
    if (l.chg != null) m.chg = l.chg;
  }
  paintLive();
}

async function refreshMarkets() {
  let live;
  try {
    live = await chain.readMarkets(applyLive);
  } catch { return; }
  applyLive(live);
  if (!chain.LOCAL) { try { localStorage.setItem(LIVE_CACHE, JSON.stringify({ at: Date.now(), live })); } catch { /* private mode */ } }
}

function paintLive() {
  paintMarketChanges();
  paintStats();
  fillDetails(cur());
  paintLevButtons(cur());
  updateLev();
  paintCircuits();
  drawChart(); // history is cached: this refreshes the header with the live price
}

function paintStats() {
  const ls = Object.values(state.live);
  const borrowable = ls.reduce((a, l) => a + (l.liquidity || 0), 0);
  const volume = ls.reduce((a, l) => a + (l.stats?.volume || 0), 0);
  const trades = ls.reduce((a, l) => a + (l.stats ? l.stats.opens + l.stats.closes : 0), 0);
  $('#stats').innerHTML = `
    <span class="stats__demo stats__live">Live on X Layer</span>
    <span class="stats__item">Volume: <b>${fmtBig(volume)}</b></span>
    <span class="stats__item">Trades: <b>${trades.toLocaleString('en-US')}</b></span>
    <span class="stats__item">Max exposure: <b>3x</b></span>
    <span class="stats__item">Borrowable on Morpho: <b>${fmtBig(borrowable)}</b> USDC</span>
    <a class="stats__out" href="${chain.deployment ? chain.addrUrl(chain.deployment.amplify) : 'https://www.oklink.com/xlayer'}" target="_blank" rel="noopener" aria-label="Open the contract on OKLink"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 4h5v5M16 4l-7 7M14 12v3a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></a>`;
}

// ---------- selection ----------
let swapping = false;
function select(id, animate) {
  if (!MARKETS.some((m) => m.id === id)) id = MARKETS[0].id;
  const changed = id !== state.id;
  state.id = id;
  const m = cur();
  for (const b of list.children) { const on = b.dataset.id === id; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on); }
  const btn = [...list.children].find((b) => b.dataset.id === id);
  if (btn && list.scrollWidth > list.clientWidth) list.scrollTo({ left: btn.offsetLeft - 4, behavior: animate ? 'smooth' : 'auto' });
  if (location.hash !== '#' + id) history.replaceState(null, '', location.search + '#' + id);
  document.title = `${m.ticker} | Sirocco`;
  const main = $('#main');
  plotData = [];
  if (animate && changed && !swapping) {
    swapping = true;
    main.classList.add('is-swapping');
    setTimeout(() => { fillBoxes(m); drawChart(); main.classList.remove('is-swapping'); swapping = false; }, 200);
  } else { fillBoxes(m); drawChart(); }
  paintCircuits();
}

function seg(sel, key, after) {
  const el = $(sel);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    for (const x of el.children) x.classList.toggle('is-on', x === b);
    state[key] = key === 'lev' || key === 'shield' ? +b.dataset.v : b.dataset.v;
    after();
  });
}

let toastT;
function toast(msg, sticky = false) {
  const t = $('#toast'); t.innerHTML = esc(msg); t.hidden = false;
  clearTimeout(toastT); if (!sticky) toastT = setTimeout(() => { t.hidden = true; }, 5200);
}
/**
 * The transaction is confirmed, but OKLink indexes X Layer about 30 seconds later and shows
 * "not found" until then: the link appears once it will work.
 */
const OKLINK_LAG = 30;
let doneT;
function done(msg, hash) {
  const t = $('#toast');
  t.innerHTML = `${esc(msg)} <span class="toast__link">OKLink link in <b>${OKLINK_LAG}</b> s</span>`;
  t.hidden = false;
  clearTimeout(toastT); clearInterval(doneT);
  const ready = Date.now() + OKLINK_LAG * 1000;
  doneT = setInterval(() => {
    const left = Math.ceil((ready - Date.now()) / 1000);
    const link = t.querySelector('.toast__link');
    if (!link) return clearInterval(doneT); // another message replaced this one
    if (left > 0) { link.querySelector('b').textContent = left; return; }
    clearInterval(doneT);
    link.outerHTML = `<a href="${chain.txUrl(hash)}" target="_blank" rel="noopener">View on OKLink</a>`;
    toastT = setTimeout(() => { t.hidden = true; }, 12000);
  }, 1000);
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
seg('#rangeSeg', 'range', () => { plotData = []; drawChart(); });
seg('#levSeg', 'lev', () => {
  updateLev();
  // the chart follows the leverage picked, when it already shows a leverage
  if (state.mode !== 'price' && state.lev > 1 && String(state.lev) !== state.mode) { state.mode = String(state.lev); paintModeButtons(cur()); drawChart(); }
});
seg('#shieldSeg', 'shield', updateLev);
$('#amount').addEventListener('input', (e) => { state.amount = Math.max(0, parseFloat(e.target.value) || 0); updateLev(); });
$('#maxBtn').addEventListener('click', () => { if (state.user) { state.amount = Math.floor(state.user.usdc * 100) / 100; $('#amount').value = state.amount; updateLev(); } });
$('#actCta').addEventListener('click', onCta);
$('#positions').addEventListener('click', onPositionAction);
$('#positions').addEventListener('change', onPositionAction);
document.querySelectorAll('.js-connect').forEach((b) => b.id !== 'actCta' && b.addEventListener('click', () => {
  if (!chain.wallet.account) return connectWallet();
  if (b.closest('.wallet')) { chain.disconnect(); return; }
  document.getElementById('simulate').scrollIntoView({ behavior: 'smooth' });
}));
chain.onWallet(() => refreshUser());
select(location.hash.slice(1) || 'spyx', false);
addEventListener('hashchange', () => select(location.hash.slice(1), true));
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(drawChart, 120); });

if (chain.LOCAL) window.__sirocco = { state, chain }; // for the local end-to-end tests

(async () => {
  const cached = cachedLive();
  if (cached) applyLive(cached);
  await chain.loadDeployment();
  if (chain.LOCAL) $('.menu__net').innerHTML = '<i></i>Local fork of X Layer';
  await refreshMarkets();
  chain.tryReconnect().catch(() => {});
  setInterval(refreshMarkets, 30_000);
  setInterval(() => { if (chain.wallet.account && !state.busy) refreshUser(); }, 20_000);
})();
