/**
 * Rule -> circuit compiler.
 *
 * A rule is a plain function from input bits to output bits. The compiler tabulates it over every
 * input, builds a reduced ordered decision diagram per output (shared between outputs) and emits one
 * multiplexer per diagram node. The circuit therefore computes exactly the rule, on every input,
 * which the tests check exhaustively.
 */
import { F, Netlist, T, type Circuit, type Sig } from "./netlist.ts";

export type Rule = (inputs: number[]) => number[];

export interface CompileOptions {
  /** Variable order, from the root of the diagram down (input indices). Defaults to the last input first. */
  order?: number[];
}

/** Truth table of a rule: table[o][x] is output o for the input word x (bit i of x = input i). */
export function tabulate(rule: Rule, nIn: number, nOut: number): Uint8Array[] {
  const size = 2 ** nIn;
  const table = Array.from({ length: nOut }, () => new Uint8Array(size));
  const word: number[] = new Array(nIn).fill(0);
  for (let x = 0; x < size; x++) {
    for (let i = 0; i < nIn; i++) word[i] = (x >>> i) & 1;
    const out = rule(word);
    if (out.length !== nOut) throw new Error(`rule returned ${out.length} outputs, expected ${nOut}`);
    for (let o = 0; o < nOut; o++) table[o][x] = out[o] ? 1 : 0;
  }
  return table;
}

/**
 * Emits the rule into `net`, reading variable i from signal vars[i]. Returns the output signals.
 * `order` lists variable indices from the root of the diagram down.
 */
export function emit(net: Netlist, rule: Rule, vars: Sig[], nOut: number, order: number[]): Sig[] {
  const n = vars.length;
  if ([...order].sort((a, b) => a - b).join() !== Array.from({ length: n }, (_, i) => i).join())
    throw new Error("order must be a permutation of the variables");
  const table = tabulate(rule, n, nOut);

  // Re-index the table so that the root variable is the most significant bit of the index.
  const size = 2 ** n;
  const perm = table.map(() => new Uint8Array(size));
  for (let x = 0; x < size; x++) {
    let y = 0;
    for (let k = 0; k < n; k++) y |= ((x >>> order[k]) & 1) << (n - 1 - k);
    for (let o = 0; o < nOut; o++) perm[o][y] = table[o][x];
  }

  const memo = new Map<string, Sig>();
  const node = (t: Uint8Array, depth: number): Sig => {
    let all0 = true;
    let all1 = true;
    for (let i = 0; i < t.length && (all0 || all1); i++) {
      if (t[i]) all0 = false;
      else all1 = false;
    }
    if (all0) return F;
    if (all1) return T;
    const key = `${depth}:${Buffer.from(t.buffer, t.byteOffset, t.byteLength).toString("base64")}`;
    const seen = memo.get(key);
    if (seen !== undefined) return seen;
    const half = t.length / 2;
    const lo = node(t.subarray(0, half), depth + 1);
    const hi = node(t.subarray(half), depth + 1);
    const s = lo === hi ? lo : net.mux(vars[order[depth]], hi, lo);
    memo.set(key, s);
    return s;
  };
  return perm.map((t) => node(t, 0));
}

export function compile(name: string, rule: Rule, nIn: number, nOut: number, opts: CompileOptions = {}): Circuit {
  const order = opts.order ?? Array.from({ length: nIn }, (_, i) => nIn - 1 - i);
  const net = new Netlist(nIn);
  const vars = Array.from({ length: nIn }, (_, i) => net.in(i));
  return net.finish(name, emit(net, rule, vars, nOut, order));
}

/** Tries a few variable orders and keeps the smallest circuit. */
export function compileBest(name: string, rule: Rule, nIn: number, nOut: number, orders: number[][]): Circuit {
  let best: Circuit | undefined;
  for (const order of orders) {
    const c = compile(name, rule, nIn, nOut, { order });
    if (!best || c.gates < best.gates) best = c;
  }
  if (!best) throw new Error(`${name}: no order given`);
  return best;
}
