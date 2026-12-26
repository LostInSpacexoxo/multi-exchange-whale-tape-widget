import {
  fixtureSnapshot,
  type Options,
  type Snapshot,
  settings,
  type Venue,
  venues,
} from "./model.js";

const names: Record<Venue, string> = {
  binance: "Binance",
  bybit: "Bybit",
  okx: "OKX",
  bitget: "Bitget",
  gateio: "Gate",
  kucoin: "KuCoin",
  coinbase: "Coinbase",
  kraken: "Kraken",
  htx: "HTX",
  hyperliquid: "Hyperliquid",
};
const number = (n: number, digits = 0) =>
  n.toLocaleString("en-US", { maximumFractionDigits: digits });
const dollars = (n: number) => `$${number(n)}`;
const compact = (v: number) =>
  v >= 1e6 ? `$${number(v / 1e6, 2)}m` : v >= 1000 ? `$${number(v / 1000, 1)}k` : dollars(v);
function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
function svg(tag: string, attrs: Record<string, string>) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
}
function gauge(pct: number, active: boolean) {
  const e = svg("svg", {
    viewBox: "0 0 100 8",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  e.append(
    svg("rect", { width: "100", height: "8", class: active ? "ask" : "empty" }),
    svg("rect", { width: String(pct), height: "8", class: "bid" }),
  );
  return e;
}
function venueLabel(v: Venue) {
  const tag = node("span", "", "venue");
  tag.append(node("b", v.slice(0, 1).toUpperCase(), v), document.createTextNode(names[v] ?? v));
  return tag;
}
function render(data: Snapshot) {
  const panel = node("section", "", "tape");
  const title = node("h2", "Large trades");
  title.append(node("small", `${data.prints.length} prints`));
  const wrap = node("div", "", "scroll"),
    table = node("table");
  const header = table.createTHead().insertRow();
  for (const text of [
    "Time UTC",
    "Venue",
    "Side",
    "Price $",
    `Size ${data.symbol.split("/")[0]}`,
    "Value USD",
    "Tier",
  ])
    header.append(node("th", text));
  const body = table.createTBody();
  for (const p of data.prints.slice(0, 200)) {
    const row = body.insertRow();
    row.insertCell().textContent = new Date(p.time).toISOString().slice(11, 19);
    row.insertCell().append(venueLabel(p.venue));
    row.insertCell().append(node("strong", p.side === "buy" ? "↗ Buy" : "↘ Sell", p.side));
    row.insertCell().textContent = number(p.price, 8);
    const size = row.insertCell();
    size.textContent = number(p.size, 8);
    size.dataset.unit = data.symbol.split("/")[0];
    row.insertCell().append(node("strong", dollars(p.usd), p.side));
    row.insertCell().append(node("span", p.tier, p.usd >= 250000 ? "tier gold" : "tier"));
  }
  wrap.append(table);
  if (!data.prints.length) wrap.append(node("p", "No trades meet this threshold."));
  panel.append(title, wrap);
  const m = data.meter,
    flow = node("section", "", "flow");
  flow.append(
    node("h2", "Aggressor flow"),
    node("small", "Net flow · USD"),
    node(
      "div",
      (m.netUsd > 0 ? "+" : m.netUsd < 0 ? "−" : "") + dollars(Math.abs(m.netUsd)),
      m.netUsd >= 0 ? "net buy" : "net sell",
    ),
  );
  const labels = node("div", "", "split");
  labels.append(
    node("strong", `Buy ${m.buyPct.toFixed(1)}%`, "buy"),
    node("strong", `Sell ${m.sellPct.toFixed(1)}%`, "sell"),
  );
  const amounts = node("div", "", "split");
  amounts.append(node("span", dollars(m.buyUsd)), node("span", dollars(m.sellUsd)));
  flow.append(labels, gauge(m.buyPct, !!data.prints.length), amounts);
  const breakdown = node("div", "", "breakdown");
  const head = node("div", "", "line");
  head.append(
    node("small", "Venue"),
    node("small", "Buy"),
    node("small", ""),
    node("small", "Sell"),
  );
  breakdown.append(head);
  for (const v of data.exchanges) {
    const stats = m.byVenue[v];
    const line = node("div", "", "line");
    line.append(
      venueLabel(v),
      node("span", stats ? compact(stats.buyUsd) : "—", "buy"),
      gauge(stats?.buyPct ?? 0, !!stats),
      node("span", stats ? compact(stats.sellUsd) : "—", "sell"),
    );
    if (stats) line.title = `${dollars(stats.buyUsd)} buy / ${dollars(stats.sellUsd)} sell`;
    breakdown.append(line);
  }
  flow.append(breakdown);
  return [panel, flow];
}

// Only the classic standalone bundle embeds the stylesheet.
declare const __WHALE_CSS__: string;
const mounted = new WeakMap<HTMLElement, () => void>();
export interface WidgetOptions extends Options {
  origin?: string;
}
export function mountWhaleTapeWidget(el: HTMLElement, options: WidgetOptions = {}) {
  if (
    Object.keys(options).some(
      (k) => !["origin", "symbol", "minUsd", "exchanges", "fixture"].includes(k),
    )
  )
    throw Error("Unsupported widget option");
  const config = settings(options);
  const url = new URL(options.origin ?? location.origin);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href !== `${url.origin}/`
  )
    throw Error("Expected public server origin");
  mounted.get(el)?.();
  const root = el.shadowRoot ?? el.attachShadow({ mode: "open" });
  const css = node("link");
  css.rel = "stylesheet";
  css.href = `${url.origin}/widget.css`;
  const app = node("article"),
    top = node("header"),
    title = node("h1", "Whale Tape"),
    status = node("span", "", "status");
  const mark = svg("svg", { viewBox: "0 0 40 32", "aria-hidden": "true" });
  mark.append(
    svg("path", {
      fill: "currentColor",
      d: "M2 14q10 -8 21 -1l7 3q2 -6 -2 -12q5 0 7 4l5 -3q0 8 -6 10q-4 14 -18 13Q3 27 2 14M13 8Q6 8 6 3q6 0 7 5m2 0q1 -7 7 -6q-1 5 -7 6",
    }),
    svg("circle", { cx: "9", cy: "17", r: "1.6", fill: "#101820" }),
  );
  title.prepend(mark);
  status.setAttribute("role", "status");
  top.append(title, status);
  const controls = node("div", "", "controls"),
    symbol = node("select"),
    minimum = node("input"),
    fixture = node("input");
  for (const pair of new Set([config.symbol, "BTC/USDT", "ETH/USDT", "SOL/USDT"]))
    symbol.append(new Option(pair, pair));
  minimum.type = "number";
  minimum.min = "0";
  minimum.step = "any";
  minimum.required = true;
  minimum.value = String(config.minUsd);
  fixture.type = "checkbox";
  fixture.checked = config.fixture;
  const menu = node("details"),
    summary = node("summary"),
    choices = node("div", "", "choices");
  menu.append(summary, choices);
  const toggles = venues.map((v) => {
    const label = node("label", names[v]),
      check = node("input");
    check.type = "checkbox";
    check.checked = config.exchanges.includes(v);
    label.prepend(check);
    choices.append(label);
    return { v, check };
  });
  const field = (text: string, control: HTMLElement) => {
    const label = node("label", text);
    label.append(control);
    return label;
  };
  controls.append(
    field("Market", symbol),
    field("Minimum USD", minimum),
    menu,
    field("Fixture", fixture),
  );
  const main = node("main"),
    note = node("footer");
  app.append(top, controls, main, note);
  if (
    typeof __WHALE_CSS__ === "string" &&
    typeof CSSStyleSheet.prototype.replaceSync === "function" &&
    "adoptedStyleSheets" in root
  ) {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(__WHALE_CSS__);
    root.adoptedStyleSheets = [sheet];
    root.replaceChildren(app);
  } else root.replaceChildren(css, app);
  let timer: number | undefined,
    request: AbortController | undefined,
    dead = false;
  async function refresh() {
    window.clearTimeout(timer);
    request?.abort();
    const current = new AbortController();
    request = current;
    const exchanges = toggles.filter((t) => t.check.checked).map((t) => t.v);
    for (const { check } of toggles) check.disabled = exchanges.length === 1 && check.checked;
    summary.textContent = `Venues · ${exchanges.length}`;
    if (dead || !minimum.checkValidity()) return;
    const query = { symbol: symbol.value, minUsd: minimum.valueAsNumber, exchanges };
    let panels: HTMLElement[];
    let fallback = false,
      data: Snapshot;
    try {
      if (fixture.checked) data = fixtureSnapshot(query);
      else {
        status.textContent = "Updating";
        const api = new URL("/api/tape", url);
        api.search = new URLSearchParams({
          symbol: query.symbol,
          minUsd: String(query.minUsd),
          exchanges: exchanges.join(","),
          fixture: "false",
        }).toString();
        const res = await fetch(api, {
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.any([current.signal, AbortSignal.timeout(12000)]),
        });
        if (!res.ok) throw Error();
        data = await res.json();
        if (data.errors.length === exchanges.length) throw Error();
      }
      panels = render(data);
    } catch {
      if (current.signal.aborted) return;
      fallback = true;
      data = fixtureSnapshot(query);
      panels = render(data);
    }
    if (current.signal.aborted || dead) return;
    status.className = data.fixture ? "status demo" : "status";
    status.textContent = data.fixture ? (fallback ? "Offline · fixture" : "Fixture") : "Live · 5s";
    const scroll = main.querySelector(".scroll")?.scrollTop ?? 0;
    const venuesScroll = main.querySelector(".breakdown")?.scrollTop ?? 0;
    main.replaceChildren(...panels);
    main.querySelector(".scroll")?.scrollTo?.(0, scroll);
    main.querySelector(".breakdown")?.scrollTo?.(0, venuesScroll);
    note.textContent = `${data.fixture ? "Simulated trades. " : data.errors.length ? `Unavailable: ${data.errors.join(", ")}. ` : ""}Recent prints · USD equivalents · Coinbase & Kraken USD spot · Hyperliquid perpetual${data.prints.length > 200 ? " · Showing newest 200" : ""}`;
    if (!fixture.checked) timer = window.setTimeout(refresh, 5000);
  }
  controls.onchange = () => {
    void refresh();
  };
  app.onclick = (e) => {
    if (!menu.contains(e.target as Node)) menu.open = false;
  };
  void refresh();
  function destroy() {
    if (dead) return;
    dead = true;
    mounted.delete(el);
    request?.abort();
    window.clearTimeout(timer);
    root.replaceChildren();
    if ("adoptedStyleSheets" in root) root.adoptedStyleSheets = [];
  }
  mounted.set(el, destroy);
  return { destroy };
}
