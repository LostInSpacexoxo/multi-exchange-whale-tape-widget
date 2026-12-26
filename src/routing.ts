import { SpotClient as HTX } from "@siebly/htx-api";
import { RestClient as Hyperliquid } from "@siebly/hyperliquid-api";
import { SpotClient as Kraken } from "@siebly/kraken-api";
import { MainClient } from "binance";
import { RestClientV2 } from "bitget-api";
import { RestClientV5 } from "bybit-api";
import { CBAdvancedTradeClient } from "coinbase-api";
import { RestClient as Gate } from "gateio-api";
import { SpotClient as Kucoin } from "kucoin-api";
import { RestClient as OKX } from "okx-api";
import type { Venue } from "./model.js";
import type { Plan } from "./orders.js";

const network = { timeout: 10000, maxRedirects: 0 };
function receipt(value: unknown, closed = false) {
  if (typeof value === "number" && Number.isSafeInteger(value))
    return { id: String(value), closed };
  if (typeof value === "string" && value) return { id: value, closed };
  throw Error("Missing order id");
}
type Route = (plan: Plan, orderId?: string) => Promise<ReturnType<typeof receipt>>;
export function connectOrderClient(
  venue: Venue,
  credentials: { apiKey: string; apiSecret: string; apiPass: string; accountId: string },
): Route {
  const { apiKey, apiSecret, apiPass, accountId } = credentials;
  const auth = { apiKey, apiSecret };
  return async ({ instrument: symbol, price, size, side }, orderId) => {
    const upper = side === "buy" ? "BUY" : "SELL";
    switch (venue) {
      case "binance": {
        const c = new MainClient({ api_key: apiKey, api_secret: apiSecret }, network);
        if (orderId) {
          const r = await c.cancelOrder({ symbol, orderId });
          return receipt(r.orderId, r.status === "CANCELED");
        }
        const r = await c.submitNewOrder({
          symbol,
          side: upper,
          type: "LIMIT",
          timeInForce: "GTC",
          quantity: size,
          price,
          newOrderRespType: "RESULT",
        });
        return receipt(r.orderId, r.status === "FILLED");
      }
      case "bybit": {
        const c = new RestClientV5({ key: apiKey, secret: apiSecret }, network);
        const r = orderId
          ? await c.cancelOrder({ category: "spot", symbol, orderId })
          : await c.submitOrder({
              category: "spot",
              symbol,
              side: side === "buy" ? "Buy" : "Sell",
              orderType: "Limit",
              qty: size,
              price,
              timeInForce: "GTC",
            });
        return receipt(r.retCode === 0 && r.result.orderId, !!orderId);
      }
      case "okx": {
        const c = new OKX({ ...auth, apiPass }, network);
        const [r] = orderId
          ? await c.cancelOrder({ instId: symbol, ordId: orderId })
          : await c.submitOrder({
              instId: symbol,
              tdMode: "cash",
              side,
              ordType: "limit",
              sz: size,
              px: price,
            });
        return receipt(r?.sCode === "0" && r.ordId, !!orderId);
      }
      case "bitget": {
        const c = new RestClientV2({ ...auth, apiPass }, network);
        const r = orderId
          ? await c.spotCancelOrder({ symbol, orderId })
          : await c.spotSubmitOrder({
              symbol,
              side,
              orderType: "limit",
              force: "gtc",
              price,
              size,
            });
        return receipt(r.code === "00000" && r.data.orderId, !!orderId);
      }
      case "gateio": {
        const c = new Gate(auth, network);
        const r = orderId
          ? await c.cancelSpotOrder({ currency_pair: symbol, order_id: orderId })
          : await c.submitSpotOrder({
              currency_pair: symbol,
              account: "spot",
              side,
              type: "limit",
              amount: size,
              price,
            });
        return receipt(r.id, r.status === "closed" || r.status === "cancelled");
      }
      case "kucoin": {
        const c = new Kucoin({ ...auth, apiPassphrase: apiPass }, network);
        const r = orderId
          ? await c.cancelHFOrderSync({ symbol, orderId })
          : await c.submitHFOrder({ symbol, type: "limit", side, price, size });
        return receipt(r.data.orderId, !!orderId);
      }
      case "coinbase": {
        const c = new CBAdvancedTradeClient(auth, network);
        if (orderId) {
          const [r] = (await c.cancelOrders({ order_ids: [orderId] })).results;
          return receipt(r?.success && r.order_id, true);
        }
        const r = await c.submitOrder({
          product_id: symbol,
          side: upper,
          order_configuration: {
            limit_limit_gtc: { base_size: size, limit_price: price, post_only: false },
          },
        });
        return receipt(r.success && r.success_response?.order_id);
      }
      case "kraken": {
        const c = new Kraken(auth, network);
        if (orderId) {
          const r = await c.cancelOrder({ txid: orderId });
          return receipt(r.result.count === 1 && orderId, true);
        }
        const r = await c.submitOrder({
          pair: symbol.replace("-", ""),
          type: side,
          ordertype: "limit",
          volume: size,
          price,
        });
        return receipt(r.result.txid[0]);
      }
      case "htx": {
        const c = new HTX(auth, network);
        const r = orderId
          ? await c.cancelOrderById({ orderId })
          : await c.submitOrder({
              "account-id": accountId,
              symbol: symbol.toLowerCase(),
              type: `${side}-limit`,
              amount: size,
              price,
            });
        return receipt(r.status === "ok" && r.data, !!orderId);
      }
      case "hyperliquid": {
        const c = new Hyperliquid({ privateKey: apiSecret }, network);
        if (orderId) {
          const r = await c.cancelOrders({ cancels: [{ a: symbol, o: Number(orderId) }] });
          return receipt(
            r.status === "ok" && r.response.data.statuses[0] === "success" && orderId,
            true,
          );
        }
        const r = await c.submitLimitOrder({ symbol, price, size, side });
        const status = r.status === "ok" ? r.response.data.statuses[0] : undefined;
        if (!status || "error" in status) throw Error("No order");
        return "filled" in status ? receipt(status.filled.oid, true) : receipt(status.resting.oid);
      }
    }
  };
}
