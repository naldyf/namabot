# Changelog

## 1.0.0 — 2026-12-14

First public release.

- Standalone Node.js paper-trading engine for HYPE, zero dependencies.
- Strategy: take-profit-all at average entry × 1.015, one dip-buy per
  round at × 0.92, hard stop at × 0.85, $5 daily loss cap.
- Fill model charges 0.1% slippage and 0.07% fee per fill, so paper
  results are not flattered.
- Live prices from Hyperliquid's public `allMids` API — no key, no
  account, no live-order code path.
- 12 tests covering TP-all boundaries, dip-buy limits, hard-stop
  priority, daily loss cap, and fee/slippage math.
- Paper record at release: running since 19 Nov 2026, equity $115.47
  (+15.5%) on $100, 24 closed rounds (17W / 7L), realized +$16.85.
  Hard stop has not triggered yet; sample is small. Paper only, not
  financial advice.
