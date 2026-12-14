/**
 * Price feed: Hyperliquid's public info API.
 *
 * POST https://api.hyperliquid.xyz/info with {"type": "allMids"} returns a
 * map of symbol -> mid price (as a string). No API key is required; this
 * is read-only market data. Namabot never places orders.
 */

const INFO_URL = 'https://api.hyperliquid.xyz/info';

/**
 * Fetch the current mid price for a symbol (default HYPE).
 * Throws on network errors, non-200 responses, or a missing symbol.
 */
export async function fetchMidPrice(symbol = 'HYPE', fetchImpl = fetch) {
  const response = await fetchImpl(INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'allMids' }),
  });
  if (!response.ok) {
    throw new Error(`Hyperliquid info API returned HTTP ${response.status}`);
  }
  const mids = await response.json();
  const raw = mids[symbol];
  const price = Number(raw);
  if (raw === undefined || !Number.isFinite(price) || price <= 0) {
    throw new Error(`No valid mid price for ${symbol} in API response`);
  }
  return price;
}
