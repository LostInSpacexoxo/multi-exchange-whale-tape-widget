import assert from "node:assert/strict";
import test from "node:test";
import { meter, snapshot, toCSV, venues } from "../dist/tape.js";

test("inclusive whale filter, weighted flows and isolated venue failures", async () => {
  const result = await snapshot(
    { exchanges: ["binance", "bybit", "okx"], minUsd: 10000 },
    {
      binance: async () =>
        [9999, 10000, 50000].map((price, i) => ({
          price,
          size: 1,
          time: i + 1,
          side: i === 2 ? "sell" : "buy",
        })),
      bybit: async () => {
        throw Error("private upstream details");
      },
      okx: async () => [{ price: 250000, size: 1, time: 8, side: "buy" }],
    },
  );
  assert.deepEqual(
    result.prints.map((p) => p.tier),
    ["$250k+", "$50k+", "$10k+"],
  );
  assert.deepEqual(result.errors, ["bybit"]);
  assert.equal(result.meter.netUsd, 210000);
  assert.equal(result.meter.imbalance, 210 / 310);
  assert.equal(result.meter.byVenue.binance.sellUsd, 50000);
  assert.equal(result.meter.buyPct, (260 / 310) * 100);
  assert.equal(meter([]).imbalance, 0);
});
test("fixture covers all venues without querying adapters", async () => {
  const result = await snapshot({ fixture: true }, {});
  assert.deepEqual(Object.keys(result.meter.byVenue).sort(), [...venues].sort());
  assert.equal(result.fixture, true);
  assert.equal((await snapshot({ fixture: true, minUsd: 1e10 })).prints.length, 0);
  await assert.rejects(snapshot({ fixture: true, minUsd: NaN }));
  await assert.rejects(snapshot({ exchanges: ["invalid"] }));
});
test("CSV neutralizes formulas even behind whitespace and quotes cells", () => {
  const text = toCSV([
    { venue: ' =cmd,"x"', side: "@test", time: 1, price: 1, size: 1, usd: 1, tier: "-1" },
  ]);
  assert.ok(text.includes(`"' =cmd,""x"""`));
  assert.ok(text.includes("'@test"));
  assert.ok(text.includes("'-1"));
});
