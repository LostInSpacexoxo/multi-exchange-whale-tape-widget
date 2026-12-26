import { SpotClient as HTX } from "@siebly/htx-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { MainClient } from "binance";
import { RestClientV3 } from "bitget-api";
import { RestClientV5 } from "bybit-api";
import { CBAdvancedTradeClient } from "coinbase-api";
import { RestClient as Gate } from "gateio-api";
import { SpotClient as Kucoin } from "kucoin-api";
import { RestClient as OKX } from "okx-api";
import { market, type Trade, type Venue } from "./model.js";

export type Adapter = (symbol: string) => Promise<Trade[]>;
const network = { timeout: 7000, maxRedirects: 0 };
const limit = 100;
function trade(
  price: string | number,
  size: string | number,
  time: string | number,
  direction: string,
  maker = false,
): Trade {
  const side = direction.toLowerCase();
  if (side !== "buy" && side !== "sell") throw Error("Unknown side");
  return {
    price: Number(price),
    size: Number(size),
    time: Math.trunc(Number(time)),
    side: maker ? (side === "buy" ? "sell" : "buy") : side,
  };
}
export const binance: Adapter = async (pair) => {
  const rows = await new MainClient({}, network).getRecentTrades({
    symbol: market(pair, "binance"),
    limit,
  });
  return rows.map((t) =>
    trade(
      t.price,
      t.qty,
      t.time,
      t.isBuyerMaker === true ? "sell" : t.isBuyerMaker === false ? "buy" : "",
    ),
  );
};
export const bybit: Adapter = async (pair) => {
  const r = await new RestClientV5({}, network).getPublicTradingHistory({
    category: "spot",
    symbol: market(pair, "bybit"),
    limit: 60,
  });
  if (r.retCode !== 0) throw Error("Bybit error");
  return r.result.list.map((t) => trade(t.price, t.size, t.time, t.side));
};
export const okx: Adapter = async (pair) => {
  const rows = await new OKX({}, network).getTrades({ instId: market(pair, "okx"), limit });
  return rows.map((t) => trade(t.px, t.sz, t.ts, t.side));
};
export const bitget: Adapter = async (pair) => {
  const r = await new RestClientV3({}, network).getFills({
    category: "SPOT",
    symbol: market(pair, "bitget"),
    limit: "100",
  });
  return r.data.map((t) => trade(t.price, t.size, t.ts, t.side));
};
export const gateio: Adapter = async (pair) => {
  const rows = await new Gate({}, network).getSpotTrades({
    currency_pair: market(pair, "gateio"),
    limit,
  });
  return rows.map((t) => trade(t.price, t.amount, t.create_time_ms, t.side));
};
export const kucoin: Adapter = async (pair) => {
  const r = await new Kucoin({}, network).getTradeHistories({ symbol: market(pair, "kucoin") });
  return r.data.map((t) => trade(t.price, t.size, t.time / 1e6, t.side));
};
export const coinbase: Adapter = async (pair) => {
  const r = await new CBAdvancedTradeClient({}, network).getPublicMarketTrades({
    product_id: market(pair, "coinbase"),
    limit,
  });
  return r.trades.map((t) => trade(t.price, t.size, Date.parse(t.time), t.side, true));
};
export const kraken: Adapter = async (pair) => {
  const r = await new Kraken({}, network).getRecentTrades({
    pair: market(pair, "kraken").replace("-", ""),
    count: limit,
  });
  return Object.values(r.result).flatMap((rows) =>
    typeof rows === "string"
      ? []
      : rows.map(([price, size, time, side]) =>
          trade(price, size, time * 1000, side === "b" ? "buy" : side === "s" ? "sell" : ""),
        ),
  );
};
export const htx: Adapter = async (pair) => {
  const r = await new HTX({}, network).getHistoryTrades({
    symbol: market(pair, "htx").toLowerCase(),
    size: limit,
  });
  return r.data.flatMap((group) =>
    group.data.map((t) => trade(t.price, t.amount, t.ts, t.direction)),
  );
};
export const hyperliquid: Adapter = async (pair) => {
  const rows = await new Hyperliquid({}, network).getRecentTrades({
    coin: market(pair, "hyperliquid"),
  });
  return rows.map((t) =>
    trade(t.px, t.sz, t.time, t.side === "B" ? "buy" : t.side === "A" ? "sell" : ""),
  );
};
export const adapters: Record<Venue, Adapter> = {
  binance,
  bybit,
  okx,
  bitget,
  gateio,
  kucoin,
  coinbase,
  kraken,
  htx,
  hyperliquid,
};
