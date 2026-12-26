export const venues = [
  "binance",
  "bybit",
  "okx",
  "bitget",
  "gateio",
  "kucoin",
  "coinbase",
  "kraken",
  "htx",
  "hyperliquid",
] as const;
export type Venue = (typeof venues)[number];
export type Side = "buy" | "sell";
export interface Trade {
  time: number;
  price: number;
  size: number;
  side: Side;
}
export interface Print extends Trade {
  venue: Venue;
  usd: number;
  tier: string;
}
export interface Options {
  symbol?: string;
  minUsd?: number;
  exchanges?: readonly Venue[];
  fixture?: boolean;
}

export function settings(options: Options = {}) {
  const { minUsd = 10000, exchanges = venues, fixture = false } = options;
  const symbol = (options.symbol ?? "BTC/USDT").toUpperCase();
  if (
    !/^[A-Z0-9]{2,15}\/(USDT|USDC|USD)$/.test(symbol) ||
    !Number.isFinite(minUsd) ||
    minUsd < 0 ||
    typeof fixture !== "boolean" ||
    !Array.isArray(exchanges) ||
    !exchanges.length ||
    exchanges.some((v) => !venues.includes(v)) ||
    new Set(exchanges).size !== exchanges.length
  )
    throw Error("Invalid tape settings");
  return { symbol, minUsd, exchanges: [...exchanges] as Venue[], fixture };
}
export function market(symbol: string, venue: Venue) {
  const base = symbol.split("/")[0] as string;
  if (venue === "hyperliquid") return base;
  if (venue === "coinbase" || venue === "kraken") return `${base}-USD`;
  return symbol
    .replace("/", venue === "gateio" ? "_" : venue === "okx" || venue === "kucoin" ? "-" : "")
    .toUpperCase();
}

function totals(rows: Print[]) {
  let buyUsd = 0,
    sellUsd = 0;
  for (const row of rows) {
    if (row.side === "buy") buyUsd += row.usd;
    else sellUsd += row.usd;
  }
  const total = buyUsd + sellUsd,
    netUsd = buyUsd - sellUsd;
  return {
    buyUsd,
    sellUsd,
    netUsd,
    buyPct: total ? (buyUsd / total) * 100 : 0,
    sellPct: total ? (sellUsd / total) * 100 : 0,
    imbalance: total ? netUsd / total : 0,
  };
}
export function meter(rows: Print[]) {
  const byVenue: Partial<Record<Venue, ReturnType<typeof totals>>> = {};
  for (const venue of new Set(rows.map((r) => r.venue)))
    byVenue[venue] = totals(rows.filter((r) => r.venue === venue));
  return { ...totals(rows), byVenue };
}
export function aggregate(
  trades: Partial<Record<Venue, Trade[]>>,
  options: Options,
  errors: Venue[] = [],
) {
  const config = settings(options);
  const prints: Print[] = [];
  for (const venue of config.exchanges) {
    for (const { price, size, time, side } of trades[venue] ?? []) {
      const usd = price * size;
      if (
        !(
          price > 0 &&
          size > 0 &&
          time > 0 &&
          Number.isFinite(usd) &&
          time < 8.64e15 &&
          (side === "buy" || side === "sell") &&
          usd >= config.minUsd
        )
      )
        continue;
      const tier =
        usd >= 250000 ? "$250k+" : usd >= 50000 ? "$50k+" : usd >= 10000 ? "$10k+" : "<$10k";
      prints.push({ venue, price, size, time, side, usd, tier });
    }
  }
  prints.sort((a, b) => b.time - a.time);
  return { ...config, errors, prints, meter: meter(prints) };
}
export type Snapshot = ReturnType<typeof aggregate>;
export function fixtureSnapshot(options: Options = {}) {
  const config = settings({ ...options, fixture: true });
  const trades: Partial<Record<Venue, Trade[]>> = {};
  const anchor = config.symbol.startsWith("BTC/")
    ? 96500
    : config.symbol.startsWith("ETH/")
      ? 3250
      : 145;
  for (const venue of config.exchanges) {
    const index = venues.indexOf(venue);
    trades[venue] = Array.from({ length: 3 }, (_, j) => {
      const i = index + j * 10;
      const price = anchor * (1 + ((i % 7) - 3) * 0.0001);
      return {
        time: Date.UTC(2026, 0, 1, 14, 32, 58) - i * 1350,
        price,
        size: Number(((12500 + ((i * 37131) % (i % 7 === 0 ? 350000 : 98000))) / price).toFixed(6)),
        side: (i + 2 * j) % 5 < 3 ? "buy" : "sell",
      };
    });
  }
  return aggregate(trades, config);
}
