/**
 * TapeOut netlists (TAP-02): a builder, the byte encoding and a reference simulator.
 *
 * Signal numbering: 0 is the constant 0, 1 the constant 1, then the nIn inputs, then one signal per
 * element in order. The last nOut signals are the outputs. A NAND reads earlier signals only; a
 * LATCH may read any signal and outputs the value it stored on the previous beat.
 * Bit vectors (inputs, outputs, state) are packed LSB first.
 */

export const OP_NAND = 0x00;
export const OP_LATCH = 0x01;

export type Sig = number;
export type Element = { op: typeof OP_NAND; a: Sig; b: Sig } | { op: typeof OP_LATCH; d: Sig };

export const F: Sig = 0;
export const T: Sig = 1;

export class Netlist {
  readonly nIn: number;
  readonly elements: Element[] = [];
  private nots = new Map<Sig, Sig>();
  private nands = new Map<string, Sig>();

  constructor(nIn: number) {
    this.nIn = nIn;
  }

  /** The signal the next element will produce. */
  get next(): Sig {
    return 2 + this.nIn + this.elements.length;
  }

  in(i: number): Sig {
    if (!Number.isInteger(i) || i < 0 || i >= this.nIn) throw new Error(`no input ${i}`);
    return 2 + i;
  }

  nand(a: Sig, b: Sig): Sig {
    if (a === F || b === F) return T;
    if (a === T) return this.not(b);
    if (b === T) return this.not(a);
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    const seen = this.nands.get(key);
    if (seen !== undefined) return seen;
    const s = this.raw(a, b);
    this.nands.set(key, s);
    return s;
  }

  not(a: Sig): Sig {
    if (a === F) return T;
    if (a === T) return F;
    const seen = this.nots.get(a);
    if (seen !== undefined) return seen;
    const s = this.raw(a, a);
    this.nots.set(a, s);
    this.nots.set(s, a);
    return s;
  }

  and(a: Sig, b: Sig): Sig {
    return this.not(this.nand(a, b));
  }

  or(a: Sig, b: Sig): Sig {
    return this.nand(this.not(a), this.not(b));
  }

  /** s ? hi : lo */
  mux(s: Sig, hi: Sig, lo: Sig): Sig {
    if (hi === lo) return hi;
    if (hi === T && lo === F) return s;
    if (hi === F && lo === T) return this.not(s);
    if (lo === F) return this.and(s, hi);
    if (hi === F) return this.and(this.not(s), lo);
    if (hi === T) return this.or(s, lo);
    if (lo === T) return this.or(this.not(s), hi);
    return this.nand(this.nand(s, hi), this.nand(this.not(s), lo));
  }

  /** A latch; its input is wired later (it may read a signal created after it). */
  latch(): { q: Sig; wire: (d: Sig) => void } {
    const q = this.next;
    const el: Element = { op: OP_LATCH, d: -1 };
    this.elements.push(el);
    return { q, wire: (d) => void ((el as { d: Sig }).d = d) };
  }

  private raw(a: Sig, b: Sig): Sig {
    const s = this.next;
    if (a >= s || b >= s) throw new Error(`NAND reads a later signal (${a}, ${b} >= ${s})`);
    this.elements.push({ op: OP_NAND, a, b });
    return s;
  }

  /** Copies the outputs to the end of the netlist (two NANDs each) and freezes the circuit. */
  finish(name: string, outputs: Sig[]): Circuit {
    const inv = outputs.map((o) => this.raw(o, o));
    for (const x of inv) this.raw(x, x);
    for (const e of this.elements) if (e.op === OP_LATCH && e.d < 0) throw new Error(`${name}: unwired latch`);
    return new Circuit(name, this.nIn, outputs.length, [...this.elements]);
  }
}

export class Circuit {
  readonly name: string;
  readonly nIn: number;
  readonly nOut: number;
  readonly elements: Element[];

  constructor(name: string, nIn: number, nOut: number, elements: Element[]) {
    this.name = name;
    this.nIn = nIn;
    this.nOut = nOut;
    this.elements = elements;
  }

  get gates(): number {
    return this.elements.length;
  }

  get nState(): number {
    return this.elements.filter((e) => e.op === OP_LATCH).length;
  }

  /** TAP-02 bytes: NAND = 0x00 a:u24 b:u24, LATCH = 0x01 d:u24, big endian. */
  bytes(): Uint8Array {
    const out: number[] = [];
    const u24 = (v: number) => out.push((v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
    for (const e of this.elements) {
      out.push(e.op);
      if (e.op === OP_NAND) {
        u24(e.a);
        u24(e.b);
      } else u24(e.d);
    }
    return Uint8Array.from(out);
  }

  hex(): `0x${string}` {
    return `0x${Buffer.from(this.bytes()).toString("hex")}`;
  }

  /** One beat, like the processor's step(). */
  step(state: number[], inputs: number[]): { state: number[]; out: number[] } {
    if (state.length !== this.nState) throw new Error(`${this.name}: state has ${state.length} bits`);
    if (inputs.length !== this.nIn) throw new Error(`${this.name}: ${inputs.length} inputs`);
    const v: number[] = [0, 1, ...inputs];
    const wires: Sig[] = [];
    let k = 0;
    for (const e of this.elements) {
      if (e.op === OP_NAND) v.push(1 - (v[e.a] & v[e.b]));
      else {
        v.push(state[k++]);
        wires.push(e.d);
      }
    }
    return { state: wires.map((d) => v[d]), out: v.slice(v.length - this.nOut) };
  }

  eval(inputs: number[]): number[] {
    if (this.nState) throw new Error(`${this.name} is stateful`);
    return this.step([], inputs).out;
  }
}

export function decode(name: string, data: Uint8Array, nIn: number, nOut: number): Circuit {
  const els: Element[] = [];
  let p = 0;
  const u24 = () => {
    if (p + 3 > data.length) throw new Error("truncated");
    const v = (data[p] << 16) | (data[p + 1] << 8) | data[p + 2];
    p += 3;
    return v;
  };
  while (p < data.length) {
    const op = data[p++];
    if (op === OP_NAND) els.push({ op, a: u24(), b: u24() });
    else if (op === OP_LATCH) els.push({ op, d: u24() });
    else throw new Error(`opcode ${op} at ${p - 1}`);
  }
  return new Circuit(name, nIn, nOut, els);
}

export const bits = (v: number, n: number): number[] => Array.from({ length: n }, (_, i) => (v >>> i) & 1);
export const num = (b: number[]): number => b.reduce((acc, x, i) => acc + x * 2 ** i, 0);

export function pack(b: number[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(b.length / 8));
  b.forEach((x, i) => {
    if (x) out[i >> 3] |= 1 << (i & 7);
  });
  return out;
}

export function unpack(d: Uint8Array, n: number): number[] {
  return Array.from({ length: n }, (_, i) => ((d[i >> 3] ?? 0) >> (i & 7)) & 1);
}
