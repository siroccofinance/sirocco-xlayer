// Detail row icons, drawn on a 20 grid in the Sirocco duotone language:
// a pale terracotta body for the context, one strong element in the safran to burnt terracotta gradient.

const DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><defs>
  <linearGradient id="di-g" gradientUnits="userSpaceOnUse" x1="3" y1="3" x2="17" y2="17"><stop stop-color="#EE9A4A"/><stop offset="1" stop-color="#B2441C"/></linearGradient>
  <linearGradient id="di-v" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#C2552D" stop-opacity=".26"/><stop offset="1" stop-color="#C2552D" stop-opacity=".04"/></linearGradient>
</defs></svg>`;

const G = 'url(#di-g)';
const P = (o) => `rgba(194,85,45,${o})`;
const S = (d, w = 1.8, c = G) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const svg = (inner) => `<svg viewBox="0 0 20 20" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  price: { label: 'Price', svg: svg(
    `<path d="M2.5 14.6 6.5 9.9l3.2 2.5 5.8-6.9V17H2.5z" fill="url(#di-v)"/>` +
    S('M2.5 14.6 6.5 9.9l3.2 2.5 5.8-6.9') +
    `<circle cx="15.5" cy="5.5" r="2.4" fill="#fff"/><circle cx="15.5" cy="5.5" r="1.6" fill="${G}"/>`) },

  change: { label: '24h change', svg: svg(
    `<rect x="4.4" y="2.6" width="5" height="14.8" rx="2.5" fill="${P(0.12)}"/>` +
    S('M6.9 15.6V4.6M4.4 7.1l2.5-2.5 2.5 2.5') +
    S('M13.1 4.4v11M10.6 12.9l2.5 2.5 2.5-2.5', 1.8, P(0.4))) },

  exposure: { label: 'Max exposure', svg: svg(
    `<rect x="2.6" y="12.6" width="3" height="4.4" rx="1.5" fill="${P(0.2)}"/>` +
    `<rect x="6.6" y="9.6" width="3" height="7.4" rx="1.5" fill="${P(0.3)}"/>` +
    `<rect x="10.6" y="6.6" width="3" height="10.4" rx="1.5" fill="${P(0.42)}"/>` +
    `<rect x="14.6" y="3" width="3" height="14" rx="1.5" fill="${G}"/>`) },

  liquidation: { label: 'Liquidation', svg: svg(
    `<path d="M10 2.3 16.2 4.7v4.6c0 3.9-2.7 6.9-6.2 8.4-3.5-1.5-6.2-4.5-6.2-8.4V4.7z" fill="${P(0.14)}"/>` +
    S('M7.1 10.1l2.1 2.1 3.9-4.2')) },

  maxloss: { label: 'Max loss', svg: svg(
    `<rect x="7.9" y="2.6" width="4.2" height="11" rx="2.1" fill="${P(0.14)}"/>` +
    S('M10 4.4v6.4m-2.4-2.4 2.4 2.4 2.4-2.4') +
    `<rect x="2.6" y="14.4" width="14.8" height="2.8" rx="1.4" fill="${G}"/>`) },

  reserve: { label: 'Leverage funded by', svg: svg(
    `<path d="M3 15.2c4.6-3 9.4-3 14 0-4.6 2.5-9.4 2.5-14 0z" fill="${P(0.2)}"/>` +
    `<path d="M3 10.6c4.6-3 9.4-3 14 0-4.6 2.5-9.4 2.5-14 0z" fill="${P(0.36)}"/>` +
    `<path d="M3 6c4.6-3 9.4-3 14 0-4.6 2.5-9.4 2.5-14 0z" fill="${G}"/>`) },

  risk: { label: 'Risk scale', svg: svg(
    S('M3.15 12.54A7 7 0 0 1 6.09 8.2', 2.4, G) +
    S('M7.84 7.34A7 7 0 0 1 12.16 7.34', 2.4, P(0.3)) +
    S('M13.91 8.2A7 7 0 0 1 16.85 12.54', 2.4, P(0.3)) +
    S('M10 14 6.9 10.6', 1.8) +
    `<circle cx="10" cy="14" r="1.9" fill="${G}"/>`) },

  trading: { label: 'Trading', svg: svg(
    `<circle cx="10" cy="10" r="7.5" fill="${P(0.14)}"/>` +
    S('M10 5.6V10h3.6') +
    `<circle cx="10" cy="10" r="1.2" fill="${G}"/>`) },
};

export const EMPTY = `<span class="empty__ic" aria-hidden="true"><svg viewBox="0 0 20 20">
  <rect x="4.2" y="2.8" width="11.6" height="6" rx="2" fill="${P(0.28)}"/>
  <rect x="2.4" y="5.6" width="15.2" height="11.6" rx="3.2" fill="${G}"/>
  <rect x="11.4" y="9.2" width="6.2" height="4.4" rx="2.2" fill="#fff" fill-opacity=".92"/>
  <circle cx="13.6" cy="11.4" r="1" fill="${G}"/>
</svg></span>`;

export function ensureIconDefs() {
  if (!document.getElementById('di-g')) document.body.insertAdjacentHTML('afterbegin', DEFS);
}
