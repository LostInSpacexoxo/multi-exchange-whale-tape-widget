import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { request } from "node:http";
import test from "node:test";
import { JSDOM } from "jsdom";
import { fixtureSnapshot, renderWidgetHTML, serve } from "../dist/index.js";

test("loopback preview, exact CORS, public routes only, and clean shutdown", async () => {
  const origin = "http://localhost:3000";
  const server = await serve({ fixture: true, port: 0, allowOrigin: origin });
  assert.match(server.url, /^http:\/\/127\.0\.0\.1:/);
  const get = (path, init) => fetch(server.url + path, init);
  try {
    for (const [path, content] of [
      ["/", "Whale Tape"],
      ["/iframe?symbol=ETH%2FUSDT", 'data-symbol="ETH/USDT"'],
      ["/widget.js", "mountWhaleTapeWidget"],
      ["/widget.css", ":host"],
    ]) {
      const r = await get(path);
      assert.equal(r.status, 200);
      assert.ok((await r.text()).includes(content));
    }
    const r = await get("/api/tape?exchanges=htx&minUsd=1000", { headers: { origin } });
    assert.equal(r.headers.get("access-control-allow-origin"), origin);
    assert.deepEqual(await r.json(), fixtureSnapshot({ minUsd: 1000, exchanges: ["htx"] }));
    for (const path of [
      "/api/keys",
      "/api/secret",
      "/api/order",
      "/api/execute-order",
      "/orders.json",
      "/.env",
      "/api/cancel",
      "/cli.js",
    ])
      assert.equal((await get(path)).status, 404);
    for (const q of [
      "apiKey=x",
      "symbol=%3Cimg%3E",
      "minUsd=-1",
      "minUsd=0&minUsd=2",
      "exchanges=constructor",
      "fixture=maybe",
    ])
      assert.equal((await get(`/api/tape?${q}`)).status, 400);
    for (const headers of [
      { origin: "https://example.org" },
      { origin: "null" },
      { authorization: "invalid" },
      { "x-api-key": "invalid" },
    ])
      assert.ok([400, 403].includes((await get("/api/tape", { headers })).status));
    assert.equal((await get("/api/tape", { method: "POST" })).status, 405);
    await new Promise((resolve, reject) =>
      request(server.url, { headers: { host: "example.org" } }, (res) => {
        res.resume();
        assert.equal(res.statusCode, 403);
        resolve();
      })
        .on("error", reject)
        .end(),
    );
  } finally {
    await server.close();
  }
  await assert.rejects(get("/"));
  await assert.rejects(serve({ allowOrigin: "*" }));
  assert.throws(() => renderWidgetHTML({ symbol: '"><script>' }));
});
test("actual bundle auto mounts, filters, handles network loss and renders untrusted values as text", async () => {
  const bundle = readFileSync("dist/widget/widget.js", "utf8");
  assert.match(bundle, /:host/);
  assert.doesNotMatch(bundle, /innerHTML|apiSecret|apiKey|privateKey|submitOrder|execute-order/i);
  const dom = new JSDOM(
    `<body><script src="http://localhost:8787/widget.js" data-symbol="BTC/USDT" data-min-usd="25000" data-fixture="true"></script></body>`,
    { url: "http://localhost:3000", runScripts: "outside-only" },
  );
  const { window: w } = dom;
  try {
    const script = w.document.querySelector("script");
    Object.defineProperty(w.document, "currentScript", { value: script });
    w.eval(bundle);
    const root = w.document.querySelector("div").shadowRoot;
    assert.equal(root.querySelector("input").value, "25000");
    assert.equal(
      root.querySelectorAll("tbody tr").length,
      fixtureSnapshot({ minUsd: 25000 }).prints.length,
    );
    assert.equal(root.querySelectorAll(".flow svg").length, 11);
    root.querySelector(".choices input").click();
    assert.equal(root.querySelector("summary").textContent, "Venues · 9");
    const minimum = root.querySelector("input");
    minimum.value = "10000000";
    minimum.dispatchEvent(new w.Event("change", { bubbles: true }));
    assert.equal(root.querySelectorAll("tbody tr").length, 0);
    const host = w.document.createElement("div");
    assert.throws(() => w.mountWhaleTapeWidget(host, { apiKey: "invalid" }));
    w.fetch = async () => {
      throw Error("offline");
    };
    const widget = w.mountWhaleTapeWidget(host);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(host.shadowRoot.textContent, /Offline · fixture/);
    const data = fixtureSnapshot();
    data.fixture = false;
    data.prints[0].tier = "<img src=x>";
    w.fetch = async (url, init) => {
      assert.equal(url.origin, "http://localhost:8787");
      assert.equal(init.credentials, "omit");
      return { ok: true, json: async () => data };
    };
    widget.destroy();
    const next = w.mountWhaleTapeWidget(host);
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(host.shadowRoot.textContent, /<img src=x>/);
    assert.equal(host.shadowRoot.querySelector("img"), null);
    next.destroy();
    assert.equal(host.shadowRoot.childElementCount, 0);
  } finally {
    w.close();
  }
});
