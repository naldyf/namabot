import { test } from 'node:test';
import assert from 'node:assert/strict';

import { resolveConfig } from '../src/config.js';
import { initialState, step, equity } from '../src/engine.js';

const config = resolveConfig();
// 10:00 Asia/Jakarta on 14 Dec 2026.
const T0 = new Date('2026-12-14T03:00:00Z');
const minutes = (n) => new Date(T0.getTime() + n * 60_000);

test('initial buy: flat account buys buyUsd worth', () => {
  const { state, actions } = step(initialState(config), 100, T0, config);

  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'buy');
  assert.equal(actions[0].spendUsd, 50);
  assert.equal(state.cash, 50);
  assert.ok(state.position);
  assert.equal(state.position.spentUsd, 50);
  assert.equal(state.position.dipBought, false);
});

test('fill math: slippage and fee on buy and sell', () => {
  // Buy at mid 100: fill = 100 * 1.001 = 100.1, fee = 50 * 0.0007 = 0.035,
  // qty = (50 - 0.035) / 100.1.
  const bought = step(initialState(config), 100, T0, config);
  const buyAction = bought.actions[0];
  assert.ok(Math.abs(buyAction.fillPrice - 100.1) < 1e-9);
  assert.ok(Math.abs(buyAction.feeUsd - 0.035) < 1e-9);
  const expectedQty = (50 - 0.035) / 100.1;
  assert.ok(Math.abs(buyAction.qty - expectedQty) < 1e-9);
  assert.ok(Math.abs(bought.state.position.avgPrice - 100.1) < 1e-9);

  // Sell everything at mid 102: fill = 102 * 0.999, fee 0.07% of gross.
  const sold = step(bought.state, 102, minutes(5), config);
  const sellAction = sold.actions[0];
  const expectedFill = 102 * 0.999;
  const expectedGross = expectedQty * expectedFill;
  const expectedProceeds = expectedGross * (1 - 0.0007);
  assert.ok(Math.abs(sellAction.fillPrice - expectedFill) < 1e-9);
  assert.ok(Math.abs(sellAction.proceedsUsd - expectedProceeds) < 1e-9);
  assert.ok(Math.abs(sellAction.pnlUsd - (expectedProceeds - 50)) < 1e-9);
  assert.ok(Math.abs(sold.state.cash - (50 + expectedProceeds)) < 1e-9);
});

test('take profit: sells everything at avg * 1.015, not before', () => {
  const bought = step(initialState(config), 100, T0, config).state;
  const avg = bought.position.avgPrice; // 100.1

  const justBelow = step(bought, avg * 1.015 - 0.01, minutes(5), config);
  assert.equal(justBelow.actions.length, 0);
  assert.ok(justBelow.state.position);

  const atTarget = step(bought, avg * 1.015, minutes(10), config);
  assert.equal(atTarget.actions.length, 1);
  assert.equal(atTarget.actions[0].type, 'take-profit');
  assert.equal(atTarget.state.position, null);
  assert.equal(atTarget.state.rounds.closed, 1);
  assert.equal(atTarget.state.rounds.wins, 1);
  assert.ok(atTarget.actions[0].pnlUsd > 0);
  assert.ok(Math.abs(atTarget.state.realizedPnl - atTarget.actions[0].pnlUsd) < 1e-9);
});

test('dip-buy: triggers at avg * 0.92, only once per round', () => {
  const bought = step(initialState(config), 100, T0, config).state;
  const avg = bought.position.avgPrice; // 100.1

  const dipped = step(bought, avg * 0.92, minutes(5), config);
  assert.equal(dipped.actions.length, 1);
  assert.equal(dipped.actions[0].type, 'dip-buy');
  assert.equal(dipped.actions[0].spendUsd, 50);
  assert.equal(dipped.state.cash, 0);
  assert.equal(dipped.state.position.dipBought, true);
  assert.equal(dipped.state.position.spentUsd, 100);
  // Average entry must move down after buying the dip.
  assert.ok(dipped.state.position.avgPrice < avg);

  // Price falls further, still above the hard stop: no second dip-buy.
  const lower = dipped.state.position.avgPrice * 0.9;
  assert.ok(lower > dipped.state.position.avgPrice * config.hardStopMultiplier);
  const again = step(dipped.state, lower, minutes(10), config);
  assert.equal(again.actions.length, 0);
  assert.ok(again.state.position);
});

test('dip-buy spends only the remaining cash when cash is short', () => {
  const cfg = resolveConfig({ buyUsd: 80 });
  const bought = step(initialState(cfg), 100, T0, cfg).state;
  assert.equal(bought.cash, 20);

  const dipped = step(bought, bought.position.avgPrice * 0.92, minutes(5), cfg);
  assert.equal(dipped.actions[0].type, 'dip-buy');
  assert.equal(dipped.actions[0].spendUsd, 20);
  assert.equal(dipped.state.cash, 0);
});

test('hard stop: sells everything at avg * 0.85, taking priority over dip-buy', () => {
  const bought = step(initialState(config), 100, T0, config).state;
  const avg = bought.position.avgPrice;

  // A gap straight through the dip level to the stop level must stop out,
  // not dip-buy.
  const stopped = step(bought, avg * 0.85, minutes(5), config);
  assert.equal(stopped.actions.length, 1);
  assert.equal(stopped.actions[0].type, 'hard-stop');
  assert.equal(stopped.state.position, null);
  assert.equal(stopped.state.rounds.closed, 1);
  assert.equal(stopped.state.rounds.losses, 1);
  assert.ok(stopped.actions[0].pnlUsd < 0);
});

test('daily loss cap: pauses trading after -$5 realized in a day, resumes next day', () => {
  const bought = step(initialState(config), 100, T0, config).state;
  // Hard stop at 85 loses roughly $7.68 on the $50 position: cap trips.
  const stopped = step(bought, 85, minutes(5), config);
  assert.equal(stopped.actions[0].type, 'hard-stop');
  assert.ok(stopped.state.daily.realizedPnl <= -5);
  assert.equal(stopped.state.pausedForDate, '2026-12-14');

  // Flat with cash available, but paused: no re-entry the same day.
  const sameDay = step(stopped.state, 85, minutes(60), config);
  assert.equal(sameDay.actions.length, 0);
  assert.equal(sameDay.state.position, null);

  // Next calendar day (Asia/Jakarta): trading resumes.
  const nextDay = step(stopped.state, 85, new Date('2026-12-15T03:00:00Z'), config);
  assert.equal(nextDay.actions.length, 1);
  assert.equal(nextDay.actions[0].type, 'buy');
  assert.equal(nextDay.state.pausedForDate, null);
  assert.equal(nextDay.state.daily.date, '2026-12-15');
  assert.equal(nextDay.state.daily.realizedPnl, 0);
});

test('small loss under the cap does not pause trading', () => {
  // Custom stop close to entry so the loss stays under $5.
  const cfg = resolveConfig({ hardStopMultiplier: 0.95 });
  const bought = step(initialState(cfg), 100, T0, cfg).state;
  const stopped = step(bought, bought.position.avgPrice * 0.95, minutes(5), cfg);
  assert.equal(stopped.actions[0].type, 'hard-stop');
  assert.ok(stopped.state.daily.realizedPnl > -5);
  assert.equal(stopped.state.pausedForDate, null);

  const reentry = step(stopped.state, 95, minutes(10), cfg);
  assert.equal(reentry.actions[0].type, 'buy');
});

test('holding between triggers does nothing', () => {
  const bought = step(initialState(config), 100, T0, config).state;
  for (const price of [99, 100, 101, 95]) {
    const { state, actions } = step(bought, price, minutes(5), config);
    assert.equal(actions.length, 0, `price ${price}`);
    assert.ok(state.position);
  }
});

test('step does not mutate the input state', () => {
  const before = initialState(config);
  const snapshot = structuredClone(before);
  step(before, 100, T0, config);
  assert.deepEqual(before, snapshot);
});

test('equity marks the position at mid price', () => {
  const bought = step(initialState(config), 100, T0, config).state;
  const expected = bought.cash + bought.position.qty * 110;
  assert.ok(Math.abs(equity(bought, 110) - expected) < 1e-9);
  assert.equal(equity(initialState(config), 110), 100);
});

test('invalid prices and unknown config keys are rejected', () => {
  assert.throws(() => step(initialState(config), 0, T0, config));
  assert.throws(() => step(initialState(config), Number.NaN, T0, config));
  assert.throws(() => resolveConfig({ buyUSD: 50 }), /Unknown config key/);
});
