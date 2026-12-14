# Namabot

A paper-trading bot for HYPE (the Hyperliquid token), written in Node.js
with zero dependencies. Namabot polls the live HYPE mid price from
Hyperliquid's public API every 5 minutes and simulates trades against a
$100 paper account using a simple, mechanical strategy.

**Paper trading only.** Namabot holds no keys, connects to no account, and
cannot place real orders. It exists to test whether a strategy actually
works before any real money is involved — and to keep an honest,
auditable record of the result.

## Strategy

Namabot trades in "rounds": one open-to-close cycle at a time.

| Rule | Default |
| --- | --- |
| Paper capital | $100 |
| Initial buy (when flat) | $50 worth |
| Take profit | Sell **everything** when mid price ≥ average entry × 1.015 |
| Dip-buy | Once per round, buy another $50 (or remaining cash) when mid price ≤ average entry × 0.92 |
| Hard stop | Sell everything when mid price ≤ average entry × 0.85 |
| Daily loss cap | If the day's realized PnL reaches −$5, pause trading until the next calendar day (polling continues) |
| Poll interval | 5 minutes |

Fill model, so paper results are not flattered:

- Buys fill at mid × 1.001, sells at mid × 0.999 (0.1% slippage per fill).
- A 0.07% fee is charged on every fill.
- Trigger levels are evaluated on the mid price, not the fill price.
- The average entry price is the quantity-weighted average of the round's
  fill prices, so a dip-buy lowers the take-profit and hard-stop levels.

Every parameter above is configurable (see [Configuration](#configuration)).

## Live paper results

The strategy has been running continuously on paper since **19 November
2026**, polling every 5 minutes (roughly 7,000 polls so far). As of
14 December 2026:

| Metric | Value |
| --- | --- |
| Starting capital | $100 |
| Equity | $115.47 (+15.5%) |
| Realized PnL | +$16.85 |
| Closed rounds | 24 (17 wins / 7 losses) |

Honest caveats:

- This is **paper trading** — no real money has been at risk, and real
  fills would differ.
- The hard stop has **never triggered yet**, so the loss side of the
  current rules is untested. One hard-stop round would erase a meaningful
  share of the gains above.
- 24 rounds is a **small sample**. It does not establish that the strategy
  has an edge.
- Past paper performance does not predict future results. This is not
  financial advice.

## Running it

Requires Node.js 18 or newer. There is nothing to install.

```bash
git clone https://github.com/naldyf/namabot.git
cd namabot

node src/runner.js          # poll every 5 minutes and paper-trade
node src/runner.js --once   # poll once, then exit
node src/runner.js status   # print the saved state summary
npm test                    # run the test suite
```

State (cash, position, trade log) is persisted to `namabot-state.json` in
the working directory, so the bot can be stopped and restarted without
losing its place. Delete that file to start over with a fresh $100.

Prices come from Hyperliquid's public info API
(`POST https://api.hyperliquid.xyz/info`, `{"type": "allMids"}`). No API
key is needed.

## Configuration

Create a `namabot.config.json` next to where you run the bot to override
any default (see `namabot.config.example.json`):

```json
{
  "capitalUsd": 100,
  "buyUsd": 50,
  "takeProfitMultiplier": 1.015,
  "dipBuyMultiplier": 0.92,
  "dipBuyUsd": 50,
  "hardStopMultiplier": 0.85,
  "dailyLossCapUsd": 5,
  "feeRate": 0.0007,
  "slippageRate": 0.001,
  "timezone": "Asia/Jakarta",
  "pollIntervalMs": 300000,
  "symbol": "HYPE"
}
```

`timezone` sets the calendar day used by the daily loss cap. Unknown keys
are rejected, so typos fail loudly instead of being silently ignored.
Note that `capitalUsd` only applies when a fresh state file is created.

## Project layout

```
src/
  config.js   Default parameters and config resolution
  engine.js   The strategy as pure, testable logic (no I/O)
  price.js    Hyperliquid public price feed
  runner.js   CLI: polling loop, state persistence, status output
test/
  engine.test.js   Strategy tests (node:test)
```

The engine is a pure state machine: `step(state, midPrice, now, config)`
returns the next state and the actions taken. It never touches the
network, the filesystem, or a clock, which is what makes every rule —
take profit, dip-buy once per round, hard stop, daily loss cap, fee and
slippage math — directly unit-testable.

## License

MIT — see [LICENSE](LICENSE).

Author: Noor Aldy Firmansyah
