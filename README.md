# Sirocco Amplify on X Layer

Leverage on tokenized stocks, borrowed from **Morpho** and guarded by **TapeOut** circuits, on X Layer
mainnet. This is Sirocco's entry to the X Layer TapeOut Accelerate hackathon.

Pick the S&P 500, the Nasdaq 100, NVIDIA or Alphabet, choose 1x, 2x or 3x and deposit USDC.
At 1x the app simply buys the stock on Uniswap, into your wallet. At 2x or 3x, one transaction
later you hold two or three times the stock, in your own Morpho position.

## On X Layer mainnet

**App: https://app.sirocco.finance**

| Contract | Address |
|---|---|
| SiroccoAmplify | [`0x27F24c16dF96bD7eaa4540a25Ec52bcf82DE2eAC`](https://www.oklink.com/xlayer/address/0x27F24c16dF96bD7eaa4540a25Ec52bcf82DE2eAC) |
| SiroccoGuard | [`0x62eC1b6B18171042E0E2ee923Fa5Aba06052d576`](https://www.oklink.com/xlayer/address/0x62eC1b6B18171042E0E2ee923Fa5Aba06052d576) |
| SiroccoOracle | [`0x0bd5794cAF2b883A4eedC1e5449303E3EFC0b6EB`](https://www.oklink.com/xlayer/address/0x0bd5794cAF2b883A4eedC1e5449303E3EFC0b6EB) |
| TapeOut processor "Sirocco" | [`0xF85aC9B76E5053Ec092935FA3EADA6eB09b46578`](https://www.oklink.com/xlayer/address/0xF85aC9B76E5053Ec092935FA3EADA6eB09b46578) |
| Circuit IDs | policy **4**, Shield **2**, breaker **3** |

Deployed at block 77,780,874 (policy circuit #1 of the first deployment, at block 77,385,412, capped weekends at 2x; #4 allows 3x). The netlists on chain match `circuits/build/*.json` byte for byte (keccak checked), and the guard pins them together with the processor's implementation.

## How it works

```
 you: 100 USDC, 2x NVIDIA
   │
   ▼  SiroccoAmplify.open  (one transaction)
   1. flash-borrow 100 USDC from Morpho (free, repaid below)
   2. buy 200 USDC of wNVDAx on Uniswap (USDC → USDG → wNVDAx)
   3. supply the wNVDAx to Morpho as YOUR collateral
   4. borrow 100 USDC from Morpho in YOUR name → repays the flash loan
   5. ask the TapeOut leverage-policy circuit about the result → revert if it refuses
```

- **No Sirocco reserve, no custody.** Morpho lends the leverage. Each position is a normal Morpho
  position owned by your wallet, and Morpho's own app shows it too. Sirocco only acts on
  `msg.sender`'s position, after you authorize it on Morpho once (a signature folded into your
  first open).
- **Closing** reverses the steps: flash USDC, repay, withdraw, sell, and you receive USDC or the
  stock itself. Exits never ask a circuit, so you can always leave.
- **Sirocco Shield** (optional): when a position nears Morpho's liquidation threshold, a keeper
  sells just enough stock to bring it back to 84% of the threshold. The keeper earns a 0.5% tip,
  against the ~7% penalty of a Morpho liquidation. The Shield circuit decides whether and how deep.

| Market | Morpho LLTV | Leverage in the app | Route |
|---|---|---|---|
| NVIDIA (wNVDAx) | 77% | 1x, 2x | USDC → USDG → wNVDAx |
| S&P 500 (wSPYx) | 86% | 1x, 2x, 3x | USDC → USDG → wSPYx |
| Nasdaq 100 (wQQQx) | 86% | 1x, 2x, 3x | USDC → wQQQx |
| Alphabet (wGOOGLx) | 77% | 1x, 2x | USDC → USDG → wSPYx → wGOOGLx |

3x is off on the 77% markets: the position would start at ~87% of Morpho's threshold, 13% from
liquidation, and the policy circuit refuses opens above 81.25%.

## TapeOut: three circuits that decide

Each rule is written once in `circuits/src/rules.ts`, compiled into NAND/LATCH gates
(`circuits/src/compile.ts` builds a decision diagram of multiplexers), taped out on Sirocco's own
TapeOut processor and called inside the user's transaction. `SiroccoGuard` pins the processor's
implementation and each netlist hash, and fails closed if either changes.

| Circuit | Kind | Gates | Decides |
|---|---|---|---|
| `sirocco-leverage-policy` | combinational, 17 in / 4 out | 253 | Every open: the leverage cap per LLTV, distance to liquidation after the trade, price paid against Chainlink (stricter as leverage grows), a wider price band while the stock market is closed, feeds, sequencer, breaker. Returns a reason when it refuses. |
| `sirocco-shield` | combinational, 13 in / 3 out | 76 | Every keeper deleverage: the user's trigger, whether the pool's price is fair (1%, or 3% when liquidation is near), how deep to cut. |
| `sirocco-market-breaker` | stateful, 4 latches | 81 | One state per market. Trips on a stale feed in session, a pool 3% from Chainlink (30-minute average), the sequencer down, or a dry Morpho market. Resets after 8 healthy beats 15 minutes apart, never by an admin. |

The tests check each circuit against its rule on every possible input (131,072 for the policy).
The contract tests also replay vectors on the circuits taped out on the real TapeOut factory.

## Repository

- `circuits/`: netlist builder, rule compiler, the three circuits, exhaustive tests (`node --test test/*.test.ts`).
- `contracts/`: `SiroccoAmplify`, `SiroccoGuard`, `SiroccoOracle`, and 50 Foundry tests on a fork
  of X Layer mainnet (`forge test`). `script/Deploy.s.sol` deploys everything, including the
  processor and the circuits.
- `app/`: the Amplify front. It is static (no build), with a vendored viem bundle, and reads
  Chainlink, Morpho and Sirocco live.
- `scripts/keeper.mjs`: beats the breakers and runs the Shield. Anyone can run one. Ours runs on fly.io (`keeper/`, `fly deploy --config keeper/fly.toml`), wallet `0x0e98A4b4B020a738ec92b9983cCEFC0Bb668E8Ee`.
- `deployments/xlayer.json`: mainnet addresses after deployment.

## Run it

```bash
# the app (mainnet data; the contracts' addresses come from app/deployments/xlayer.json)
cd app && python3 -m http.server 5190     # http://localhost:5190

# against a local fork of mainnet
anvil --fork-url https://rpc.xlayer.tech --port 8547
cd contracts && OUT=../deployments/rehearsal.json forge script script/Deploy.s.sol \
  --rpc-url http://127.0.0.1:8547 --broadcast --private-key <funded key>
cp deployments/rehearsal.json app/deployments/local.json   # then open http://localhost:5190/?local

# tests
cd circuits && node --test test/*.test.ts
cd contracts && forge test
```

## Revenue

0.10% of the position size on open and on close, paid in USDC to the treasury. Shield tips go to
whoever runs the keeper. Next: a Sirocco-curated Morpho vault that supplies USDC to these markets.
Borrowable liquidity is what limits position sizes today, and lenders earn the borrow rate.

## Risks

- Morpho liquidates a position whose LTV reaches the market's LLTV. Sirocco opens at most at
  81.25% of it, and the Shield helps only if you turn it on and a keeper is running.
- Leverage multiplies losses: at 2x, a 10% drop in the stock costs 20% of your deposit, plus the
  borrow rate.
- Chainlink's equity feeds rest on weekends while the pools trade, and Morpho's oracle reads
  them. A position opened on Saturday is measured at Friday's price until Monday; a gap on
  Monday's open can push it toward liquidation. 3x on the S&P 500 and the Nasdaq starts 22% away.
- Tokenized stocks, Uniswap pools, Morpho, Chainlink and TapeOut are third-party protocols.

MIT licensed.
