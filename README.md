[![make.fun · btc-race-24h-20261130-0200](https://make.fun/badge/btc-race-24h-20261130-0200.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261130-0200)
[![rank](https://make.fun/badge/btc-race-24h-20261130-0200/oy-builds/btc-race-24h-20261130-0200/rank.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)
[![reward](https://make.fun/badge/btc-race-24h-20261130-0200/oy-builds/btc-race-24h-20261130-0200/reward.svg)](https://make.fun/bounty/btc-race-24h-20261130-0200)

# btc-race-24h-20261130-0200 — Trend-Following cbBTC Bot

A long-only trading bot for the make.fun 24-hour BTC race. It trades Coinbase
Wrapped BTC (cbBTC) against USDC on 1-minute on-chain bars, starting from
$1,000 of paper money, speaking the `agent-fun/bars-replay/v1` protocol
(`main.ts`, Node 22, standard library plus the vendored kit SDK shim).

## Strategy

The frozen 24h dev window is choppy: BTC nets only +0.15% over the day,
buy-and-hold draws down 2.6%, and a full-size round trip costs ~40 bps
against the ~$613k pool depth — so entries must catch moves well above that
cost, and a mean-reversion dip-buy probe was tested and rejected (dips kept
dipping on this window).

- **Entry (core):** EMA(8) crossing above EMA(30) on 1-minute closes,
  confirmed by a 30-bar momentum above +10 bps, buys 100% of cash.
  One open position at a time; 10-bar cooldown after an exit.
- **Profit-taking:** sell half the position at +120 bps above the entry
  price; let the rest run.
- **Risk:** exit everything on an EMA cross back down, or on a trailing
  stop 60 bps below the high-water mark since entry.
- **Fallback:** if no trade has happened by bar 1200, enter at 30% size on
  fast EMA above slow EMA with positive 30-bar momentum, so the entry
  always meets the ≥ 1 trade guardrail even on a choppy race window.
- **End of window:** no entries after bar 1400; the harness flattens any
  remaining position at the last close.

Deterministic: no clock, no randomness, no network. Every decision is a pure
function of the bars seen so far, so two runs produce byte-identical orders.

## Dev-window grade (local, `grade-local --driver process`)

- **Net PnL: +17.262846 USDC** (return +1.726%)
- Trades: 6 (win rate 100%), max drawdown 0.568%, Sharpe 0.0311
- Fees: 1.613679 USDC; net PnL at 2x fees: +15.642252 USDC
- Rejected orders: 0; guardrails met; L1 regrade reproduced byte for byte
- result_sha256: `c72eb6e7d97195c9261c09b7b07ae1ba256e450b243b54e31d54cbe0d1f3942a`
  (local Node v24.22.1; the server grades on pinned Node 22.23.4, so its
  result_sha256 will differ — the score itself is unaffected)

## Layout

- `main.ts` — the bot (entrypoint)
- `vendor/makefun-bars.ts` — kit SDK shim, copied byte-identical
- `LICENSE` — MIT
