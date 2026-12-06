import assert from "node:assert/strict";
import { test } from "node:test";
import { breakerCircuit, policyCircuit, shieldCircuit } from "../src/circuits.ts";
import { decode, bits, pack, unpack } from "../src/netlist.ts";
import {
  BREAKER_IN,
  BREAKER_RESET,
  FEED,
  POLICY_IN,
  REASON,
  SHIELD_IN,
  breakerRule,
  decodeBreakerState,
  decodePolicy,
  encodeBreaker,
  encodeBreakerState,
  encodePolicy,
  encodeShield,
  levFromCode,
  LLTV_CLASSES,
  policyBits,
  policyRule,
  shieldBits,
  shieldRule,
  type BreakerState,
} from "../src/rules.ts";

const policy = policyCircuit();
const shield = shieldCircuit();
const breaker = breakerCircuit();

test("policy circuit equals the rule on all 131,072 inputs", () => {
  for (let x = 0; x < 2 ** POLICY_IN; x++) {
    const v = bits(x, POLICY_IN);
    assert.deepEqual(policy.eval(v), policyBits(v), `input ${x}`);
  }
});

test("shield circuit equals the rule on all 8,192 inputs", () => {
  for (let x = 0; x < 2 ** SHIELD_IN; x++) {
    const v = bits(x, SHIELD_IN);
    assert.deepEqual(shield.eval(v), shieldBits(v), `input ${x}`);
  }
});

test("breaker circuit equals the rule from every state and input", () => {
  for (let s = 0; s < 16; s++) {
    for (let x = 0; x < 2 ** BREAKER_IN; x++) {
      const st = decodeBreakerState(bits(s, 4));
      const inp = bits(x, BREAKER_IN);
      const r = breakerRule(st, { stale: inp[0], poolFar: inp[1], seqDown: inp[2], dry: inp[3], counts: inp[4] });
      const got = breaker.step(bits(s, 4), inp);
      assert.deepEqual(got.state, encodeBreakerState(r.next), `state ${s} input ${x}`);
      assert.deepEqual(got.out, [r.tripped, r.healthy], `state ${s} input ${x}`);
    }
  }
});

test("encodings round trip", () => {
  for (let x = 0; x < 2 ** POLICY_IN; x += 97) {
    const v = bits(x, POLICY_IN);
    assert.deepEqual(encodePolicy(decodePolicy(v)), v);
  }
  assert.deepEqual(unpack(pack([1, 0, 1, 1, 0, 0, 0, 0, 1]), 9), [1, 0, 1, 1, 0, 0, 0, 0, 1]);
});

test("netlists decode back to the same circuit", () => {
  for (const c of [policy, shield, breaker]) {
    const d = decode(c.name, c.bytes(), c.nIn, c.nOut);
    assert.equal(d.gates, c.gates);
    assert.equal(d.nState, c.nState);
    assert.equal(d.hex(), c.hex());
  }
});

test("outputs are the last signals and NANDs only read earlier signals", () => {
  for (const c of [policy, shield, breaker]) {
    c.elements.forEach((e, i) => {
      const own = 2 + c.nIn + i;
      if (e.op === 0) assert.ok(e.a < own && e.b < own, `${c.name} element ${i}`);
      else assert.ok(e.d < 2 + c.nIn + c.elements.length, `${c.name} latch ${i}`);
    });
  }
});

// ---- the policy, in words ------------------------------------------------------------------------

const base = { lev: 2, lltv: 1, ratio: 12, impact: 2, feed: FEED.FRESH, seqUp: 1, tripped: 0 };
const ask = (p: Partial<typeof base>) => {
  const v = encodePolicy({ ...base, ...p });
  const [allow, ...r] = policy.eval(v);
  return { allow, reason: r[0] + 2 * r[1] + 4 * r[2] };
};

test("policy: 2x NVIDIA (77% LLTV) at 60% of the LLTV is allowed", () => {
  assert.deepEqual(ask({}), { allow: 1, reason: REASON.OK });
});

test("policy: leverage caps follow the LLTV (2x, 2.5x, 3x, 3x)", () => {
  const caps = LLTV_CLASSES.map((_, c) => {
    let k = 0;
    while (k < 7 && ask({ lltv: c, lev: k + 1, ratio: 8, impact: 0 }).allow) k++;
    return levFromCode(k);
  });
  assert.deepEqual(caps, [2, 2.5, 3, 3]);
  assert.equal(ask({ lltv: 1, lev: 4 }).reason, REASON.LEVERAGE);
});

test("policy: real positions at the cap fit under 13/16 of the LLTV", () => {
  // LTV after an open at leverage L is 1 - 1/L (before costs)
  for (const [c, lltv] of LLTV_CLASSES.entries()) {
    const k = [2, 3, 4, 4][c];
    const ltv = 1 - 1 / levFromCode(k);
    const ratio = Math.ceil((ltv / lltv) * 16);
    assert.equal(ask({ lltv: c, lev: k, ratio, impact: 0 }).allow, 1, `class ${c}`);
  }
});

test("policy: too close to the LLTV is refused", () => {
  assert.equal(ask({ ratio: 13 }).allow, 1);
  assert.deepEqual(ask({ ratio: 14 }), { allow: 0, reason: REASON.RATIO });
});

test("policy: the price-impact limit tightens with leverage", () => {
  assert.equal(ask({ lev: 1, impact: 10 }).allow, 1);
  assert.equal(ask({ lev: 1, impact: 11 }).reason, REASON.IMPACT);
  assert.equal(ask({ lev: 3, impact: 6 }).allow, 1);
  assert.equal(ask({ lev: 3, impact: 7 }).reason, REASON.IMPACT);
});

test("policy: while the stock market is closed, the same caps and a wider impact band", () => {
  assert.equal(ask({ feed: FEED.CLOSED, lev: 2, impact: 13 }).allow, 1);
  assert.equal(ask({ feed: FEED.CLOSED, lev: 4, lltv: 2, ratio: 12, impact: 10 }).allow, 1);
  assert.equal(ask({ feed: FEED.CLOSED, lev: 4, lltv: 2, impact: 11 }).reason, REASON.IMPACT);
  assert.equal(ask({ feed: FEED.CLOSED, lev: 4, lltv: 1 }).reason, REASON.LEVERAGE);
  assert.equal(ask({ feed: FEED.CLOSED, lev: 4, lltv: 2, ratio: 14 }).reason, REASON.RATIO);
});

test("policy: broken feed, sequencer down and a tripped breaker refuse, in that order of priority", () => {
  assert.equal(ask({ feed: FEED.STALE }).reason, REASON.FEED);
  assert.equal(ask({ feed: FEED.INVALID }).reason, REASON.FEED);
  assert.equal(ask({ seqUp: 0, feed: FEED.STALE }).reason, REASON.SEQUENCER);
  assert.equal(ask({ tripped: 1, seqUp: 0 }).reason, REASON.BREAKER);
});

test("policy: any refusal has a non-zero reason and any allow has reason 0", () => {
  for (let x = 0; x < 2 ** POLICY_IN; x += 7) {
    const r = policyRule(decodePolicy(bits(x, POLICY_IN)));
    assert.equal(r.allow === 1, r.reason === REASON.OK);
  }
});

// ---- the Shield ------------------------------------------------------------------------------------

const sh = (s: Partial<{ ratio: number; trigger: number; dev: number; seqUp: number; feedOk: number }>) => {
  const v = encodeShield({ ratio: 60, trigger: 1, dev: 1, seqUp: 1, feedOk: 1, ...s });
  const [allow, d0, d1] = shield.eval(v);
  return { allow, depth: d0 + 2 * d1 };
};

test("shield: acts from the user's trigger, not before", () => {
  assert.equal(sh({ ratio: 59 }).allow, 0);
  assert.deepEqual(sh({ ratio: 60 }), { allow: 1, depth: 0 });
  assert.equal(sh({ trigger: 3, ratio: 61 }).allow, 0);
  assert.equal(sh({ trigger: 0, ratio: 58 }).allow, 1);
});

test("shield: triggers sit close to Morpho's liquidation (90.6% to 96.9% of the LLTV)", () => {
  const t = [0, 1, 2, 3].map((trigger) => {
    let r = 0;
    while (r < 63 && !sh({ trigger, ratio: r, dev: 0 }).allow) r++;
    return r / 64;
  });
  assert.deepEqual(t, [58 / 64, 60 / 64, 61 / 64, 62 / 64]);
});

test("shield: refuses a pool pushed away from the oracle, unless liquidation is near", () => {
  assert.equal(sh({ dev: 3 }).allow, 0);
  assert.deepEqual(sh({ ratio: 62, dev: 6 }), { allow: 1, depth: 1 });
  assert.equal(sh({ ratio: 63, dev: 7 }).allow, 0);
});

test("shield: cuts deeper as liquidation nears", () => {
  assert.equal(sh({ ratio: 61 }).depth, 0);
  assert.equal(sh({ ratio: 62 }).depth, 1);
  assert.equal(sh({ ratio: 63 }).depth, 2);
});

test("shield: never with the sequencer down; a broken feed only in an emergency", () => {
  assert.equal(sh({ seqUp: 0, ratio: 63 }).allow, 0);
  assert.equal(sh({ feedOk: 0 }).allow, 0);
  assert.equal(sh({ feedOk: 0, ratio: 62 }).allow, 1);
  assert.equal(shieldRule({ ratio: 63, trigger: 0, dev: 0, seqUp: 1, feedOk: 1 }).allow, 1);
});

// ---- the breaker -----------------------------------------------------------------------------------

test("breaker: trips at once, resets only after 8 counted healthy beats", () => {
  let st = encodeBreakerState({ tripped: 0, count: 0 });
  const beat = (inp: Partial<{ stale: number; poolFar: number; seqDown: number; dry: number; counts: number }>) => {
    const r = breaker.step(st, encodeBreaker({ stale: 0, poolFar: 0, seqDown: 0, dry: 0, counts: 1, ...inp }));
    st = r.state;
    return r.out[0];
  };
  assert.equal(beat({}), 0);
  assert.equal(beat({ poolFar: 1 }), 1);
  for (let i = 1; i < BREAKER_RESET; i++) {
    assert.equal(beat({}), 1, `beat ${i}`);
    assert.equal(beat({ counts: 0 }), 1, "uncounted beats do not count");
  }
  assert.equal(beat({}), 0);
  assert.deepEqual(decodeBreakerState(st) as BreakerState, { tripped: 0, count: 0 });
});

test("breaker: a bad beat during the recovery starts the count again", () => {
  let st = encodeBreakerState({ tripped: 1, count: 6 });
  st = breaker.step(st, encodeBreaker({ stale: 0, poolFar: 0, seqDown: 0, dry: 1, counts: 1 })).state;
  assert.deepEqual(decodeBreakerState(st), { tripped: 1, count: 0 });
});

test("gate counts stay small enough for a cheap on-chain call", () => {
  assert.ok(policy.gates < 400, `policy ${policy.gates}`);
  assert.ok(shield.gates < 150, `shield ${shield.gates}`);
  assert.ok(breaker.gates < 150, `breaker ${breaker.gates}`);
});
