# Sirocco Amplify on X Layer: the plan

Sirocco Amplify gives leverage on tokenized stocks. On X Layer it needs no Sirocco reserve: the
leverage is borrowed from **Morpho**, which went live on X Layer on 2026-11-18 with xStocks as
collateral. This repository is Sirocco's entry to the **X Layer TapeOut Accelerate** hackathon
(OKX Build X series, deadline **2026-12-07 23:59 UTC**). Everything runs on X Layer mainnet.

## 1. The hackathon

- Prizes: 100,000 USDT (1st 20,000; 2nd 5 × 10,000; 3rd 5 × 6,000).
- Must use the TapeOut ecosystem on X Layer: circuits, contracts, on-chain data or DeWEB.
- Circuit projects submit the processor contract address and circuit IDs; apps submit a link and
  the TapeOut features they use.
- The description covers the product, target users, revenue model, why users pay and stay.
- Judging: user value and commercial potential, innovation, ecosystem integration, product
  readiness and UX, a demo video (3 minutes max).
- TapeOut exists on mainnet only (X Layer testnet 1952 has no code at its addresses), so we test on
  mainnet forks and ship on mainnet.

## 2. The product in one screen

A user picks a stock (S&P 500, Nasdaq 100, NVIDIA, Alphabet), a leverage (1.5x to 3x) and
deposits USDC or the stock itself. One transaction:

1. Sirocco flash-borrows USDC from Morpho (free, repaid in the same transaction);
2. buys the stock on Uniswap with the deposit plus the flash loan;
3. deposits all the stock in the user's own Morpho position as collateral;
4. borrows USDC against it, in the user's name, and repays the flash loan.

The result is the loop "deposit NVIDIA, borrow, buy more NVIDIA, deposit again" done in one atomic
step, without looping ten times and without anyone holding the user's funds. The position is a
normal Morpho position owned by the user's wallet: it shows on Morpho's own app and the user can
always manage it there.

Closing is the reverse: flash USDC, repay the debt, withdraw the stock, sell what is needed, send
the rest to the user (in USDC or in the stock).

### Markets

Four markets, picked by the USDC Morpho has to lend against them (2026-12-01: S&P 500 $1.64M supplied, Nasdaq 100 $0.88M, NVIDIA $0.23M, Alphabet $0.20M). Tesla ($2.4k), SpaceX ($2.5k) and Apple ($44) have collateral but almost no lenders; Circle ($43k) lends at most 62.5%.

| Market | Collateral | Morpho LLTV | Max leverage | Uniswap route (USDC → stock) |
|---|---|---|---|---|
| NVIDIA | wNVDAx | 77% | 2.5x | USDC → USDG (0.01%) → wNVDAx (0.05%) |
| S&P 500 | wSPYx | 86% | 3x | USDC → USDG (0.01%) → wSPYx (0.05%) |
| Nasdaq 100 | wQQQx | 86% | 3x | USDC → wQQQx (0.05%) |
| Alphabet | wGOOGLx | 77% | 2.5x | USDC → USDG → wSPYx → wGOOGLx |

Measured on 2026-12-01 (QuoterV2 against Chainlink): buying $10,000 costs 0.08% (QQQ) to 0.27%
(GOOGL); $1,000 costs 0% to 0.11%. Morpho holds about $6.5M USDC, so flash loans never run out.
What limits size is each market's borrowable USDC (~$20k on NVIDIA and Alphabet to ~$160k on the S&P 500
on that day); the app shows it live and the circuit refuses a position the market cannot fund.

### Liquidation, honestly

On Morpho a position is liquidated when its loan-to-value reaches the market's LLTV, with a
penalty (about 7.4% of the repaid debt at 77% LLTV). Sirocco keeps positions far from it:

- opening is capped so the position starts at most at 80% of the LLTV (2.5x on a 77% market is
  60% LTV: the stock must fall about 22% before Morpho can liquidate);
- **Sirocco Shield**: a user can let anyone deleverage their position when it gets close to the
  LLTV. A keeper acts at 90.6% to 96.9% of the threshold (the user picks; default 95.3%) and sells just enough stock to bring it back to 84% of it, for a 0.5% tip
  instead of Morpho's ~7% penalty. Whether a deleverage is allowed, and how far, is decided by a
  TapeOut circuit.

## 3. TapeOut, load-bearing

Three circuits on X Layer decide what Sirocco may do. Each is compiled from a readable rule
(`circuits/src/rules.ts`) into NAND/LATCH gates, taped out on our processor, pinned by netlist hash
in the guard, and called with `eval`/`step` inside the user's transaction.

1. **Leverage policy** (combinational): asked on every open and every increase. Inputs: the
   leverage, the market's LLTV class, the position's LTV after the trade relative to the LLTV, the
   execution price against Chainlink, the oracle's freshness and session, the sequencer, the
   market's breaker. Output: allow, and the reason when refused. It holds the per-LLTV leverage
   caps, a stricter price-impact limit as leverage rises, and "2x max while the stock market is
   closed" (Chainlink's equity feeds stop on weekends while the pools keep trading).
2. **Shield** (combinational): asked on every keeper deleverage. Inputs: the position's LTV over
   the LLTV, the user's chosen trigger, the pool's deviation from Chainlink, freshness and
   sequencer. Output: allow, and how far to deleverage. It refuses to sell into a pool pushed away
   from the oracle, except when Morpho's liquidation is nearer than the pool's deviation.
3. **Market breaker** (stateful, LATCH): one state per market, beaten on every trade and by anyone
   through `poke()`. Trips on a stale feed during the session, a pool far from the oracle, the
   sequencer down, or a market with no USDC left to borrow. Tripped means no new leverage; closing
   and the Shield keep working. It resets after 8 healthy beats at least 15 minutes apart, never by
   an admin.

Exits are never asked to a circuit: a user can always close.

Other TapeOut pieces: the app is published on **DeWEB** (TapeKit verifiable), and the guard emits
the circuit's verdict for every decision so the proof page can replay it with `eval`.

## 4. Revenue

- 0.10% of the position size on open and on close (paid in USDC).
- Shield tips go to the keeper; Sirocco runs a keeper but anyone can.
- Later: the same flow on Morpho's other chains, and a Sirocco vault curating USDC for these
  markets (the borrowable liquidity is the bottleneck, and lenders earn the borrow rate).

Target users: OKX Wallet users holding xStocks who want more exposure without selling, and
stablecoin holders who want a leveraged stock position in one click, 24/7.

## 5. Status (2026-12-01)

Built: three circuits (exhaustively tested), three contracts with 50 fork tests on the real TapeOut factory, the app wired to mainnet with a browser end-to-end flow on a local fork (open 2x, Shield, close), the keeper. Deployment rehearsed on a mainnet fork: ~0.004 OKB and 0.12 BEM. Next: mainnet deployment.

## 6. Build plan

- `circuits/`: netlist builder, rule → circuit compiler (BDD), the three circuits, exhaustive tests
  against the rules, an on-chain sweep after tape-out.
- `contracts/`: `SiroccoGuard` (TapeOut link, pins processor implementation and netlist hashes),
  `SiroccoOracle` (Chainlink + pool reads, quantisation), `SiroccoAmplify` (open, close, adjust,
  shield, keeper). Foundry tests on a fork of X Layer mainnet.
- `app/`: the Amplify front, wired to the chain (OKX Wallet or any injected wallet).
- `deployments/xlayer.json`, deploy scripts, keeper script.
