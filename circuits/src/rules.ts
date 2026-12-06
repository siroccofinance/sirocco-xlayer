/**
 * Sirocco's rules, written as plain functions. Each one is compiled into a TapeOut circuit
 * (circuits.ts) and the tests check the circuit against the rule on every possible input.
 *
 * The contracts quantise real data into these fields (SiroccoGuard.sol); the field layouts below
 * are the interface between the two and must not change without a new circuit.
 */
import { bits, num } from "./netlist.ts";

// ------------------------------------------------------------------------------------------------
// Shared encodings
// ------------------------------------------------------------------------------------------------

/** Leverage code k: leverage = 1 + k / 2 (0 = 1x, 1 = 1.5x, 2 = 2x, 3 = 2.5x, 4 = 3x, ... 7 = 4.5x). */
export const levFromCode = (k: number): number => 1 + k / 2;

/** Morpho LLTV classes. */
export const LLTV_CLASSES = [0.625, 0.77, 0.86, 0.915] as const;

/** Feed status: 0 fresh, 1 market closed (equity feed resting, last answer valid), 2 stale, 3 invalid. */
export const FEED = { FRESH: 0, CLOSED: 1, STALE: 2, INVALID: 3 } as const;

// ------------------------------------------------------------------------------------------------
// Circuit 1: leverage policy (combinational), asked on every open and increase
// ------------------------------------------------------------------------------------------------

export const POLICY_IN = 17;
export const POLICY_OUT = 4;

export interface PolicyInput {
  /** Leverage code (3 bits). */
  lev: number;
  /** Market LLTV class (2 bits). */
  lltv: number;
  /** Position LTV after the trade over the LLTV, in sixteenths, rounded up, capped at 15 (4 bits). */
  ratio: number;
  /** Execution price above Chainlink, in 0.1% steps, rounded up, capped at 15 (4 bits). */
  impact: number;
  /** Feed status (2 bits). */
  feed: number;
  /** X Layer sequencer up and past its grace period. */
  seqUp: number;
  /** The market's breaker is tripped. */
  tripped: number;
}

export const REASON = {
  OK: 0,
  LEVERAGE: 1, // above the market's cap
  RATIO: 2, // too close to Morpho's liquidation threshold
  IMPACT: 3, // execution price too far above the oracle
  FEED: 4, // oracle stale or invalid
  SEQUENCER: 5,
  BREAKER: 6,
  CLOSED: 7, // above the cap that applies while the stock market is closed
} as const;

/** Highest leverage code per LLTV class: 2x, 2.5x, 3x, 3x. */
export const LEV_CAP = [2, 3, 4, 4] as const;
/** Highest leverage code while the stock market is closed: 2x. */
export const CLOSED_LEV_CAP = 2;
/** Highest LTV over LLTV after an open, in sixteenths: 13/16 = 81.25%. */
export const MAX_OPEN_RATIO = 13;
/** Highest execution premium over Chainlink by leverage code, in 0.1% steps. */
export const MAX_IMPACT = [10, 10, 8, 6, 5, 5, 5, 5] as const;
/** Extra room while the market is closed (the pool moves, the oracle does not): +0.5%. */
export const CLOSED_IMPACT_BONUS = 5;

export function policyRule(p: PolicyInput): { allow: number; reason: number } {
  const deny = (reason: number) => ({ allow: 0, reason });
  if (p.tripped) return deny(REASON.BREAKER);
  if (!p.seqUp) return deny(REASON.SEQUENCER);
  if (p.feed >= FEED.STALE) return deny(REASON.FEED);
  const closed = p.feed === FEED.CLOSED;
  if (p.lev > LEV_CAP[p.lltv]) return deny(REASON.LEVERAGE);
  if (closed && p.lev > CLOSED_LEV_CAP) return deny(REASON.CLOSED);
  if (p.ratio > MAX_OPEN_RATIO) return deny(REASON.RATIO);
  const maxImpact = MAX_IMPACT[p.lev] + (closed ? CLOSED_IMPACT_BONUS : 0);
  if (p.impact > maxImpact) return deny(REASON.IMPACT);
  return { allow: 1, reason: REASON.OK };
}

export function encodePolicy(p: PolicyInput): number[] {
  return [
    ...bits(p.lev, 3),
    ...bits(p.lltv, 2),
    ...bits(p.ratio, 4),
    ...bits(p.impact, 4),
    ...bits(p.feed, 2),
    p.seqUp ? 1 : 0,
    p.tripped ? 1 : 0,
  ];
}

export function decodePolicy(x: number[]): PolicyInput {
  return {
    lev: num(x.slice(0, 3)),
    lltv: num(x.slice(3, 5)),
    ratio: num(x.slice(5, 9)),
    impact: num(x.slice(9, 13)),
    feed: num(x.slice(13, 15)),
    seqUp: x[15],
    tripped: x[16],
  };
}

/** Outputs: bit 0 allow, bits 1..3 reason. */
export const policyBits = (x: number[]): number[] => {
  const r = policyRule(decodePolicy(x));
  return [r.allow, ...bits(r.reason, 3)];
};

// ------------------------------------------------------------------------------------------------
// Circuit 2: Shield (combinational), asked on every keeper deleverage
// ------------------------------------------------------------------------------------------------

export const SHIELD_IN = 13;
export const SHIELD_OUT = 3;

export interface ShieldInput {
  /** Position LTV over LLTV, in 64ths, rounded down, capped at 63 (6 bits). */
  ratio: number;
  /** The user's trigger (2 bits): 58, 60, 61 or 62 64ths (90.6%, 93.75%, 95.3%, 96.9%). */
  trigger: number;
  /** |execution price - Chainlink| in 0.5% steps, rounded up, capped at 7 (3 bits). */
  dev: number;
  seqUp: number;
  /** The oracle answer is valid (fresh, or resting while the market is closed). */
  feedOk: number;
}

/** Close to Morpho's liquidation on purpose: the Shield only sells when it must. */
export const SHIELD_TRIGGERS = [58, 60, 61, 62] as const;
/** From this ratio on, Morpho's liquidation is a few % away: the Shield accepts a worse pool. */
export const SHIELD_EMERGENCY = 62;
/** Pool deviation accepted: 1% normally, 3% in an emergency. */
export const SHIELD_DEV = 2;
export const SHIELD_EMERGENCY_DEV = 6;
/** Where a deleverage brings the position, in 64ths of the LLTV, by depth: just enough room. */
export const SHIELD_TARGETS = [54, 51, 48, 0] as const; // 84.4%, 79.7%, 75%

export function shieldRule(s: ShieldInput): { allow: number; depth: number } {
  const deny = { allow: 0, depth: 0 };
  if (!s.seqUp) return deny;
  if (s.ratio < SHIELD_TRIGGERS[s.trigger]) return deny;
  const emergency = s.ratio >= SHIELD_EMERGENCY;
  if (!s.feedOk && !emergency) return deny;
  if (s.dev > (emergency ? SHIELD_EMERGENCY_DEV : SHIELD_DEV)) return deny;
  // the nearer the liquidation, the deeper the cut, so the keeper does not have to come back
  const depth = s.ratio >= SHIELD_EMERGENCY + 1 ? 2 : emergency ? 1 : 0;
  return { allow: 1, depth };
}

export function encodeShield(s: ShieldInput): number[] {
  return [...bits(s.ratio, 6), ...bits(s.trigger, 2), ...bits(s.dev, 3), s.seqUp ? 1 : 0, s.feedOk ? 1 : 0];
}

export function decodeShield(x: number[]): ShieldInput {
  return {
    ratio: num(x.slice(0, 6)),
    trigger: num(x.slice(6, 8)),
    dev: num(x.slice(8, 11)),
    seqUp: x[11],
    feedOk: x[12],
  };
}

/** Outputs: bit 0 allow, bits 1..2 depth. */
export const shieldBits = (x: number[]): number[] => {
  const r = shieldRule(decodeShield(x));
  return [r.allow, ...bits(r.depth, 2)];
};

// ------------------------------------------------------------------------------------------------
// Circuit 3: market breaker (stateful), one state per market
// ------------------------------------------------------------------------------------------------

export const BREAKER_IN = 5;
export const BREAKER_OUT = 2;
export const BREAKER_STATE = 4;

export interface BreakerInput {
  /** The feed is stale while the stock market is open. */
  stale: number;
  /** The pool is more than 3% away from Chainlink (30-minute TWAP, while the market is open). */
  poolFar: number;
  seqDown: number;
  /** The Morpho market has (almost) no USDC left to borrow. */
  dry: number;
  /** This beat comes at least 15 minutes after the last counted healthy beat. */
  counts: number;
}

/** State: bit 0 tripped, bits 1..3 healthy beats counted since the trip. */
export interface BreakerState {
  tripped: number;
  count: number;
}

/** Healthy beats needed to reset a tripped breaker. */
export const BREAKER_RESET = 8;

export function breakerRule(st: BreakerState, b: BreakerInput): { next: BreakerState; tripped: number; healthy: number } {
  const healthy = b.stale || b.poolFar || b.seqDown || b.dry ? 0 : 1;
  let next: BreakerState;
  if (!healthy) next = { tripped: 1, count: 0 };
  else if (!st.tripped) next = { tripped: 0, count: 0 };
  else if (!b.counts) next = st;
  else if (st.count + 1 >= BREAKER_RESET) next = { tripped: 0, count: 0 };
  else next = { tripped: 1, count: st.count + 1 };
  return { next, tripped: next.tripped, healthy };
}

export function encodeBreaker(b: BreakerInput): number[] {
  return [b.stale, b.poolFar, b.seqDown, b.dry, b.counts].map((x) => (x ? 1 : 0));
}

export const encodeBreakerState = (s: BreakerState): number[] => [s.tripped ? 1 : 0, ...bits(s.count, 3)];
export const decodeBreakerState = (x: number[]): BreakerState => ({ tripped: x[0], count: num(x.slice(1, 4)) });

/**
 * The breaker's combinational core as one rule over [inputs (5), state (4)]:
 * outputs [next state (4), tripped, healthy].
 */
export const breakerBits = (x: number[]): number[] => {
  const b: BreakerInput = { stale: x[0], poolFar: x[1], seqDown: x[2], dry: x[3], counts: x[4] };
  const r = breakerRule(decodeBreakerState(x.slice(5, 9)), b);
  return [...encodeBreakerState(r.next), r.tripped, r.healthy];
};
