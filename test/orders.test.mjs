import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import nock from "nock";
import { cancelOwnedOrder, executeOrder, planOrder } from "../dist/index.js";

nock.disableNetConnect();
const input = {
  venue: "binance",
  symbol: "BTC/USDT",
  strategy: "follow",
  aggressor: "buy",
  price: "50000",
  size: "0.001",
};
function setup(t, venue) {
  const home = mkdtempSync(join(tmpdir(), "whale-orders-"));
  process.env.HOME = home;
  const prefix = venue.toUpperCase();
  const random = () => randomBytes(32).toString("base64");
  const values = {
    API_KEY: random(),
    API_SECRET:
      venue === "coinbase"
        ? generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey.export({
            type: "sec1",
            format: "pem",
          })
        : random(),
    PRIVATE_KEY: `0x${randomBytes(32).toString("hex")}`,
    PASSPHRASE: random(),
    ACCOUNT_ID: "123",
  };
  for (const [key, value] of Object.entries(values)) process.env[`${prefix}_${key}`] = value;
  t.after(() => {
    for (const key of Object.keys(values)) delete process.env[`${prefix}_${key}`];
    nock.cleanAll();
    rmSync(home, { recursive: true, force: true });
  });
  return join(home, ".whale-tape", "orders.json");
}
const live = { live: true };
test("dry by default, explicit boolean, exact caps and follow/fade", async () => {
  assert.ok((await executeOrder(input)).dryRun);
  assert.ok((await executeOrder(input, { live: "true" })).dryRun);
  assert.equal(planOrder({ ...input, strategy: "fade" }).side, "sell");
  for (const price of ["100000.00000001", "-10", "0", "1e9"])
    assert.throws(() => planOrder({ ...input, price }));
});
const mocks = {
  binance: [
    "/api/v3/order",
    { orderId: 123, status: "NEW" },
    (_h, b) => b.signature && b.newClientOrderId.startsWith("x-C5MUFJUJ"),
  ],
  bybit: [
    "/v5/order/create",
    { retCode: 0, result: { orderId: "123" } },
    (h) => h["x-bapi-sign"] && h["x-referer"] === "bybitapinode",
  ],
  okx: [
    "/api/v5/trade/order",
    { code: "0", msg: "", data: [{ ordId: "123", sCode: "0" }] },
    (h, b) => h["ok-access-sign"] && b.tag === "159881cb7207BCDE",
  ],
  gateio: [
    "/api/v4/spot/orders",
    { id: "123", status: "open" },
    (h) => h.sign && h["x-gate-channel-id"] === "gateapinode",
  ],
  kucoin: [
    "/api/v1/hf/orders",
    { code: "200000", data: { orderId: "123" } },
    (h) => h["kc-api-sign"] && h["kc-api-partner-sign"] && h["kc-api-partner"] === "NODESDK",
  ],
  kraken: [
    "/0/private/AddOrder",
    { error: [], result: { txid: ["123"] } },
    (h, b) => h["api-sign"] && b.broker === "AA56 N84G TOOP ELJQ",
  ],
  htx: [
    "/v1/order/orders/place",
    { status: "ok", data: "123" },
    (_h, b) => b.Signature && b.channel_code === "AA8568bd0c",
  ],
  coinbase: [
    "/api/v3/brokerage/orders",
    { success: true, success_response: { order_id: "123" } },
    (h, b) => h.authorization?.startsWith("Bearer ") && b.client_order_id.startsWith("cbnode"),
  ],
  bitget: [
    "/api/v2/spot/trade/place-order",
    { code: "00000", data: { orderId: "123" } },
    (h) => h["access-sign"] && h["x-channel-api-code"] === "hbnni",
  ],
};
const host = /^https:\/\//;
for (const [venue, [path, reply, check]] of Object.entries(mocks))
  test(`SDK signed attribution ${venue}`, async (t) => {
    const journal = setup(t, venue);
    let verified = false;
    nock(host)
      .post(path)
      .query(true)
      .reply(async (req) => {
        const uri = req.url,
          h = Object.fromEntries(req.headers);
        const body = req.headers.get("content-type")?.includes("json")
          ? await req.json()
          : await req.text();
        const data =
          typeof body === "string" ? Object.fromEntries(new URLSearchParams(body)) : body;
        verified = check(h, {
          ...data,
          ...Object.fromEntries(new URL(uri, "https://mock.invalid").searchParams),
        });
        return [200, reply];
      });
    const result = await executeOrder({ ...input, venue }, live);
    assert.equal(result.state, "open");
    assert.ok(verified);
    assert.ok(
      !readFileSync(journal, "utf8").includes(process.env[`${venue.toUpperCase()}_API_KEY`]),
    );
  });
test("SDK signed Hyperliquid referral and approved builder", async (t) => {
  setup(t, "hyperliquid");
  const info = {
    allPerpMetas: [{ universe: [{ name: "BTC", szDecimals: 5 }] }],
    spotMeta: { tokens: [], universe: [] },
    perpDexs: [null],
    userRole: { role: "user" },
    maxBuilderFee: 100,
  };
  nock(host)
    .persist()
    .post("/info")
    .reply(async (req) => [200, info[(await req.json()).type]]);
  const actions = {};
  nock(host)
    .post("/exchange")
    .twice()
    .reply(async (req) => {
      const b = await req.json();
      if (b.signature?.r && b.signature.s) actions[b.action.type] = b.action;
      return [
        200,
        {
          status: "ok",
          response: { type: b.action.type, data: { statuses: [{ resting: { oid: 123 } }] } },
        },
      ];
    });
  await executeOrder({ ...input, venue: "hyperliquid" }, live);
  assert.equal(actions.setReferrer.code, "SIEBLY");
  assert.deepEqual(actions.order.builder, {
    b: "0x72f1ad41b790228c4bc4c08eb1e007bf6e4448c2",
    f: 100,
  });
});
test("owned-only cancellation, account binding, cumulative caps and ambiguous submissions", async (t) => {
  const journal = setup(t, "binance");
  nock(host).post("/api/v3/order").query(true).times(3).reply(200, { orderId: 123, status: "NEW" });
  const result = await executeOrder(input, live);
  await assert.rejects(cancelOwnedOrder("123", live), /owned/);
  assert.ok((await cancelOwnedOrder(result.id)).dryRun);
  const previous = process.env.BINANCE_API_KEY;
  process.env.BINANCE_API_KEY = randomBytes(16).toString("hex");
  await assert.rejects(cancelOwnedOrder(result.id, live), /mismatch/);
  process.env.BINANCE_API_KEY = previous;
  await executeOrder(input, live);
  await executeOrder(input, live);
  await assert.rejects(executeOrder(input, live), /Open order cap/);
  nock(host).delete("/api/v3/order").query(true).reply(200, { orderId: 123, status: "CANCELED" });
  await cancelOwnedOrder(result.id, live);
  await assert.rejects(cancelOwnedOrder(result.id, live), /owned/);
  nock(host).post("/api/v3/order").query(true).reply(500);
  await assert.rejects(executeOrder({ ...input, size: "0.002" }, live), /reserved/);
  await assert.rejects(executeOrder(input, live), /session/);
  const entries = JSON.parse(readFileSync(journal, "utf8")).map((e) => ({
    ...e,
    at: e.at - 7200000,
  }));
  writeFileSync(journal, JSON.stringify([...entries, ...entries]));
  await assert.rejects(executeOrder(input, live), /daily/);
});

test("an edited journal cannot redirect an owned cancellation", async (t) => {
  const journal = setup(t, "binance");
  nock(host).post("/api/v3/order").query(true).reply(200, { orderId: 123, status: "NEW" });
  const result = await executeOrder(input, live);
  const entries = JSON.parse(readFileSync(journal, "utf8"));
  entries[0].orderId = "999";
  writeFileSync(journal, JSON.stringify(entries));
  await assert.rejects(cancelOwnedOrder(result.id, live), /ownership/);
});
test("overlapping live calls fail closed while capacity is reserved", async (t) => {
  setup(t, "binance");
  nock(host).post("/api/v3/order").query(true).reply(200, { orderId: 123, status: "NEW" });
  const pending = executeOrder(input, live);
  await assert.rejects(executeOrder(input, live), { code: "EEXIST" });
  assert.equal((await pending).state, "open");
});
