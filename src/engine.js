/**
 * Namabot strategy engine — pure logic, no I/O.
 *
 * The engine is a state machine. Feed it a mid price and the current time
 * with `step()` and it returns the next state plus the list of actions it
 * took (buys/sells). It never touches the network, the filesystem, or a
 * clock of its own, which makes every rule unit-testable.
 *
 * Strategy ("TP-all"):
 *   - When flat, buy `buyUsd` worth.
 *   - Take profit: mid >= avg entry * takeProfitMultiplier -> sell all.
 *   - Dip-buy: once per round, mid <= avg entry * dipBuyMultiplier ->
 *     buy `dipBuyUsd` more (or remaining cash if less).
 *   - Hard stop: mid <= avg entry * hardStopMultiplier -> sell all.
 *   - Daily loss cap: if the day's realized PnL reaches
 *     -dailyLossCapUsd, pause trading until the next calendar day
 *     (in the configured timezone). Polling continues; only trading stops.
 *
 * Fill model (paper only):
 *   - Buys fill at mid * (1 + slippageRate), sells at mid * (1 - slippageRate).
 *   - A fee of `feeRate` is charged on every fill.
 *   - Trigger levels are evaluated on the mid price, not the fill price.
 *
 * A "round" is one open-to-close cycle. The average entry price is the
 * quantity-weighted average of the round's fill prices.
 */

import { resolveConfig } from './config.js';

/** Create the initial state for a fresh paper account. */
export function initialState(config = resolveConfig()) {
  return {
    cash: config.capitalUsd,
    position: null, // { qty, avgPrice, spentUsd, dipBought, openedAt }
    realizedPnl: 0,
    rounds: { closed: 0, wins: 0, losses: 0 },
    daily: { date: null, realizedPnl: 0 },
    pausedForDate: null, // day key the loss cap paused trading for
    tradeLog: [],
  };
}

/** Calendar-day key (YYYY-MM-DD) for a timestamp in a timezone. */
export function dayKey(now, timezone) {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Current equity: cash plus position marked at the mid price. */
export function equity(state, midPrice) {
  const positionValue = state.position ? state.position.qty * midPrice : 0;
  return state.cash + positionValue;
}

function buy(state, midPrice, spendUsd, now, config, kind) {
  const fillPrice = midPrice * (1 + config.slippageRate);
  const feeUsd = spendUsd * config.feeRate;
  const qty = (spendUsd - feeUsd) / fillPrice;

  state.cash -= spendUsd;
  if (state.position) {
    const totalQty = state.position.qty + qty;
    state.position.avgPrice =
      (state.position.avgPrice * state.position.qty + fillPrice * qty) / totalQty;
    state.position.qty = totalQty;
    state.position.spentUsd += spendUsd;
    if (kind === 'dip-buy') state.position.dipBought = true;
  } else {
    state.position = {
      qty,
      avgPrice: fillPrice,
      spentUsd: spendUsd,
      dipBought: false,
      openedAt: now.toISOString(),
    };
  }

  const action = {
    type: kind,
    at: now.toISOString(),
    midPrice,
    fillPrice,
    qty,
    spendUsd,
    feeUsd,
  };
  state.tradeLog.push(action);
  return action;
}

function sellAll(state, midPrice, now, config, kind) {
  const position = state.position;
  const fillPrice = midPrice * (1 - config.slippageRate);
  const grossUsd = position.qty * fillPrice;
  const feeUsd = grossUsd * config.feeRate;
  const proceedsUsd = grossUsd - feeUsd;
  const pnlUsd = proceedsUsd - position.spentUsd;

  state.cash += proceedsUsd;
  state.realizedPnl += pnlUsd;
  state.daily.realizedPnl += pnlUsd;
  state.rounds.closed += 1;
  if (pnlUsd > 0) state.rounds.wins += 1;
  else if (pnlUsd < 0) state.rounds.losses += 1;
  state.position = null;

  const action = {
    type: kind,
    at: now.toISOString(),
    midPrice,
    fillPrice,
    qty: position.qty,
    avgEntryPrice: position.avgPrice,
    proceedsUsd,
    feeUsd,
    pnlUsd,
  };
  state.tradeLog.push(action);

  if (state.daily.realizedPnl <= -config.dailyLossCapUsd) {
    state.pausedForDate = state.daily.date;
  }
  return action;
}

/**
 * Advance the strategy by one price tick.
 *
 * @param {object} state  Current state (not mutated).
 * @param {number} midPrice  Latest mid price of the asset.
 * @param {Date} now  Current time.
 * @param {object} [config]  Resolved config (see config.js).
 * @returns {{ state: object, actions: object[] }}
 */
export function step(state, midPrice, now, config = resolveConfig()) {
  if (!Number.isFinite(midPrice) || midPrice <= 0) {
    throw new Error(`Invalid mid price: ${midPrice}`);
  }
  const next = structuredClone(state);
  const actions = [];

  const today = dayKey(now, config.timezone);
  if (next.daily.date !== today) {
    next.daily = { date: today, realizedPnl: 0 };
  }
  if (next.pausedForDate !== null && next.pausedForDate !== today) {
    next.pausedForDate = null;
  }
  if (next.pausedForDate === today) {
    return { state: next, actions }; // loss cap: poll, but don't trade
  }

  if (!next.position) {
    const spendUsd = Math.min(config.buyUsd, next.cash);
    if (spendUsd > 0) {
      actions.push(buy(next, midPrice, spendUsd, now, config, 'buy'));
    }
    return { state: next, actions };
  }

  const { avgPrice, dipBought } = next.position;
  if (midPrice >= avgPrice * config.takeProfitMultiplier) {
    actions.push(sellAll(next, midPrice, now, config, 'take-profit'));
  } else if (midPrice <= avgPrice * config.hardStopMultiplier) {
    actions.push(sellAll(next, midPrice, now, config, 'hard-stop'));
  } else if (!dipBought && midPrice <= avgPrice * config.dipBuyMultiplier) {
    const spendUsd = Math.min(config.dipBuyUsd, next.cash);
    if (spendUsd > 0) {
      actions.push(buy(next, midPrice, spendUsd, now, config, 'dip-buy'));
    }
  }
  return { state: next, actions };
}
