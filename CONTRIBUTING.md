# Contributing

Namabot is paper-trading only. Contributions that add live-order
placement, key handling, or account access are out of scope and will
not be merged — the point of the project is an honest, auditable
paper record before any real money is involved.

Welcome contributions:

- Bug reports with a reproduction (config, state file, price sequence).
- Tests for edge cases in the strategy state machine.
- Documentation fixes and clearer explanations of the fill model.

Before opening a pull request:

1. Run `npm test` — all tests must pass (Node.js 18+).
2. Keep the zero-dependency rule: no new runtime dependencies.
3. Keep strategy logic in `src/engine.js` as pure functions; I/O stays
   in the runner and price modules.
4. If you change a default parameter, say why and what paper evidence
   supports it. Results in the README are a record, not a promise.
