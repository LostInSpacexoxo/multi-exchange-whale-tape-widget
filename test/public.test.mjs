import assert from "node:assert/strict";
import test from "node:test";
import nock from "nock";
import { snapshot, venues } from "../dist/index.js";

test("all ten SDK public routes, taker sides, units and symbols", async (t) => {
  nock.disableNetConnect();
  t.after(() => {
    nock.cleanAll();
    nock.enableNetConnect();
  });
  const time = 1700000000000;
  const row = { price: "50000", size: "2", time, side: "buy" };
  const routes = [
    ["/api/v3/trades", { symbol: "BTCUSDT" }, [{ ...row, qty: "2", isBuyerMaker: false }]],
    [
      "/v5/market/recent-trade",
      { symbol: "BTCUSDT" },
      { retCode: 0, result: { list: [{ ...row, side: "Buy" }] } },
    ],
    [
      "/api/v5/market/trades",
      { instId: "BTC-USDT" },
      { code: "0", msg: "", data: [{ px: "50000", sz: "2", ts: String(time), side: "buy" }] },
    ],
    [
      "/api/v3/market/fills",
      { symbol: "BTCUSDT", category: "SPOT" },
      { code: "00000", data: [{ ...row, ts: time }] },
    ],
    [
      "/api/v4/spot/trades",
      { currency_pair: "BTC_USDT" },
      [{ ...row, amount: "2", create_time_ms: String(time) }],
    ],
    [
      "/api/v1/market/histories",
      { symbol: "BTC-USDT" },
      { code: "200000", data: [{ ...row, time: time * 1e6 }] },
    ],
    [
      "/api/v3/brokerage/market/products/BTC-USD/ticker",
      {},
      { trades: [{ ...row, time: new Date(time).toISOString(), side: "SELL" }] },
    ],
    [
      "/0/public/Trades",
      { pair: "BTCUSD" },
      { error: [], result: { XXBTZUSD: [["50000", "2", time / 1000, "b"]], last: "0" } },
    ],
    [
      "/market/history/trade",
      { symbol: "btcusdt" },
      { status: "ok", data: [{ data: [{ price: 50000, amount: 2, ts: time, direction: "buy" }] }] },
    ],
  ];
  for (const [path, params, body] of routes) {
    nock(/^https:\/\//)
      .get(path)
      .query((q) => Object.entries(params).every(([k, v]) => q[k] === v))
      .reply(200, body);
  }
  nock(/^https:\/\//)
    .post("/info", { type: "recentTrades", coin: "BTC" })
    .reply(200, [{ px: "50000", sz: "2", time, side: "B" }]);
  const data = await snapshot();
  assert.deepEqual(data.errors, []);
  assert.deepEqual(
    data.prints.map((p) => p.venue),
    venues,
  );
  assert.equal(data.meter.buyUsd, 1000000);
  assert.ok(data.prints.every((p) => p.time === time));
  assert.ok(nock.isDone());
});
