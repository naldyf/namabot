/**
 * Default strategy configuration.
 *
 * Every parameter can be overridden with a `namabot.config.json` file
 * (see README) or by passing a partial config object to the engine.
 */
export const DEFAULT_CONFIG = Object.freeze({
  /** Paper capital the bot starts with, in USD. */
  capitalUsd: 100,
  /** Amount spent on the initial buy of each round, in USD. */
  buyUsd: 50,
  /** Take profit: sell everything when mid price >= avg entry * this. */
  takeProfitMultiplier: 1.015,
  /** Dip-buy trigger: buy more when mid price <= avg entry * this. */
  dipBuyMultiplier: 0.92,
  /** Amount spent on the dip-buy, in USD (or remaining cash if less). */
  dipBuyUsd: 50,
  /** Hard stop: sell everything when mid price <= avg entry * this. */
  hardStopMultiplier: 0.85,
  /** Pause trading for the rest of the day after this much realized loss. */
  dailyLossCapUsd: 5,
  /** Fee charged on each fill, as a fraction (0.0007 = 0.07%). */
  feeRate: 0.0007,
  /** Slippage applied to each fill, as a fraction (0.001 = 0.1%). */
  slippageRate: 0.001,
  /** Timezone used for the daily loss cap calendar day. */
  timezone: 'Asia/Jakarta',
  /** How often the runner polls the price, in milliseconds. */
  pollIntervalMs: 5 * 60 * 1000,
  /** Asset symbol to trade on Hyperliquid. */
  symbol: 'HYPE',
});

/**
 * Merge user overrides over the defaults, rejecting unknown keys so a
 * typo in a config file fails loudly instead of being silently ignored.
 */
export function resolveConfig(overrides = {}) {
  for (const key of Object.keys(overrides)) {
    if (!(key in DEFAULT_CONFIG)) {
      throw new Error(`Unknown config key: ${key}`);
    }
  }
  return { ...DEFAULT_CONFIG, ...overrides };
}
