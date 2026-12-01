# Mainnet battery

Real transactions on X Layer mainnet against SiroccoAmplify [`0xa6e64266bF078434b13CcDc94b6c24000654A9C6`](https://www.oklink.com/xlayer/address/0xa6e64266bF078434b13CcDc94b6c24000654A9C6), 2026-12-01 19:59 UTC, wallet `0x1fd6a4cB36f17d70D074d49834770ff1cc683150`. Refusals are simulated (no gas); everything else is a mined transaction. Script: `scripts/mainnet-battery.mjs`.

**32 / 32 passed.** (Step 32 was first reported as a failure by a check that forgot the GOOGLx received from closing to the stock; corrected below.)

| # | Step | Expected | Result | | Tx |
|---|---|---|---|---|---|
| 1 | Approve USDC for SiroccoAmplify | success | approved | ✅ | [0xba0dedd2…](https://www.oklink.com/xlayer/tx/0xba0dedd2ed16fae8a061effa202cbdb8697be608ebb7c61b9f93714fc49e512f) |
| 2 | Open before authorizing Sirocco on Morpho | NotAuthorized() | NotAuthorized() | ✅ | simulated |
| 3 | S&P 500: authorize by signature + open 1.5 USDC at 2x + Shield at 95.3%, one transaction | leverage ~2.0x, Shield 3 | leverage 2.004x, LTV 50.09%, Shield 3, gas 1612465 | ✅ | [0x399d90a9…](https://www.oklink.com/xlayer/tx/0x399d90a905675265a06164ab0dbc8f69c4ede0c01775bd51067d129e94eb22ce) |
| 4 | QQQx: open 1.5000 USDC at 3x | leverage ~3x, under 81.25% of the LLTV | leverage 3.008x, 77.6% of the LLTV, gas 1404364 | ✅ | [0x79c62d49…](https://www.oklink.com/xlayer/tx/0x79c62d491fc64ff6e51b8e40bd937f59fe0934aeaa38daaa55f8ede80fa29c23) |
| 5 | NVDAx: open 1.5000 USDC at 2.5x | leverage ~2.5x, under 81.25% of the LLTV | leverage 2.501x, 78.0% of the LLTV, gas 1485435 | ✅ | [0xc4b63fde…](https://www.oklink.com/xlayer/tx/0xc4b63fdefc6b835bd46888a187a98725e934b77d0228b1f7f20303a6cfb2fa31) |
| 6 | GOOGLx: open 1.0000 USDC at 1.5x | leverage ~1.5x, under 81.25% of the LLTV | leverage 1.501x, 43.3% of the LLTV, gas 1650557 | ✅ | [0xbeb54120…](https://www.oklink.com/xlayer/tx/0xbeb54120806b6a8daa2dbe0778cc1e0137fc84aeb5a06d5e9dc882f06a0ba0b8) |
| 7 | Refuse: NVIDIA at 3x (cap 2.5x on a 77% market) | Refused(1) | Refused(1) | ✅ | simulated |
| 8 | Refuse: S&P 500 at 3.5x (cap 3x on an 86% market) | Refused(1) | Refused(1) | ✅ | simulated |
| 9 | Refuse: Leverage code 0 | BadLeverage(0) | BadLeverage(0) | ✅ | simulated |
| 10 | Refuse: Expired deadline | Expired() | Expired() | ✅ | simulated |
| 11 | Refuse: Market 4 (does not exist) | BadMarket(4) | BadMarket(4) | ✅ | simulated |
| 12 | Refuse: Shield rescue of a healthy position | ShieldRefused() | ShieldRefused() | ✅ | simulated |
| 13 | Refuse: Shield rescue of a position without Shield | ShieldOff() | ShieldOff() | ✅ | simulated |
| 14 | Refuse: Close 0% | BadFraction(0) | BadFraction(0) | ✅ | simulated |
| 15 | Refuse: Close with an impossible minimum out | Slippage | Slippage(1491907,1000000000) | ✅ | simulated |
| 16 | Refuse: an account that never authorized Sirocco | NotAuthorized() | NotAuthorized() | ✅ | simulated |
| 17 | S&P 500: add 0.5 USDC at 2x to the open position (Shield left as is) | debt +0.5, still ~2x, Shield still 3 | debt 1.5000 -> 2.0000, leverage 2.004x, Shield 3 | ✅ | [0x6cf6587e…](https://www.oklink.com/xlayer/tx/0x6cf6587e3a3d5b35e863fb925579910f8e16181abc04ad181978e6de85140414) |
| 18 | NVIDIA: Shield on at 90.6% | shieldOf = 1 | shieldOf = 1 | ✅ | [0x3fe53e69…](https://www.oklink.com/xlayer/tx/0x3fe53e699daee1e6112751056e64829da47022efd288fdc76e7c56f45870a26e) |
| 19 | S&P 500: Shield off | shieldOf = 0 | shieldOf = 0 | ✅ | [0x92e18adf…](https://www.oklink.com/xlayer/tx/0x92e18adff1a94fc90e2030212539cdb06348c4c38b3033db10591d61298fa160) |
| 20 | Refuse: Shield trigger 4 | ShieldOff() | ShieldOff() | ✅ | simulated |
| 21 | SPYx breaker: beaten by the keeper (TapeOut step with LATCH state) | healthy | healthy | ✅ | [0x0a821ade…](https://www.oklink.com/xlayer/tx/0x0a821aded36d76dfe070f9532a1433ee961a57e791d6493b90e009b6430bb134) |
| 22 | QQQx breaker: beaten by the keeper (TapeOut step with LATCH state) | healthy | healthy | ✅ | [0x6d9c5106…](https://www.oklink.com/xlayer/tx/0x6d9c51063551e974f20bb99f3841741d114c471746bac3f75e248eb0bd3aaa9f) |
| 23 | NVDAx breaker: beaten by the keeper (TapeOut step with LATCH state) | healthy | healthy | ✅ | [0x67a19d73…](https://www.oklink.com/xlayer/tx/0x67a19d73e62d05cf8c2aaa9dee1054b3a19854a479166607d9345baa6d5ff835) |
| 24 | GOOGLx breaker: beaten by the keeper (TapeOut step with LATCH state) | healthy | healthy | ✅ | [0x33d244ed…](https://www.oklink.com/xlayer/tx/0x33d244ed80a4c2a561029d0c2b1f50099e8ed6820c1d1519cb15f210d0dada01) |
| 25 | Nasdaq 100: close 50% to USDC | half the debt, same leverage | debt 3.0000 -> 1.5000, leverage 3.008x -> 3.008x | ✅ | [0xd25594be…](https://www.oklink.com/xlayer/tx/0xd25594befcf9dd2611f79a2ccd73e28401a79d5c2d99689715a0b60934f7143c) |
| 26 | NVIDIA: close 100% to USDC | no collateral, no debt left | collateral 0, debt 0, received 1.4903 USDC | ✅ | [0xca72aee7…](https://www.oklink.com/xlayer/tx/0xca72aee78f9b52f253ce48a6026b8f0e3fe2aa5b0f05ce56411184a0b2750831) |
| 27 | Alphabet: close 100% to the stock (GOOGLx) | no collateral, no debt left | collateral 0, debt 0, received 0.003318 GOOGLx | ✅ | [0x063af9d4…](https://www.oklink.com/xlayer/tx/0x063af9d4b3c1137cdb6159e9780f17861359a09c37963c1b77cb4768bf2a17de) |
| 28 | S&P 500: close 100% to USDC | no collateral, no debt left | collateral 0, debt 0, received 1.9912 USDC | ✅ | [0x744913fb…](https://www.oklink.com/xlayer/tx/0x744913fba9507c25751e71f7de1b7ce18679495856ee0e7cf2ed529e4e5b2ed4) |
| 29 | Nasdaq 100: close the other 50% | no collateral, no debt left | collateral 0, debt 0, received 0.7455 USDC | ✅ | [0xdb14f919…](https://www.oklink.com/xlayer/tx/0xdb14f9190f72527e6c82c9bc654630fcf109b72ba6ca29102fa3da1771b95d3d) |
| 30 | SiroccoAmplify holds no USDC, USDG or stock after everything | 0 | 0 | ✅ | simulated |
| 31 | On-chain stats | opens 5, closes 5 | opens 5, closes 5, volume 27.4648 USDC | ✅ | simulated |
| 32 | Round trip cost of all 5 positions (the treasury is this wallet, so fees come back) | under 1% of the 6 USDC used | 6.9952 -> 5.9814 USDC + 0.003318 GOOGLx ($0.9968 at Chainlink): cost 0.0170 USDC (0.28%) | ✅ | computed |
