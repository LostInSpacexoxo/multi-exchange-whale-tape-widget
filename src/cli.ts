#!/usr/bin/env node
import { parseArgs } from "node:util";
import { cancelOwnedOrder, executeOrder, feeNotice, type OrderInput } from "./orders.js";
import { serve } from "./server.js";
import { snapshot, toCSV, type Venue, venues } from "./tape.js";

const help = `multi-exchange-whale-tape-widget 0.1.0
  snapshot [--symbol BTC/USDT] [--min-usd 10000] [--exchanges binance,bybit] [--json|--csv|--table] [--fixture]
  serve [--port 8787] [--symbol BTC/USDT] [--min-usd 10000] [--fixture] [--allow-origin http://localhost:3000]
  plan-order | execute-order --exchange VENUE --symbol BTC/USDT --aggressor buy|sell --strategy follow|fade --price DECIMAL --size DECIMAL
  cancel-order --id JOURNAL_ID

Dry-run by default. Only execute-order and cancel-order accept --live, with environment credentials.
${feeNotice}
Venues: ${venues.join(", ")}`;

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || args.includes("--help")) return console.log(help);
  const base = ["symbol", "min-usd", "exchanges", "fixture"];
  const order = ["symbol", "exchange", "aggressor", "strategy", "price", "size"];
  const allowed = new Map([
    ["serve", [...base, "port", "allow-origin"]],
    ["snapshot", [...base, "csv", "table", "json"]],
    ["plan-order", order],
    ["execute-order", [...order, "live"]],
    ["cancel-order", ["id", "live"]],
  ]).get(command);
  if (!allowed) throw Error("Unknown command. See --help");
  const str = { type: "string" } as const,
    flag = { type: "boolean" } as const;
  const { values: v, tokens } = parseArgs({
    args,
    tokens: true,
    options: {
      symbol: str,
      "min-usd": str,
      exchanges: str,
      fixture: flag,
      port: str,
      "allow-origin": str,
      json: flag,
      csv: flag,
      table: flag,
      exchange: str,
      aggressor: str,
      strategy: str,
      price: str,
      size: str,
      live: flag,
      id: str,
    },
  });
  if (
    tokens.length !== Object.keys(v).length ||
    Object.keys(v).some((k) => !allowed.includes(k)) ||
    [v.json, v.csv, v.table].filter(Boolean).length > 1
  )
    throw Error("Invalid options. See --help");
  if (v.live) console.error(feeNotice);
  if (command === "cancel-order") {
    if (!v.id) throw Error("Missing journal id");
    return console.log(JSON.stringify(await cancelOwnedOrder(v.id, { live: v.live })));
  }
  if (command === "plan-order" || command === "execute-order") {
    if (order.some((k) => !Object.hasOwn(v, k)))
      throw Error("Missing order parameters. See --help");
    const input = {
      venue: v.exchange,
      symbol: v.symbol,
      aggressor: v.aggressor,
      strategy: v.strategy,
      price: v.price,
      size: v.size,
    } as OrderInput;
    return console.log(
      JSON.stringify(await executeOrder(input, { live: command === "execute-order" && v.live })),
    );
  }
  if (v["min-usd"] !== undefined && !/^\d+(?:\.\d+)?$/.test(v["min-usd"]))
    throw Error("Invalid threshold");
  const options = {
    symbol: v.symbol,
    minUsd: v["min-usd"] === undefined ? undefined : Number(v["min-usd"]),
    exchanges: v.exchanges?.split(",") as Venue[] | undefined,
    fixture: v.fixture,
  };
  if (command === "serve") {
    const port = Number(v.port ?? 8787);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error("Invalid port");
    const server = await serve({ ...options, port, allowOrigin: v["allow-origin"] });
    console.log(server.url);
    const stop = () => {
      void server.close();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    return;
  }
  const result = await snapshot(options);
  if (result.errors.length) console.error("Unavailable:", result.errors.join(", "));
  if (result.errors.length === result.exchanges.length) process.exitCode = 1;
  if (v.json) return console.log(JSON.stringify(result));
  const { buyUsd, sellUsd, netUsd, imbalance } = result.meter;
  const summary = `${result.fixture ? "Fixture" : "Public"} ${result.symbol} | Buy $${buyUsd.toFixed(2)} | Sell $${sellUsd.toFixed(2)} | Net $${netUsd.toFixed(2)} | Imbalance ${imbalance.toFixed(4)}`;
  if (v.csv) {
    console.error(summary);
    console.log(toCSV(result.prints));
  } else {
    console.log(summary);
    console.table(
      result.prints.map((p) => ({
        ...p,
        time: new Date(p.time).toISOString(),
        usd: p.usd.toFixed(2),
      })),
    );
  }
}
main().catch((error) => {
  const message = error instanceof Error ? error.message : "";
  // Never echo arbitrary flags, values, SDK responses, environment or local paths.
  console.error(
    /^(Missing [A-Z_]+$|Outside per-order cap|Rolling |Open order cap|Submission unconfirmed|No matching owned|Account mismatch|Cancellation unconfirmed|Invalid tape settings|Use positive plain decimals)/.test(
      message,
    )
      ? message
      : "Command failed. Check arguments, local resources and --help.",
  );
  process.exitCode = 1;
});
