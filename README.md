# token-radar-v11

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rahmatnurli2001/token-radar-v11/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rahmatnurli2001/token-radar-v11/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: pre-token protocols ranked by peer-calibrated implied value, with costed farm plans. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## The model

Every one of the snapshot's 758 protocols is accounted for: 193 rankable pre-token protocols on the board (all 40 watchlist slugs covered), 149 excluded as wrapped, staked, bridged, CEX or versioned products, and 416 already launched and set aside — never ranked as a launch.

Implied value is fitted from the snapshot itself:

```
implied = TVL × peerMultiple(category) × size(TVL) × maturity(age) × breadth(chains) × launchOdds
```

- **Peer multiple**: the winsorized median mcap/TVL of live-token peers in the same category, shrunk toward the global median (0.2138) and clamped to 0.02–1.5; under 3 peers the global median applies.
- **Size**: among live peers, log(mcap/TVL) falls with log(TVL) (correlation −0.41). The slope is fitted by OLS, halved for shrinkage and capped at 0.5 (β = 0.5, reference TVL $32.6M), so fitted value still grows with TVL, roughly as TVL^0.56.
- **Maturity**: 0.85 at listing, rising to 1.00 at 3 years; unknown age counts as 365 days.
- **Breadth**: +2% per extra chain, capped at 10 extra chains.
- **Launch odds**: a Weibull survival model fitted by maximum likelihood on all 758 protocols — P(launch within the next 365 days | survived to this age). Brier 0.1872 vs base rate 0.2476; held-out 0.1929 / 0.1922.
- **Growth was tested and dropped from the value model**: held-out it does not price value (its fitted weight is unstable and hits the clamp). It enters only through launch odds, where the survival fit gives it a −0.23 coefficient.

## Held-out tests (computed at build time, shown on the cover)

- Value model, 5-fold held-out median |log error|: **1.2235 vs flat-global 1.619** vs TVL-only 1.7003 — the model wins every fold.
- Walk-forward (fit on the older half, tested on the younger half): **1.2433 vs flat 1.6694**.
- Placebo (shuffled category labels): 1.2516 vs real 1.2235 — the category signal is real but small; most of the edge over flat comes from the size correction.
- Ablation, 5-fold mean (with vs without): size 1.2235 vs 1.5042, maturity 1.2235 vs 1.2320, breadth 1.2235 vs 1.2241. Kept terms: peer-multiple, size, maturity, breadth.

## Farm plans

Every row carries 8 costed steps (action + gas/USD cost + time) plus the economics: total gas (10 transactions), opportunity cost at a 4.5% T-bill rate, expected farmer value, net, net per active hour, break-even airdrop share, and a verdict (FARM / THIN / SKIP). The detail view has a deposit slider ($50–$1,000) that recomputes the verdict live.

## Exclusion rule

Rankable only when a protocol records no market cap, no Gecko id and no symbol, and is not a wrapped, staked or bridged product, not a CEX, and not a versioned copy (a name ending in V2, 2.0, …). Excluded categories: Bridge, Canonical Bridge, Cross Chain Bridge, Liquid Staking, Liquid Restaking, Restaked BTC, Anchor BTC, Decentralized BTC, CEX. A category is excluded only when the watchlist holds no member of it — the watchlist itself carries a Staking Pool, a Restaking and a Stablecoin Wrapper protocol, so those stay rankable. No protocol name is ever special-cased.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json
```

Node 22.18+ (the grader runs 22.23.4), standard library only, no network at runtime. The run is deterministic: the same snapshot in gives the same bytes out, twice. Output: `board.json` (193 rows), `data.js`, `dashboard/` (static, no network), `screenshots/` (exactly 3), `dossier.json` (built by the vendored `vendor/makefun-board.ts`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=h7hngcmz&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
