// Mainnet battery: every user-facing function of Sirocco Amplify, with real (small) money on X Layer.
// Writes docs/mainnet-battery.md with each step, what was expected, what happened, and the transaction.
//
//   KEY=$(cat ~/.config/sirocco-xlayer/deployer.key) node scripts/mainnet-battery.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createPublicClient, createWalletClient, http, parseAbi, defineChain, encodePacked, maxUint256,
  BaseError, ContractFunctionRevertedError,
} from '../app/vendor/viem.js';
import { privateKeyToAccount } from './vendor/accounts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dep = JSON.parse(readFileSync(join(root, 'deployments/xlayer.json'), 'utf8'));
const RPC = 'https://rpc.xlayer.tech';
const EXPLORER = 'https://www.oklink.com/xlayer';
const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 20_000, retryCount: 4 }) });
const me = privateKeyToAccount(process.env.KEY);
const wallet = createWalletClient({ chain, transport: http(RPC), account: me });

const MORPHO = '0xeb00C490E888286357dC5B0a35D37D9260D11Ab5';
const USDC = '0xB6CEceAB302E2E4948951eE7843FC24E92933061';
const QUOTER = '0x976183AC3d09840D243A88c0268BADb3B3e3259f';
const T = {
  USDC, USDG: '0x4ae46a509F6b1D9056937BA4500cb143933D2dc8',
  SPYx: '0xE7E553Cd128F0011777323A0b44a7b96EA1CB540', QQQx: '0x4C1AE29c159838fC1b224636E28E086EB69101f7',
  NVDAx: '0xa8ddb5Cd96b5222AFe198316E9A57CAA642850D5', GOOGLx: '0xf8c5308F80E459bb53d9EbE689854d9cBb2Caa6f',
};
const M = [
  { i: 0n, name: 'SPYx', buy: ['USDC', 100, 'USDG', 500, 'SPYx'] },
  { i: 1n, name: 'QQQx', buy: ['USDC', 500, 'QQQx'] },
  { i: 2n, name: 'NVDAx', buy: ['USDC', 100, 'USDG', 500, 'NVDAx'] },
  { i: 3n, name: 'GOOGLx', buy: ['USDC', 100, 'USDG', 500, 'SPYx', 500, 'GOOGLx'] },
];
const [SPY, QQQ, NVDA, GOOGL] = M;

const AMP = parseAbi([
  'struct OpenParams { uint256 market; uint256 usdcIn; uint256 stockIn; uint8 lev; uint256 minStockOut; uint256 deadline; uint8 shield; }',
  'struct CloseParams { uint256 market; uint256 fractionBps; bool toStock; uint256 minOut; uint256 deadline; }',
  'struct Authorization { address authorizer; address authorized; bool isAuthorized; uint256 nonce; uint256 deadline; }',
  'struct Signature { uint8 v; bytes32 r; bytes32 s; }',
  'function open(OpenParams o) returns ((uint256,uint256,uint256,uint256))',
  'function authorizeAndOpen(Authorization a, Signature s, OpenParams o) returns ((uint256,uint256,uint256,uint256))',
  'function close(CloseParams c) returns ((uint256,uint256,uint256,uint256))',
  'function setShield(uint256 mi, uint8 trigger)',
  'function protect(address user, uint256 mi) returns ((uint256,uint256,uint256,uint256))',
  'function positionOf(address user, uint256 i) view returns (uint256 collateral, uint256 debt, uint256 value, uint256 ltv, uint256 ofLltv)',
  'function netDeposit(address user, uint256 market) view returns (int256)',
  'function shieldOf(address user, uint256 market) view returns (uint8)',
  'function stats(uint256 market) view returns (uint128 volume, uint64 opens, uint64 closes, uint64 shields, uint64 users)',
  'error Refused(uint8 reason)', 'error Slippage(uint256 got, uint256 min)', 'error NotAuthorized()', 'error Expired()',
  'error BadLeverage(uint8 lev)', 'error BadMarket(uint256 market)', 'error NothingToDo()', 'error ShieldRefused()',
  'error ShieldOff()', 'error Busy()', 'error BadFraction(uint256 bps)', 'error ShieldNoProgress()',
]);
const ERC20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)', 'function allowance(address,address) view returns (uint256)']);
const MORPHO_ABI = parseAbi(['function nonce(address) view returns (uint256)', 'function isAuthorized(address,address) view returns (bool)']);
const QUOTER_ABI = parseAbi(['function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] a, uint32[] b, uint256 c)']);
const GUARD = parseAbi(['function poke(uint256 market) returns (bool)', 'function isTripped(uint256) view returns (bool)']);

// ---------- report ----------
const rows = [];
let failures = 0;
const usd = (x) => (Number(x) / 1e6).toFixed(4);
function record(step, expected, result, ok, hash) {
  rows.push({ step, expected, result, ok, hash });
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${step}  ->  ${result}${hash ? '  ' + hash : ''}`);
}

const path = (m, rev = false) => {
  const p = rev ? [...m.buy].reverse() : m.buy;
  return encodePacked(p.map((x, i) => (i % 2 ? 'uint24' : 'address')), p.map((x, i) => (i % 2 ? x : T[x])));
};
const quote = async (m, amount, rev = false) => (await pub.simulateContract({ address: QUOTER, abi: QUOTER_ABI, functionName: 'quoteExactInput', args: [path(m, rev), amount] })).result[0];
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 1200);

async function send(address, abi, functionName, args) {
  const { request } = await pub.simulateContract({ address, abi, functionName, args, account: me });
  const gas = await pub.estimateContractGas({ address, abi, functionName, args, account: me });
  const hash = await wallet.writeContract({ ...request, gas: gas * 3n / 2n + 300_000n });
  const r = await pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error('reverted on chain ' + hash);
  return { hash, gasUsed: r.gasUsed };
}

/** The custom error a call would revert with (simulated, no transaction). */
async function revertOf(address, abi, functionName, args, account = me.address) {
  try {
    await pub.simulateContract({ address, abi, functionName, args, account });
    return 'no revert';
  } catch (e) {
    const r = e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (r?.data?.errorName) return `${r.data.errorName}(${(r.data.args || []).join(',')})`;
    return e.shortMessage || String(e);
  }
}

const pos = async (m) => {
  const [c, d, v, ltv, of] = await pub.readContract({ address: dep.amplify, abi: AMP, functionName: 'positionOf', args: [me.address, m.i] });
  return { c, d, v, ltv: Number(ltv) / 1e18, of: Number(of) / 1e18, lev: v > d ? Number(v) / Number(v - d) : 0 };
};

async function openParams(m, usdc, lev, shield = 0) {
  const L = 1 + lev / 2;
  const spend = usdc * BigInt(Math.round(L * 1e6)) / 1_000_000n;
  const q = await quote(m, spend - spend / 1000n);
  return { market: m.i, usdcIn: usdc, stockIn: 0n, lev, minStockOut: q * 99n / 100n, deadline: deadline(), shield };
}

async function closeParams(m, bps, toStock) {
  const p = await pos(m);
  let minOut = 0n;
  const coll = p.c * BigInt(bps) / 10_000n;
  const debt = p.d * BigInt(bps) / 10_000n;
  if (!toStock) {
    const back = await quote(m, coll, true);
    minOut = back > debt ? (back - debt) * 98n / 100n : 0n;
  } else {
    minOut = coll * 90n / 100n * (p.v - p.d) / (p.v || 1n);
  }
  return { market: m.i, fractionBps: BigInt(bps), toStock, minOut, deadline: deadline() };
}

// ---------- the battery ----------
const usdc0 = await pub.readContract({ address: USDC, abi: ERC20, functionName: 'balanceOf', args: [me.address] });
console.log(`wallet ${me.address}: ${usd(usdc0)} USDC`);

// 1. approve
if ((await pub.readContract({ address: USDC, abi: ERC20, functionName: 'allowance', args: [me.address, dep.amplify] })) < 10n ** 12n) {
  const r = await send(USDC, ERC20, 'approve', [dep.amplify, maxUint256]);
  record('Approve USDC for SiroccoAmplify', 'success', 'approved', true, r.hash);
}

// 2. refusals, simulated before anything is open (no gas spent)
const authed = await pub.readContract({ address: MORPHO, abi: MORPHO_ABI, functionName: 'isAuthorized', args: [me.address, dep.amplify] });
if (!authed) {
  const e = await revertOf(dep.amplify, AMP, 'open', [await openParams(SPY, 1_000_000n, 2)]);
  record('Open before authorizing Sirocco on Morpho', 'NotAuthorized()', e, e === 'NotAuthorized()');
}

// 3. first open: Morpho authorization by signature + open + Shield, one transaction
{
  const nonce = await pub.readContract({ address: MORPHO, abi: MORPHO_ABI, functionName: 'nonce', args: [me.address] });
  const auth = { authorizer: me.address, authorized: dep.amplify, isAuthorized: true, nonce, deadline: deadline() };
  const sig = await me.signTypedData({
    domain: { chainId: 196, verifyingContract: MORPHO },
    types: { Authorization: [{ name: 'authorizer', type: 'address' }, { name: 'authorized', type: 'address' }, { name: 'isAuthorized', type: 'bool' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] },
    primaryType: 'Authorization', message: auth,
  });
  const s = { r: `0x${sig.slice(2, 66)}`, s: `0x${sig.slice(66, 130)}`, v: parseInt(sig.slice(130, 132), 16) };
  const o = await openParams(SPY, 1_500_000n, 2, 3);
  const r = authed
    ? await send(dep.amplify, AMP, 'open', [o])
    : await send(dep.amplify, AMP, 'authorizeAndOpen', [auth, s, o]);
  const p = await pos(SPY);
  const sh = await pub.readContract({ address: dep.amplify, abi: AMP, functionName: 'shieldOf', args: [me.address, SPY.i] });
  record('S&P 500: authorize by signature + open 1.5 USDC at 2x + Shield at 95.3%, one transaction', 'leverage ~2.0x, Shield 3',
    `leverage ${p.lev.toFixed(3)}x, LTV ${(p.ltv * 100).toFixed(2)}%, Shield ${sh}, gas ${r.gasUsed}`, Math.abs(p.lev - 2) < 0.05 && sh === 3, r.hash);
}

// 4. each market at a different leverage, up to its cap
for (const [m, usdc, lev, want] of [[QQQ, 1_500_000n, 4, 3], [NVDA, 1_500_000n, 3, 2.5], [GOOGL, 1_000_000n, 1, 1.5]]) {
  const r = await send(dep.amplify, AMP, 'open', [await openParams(m, usdc, lev)]);
  const p = await pos(m);
  record(`${m.name}: open ${usd(usdc)} USDC at ${want}x`, `leverage ~${want}x, under 81.25% of the LLTV`,
    `leverage ${p.lev.toFixed(3)}x, ${(p.of * 100).toFixed(1)}% of the LLTV, gas ${r.gasUsed}`, Math.abs(p.lev - want) < 0.06 && p.of < 0.8125, r.hash);
}

// 5. what the circuits and the contract must refuse (simulated: a refusal costs nothing)
for (const [label, fn, args, want] of [
  ['NVIDIA at 3x (cap 2.5x on a 77% market)', 'open', [await openParams(NVDA, 500_000n, 4)], 'Refused(1)'],
  ['S&P 500 at 3.5x (cap 3x on an 86% market)', 'open', [await openParams(SPY, 500_000n, 5)], 'Refused(1)'],
  ['Leverage code 0', 'open', [{ ...(await openParams(SPY, 500_000n, 2)), lev: 0 }], 'BadLeverage(0)'],
  ['Expired deadline', 'open', [{ ...(await openParams(SPY, 500_000n, 2)), deadline: 1n }], 'Expired()'],
  ['Market 4 (does not exist)', 'open', [{ ...(await openParams(SPY, 500_000n, 2)), market: 4n }], 'BadMarket(4)'],
  ['Shield rescue of a healthy position', 'protect', [me.address, SPY.i], 'ShieldRefused()'],
  ['Shield rescue of a position without Shield', 'protect', [me.address, QQQ.i], 'ShieldOff()'],
  ['Close 0%', 'close', [{ market: 0n, fractionBps: 0n, toStock: false, minOut: 0n, deadline: deadline() }], 'BadFraction(0)'],
  ['Close with an impossible minimum out', 'close', [{ market: 0n, fractionBps: 10_000n, toStock: false, minOut: 10n ** 9n, deadline: deadline() }], 'Slippage'],
]) {
  const e = await revertOf(dep.amplify, AMP, fn, args);
  record(`Refuse: ${label}`, want, e, e.startsWith(want));
}
{
  const stranger = '0x000000000000000000000000000000000000dEaD';
  const e = await revertOf(dep.amplify, AMP, 'open', [await openParams(SPY, 500_000n, 2)], stranger);
  record('Refuse: an account that never authorized Sirocco', 'NotAuthorized()', e, e === 'NotAuthorized()');
}

// 6. add to a position
{
  const before = await pos(SPY);
  const r = await send(dep.amplify, AMP, 'open', [await openParams(SPY, 500_000n, 2, 0)]);
  const p = await pos(SPY);
  const sh = await pub.readContract({ address: dep.amplify, abi: AMP, functionName: 'shieldOf', args: [me.address, SPY.i] });
  record('S&P 500: add 0.5 USDC at 2x to the open position (Shield left as is)', 'debt +0.5, still ~2x, Shield still 3',
    `debt ${usd(before.d)} -> ${usd(p.d)}, leverage ${p.lev.toFixed(3)}x, Shield ${sh}`, p.d > before.d && Math.abs(p.lev - 2) < 0.05 && sh === 3, r.hash);
}

// 7. Shield settings
{
  let r = await send(dep.amplify, AMP, 'setShield', [NVDA.i, 0]);
  let sh = await pub.readContract({ address: dep.amplify, abi: AMP, functionName: 'shieldOf', args: [me.address, NVDA.i] });
  record('NVIDIA: Shield on at 90.6%', 'shieldOf = 1', `shieldOf = ${sh}`, sh === 1, r.hash);
  r = await send(dep.amplify, AMP, 'setShield', [SPY.i, 255]);
  sh = await pub.readContract({ address: dep.amplify, abi: AMP, functionName: 'shieldOf', args: [me.address, SPY.i] });
  record('S&P 500: Shield off', 'shieldOf = 0', `shieldOf = ${sh}`, sh === 0, r.hash);
  const e = await revertOf(dep.amplify, AMP, 'setShield', [SPY.i, 4]);
  record('Refuse: Shield trigger 4', 'ShieldOff()', e, e === 'ShieldOff()');
}

// 8. the breakers, beaten by the keeper's wallet
if (process.env.KEEPER_KEY) {
  const k = privateKeyToAccount(process.env.KEEPER_KEY);
  const kw = createWalletClient({ chain, transport: http(RPC), account: k });
  for (const m of M) {
    const { request } = await pub.simulateContract({ address: dep.guard, abi: GUARD, functionName: 'poke', args: [m.i], account: k });
    const gas = await pub.estimateContractGas({ address: dep.guard, abi: GUARD, functionName: 'poke', args: [m.i], account: k });
    const hash = await kw.writeContract({ ...request, gas: gas * 3n / 2n + 300_000n });
    const rc = await pub.waitForTransactionReceipt({ hash });
    const tripped = await pub.readContract({ address: dep.guard, abi: GUARD, functionName: 'isTripped', args: [m.i] });
    record(`${m.name} breaker: beaten by the keeper (TapeOut step with LATCH state)`, 'healthy', tripped ? 'tripped' : 'healthy', rc.status === 'success' && !tripped, hash);
  }
}

// 9. closes
{
  const before = await pos(QQQ);
  const r = await send(dep.amplify, AMP, 'close', [await closeParams(QQQ, 5_000, false)]);
  const p = await pos(QQQ);
  record('Nasdaq 100: close 50% to USDC', 'half the debt, same leverage', `debt ${usd(before.d)} -> ${usd(p.d)}, leverage ${before.lev.toFixed(3)}x -> ${p.lev.toFixed(3)}x`,
    Math.abs(Number(p.d) * 2 - Number(before.d)) < Number(before.d) * 0.01 && Math.abs(p.lev - before.lev) < 0.05, r.hash);
}
for (const [m, toStock, label] of [[NVDA, false, 'NVIDIA: close 100% to USDC'], [GOOGL, true, 'Alphabet: close 100% to the stock (GOOGLx)'], [SPY, false, 'S&P 500: close 100% to USDC'], [QQQ, false, 'Nasdaq 100: close the other 50%']]) {
  const tok = toStock ? T[m.name] : USDC;
  const b0 = await pub.readContract({ address: tok, abi: ERC20, functionName: 'balanceOf', args: [me.address] });
  const r = await send(dep.amplify, AMP, 'close', [await closeParams(m, 10_000, toStock)]);
  const b1 = await pub.readContract({ address: tok, abi: ERC20, functionName: 'balanceOf', args: [me.address] });
  const p = await pos(m);
  record(label, 'no collateral, no debt left', `collateral ${p.c}, debt ${p.d}, received ${toStock ? (Number(b1 - b0) / 1e18).toFixed(6) + ' ' + m.name : usd(b1 - b0) + ' USDC'}`,
    p.c === 0n && p.d === 0n && b1 > b0, r.hash);
}

// 10. nothing left behind, books right
{
  let dust = 0n;
  for (const t of Object.values(T)) dust += await pub.readContract({ address: t, abi: ERC20, functionName: 'balanceOf', args: [dep.amplify] });
  record('SiroccoAmplify holds no USDC, USDG or stock after everything', '0', String(dust), dust === 0n);
  let opens = 0n, closes = 0n, volume = 0n;
  for (const m of M) {
    const s = await pub.readContract({ address: dep.amplify, abi: AMP, functionName: 'stats', args: [m.i] });
    volume += s[0]; opens += s[1]; closes += s[2];
  }
  record('On-chain stats', 'opens 5, closes 5', `opens ${opens}, closes ${closes}, volume ${usd(volume)} USDC`, opens >= 5n && closes >= 5n);
  // the Alphabet position came back as GOOGLx: value it at Chainlink before comparing
  const usdc1 = await pub.readContract({ address: USDC, abi: ERC20, functionName: 'balanceOf', args: [me.address] });
  const googl = await pub.readContract({ address: T.GOOGLx, abi: ERC20, functionName: 'balanceOf', args: [me.address] });
  const px = await pub.readContract({ address: '0x64B67C4C176E78064E0470a062C83c17AE0FA779', abi: parseAbi(['function latestAnswer() view returns (int256)']), functionName: 'latestAnswer' });
  const googlUsd = googl * BigInt(px) / 10n ** 20n; // 18 + 8 - 6 decimals
  const cost = usdc0 - usdc1 - googlUsd;
  record('Round trip cost of all 5 positions (the treasury is this wallet, so fees come back)', 'under 1% of the 6 USDC used',
    `${usd(usdc0)} -> ${usd(usdc1)} USDC + ${(Number(googl) / 1e18).toFixed(6)} GOOGLx ($${usd(googlUsd)}): cost ${usd(cost)} USDC`, cost < 60_000n);
}

// ---------- report ----------
const out = join(root, 'docs');
mkdirSync(out, { recursive: true });
const md = [
  '# Mainnet battery',
  '',
  `Real transactions on X Layer mainnet against SiroccoAmplify [\`${dep.amplify}\`](${EXPLORER}/address/${dep.amplify}), ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC, wallet \`${me.address}\`. Refusals are simulated (no gas); everything else is a mined transaction. Script: \`scripts/mainnet-battery.mjs\`.`,
  '',
  `**${rows.length - failures} / ${rows.length} passed.**`,
  '',
  '| # | Step | Expected | Result | | Tx |',
  '|---|---|---|---|---|---|',
  ...rows.map((r, i) => `| ${i + 1} | ${r.step} | ${r.expected} | ${r.result} | ${r.ok ? '✅' : '❌'} | ${r.hash ? `[${r.hash.slice(0, 10)}…](${EXPLORER}/tx/${r.hash})` : 'simulated'} |`),
  '',
].join('\n');
writeFileSync(join(out, 'mainnet-battery.md'), md);
console.log(`\n${rows.length - failures}/${rows.length} passed -> docs/mainnet-battery.md`);
process.exit(failures ? 1 : 0);
