// Everything the app reads from and sends to X Layer.
import {
  createPublicClient, createWalletClient, custom, http, fallback, defineChain,
  parseAbi, encodePacked, formatUnits, parseUnits, getAddress, maxUint256, decodeEventLog,
  BaseError, ContractFunctionRevertedError, UserRejectedRequestError,
} from './vendor/viem.js';
import { ADDR, CHAIN_ID, EXPLORER, MARKETS, RPCS, TOKENS, levCode } from './config.js';

// ---------- ABIs ----------
const AMPLIFY = parseAbi([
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
  'error Refused(uint8 reason)',
  'error Slippage(uint256 got, uint256 min)',
  'error NotAuthorized()',
  'error Expired()',
  'error BadLeverage(uint8 lev)',
  'error NothingToDo()',
  'error ShieldRefused()',
  'error ShieldOff()',
  'error Busy()',
]);
const ORACLE = parseAbi([
  'function chainlink(uint256 i) view returns (uint256 price, uint256 updatedAt)',
  'function feedStatus(uint256 i) view returns (uint8)',
  'function liquidity(uint256 i) view returns (uint256)',
  'function sessionOpen(uint256 t) view returns (bool)',
]);
const GUARD = parseAbi([
  'function isTripped(uint256 market) view returns (bool)',
  'function beacon() view returns (address)',
  'function pinnedImplementation() view returns (address)',
  'event PolicyDecision(uint256 indexed market, address indexed user, uint256 inputs, uint256 outputs)',
  'event ShieldDecision(uint256 indexed market, address indexed user, uint256 inputs, uint256 outputs)',
  'event Beat(uint256 indexed market, uint8 facts, uint8 state, bool tripped)',
  'function preview(uint256 market) view returns (bool tripped, uint8 state, uint8 f)',
  'error ProcessorUpgraded(address implementation)',
]);
const MORPHO = parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'struct Market { uint128 totalSupplyAssets; uint128 totalSupplyShares; uint128 totalBorrowAssets; uint128 totalBorrowShares; uint128 lastUpdate; uint128 fee; }',
  'function isAuthorized(address authorizer, address authorized) view returns (bool)',
  'function nonce(address authorizer) view returns (uint256)',
  'function setAuthorization(address authorized, bool newIsAuthorized)',
  'function idToMarketParams(bytes32 id) view returns (MarketParams)',
  'function market(bytes32 id) view returns (Market)',
]);
const IRM = parseAbi([
  'struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }',
  'struct Market { uint128 totalSupplyAssets; uint128 totalSupplyShares; uint128 totalBorrowAssets; uint128 totalBorrowShares; uint128 lastUpdate; uint128 fee; }',
  'function borrowRateView(MarketParams marketParams, Market market) view returns (uint256)',
]);
const ERC20 = parseAbi([
  'function balanceOf(address) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);
const FEED = parseAbi([
  'function latestRoundData() view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
  'function getRoundData(uint80 id) view returns (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)',
]);
const ROUTER = parseAbi([
  'struct ExactInputParams { bytes path; address recipient; uint256 amountIn; uint256 amountOutMinimum; }',
  'function exactInput(ExactInputParams params) payable returns (uint256 amountOut)',
]);
const QUOTER = parseAbi([
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
]);

// ---------- setup ----------
const params = new URLSearchParams(location.search);
export const LOCAL = params.has('local');
const LOCAL_RPC = params.get('local') || 'http://127.0.0.1:8547';

export const xlayer = defineChain({
  id: CHAIN_ID,
  name: 'X Layer',
  nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
  rpcUrls: { default: { http: LOCAL ? [LOCAL_RPC] : RPCS } },
  blockExplorers: { default: { name: 'OKLink', url: EXPLORER } },
  contracts: { multicall3: { address: ADDR.multicall3 } },
});

// X Layer's public RPC answers at most 10 calls per JSON-RPC batch: multicall keeps us far under it.
export const pub = createPublicClient({
  chain: xlayer,
  transport: LOCAL ? http(LOCAL_RPC) : fallback(RPCS.map((u) => http(u, { timeout: 12_000 }))),
  batch: { multicall: { batchSize: 4_096, wait: 16 } },
});

export let deployment = null;
export async function loadDeployment() {
  const name = LOCAL ? 'local' : 'xlayer';
  try {
    const r = await fetch(`deployments/${name}.json`, { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    deployment = await r.json();
  } catch {
    deployment = null; // the app still shows live market data without our contracts
  }
  return deployment;
}

const usd6 = (v) => Number(formatUnits(v, 6));
const wad = (v) => Number(formatUnits(v, 18));

// ---------- markets ----------
/**
 * Live facts for every market: price, change, borrowable USDC, borrow APY, status, stats.
 *
 * Everything independent is read at once (viem folds concurrent reads into a few multicalls), so a
 * refresh is a handful of round trips. `onFast` receives every fact but the 24h change as soon as
 * they are in; the change (a search over the feed's rounds) follows in the returned value.
 */
export async function readMarkets(onFast) {
  const read = (address, abi, functionName, args) => pub.readContract({ address, abi, functionName, args });
  // the guard fails closed if TapeOut's processor is upgraded: opens and the Shield stop, closes work
  const pinnedP = deployment
    ? Promise.all([read(deployment.guard, GUARD, 'beacon'), read(deployment.guard, GUARD, 'pinnedImplementation')])
      .then(async ([beacon, want]) => {
        const impl = await read(beacon, parseAbi(['function implementation() view returns (address)']), 'implementation');
        return impl.toLowerCase() === want.toLowerCase();
      })
      .catch(() => true) // keep the optimistic default
    : Promise.resolve(true);

  const fast = await Promise.all(MARKETS.map(async (m) => {
    const i = BigInt(m.index);
    const [latest, mk, mp, tripped, stats, feedStatus] = await Promise.all([
      read(m.feed, FEED, 'latestRoundData'),
      read(ADDR.morpho, MORPHO, 'market', [m.morphoId]),
      read(ADDR.morpho, MORPHO, 'idToMarketParams', [m.morphoId]),
      deployment ? read(deployment.guard, GUARD, 'isTripped', [i]).catch(() => false) : false,
      deployment ? read(deployment.amplify, AMPLIFY, 'stats', [i]).catch(() => null) : null,
      deployment ? read(deployment.oracle, ORACLE, 'feedStatus', [i]).catch(() => null) : null,
    ]);
    let apy = 0;
    try {
      const rate = await read(mp.irm, IRM, 'borrowRateView', [mp, mk]);
      apy = (Math.exp(Number(rate) / 1e18 * 31_536_000) - 1) * 100;
    } catch { /* an IRM without a view */ }
    return {
      latest,
      live: {
        id: m.id, price: Number(latest[1]) / 1e8, chg: null, updatedAt: Number(latest[3]),
        liquidity: usd6(mk.totalSupplyAssets - mk.totalBorrowAssets), apy, tripped, feedStatus, pinned: true,
        supplied: usd6(mk.totalSupplyAssets), borrowed: usd6(mk.totalBorrowAssets),
        stats: stats && { volume: usd6(stats[0]), opens: Number(stats[1]), closes: Number(stats[2]), shields: Number(stats[3]), users: Number(stats[4]) },
      },
    };
  }));
  const pinned = await pinnedP;
  for (const f of fast) f.live.pinned = pinned;
  const map = () => Object.fromEntries(fast.map((f) => [f.live.id, f.live]));
  if (onFast) { try { onFast(map()); } catch { /* painting must not stop the read */ } }

  // a day ago, for every market at once
  await Promise.all(MARKETS.map(async (m, k) => {
    const { latest, live } = fast[k];
    const dayAgo = await roundNear(m.feed, latest[0], live.updatedAt - 86_400).catch(() => null);
    live.chg = dayAgo ? (live.price / dayAgo - 1) * 100 : 0;
  }));
  return map();
}

/**
 * The first answer at or after time t. Rounds of one phase are numbered without gaps, so a 32-way
 * search (32 rounds read in parallel per step) narrows ~260,000 rounds to one in four steps.
 */
async function roundNear(feed, latestId, t) {
  const phase = latestId >> 64n;
  const at = (id) => pub.readContract({ address: feed, abi: FEED, functionName: 'getRoundData', args: [(phase << 64n) | id] })
    .then((r) => ({ id, t: Number(r[3]), v: Number(r[1]) / 1e8 }), () => null);
  let lo = 1n, hi = latestId & ((1n << 64n) - 1n); // the answer is in [lo, hi]
  let best = null;
  for (let step = 0; step < 6 && lo < hi; step++) {
    const span = hi - lo;
    const n = span < 32n ? Number(span) + 1 : 32;
    const ids = [...new Set(Array.from({ length: n }, (_, j) => lo + (span * BigInt(j)) / BigInt(n - 1)))];
    const rows = (await Promise.all(ids.map(at))).filter(Boolean);
    if (!rows.length) return null;
    // the last probe before t and the first at or after it bound the answer
    let below = null, above = null;
    for (const r of rows) {
      if (r.t < t) below = r;
      else if (!above) above = r;
    }
    if (above) best = above;
    const nlo = below ? below.id + 1n : lo;
    const nhi = above ? above.id : hi;
    const stuck = nlo === lo && nhi === hi; // no progress (unreadable rounds)
    lo = nlo; hi = nhi;
    if (lo >= hi || stuck) break;
  }
  if (!best || best.id !== lo) best = (await at(lo)) || best;
  return best ? best.v : null;
}

/** Price history from the Chainlink feed itself: `n` answers spread over the window. */
export async function history(m, seconds, n = 90) {
  const latest = await pub.readContract({ address: m.feed, abi: FEED, functionName: 'latestRoundData' });
  const phase = latest[0] >> 64n;
  const last = latest[0] & ((1n << 64n) - 1n);
  // rounds per second measured on the feed's last 2,000 answers
  const probe = last > 2000n ? last - 2000n : 1n;
  const p = await pub.readContract({ address: m.feed, abi: FEED, functionName: 'getRoundData', args: [(phase << 64n) | probe] });
  const rate = Number(last - probe) / Math.max(1, Number(latest[3] - p[3]));
  const span = BigInt(Math.min(Number(last - 1n), Math.ceil(seconds * rate * 1.6)));
  const ids = Array.from({ length: n }, (_, i) => last - (span * BigInt(n - 1 - i)) / BigInt(n - 1));
  const rows = await Promise.all(ids.map((id) =>
    pub.readContract({ address: m.feed, abi: FEED, functionName: 'getRoundData', args: [(phase << 64n) | id] }).catch(() => null)));
  const since = Number(latest[3]) - seconds;
  const pts = rows.filter(Boolean).map((r) => ({ t: Number(r[3]) * 1000, v: Number(r[1]) / 1e8 }))
    .filter((x) => x.t / 1000 >= since);
  return pts.length >= 2 ? pts : rows.filter(Boolean).map((r) => ({ t: Number(r[3]) * 1000, v: Number(r[1]) / 1e8 }));
}

// ---------- wallet ----------
export const wallet = { account: null, client: null, provider: null };
const listeners = new Set();
export const onWallet = (f) => listeners.add(f);
const emit = () => listeners.forEach((f) => f(wallet.account));

function injected() {
  if (window.okxwallet) return window.okxwallet;
  return window.ethereum || null;
}

export async function connect() {
  const provider = injected();
  if (!provider) throw new Error('No wallet found. Install OKX Wallet or MetaMask.');
  const [acc] = await provider.request({ method: 'eth_requestAccounts' });
  wallet.provider = provider;
  wallet.account = getAddress(acc);
  wallet.client = createWalletClient({ chain: xlayer, transport: custom(provider), account: wallet.account });
  provider.on?.('accountsChanged', (a) => { wallet.account = a[0] ? getAddress(a[0]) : null; if (wallet.client && wallet.account) wallet.client = createWalletClient({ chain: xlayer, transport: custom(provider), account: wallet.account }); emit(); });
  provider.on?.('chainChanged', () => emit());
  await ensureChain();
  emit();
  return wallet.account;
}

export async function tryReconnect() {
  const provider = injected();
  if (!provider) return null;
  const accs = await provider.request({ method: 'eth_accounts' }).catch(() => []);
  if (!accs?.length) return null;
  return connect();
}

export function disconnect() {
  wallet.account = null; wallet.client = null;
  emit();
}

async function ensureChain() {
  const p = wallet.provider;
  const id = Number(await p.request({ method: 'eth_chainId' }));
  if (id === CHAIN_ID) return;
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: '0xc4' }] });
  } catch (e) {
    if (e?.code !== 4902) throw e;
    await p.request({
      method: 'wallet_addEthereumChain',
      params: [{ chainId: '0xc4', chainName: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: RPCS, blockExplorerUrls: [EXPLORER] }],
    });
  }
}

// ---------- user ----------
export async function readUser(account) {
  const [usdc, okb, allowance, authorized] = await Promise.all([
    pub.readContract({ address: ADDR.usdc, abi: ERC20, functionName: 'balanceOf', args: [account] }),
    pub.getBalance({ address: account }),
    deployment ? pub.readContract({ address: ADDR.usdc, abi: ERC20, functionName: 'allowance', args: [account, deployment.amplify] }) : 0n,
    deployment ? pub.readContract({ address: ADDR.morpho, abi: MORPHO, functionName: 'isAuthorized', args: [account, deployment.amplify] }) : false,
  ]);
  const positions = {};
  if (deployment) {
    await Promise.all(MARKETS.map(async (m) => {
      const i = BigInt(m.index);
      const [pos, net, shield, stock] = await Promise.all([
        pub.readContract({ address: deployment.amplify, abi: AMPLIFY, functionName: 'positionOf', args: [account, i] }),
        pub.readContract({ address: deployment.amplify, abi: AMPLIFY, functionName: 'netDeposit', args: [account, i] }),
        pub.readContract({ address: deployment.amplify, abi: AMPLIFY, functionName: 'shieldOf', args: [account, i] }),
        pub.readContract({ address: m.token, abi: ERC20, functionName: 'balanceOf', args: [account] }),
      ]);
      const [collateral, debt, value, ltv, ofLltv] = pos;
      positions[m.id] = {
        collateral: wad(collateral), debt: usd6(debt), value: usd6(value), ltv: wad(ltv), ofLltv: wad(ofLltv),
        net: Number(net) / 1e6, shield: Number(shield), stock: wad(stock), stockRaw: stock,
      };
    }));
  }
  return { usdc: usd6(usdc), usdcRaw: usdc, okb: wad(okb), allowance, authorized, positions };
}

// ---------- quotes ----------
function path(m, reverse = false) {
  const p = reverse ? [...m.buyPath].reverse() : m.buyPath;
  const types = p.map((x, i) => (i % 2 ? 'uint24' : 'address'));
  const vals = p.map((x, i) => (i % 2 ? x : TOKENS[x]));
  return encodePacked(types, vals);
}

/** Stock received for `usdc` (6 decimals) on the market's route. */
export async function quoteBuy(m, usdc) {
  const { result } = await pub.simulateContract({ address: ADDR.quoter, abi: QUOTER, functionName: 'quoteExactInput', args: [path(m), usdc] });
  return result[0];
}

/** USDC received for `stock` (18 decimals) on the market's route back. */
export async function quoteSell(m, stock) {
  const { result } = await pub.simulateContract({ address: ADDR.quoter, abi: QUOTER, functionName: 'quoteExactInput', args: [path(m, true), stock] });
  return result[0];
}

// ---------- actions ----------
const SLIPPAGE = 0.01;
const deadline = () => BigInt(Math.floor(Date.now() / 1000) + 20 * 60);
const REASONS = [
  '', 'Above this market\'s leverage cap', 'Too close to Morpho\'s liquidation threshold',
  'The price on the pool is too far above the oracle right now', 'The oracle is stale',
  'X Layer\'s sequencer is down', 'This market is paused by its breaker', 'Max 2x while the stock market is closed',
];

/** A readable message for a failed call. */
export function explain(e) {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return 'You rejected the request in your wallet.';
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (rev?.data?.errorName === 'Refused') return `Refused by the TapeOut policy circuit: ${REASONS[Number(rev.data.args[0])] || 'reason ' + rev.data.args[0]}.`;
    if (rev?.data?.errorName === 'Slippage') return 'The price moved more than 1%. Try again.';
    if (rev?.data?.errorName === 'NotAuthorized') return 'Sirocco is not authorized on your Morpho account yet.';
    if (rev?.data?.errorName) return `The contract refused: ${rev.data.errorName}.`;
    return e.shortMessage || e.message;
  }
  return e?.message || String(e);
}

async function send(req) {
  const { request } = await pub.simulateContract({ ...req, account: wallet.account });
  // Circuit calls run with a fixed gas budget inside the transaction: a tight wallet estimate can
  // starve them, so we send 1.5x the estimate plus 300k (unused gas is not paid for).
  const est = await pub.estimateContractGas({ ...req, account: wallet.account });
  const hash = await wallet.client.writeContract({ ...request, gas: est * 3n / 2n + 300_000n });
  const rcpt = await pub.waitForTransactionReceipt({ hash });
  if (rcpt.status !== 'success') throw new Error('The transaction failed on chain.');
  lastReceipt = rcpt;
  return hash;
}

let lastReceipt = null;

/** What the circuits decided in the last transaction (policy, Shield, breaker beats), decoded. */
export function lastDecisions() {
  if (!lastReceipt || !deployment) return [];
  const out = [];
  for (const log of lastReceipt.logs) {
    if (log.address.toLowerCase() !== deployment.guard.toLowerCase()) continue;
    try {
      const ev = decodeEventLog({ abi: GUARD, data: log.data, topics: log.topics });
      out.push({ name: ev.eventName, ...ev.args, tx: lastReceipt.transactionHash });
    } catch { /* not ours */ }
  }
  return out;
}

/** Decodes the policy circuit's input and output words (circuits/src/rules.ts layout). */
export function decodePolicy(inputs, outputs) {
  const x = Number(inputs), y = Number(outputs);
  return {
    lev: 1 + (x & 7) / 2, lltv: [62.5, 77, 86, 91.5][(x >> 3) & 3], ratio: ((x >> 5) & 15) / 16,
    impact: ((x >> 9) & 15) / 10, feed: ['fresh', 'market closed', 'stale', 'invalid'][(x >> 13) & 3],
    seqUp: !!((x >> 15) & 1), tripped: !!((x >> 16) & 1), allow: !!(y & 1), reason: (y >> 1) & 7,
  };
}

/** The breaker's live facts for a market (what a beat now would see). */
export async function breakerFacts(m) {
  if (!deployment) return null;
  const [tripped, state, f] = await pub.readContract({ address: deployment.guard, abi: GUARD, functionName: 'preview', args: [BigInt(m.index)] });
  return { tripped, count: (state >> 1) & 7, stale: !!(f & 1), poolFar: !!(f & 2), seqDown: !!(f & 4), dry: !!(f & 8) };
}

/**
 * Opens (or adds to) a position: approve USDC if needed, authorize Sirocco on Morpho by signature
 * (folded into the open), then open. `step` reports progress to the UI.
 */
export async function open(m, usdcAmount, lev, shield = 0, step = () => {}) {
  if (!deployment) throw new Error('Sirocco is not deployed on this network yet.');
  const acct = wallet.account;
  const amount = parseUnits(String(usdcAmount), 6);
  const user = await readUser(acct);
  if (user.usdcRaw < amount) throw new Error('Not enough USDC in your wallet.');
  if (user.allowance < amount) {
    step('Approve USDC');
    await send({ address: ADDR.usdc, abi: ERC20, functionName: 'approve', args: [deployment.amplify, maxUint256] });
  }
  // size of the buy: deposit + borrowed - fee, quoted on the route, 1% slippage
  const L = 1 + levCode(lev) / 2;
  const spend = amount * BigInt(Math.round(L * 1e6)) / 1_000_000n;
  const spendNet = spend - spend / 1000n;
  step('Quote');
  const q = await quoteBuy(m, spendNet);
  const o = { market: BigInt(m.index), usdcIn: amount, stockIn: 0n, lev: levCode(lev), minStockOut: q * BigInt(Math.round((1 - SLIPPAGE) * 1e6)) / 1_000_000n, deadline: deadline(), shield };
  if (user.authorized) {
    step('Open');
    return send({ address: deployment.amplify, abi: AMPLIFY, functionName: 'open', args: [o] });
  }
  step('Authorize Sirocco on Morpho');
  const nonce = await pub.readContract({ address: ADDR.morpho, abi: MORPHO, functionName: 'nonce', args: [acct] });
  const auth = { authorizer: acct, authorized: deployment.amplify, isAuthorized: true, nonce, deadline: deadline() };
  let sig;
  try {
    sig = await wallet.client.signTypedData({
      account: acct,
      domain: { chainId: CHAIN_ID, verifyingContract: ADDR.morpho },
      types: { Authorization: [
        { name: 'authorizer', type: 'address' }, { name: 'authorized', type: 'address' }, { name: 'isAuthorized', type: 'bool' },
        { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' },
      ] },
      primaryType: 'Authorization',
      message: auth,
    });
  } catch (e) {
    if (e instanceof BaseError && e.walk((x) => x instanceof UserRejectedRequestError)) throw e;
    // wallets without typed-data signing: a plain Morpho transaction
    await send({ address: ADDR.morpho, abi: MORPHO, functionName: 'setAuthorization', args: [deployment.amplify, true] });
    step('Open');
    return send({ address: deployment.amplify, abi: AMPLIFY, functionName: 'open', args: [o] });
  }
  const r = `0x${sig.slice(2, 66)}`, s = `0x${sig.slice(66, 130)}`;
  let v = parseInt(sig.slice(130, 132), 16); if (v < 27) v += 27;
  step('Open');
  return send({ address: deployment.amplify, abi: AMPLIFY, functionName: 'authorizeAndOpen', args: [auth, { v, r, s }, o] });
}

/** Approves `spender` for `token` if the allowance is short. */
async function approveIfNeeded(token, spender, amount, step, label) {
  const a = await pub.readContract({ address: token, abi: ERC20, functionName: 'allowance', args: [wallet.account, spender] });
  if (a >= amount) return;
  step(label);
  await send({ address: token, abi: ERC20, functionName: 'approve', args: [spender, maxUint256] });
}

/** 1x: buys the stock on Uniswap with USDC, straight into the wallet. No borrow, no Sirocco fee. */
export async function buy(m, usdcAmount, step = () => {}) {
  const amount = parseUnits(String(usdcAmount), 6);
  const bal = await pub.readContract({ address: ADDR.usdc, abi: ERC20, functionName: 'balanceOf', args: [wallet.account] });
  if (bal < amount) throw new Error('Not enough USDC in your wallet.');
  await approveIfNeeded(ADDR.usdc, ADDR.router, amount, step, 'Approve USDC');
  step('Quote');
  const q = await quoteBuy(m, amount);
  step('Buy');
  return send({ address: ADDR.router, abi: ROUTER, functionName: 'exactInput', args: [{
    path: path(m), recipient: wallet.account, amountIn: amount,
    amountOutMinimum: q * BigInt(Math.round((1 - SLIPPAGE) * 1e6)) / 1_000_000n,
  }] });
}

/** 1x: sells `bps` of the stock held in the wallet for USDC on Uniswap. */
export async function sell(m, bps, step = () => {}) {
  const bal = await pub.readContract({ address: m.token, abi: ERC20, functionName: 'balanceOf', args: [wallet.account] });
  const amount = bal * BigInt(bps) / 10_000n;
  if (amount === 0n) throw new Error(`No ${m.ticker} in your wallet.`);
  await approveIfNeeded(m.token, ADDR.router, amount, step, `Approve ${m.ticker}`);
  step('Quote');
  const q = await quoteSell(m, amount);
  step('Sell');
  return send({ address: ADDR.router, abi: ROUTER, functionName: 'exactInput', args: [{
    path: path(m, true), recipient: wallet.account, amountIn: amount,
    amountOutMinimum: q * BigInt(Math.round((1 - SLIPPAGE) * 1e6)) / 1_000_000n,
  }] });
}

/** Closes `bps` of the position, to USDC or to the stock. */
export async function close(m, bps, toStock, pos, step = () => {}) {
  step('Quote');
  let minOut = 0n;
  const share = bps / 10_000;
  if (toStock && pos.collateral > 0) {
    // the stock left after buying the debt back: collateral minus the debt at the oracle price, 3% slack
    const left = pos.collateral * share - (pos.debt * share) / Math.max(1e-9, pos.value / pos.collateral);
    if (left > 0) minOut = parseUnits((left * 0.97).toFixed(18), 18);
  } else if (!toStock && pos.collateral > 0) {
    const stock = parseUnits((pos.collateral * share).toFixed(18), 18);
    const back = await quoteSell(m, stock);
    const debt = parseUnits((pos.debt * share).toFixed(6), 6);
    const net = back > debt ? back - debt : 0n;
    minOut = net * BigInt(Math.round((1 - SLIPPAGE - 0.001) * 1e6)) / 1_000_000n;
  }
  step('Close');
  const c = { market: BigInt(m.index), fractionBps: BigInt(bps), toStock, minOut, deadline: deadline() };
  return send({ address: deployment.amplify, abi: AMPLIFY, functionName: 'close', args: [c] });
}

export async function setShield(m, trigger) {
  return send({ address: deployment.amplify, abi: AMPLIFY, functionName: 'setShield', args: [BigInt(m.index), trigger] });
}

export const txUrl = (h) => `${EXPLORER}/tx/${h}`;
export const addrUrl = (a) => `${EXPLORER}/address/${a}`;
