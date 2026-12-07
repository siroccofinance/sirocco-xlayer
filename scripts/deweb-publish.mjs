// Publish the static app (app/) to TapeOut DeWEB on X Layer, in the container of circuit #1 (the
// leverage policy) of the Sirocco processor #467: https://1-2-467.tapekit.org/ , tape://1.2.467.tape
//
//   node scripts/deweb-publish.mjs           dry run: what would be written, and the gas
//   SEND=1 node scripts/deweb-publish.mjs    open the container (0.08 OKB, once), upload, bind the name
//
// Resumable: files already on chain with the same SHA-256 and size are skipped.
// Key: ~/.config/sirocco-xlayer/deployer.key (the processor's owner; never printed).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname, dirname } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, parseAbi, formatUnits, defineChain } from '../app/vendor/viem.js';
import { privateKeyToAccount } from './vendor/accounts.js';

const formatEther = (v) => formatUnits(v, 18);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIR = join(root, 'app');
const SEND = process.env.SEND === '1';
const RPC = process.env.RPC || 'https://rpc.xlayer.tech';
const PROCESSOR = '0xF85aC9B76E5053Ec092935FA3EADA6eB09b46578'; // TapeOut processor #467
const TOKEN_ID = 1n; // leverage-policy circuit
const NAME = '1.2.467.tape';
const OPENER = '0x536adD8F30f03b69f6fbF29d425A816A0dC50106';
const SITES = '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6';
const BINDING = '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9';
const CHUNK = 24000;
// what the site needs: no tests, no design lab, no local deployment, no hosting config
const SKIP = [/^e2e\//, /^lab\//, /^\.vercel/, /^\./, /\/\./, /^vercel\.json$/, /^deployments\/local\.json$/];

const chain = defineChain({ id: 196, name: 'X Layer', nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const pub = createPublicClient({ chain, transport: http(RPC, { retryCount: 4 }) });
const account = privateKeyToAccount(readFileSync(join(homedir(), '.config/sirocco-xlayer/deployer.key'), 'utf8').trim().replace(/^(0x)?/, '0x'));
const wallet = createWalletClient({ chain, account, transport: http(RPC, { retryCount: 4 }) });

const openerAbi = parseAbi([
  'function accountOf(address,uint256) view returns (address)',
  'function isOpened(address,uint256) view returns (bool)',
  'function FEE() view returns (uint256)',
  'function open(address,uint256) payable',
]);
const sitesAbi = parseAbi([
  'function fileInfo(address,string) view returns (uint32,string,bytes32,uint40,uint256)',
  'function fallbackPath(address) view returns (string)',
  'function putFile(address,string,string,bytes32,bytes)',
  'function appendChunk(address,string,uint256,bytes)',
  'function setFallback(address,string)',
]);
const bindAbi = parseAbi(['function bind(string,address,uint256) payable', 'function monthlyFee() view returns (uint256)', 'function isContainerLive(address) view returns (bool)']);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon',
};
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
const files = walk(DIR)
  .map((p) => relative(DIR, p).split('\\').join('/'))
  .filter((path) => !SKIP.some((r) => r.test(path)))
  .map((path) => {
    const data = readFileSync(join(DIR, path));
    return { path, data, type: TYPES[extname(path).toLowerCase()] || 'application/octet-stream', sha: '0x' + createHash('sha256').update(data).digest('hex') };
  })
  .sort((a, b) => (a.path === 'index.html' ? -1 : b.path === 'index.html' ? 1 : a.path.localeCompare(b.path)));

const container = await pub.readContract({ address: OPENER, abi: openerAbi, functionName: 'accountOf', args: [PROCESSOR, TOKEN_ID] });
const opened = await pub.readContract({ address: OPENER, abi: openerAbi, functionName: 'isOpened', args: [PROCESSOR, TOKEN_ID] });
const fee = await pub.readContract({ address: OPENER, abi: openerAbi, functionName: 'FEE' });
const bal = await pub.getBalance({ address: account.address });
console.log(`wallet ${account.address}  ${formatEther(bal)} OKB`);
console.log(`container ${container}  opened=${opened}  open fee ${formatEther(fee)} OKB`);

const todo = [];
for (const f of files) {
  let skip = false;
  if (opened) {
    const [size, , sha, , chunks] = await pub.readContract({ address: SITES, abi: sitesAbi, functionName: 'fileInfo', args: [container, f.path] });
    skip = chunks > 0n && Number(size) === f.data.length && sha.toLowerCase() === f.sha && Number(chunks) === Math.ceil(f.data.length / CHUNK);
  }
  if (!skip) todo.push(f);
}
const bytes = todo.reduce((s, f) => s + f.data.length, 0);
const txs = todo.reduce((s, f) => s + Math.max(1, Math.ceil(f.data.length / CHUNK)), 0);
const gasPrice = await pub.getGasPrice();
const estGas = BigInt(Math.round(bytes * 230 + txs * 120000));
console.log(`${files.length} files, ${todo.length} to write: ${(bytes / 1e6).toFixed(2)} MB in ${txs} tx, ~${formatEther(estGas * gasPrice)} OKB gas`);
for (const f of todo) console.log(`  ${f.path}  ${f.data.length} B`);
if (!SEND) process.exit(0);

let nonce = await pub.getTransactionCount({ address: account.address, blockTag: 'pending' });
const pending = [];
async function send(address, abi, functionName, args, value = 0n, gas) {
  const hash = await wallet.writeContract({ address, abi, functionName, args, value, nonce: nonce++, gas, gasPrice: (gasPrice * 12n) / 10n });
  pending.push(hash);
  if (pending.length >= 12) await flush();
  return hash;
}
async function flush() {
  for (const h of pending.splice(0)) {
    const r = await pub.waitForTransactionReceipt({ hash: h, timeout: 120000 });
    if (r.status !== 'success') throw new Error(`tx reverted ${h}`);
  }
}

if (!opened) {
  console.log('opening the container…');
  await send(OPENER, openerAbi, 'open', [PROCESSOR, TOKEN_ID], fee, 400000n);
  await flush();
}
let done = 0;
for (const f of todo) {
  const n = Math.max(1, Math.ceil(f.data.length / CHUNK));
  // chunks of one file land in order: appendChunk checks the index
  for (let i = 0; i < n; i++) {
    const part = '0x' + f.data.subarray(i * CHUNK, (i + 1) * CHUNK).toString('hex');
    const gas = BigInt(Math.round((part.length / 2) * 260 + 400000));
    if (i === 0) await send(SITES, sitesAbi, 'putFile', [container, f.path, f.type, f.sha, part], 0n, gas);
    else await send(SITES, sitesAbi, 'appendChunk', [container, f.path, BigInt(i), part], 0n, gas);
  }
  done++;
  console.log(`${done}/${todo.length} ${f.path}`);
}
await flush();

const fb = await pub.readContract({ address: SITES, abi: sitesAbi, functionName: 'fallbackPath', args: [container] });
if (fb !== 'index.html') await send(SITES, sitesAbi, 'setFallback', [container, 'index.html'], 0n, 300000n);
const live = await pub.readContract({ address: BINDING, abi: bindAbi, functionName: 'isContainerLive', args: [container] }).catch(() => false);
if (!live) {
  const monthly = await pub.readContract({ address: BINDING, abi: bindAbi, functionName: 'monthlyFee' });
  if (monthly > 0n) throw new Error(`the name is no longer free (${formatEther(monthly)} OKB per month): bind it by hand`);
  await send(BINDING, bindAbi, 'bind', [NAME, container, 120n], monthly * 120n, 400000n);
}
await flush();
console.log(`done: https://1-2-467.tapekit.org/  (${NAME})  balance ${formatEther(await pub.getBalance({ address: account.address }))} OKB`);
