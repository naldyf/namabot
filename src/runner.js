#!/usr/bin/env node
/**
 * Namabot runner CLI.
 *
 *   node src/runner.js            Poll every 5 minutes and trade on paper.
 *   node src/runner.js --once     Poll once, then exit.
 *   node src/runner.js status     Print the saved state summary and exit.
 *
 * Options:
 *   --state <path>    State file (default: ./namabot-state.json)
 *   --config <path>   Config overrides JSON (default: ./namabot.config.json
 *                     if it exists)
 *
 * Paper trading only: this program reads public prices and simulates
 * fills locally. It holds no keys and cannot place real orders.
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolveConfig } from './config.js';
import { initialState, step, equity } from './engine.js';
import { fetchMidPrice } from './price.js';

function parseArgs(argv) {
  const args = { command: 'run', once: false, statePath: 'namabot-state.json', configPath: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === 'status') args.command = 'status';
    else if (arg === '--once') args.once = true;
    else if (arg === '--state') args.statePath = argv[++i];
    else if (arg === '--config') args.configPath = argv[++i];
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return args;
}

function loadConfig(configPath) {
  const path = configPath ?? (existsSync('namabot.config.json') ? 'namabot.config.json' : null);
  if (!path) return resolveConfig();
  return resolveConfig(JSON.parse(readFileSync(path, 'utf8')));
}

function loadState(statePath, config) {
  if (!existsSync(statePath)) return initialState(config);
  return JSON.parse(readFileSync(statePath, 'utf8'));
}

function saveState(statePath, state) {
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
}

const fmt = (n, digits = 2) =>
  n.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function describeAction(action, symbol) {
  const when = action.at.replace('T', ' ').slice(0, 19);
  if (action.type === 'buy' || action.type === 'dip-buy') {
    return `[${when}] ${action.type.toUpperCase()} ${fmt(action.qty, 4)} ${symbol} ` +
      `@ $${fmt(action.fillPrice, 4)} (mid $${fmt(action.midPrice, 4)}, spent $${fmt(action.spendUsd)})`;
  }
  const sign = action.pnlUsd >= 0 ? '+' : '-';
  return `[${when}] ${action.type.toUpperCase()} ${fmt(action.qty, 4)} ${symbol} ` +
    `@ $${fmt(action.fillPrice, 4)} (avg entry $${fmt(action.avgEntryPrice, 4)}, ` +
    `PnL ${sign}$${fmt(Math.abs(action.pnlUsd))})`;
}

function printStatus(state, config, midPrice = null) {
  console.log('Namabot status (paper trading)');
  console.log(`  Cash:          $${fmt(state.cash)}`);
  if (state.position) {
    const p = state.position;
    console.log(`  Position:      ${fmt(p.qty, 4)} ${config.symbol} @ avg $${fmt(p.avgPrice, 4)}` +
      ` (spent $${fmt(p.spentUsd)}, dip-buy ${p.dipBought ? 'used' : 'available'}, since ${p.openedAt})`);
    console.log(`  Take profit:   $${fmt(p.avgPrice * config.takeProfitMultiplier, 4)}` +
      `  Dip-buy: $${fmt(p.avgPrice * config.dipBuyMultiplier, 4)}` +
      `  Hard stop: $${fmt(p.avgPrice * config.hardStopMultiplier, 4)}`);
  } else {
    console.log('  Position:      none (flat)');
  }
  if (midPrice !== null) {
    console.log(`  ${config.symbol} mid:      $${fmt(midPrice, 4)}`);
    console.log(`  Equity:        $${fmt(equity(state, midPrice))}`);
  }
  console.log(`  Realized PnL:  $${fmt(state.realizedPnl)}`);
  console.log(`  Rounds closed: ${state.rounds.closed} (${state.rounds.wins}W / ${state.rounds.losses}L)`);
  console.log(`  Today (${state.daily.date ?? 'n/a'}): realized $${fmt(state.daily.realizedPnl)}` +
    (state.pausedForDate ? ` — PAUSED by daily loss cap` : ''));
}

async function pollOnce(state, config, statePath) {
  const midPrice = await fetchMidPrice(config.symbol);
  const { state: next, actions } = step(state, midPrice, new Date(), config);
  for (const action of actions) console.log(describeAction(action, config.symbol));
  if (actions.length === 0) {
    const pos = next.position
      ? `holding ${fmt(next.position.qty, 4)} ${config.symbol} @ avg $${fmt(next.position.avgPrice, 4)}`
      : 'flat';
    const paused = next.pausedForDate ? ' [paused: daily loss cap]' : '';
    console.log(`[${new Date().toISOString()}] ${config.symbol} $${fmt(midPrice, 4)} — no action, ${pos}, ` +
      `equity $${fmt(equity(next, midPrice))}${paused}`);
  }
  saveState(statePath, next);
  return next;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const config = loadConfig(args.configPath);
  let state = loadState(args.statePath, config);

  if (args.command === 'status') {
    let midPrice = null;
    try {
      midPrice = await fetchMidPrice(config.symbol);
    } catch {
      console.log('(could not fetch live price; showing saved state only)');
    }
    printStatus(state, config, midPrice);
    return;
  }

  console.log(`Namabot paper trading ${config.symbol} — capital $${fmt(config.capitalUsd)}, ` +
    `polling every ${config.pollIntervalMs / 1000}s. Ctrl+C to stop.`);
  state = await pollOnce(state, config, args.statePath);
  if (args.once) return;

  setInterval(async () => {
    try {
      state = await pollOnce(state, config, args.statePath);
    } catch (error) {
      console.error(`[${new Date().toISOString()}] poll failed: ${error.message}`);
    }
  }, config.pollIntervalMs);
}

main().catch((error) => {
  console.error(`Fatal: ${error.message}`);
  process.exit(1);
});
