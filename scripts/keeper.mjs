// Sirocco keeper: beats every market's breaker every 15 minutes and deleverages Shield users who
// got close to Morpho's liquidation. Anyone can run one; Shield calls pay a 0.5% tip.
//
//   KEEPER_KEY=$(cat ~/.config/sirocco-xlayer/keeper.key) node scripts/keeper.mjs [--once] [--rpc URL]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseAbi, defineChain } from '../app/vendor/viem.js';
import { privateKeyToAccount } from './vendor/accounts.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const rpc = args.includes('--rpc') ? args[args.indexOf('--rpc') + 1] : 'https://rpc.xlayer.tech';
const deployment = JSON.parse(readFileSync(join(root, args.includes('--local') ? 'app/deployments/local.json' : 'deployments/xlayer.json'), 'utf8'));
const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
const pub = createPublicClient({ chain, transport: http(rpc) });
const account = privateKeyToAccount(process.env.KEEPER_KEY);
const wallet = createWalletClient({ chain, transport: http(rpc), account });

const AMPLIFY = parseAbi([
  'event ShieldSet(address indexed user, uint256 indexed market, uint8 trigger)',
  'function shieldOf(address user, uint256 market) view returns (uint8)',
  'function positionOf(address user, uint256 i) view returns (uint256 collateral, uint256 debt, uint256 value, uint256 ltv, uint256 ofLltv)',
  'function protect(address user, uint256 mi) returns ((uint256,uint256,uint256,uint256))',
  'function count() view returns (uint256)',
]);
const GUARD = parseAbi([
  'function poke(uint256 market) returns (bool)',
  'function preview(uint256 market) view returns (bool tripped, uint8 state, uint8 f)',
  'function breakers(uint256 market) view returns (uint8 state, uint64 lastCounted)',
]);
const TRIGGERS = [58 / 64, 60 / 64, 61 / 64, 62 / 64];
const BEAT = 15 * 60;
const log = (...a) => console.log(new Date().toISOString(), ...a);

// Shield users, from ShieldSet events (the public RPC serves 100 blocks per eth_getLogs).
const users = new Set();
let scanned = BigInt(deployment.block) - 1n;
async function scan() {
  const head = await pub.getBlockNumber();
  while (scanned < head) {
    const to = scanned + 100n > head ? head : scanned + 100n;
    const logs = await pub.getContractEvents({ address: deployment.amplify, abi: AMPLIFY, eventName: 'ShieldSet', fromBlock: scanned + 1n, toBlock: to });
    for (const l of logs) users.add(`${l.args.user}:${l.args.market}`);
    scanned = to;
  }
}

async function send(address, abi, functionName, args) {
  const { request } = await pub.simulateContract({ address, abi, functionName, args, account });
  const hash = await wallet.writeContract({ ...request, gas: request.gas ? request.gas * 3n / 2n + 300_000n : undefined });
  const r = await pub.waitForTransactionReceipt({ hash });
  return { hash, ok: r.status === 'success' };
}

async function tick() {
  const n = Number(await pub.readContract({ address: deployment.amplify, abi: AMPLIFY, functionName: 'count' }));
  const now = Math.floor(Date.now() / 1000);
  for (let m = 0; m < n; m++) {
    const [state, last] = await pub.readContract({ address: deployment.guard, abi: GUARD, functionName: 'breakers', args: [BigInt(m)] });
    const [tripped,, f] = await pub.readContract({ address: deployment.guard, abi: GUARD, functionName: 'preview', args: [BigInt(m)] });
    const changes = tripped !== Boolean(state & 1) || (state & 1 && f & 16);
    if (changes || now - Number(last) > 6 * 3600) {
      const r = await send(deployment.guard, GUARD, 'poke', [BigInt(m)]).catch((e) => ({ err: e.shortMessage || e.message }));
      log(`poke market ${m}`, r);
    }
  }
  await scan();
  for (const key of users) {
    const [user, m] = key.split(':');
    const trig = Number(await pub.readContract({ address: deployment.amplify, abi: AMPLIFY, functionName: 'shieldOf', args: [user, BigInt(m)] }));
    if (!trig) continue;
    const pos = await pub.readContract({ address: deployment.amplify, abi: AMPLIFY, functionName: 'positionOf', args: [user, BigInt(m)] });
    const ofLltv = Number(pos[4]) / 1e18;
    if (ofLltv < TRIGGERS[trig - 1]) continue;
    const r = await send(deployment.amplify, AMPLIFY, 'protect', [user, BigInt(m)]).catch((e) => ({ err: e.shortMessage || e.message }));
    log(`protect ${user} market ${m} at ${(ofLltv * 100).toFixed(1)}% of the LLTV`, r);
  }
}

log(`keeper ${account.address} on ${rpc}, amplify ${deployment.amplify}`);

// a line every 30 minutes so the logs show it is alive, and a warning before gas runs out
let lastHeartbeat = 0;
async function heartbeat() {
  if (Date.now() - lastHeartbeat < 30 * 60_000) return;
  lastHeartbeat = Date.now();
  const bal = await pub.getBalance({ address: account.address });
  const okb = Number(bal) / 1e18;
  log(`alive: ${users.size} Shield settings seen, block ${scanned}, ${okb.toFixed(5)} OKB${okb < 0.003 ? '  LOW GAS: top up the keeper' : ''}`);
}
if (args.includes('--once')) await tick();
else {
  for (;;) {
    await tick().catch((e) => log('tick failed', e.shortMessage || e.message));
    await heartbeat().catch(() => {});
    await new Promise((r) => setTimeout(r, 60_000));
  }
}
