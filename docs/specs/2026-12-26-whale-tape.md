# Whale tape v0.1.0

## Goal
Ship a framework-free public trade widget, a loopback proxy and CLI, and a typed ESM package covering ten Siebly SDKs.

## Decisions
- Poll bounded recent trade windows. Normalize taker sides, use USD and stablecoin quotes at par, and compute the meter from prints meeting the inclusive cutoff. Show venue failures and explicitly label synthetic fixtures.
- Keep browser and proxy strictly public. Allow only local host/origin and known GET routes and parameters. Render external data as text.
- Keep order submission in the CLI/library. Default to previews. Validate and bound limit orders, require explicit live intent and environment credentials, serialize local JSON accounting, and reserve capacity before submission. Only cancel journaled orders after checking an authenticated receipt against the account, original plan and exchange order ID. Apply $100 per order, $250 per rolling hour, $500 per rolling day and three open slots per journal.
- Preserve SDK attribution and disclose Hyperliquid fees. Ship generated assets, JS and declarations.

## Acceptance criteria
Script, iframe and direct mounts support responsive filters, tape, tiers and SVG flow breakdown. All ten SDKs normalize public prints and support guarded signed order requests. CLI outputs table, JSON and safe CSV. The installable tarball contains a usable CLI, assets and typed exports.

## Test plan
Test normalization, totals, fixture isolation, CSV, browser behavior, loopback HTTP restrictions and shutdown, risk limits and SDK signing/attribution using local mocks. Run typecheck, build, lint, offline tests and clean tarball installation. Check the live test fails closed without opt-in. Do not call production services.
