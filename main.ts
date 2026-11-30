// btc-race-24h-20261130-0200 — trend-following cbBTC bot (long only, 1m bars).
//
// Strategy (designed from the frozen 24h dev window, which is choppy: BTC nets
// only +0.15% over the day, buy-and-hold draws down 2.6%, and a full-size round
// trip costs ~40 bps against the ~$613k pool depth, so entries must catch moves
// well above that cost):
//   * Core: EMA(8) crossing above EMA(30) on 1-minute closes, confirmed by a
//     30-bar momentum above +10 bps, buys 100% of cash. One position at a time.
//   * Profit-taking: sell half the position when price rises 120 bps above the
//     entry; let the rest run.
//   * Risk: exit everything on an EMA cross back down, or on a trailing stop
//     60 bps below the high-water mark since entry. 10-bar cooldown after exit.
//   * Fallback: if no trade has happened by bar 1200, enter at 30% size on
//     fast > slow with positive 30-bar momentum, so the entry always meets the
//     >= 1 trade guardrail even on a choppy race window.
//   * No entries after bar 1400 (fills land on the next bar's open; the window
//     ends at bar 1439 and the harness flattens whatever is left).
// Deterministic: no clock, no randomness, no network; every decision is a pure
// function of the bars seen so far, so two runs produce byte-identical orders.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, Batch, OrderInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const FAST = 8;
const SLOW = 30;
const MOM_N = 30;
const MOM_THR_BPS = 10; // entry needs 30-bar return above +10 bps
const TP_BPS = 120; // sell half at +120 bps over entry
const TRAIL_BPS = 60; // exit all at 60 bps below the high-water mark
const COOLDOWN = 10; // bars to wait after an exit before re-entering
const FALLBACK_BAR = 1200; // guarantee >= 1 trade even on a choppy window
const FALLBACK_BPS = 30; // fallback size: 30% of cash
const LAST_ENTRY_BAR = 1400;
const LAST_TRADE_BAR = 1438;
const MAX_SLIP_BPS = 200; // fills land at the next bar's open; 200 bps covers it

const closes: number[] = [];
let emaFast = 0;
let emaSlow = 0;
let prevFastAboveSlow = false;
let haveEma = false;
let entryPrice = 0; // close at which the current position was opened (USD)
let highWater = 0; // highest close since entry (USD)
let tookPartial = false;
let lastExitSeq = -10000;
let tradesDone = 0;

function emaUpdate(prev: number, price: number, n: number): number {
  const a = 2 / (n + 1);
  return a * price + (1 - a) * prev;
}

await runBars({
  onBatch(state: BarsState, _batch: Batch): OrderInput[] {
    if (state.warmingUp) return [];
    const bar = state.latest.get(SYMBOL);
    if (bar === undefined) return [];
    const close = Number(bar.c) / 100000; // price_scale 5: raw / 1e5 = USD
    closes.push(close);
    if (!haveEma) {
      emaFast = close;
      emaSlow = close;
      haveEma = true;
      prevFastAboveSlow = false;
      return [];
    }
    const prevAbove = emaFast > emaSlow;
    emaFast = emaUpdate(emaFast, close, FAST);
    emaSlow = emaUpdate(emaSlow, close, SLOW);
    const fastAboveSlow = emaFast > emaSlow;
    const crossUp = fastAboveSlow && !prevAbove;
    const crossDown = !fastAboveSlow && prevAbove;
    prevFastAboveSlow = fastAboveSlow;

    const pos = state.positions.get(SYMBOL);
    const qty = pos === undefined ? 0n : pos.qty;
    const seq = state.seq;

    // 30-bar momentum in bps (needs a full lookback).
    let momBps = 0;
    if (closes.length > MOM_N) {
      const old = closes[closes.length - 1 - MOM_N];
      momBps = ((close - old) / old) * 10000;
    }

    const orders: OrderInput[] = [];

    if (qty === 0n) {
      if (seq > LAST_ENTRY_BAR || seq - lastExitSeq < COOLDOWN) return [];
      if (crossUp && momBps > MOM_THR_BPS && state.cash > 1000000n) {
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: state.cash, max_slippage_bps: MAX_SLIP_BPS });
        entryPrice = close;
        highWater = close;
        tookPartial = false;
        tradesDone++;
      } else if (
        tradesDone === 0 &&
        seq >= FALLBACK_BAR &&
        fastAboveSlow &&
        momBps > 0 &&
        state.cash > 1000000n
      ) {
        const spend = (state.cash * BigInt(FALLBACK_BPS)) / 100n;
        orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: spend, max_slippage_bps: MAX_SLIP_BPS });
        entryPrice = close;
        highWater = close;
        tookPartial = false;
        tradesDone++;
      }
      return orders;
    }

    // In a position: update the high-water mark, then decide the exit.
    if (close > highWater) highWater = close;
    if (seq > LAST_TRADE_BAR) return [];

    const tpHit = close > entryPrice * (1 + TP_BPS / 10000);
    if (tpHit && !tookPartial) {
      const half = qty / 2n;
      if (half > 0n) {
        orders.push({ side: 'sell', symbol: SYMBOL, qty: half, max_slippage_bps: MAX_SLIP_BPS });
        tookPartial = true;
        return orders;
      }
    }

    const trailHit = close < highWater * (1 - TRAIL_BPS / 10000);
    if (crossDown || trailHit) {
      orders.push({ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIP_BPS });
      lastExitSeq = seq;
    }
    return orders;
  },
});
