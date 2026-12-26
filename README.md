# multi-exchange-whale-tape-widget

```sh
npm install multi-exchange-whale-tape-widget
npx multi-exchange-whale-tape-widget serve --port 8787 --fixture
```

Or install from GitHub with `npm install github:LostInSpacexoxo/multi-exchange-whale-tape-widget`. Use Node.js 22.13+ and a modern browser. Open [the preview](http://127.0.0.1:8787/) to explore simulated trades.

> **Hyperliquid referral and 0.1% builder fee**  
> On live trading actions, the SDK attempts to set the **SIEBLY** referral. It includes a **0.1% builder fee** on orders after confirming approval. With a main wallet the SDK may attempt approval automatically. Agent wallets cannot approve the fee. Review the [SDK’s referral and builder details](https://github.com/sieblyio/hyperliquid-api#referral--builder-codes-4-fee-discount) before enabling trading. Public snapshots, widgets and dry runs need no credentials.

## Embed the tape

Start the local server. This example allows a page served from exactly `http://localhost:3000` to fetch its public snapshots.

```sh
npx multi-exchange-whale-tape-widget serve --port 8787 --symbol BTC/USDT --min-usd 10000 --allow-origin http://localhost:3000
```

Place the script in the page body where you want the tape. The standalone script includes its styles and can fall back to the server’s stylesheet. Omit `data-exchanges` to include all ten venues. Set `data-fixture="true"` for simulated prints.

```html
<script src="http://127.0.0.1:8787/widget.js"
        data-symbol="BTC/USDT" data-min-usd="25000"
        data-exchanges="binance,bybit,okx,kraken"></script>
```

Or embed the complete page in an iframe.

```html
<iframe title="Whale Tape" width="100%" height="920"
        src="http://127.0.0.1:8787/iframe?symbol=BTC%2FUSDT&amp;minUsd=25000"></iframe>
```

For programmatic mounting, turn off auto-mount and keep the returned handle for cleanup.

```html
<div id="tape"></div>
<script src="http://127.0.0.1:8787/widget.js" data-auto="false"></script>
<script>
  const tape = mountWhaleTapeWidget(document.getElementById("tape"), {
    symbol: "ETH/USDT", minUsd: 10000, exchanges: ["coinbase", "kraken"]
  })
  window.addEventListener("pagehide", () => tape.destroy(), { once: true })
</script>
```

The proxy binds to IPv4 loopback on the viewer’s machine. It accepts GET requests for `/`, `/iframe`, `/widget.js`, `/widget.css` and `/api/tape`. The two pages and API accept `symbol`, `minUsd`, comma-separated `exchanges` and `fixture=true|false`. Same-origin requests work by default. The optional extra origin must be an exact HTTP(S) loopback origin. Browsers may restrict local network requests from hosted pages. The browser and proxy have no trading or credential interface. Never put keys in a page, URL or widget option.

The widget polls five seconds after each response, lists individual failures and switches to labeled fixtures if the whole feed fails. It retries automatically. Selecting Fixture stops polling. Starting the server with `--fixture` forces simulated responses until restart. Stop the server with Ctrl+C.

## Snapshot CLI

```sh
npx multi-exchange-whale-tape-widget snapshot --symbol BTC/USDT --min-usd 10000 --table
npx multi-exchange-whale-tape-widget snapshot --exchanges kraken,coinbase,htx --json
npx multi-exchange-whale-tape-widget snapshot --fixture --csv --min-usd 50000 --exchanges binance,bybit
```

**Fixture output from the third command** (summary on stderr, CSV on stdout)

```text
Fixture BTC/USDT | Buy $182061.06 | Sell $69120.04 | Net $112941.02 | Imbalance 0.4496
venue,time,side,price,size,usd,tier
binance,1767277964500,buy,96500,0.930674,89810.041,$50k+
binance,1767277951000,sell,96528.95,0.716055,69120.03729225,$50k+
bybit,1767277949650,buy,96471.05,0.956256,92251.0203888,$50k+
```

Each snapshot uses recent trades returned by each venue. The windows differ in duration and can overlap across polls. Time is Unix milliseconds in JSON and CSV. The widget shows UTC and the newest 200 matching prints. The meter includes every print at or above the minimum. Buy and sell refer to the aggressor. The adapters invert Coinbase’s maker side and interpret Binance’s buyer-maker flag. Net equals buy USD minus sell USD. Imbalance divides net by total traded USD and returns zero for an empty tape.

USD, USDC and USDT are treated at par. The price times base size gives estimated USD value. Coinbase and Kraken use USD spot, Hyperliquid uses the base coin’s perpetual, and the other venues use the requested spot quote. These markets can differ in price and liquidity. Unsupported pairs and upstream failures can yield partial results. A snapshot with every venue unavailable exits nonzero. JSON includes failed venues in `errors`.

## Typed ESM

```js
import { snapshot, renderWidgetHTML, adapters } from "multi-exchange-whale-tape-widget"

const tape = await snapshot({ fixture: true, minUsd: 25000 })
console.log(tape.meter.byVenue, tape.prints[0])
const html = renderWidgetHTML({ symbol: "BTC/USDT", fixture: true })
console.log(Object.keys(adapters), html.length)
```

The Node entry point also exports each adapter by venue name, `aggregate`, `meter`, `toCSV`, `fixtureSnapshot`, `serve`, `planOrder`, `executeOrder` and `cancelOwnedOrder`. The browser-only ESM entry `multi-exchange-whale-tape-widget/browser` exports `mountWhaleTapeWidget`. Pass `origin: "http://127.0.0.1:8787"` when the proxy is on a different origin. The compiled iframe, script and CSS are in `dist/widget/`.

## Optional limit orders

Follow uses the supplied aggressor side. Fade takes the opposite side. Review the instrument, side, price and base size in a preview. Both examples are dry runs.

```sh
npx multi-exchange-whale-tape-widget plan-order --exchange binance --symbol BTC/USDT --aggressor buy --strategy fade --price 50000 --size 0.001
npx multi-exchange-whale-tape-widget execute-order --exchange binance --symbol BTC/USDT --aggressor buy --strategy fade --price 50000 --size 0.001
npx multi-exchange-whale-tape-widget cancel-order --id JOURNAL_ID
```

Only `execute-order` and `cancel-order` accept `--live` (library equivalent `{ live: true }`). This sends real signed requests. Hyperliquid orders trade perpetuals and may open leveraged positions. The SDK handles referral and builder attribution. Orders may fill immediately. Venue-specific price increments, minimums and balance checks still apply.

Configure credentials only in the local process environment for the venue being traded. Use restricted trading permissions without withdrawals.

- Use the uppercase venue name plus `_API_KEY` and `_API_SECRET`, for example `BINANCE_API_KEY` and `BINANCE_API_SECRET`. Coinbase uses its Advanced Trade key name and PEM private key.
- KuCoin, Bitget and OKX also need `KUCOIN_PASSPHRASE`, `BITGET_PASSPHRASE` or `OKX_PASSPHRASE`. HTX also needs `HTX_ACCOUNT_ID`.
- Hyperliquid uses only `HYPERLIQUID_PRIVATE_KEY`. Prefer an agent wallet.

The hard limits are $100 per limit order, $250 per rolling one-hour session, $500 per rolling 24 hours and three open or reserved orders across this local journal. Limits use price × size rounded up to cents, excluding fees. Cancellations do not refund the notional budget. The journal tracks only orders submitted by this installation under the same home directory. It cannot count trades made elsewhere.

The executor locks `~/.whale-tape/orders.json` using an adjacent lock file, reserves capacity before submission and returns a local journal ID. Cancellation accepts only this local ID for a matching open order and the same credential identity. It checks an authenticated receipt binding the exchange order ID to the original plan before sending the cancellation. A venue acknowledgement can precede final settlement. Confirm status with the venue. Unknown outcomes and later fills can keep slots reserved. After a crash or ambiguous response, reconcile against the venue before retrying or repairing the journal. Keep the directory private and preserve its history.

## Siebly SDKs

We use the Siebly SDKs because they make exchange integration easy. They provide typed request and response models, handle signed requests and include WebSocket clients with reconnect support. This widget uses their REST clients for polling. SDK broker, referral and builder settings are preserved.

| Venue ID | npm | GitHub |
| --- | --- | --- |
| binance | [binance](https://www.npmjs.com/package/binance) | [source](https://github.com/sieblyio/binance) |
| bybit | [bybit-api](https://www.npmjs.com/package/bybit-api) | [source](https://github.com/sieblyio/bybit-api) |
| okx | [okx-api](https://www.npmjs.com/package/okx-api) | [source](https://github.com/sieblyio/okx-api) |
| bitget | [bitget-api](https://www.npmjs.com/package/bitget-api) | [source](https://github.com/sieblyio/bitget-api) |
| gateio | [gateio-api](https://www.npmjs.com/package/gateio-api) | [source](https://github.com/sieblyio/gateio-api) |
| kucoin | [kucoin-api](https://www.npmjs.com/package/kucoin-api) | [source](https://github.com/sieblyio/kucoin-api) |
| coinbase | [coinbase-api](https://www.npmjs.com/package/coinbase-api) | [source](https://github.com/sieblyio/coinbase-api) |
| kraken | [@siebly/kraken-api](https://www.npmjs.com/package/@siebly/kraken-api) | [source](https://github.com/sieblyio/kraken-api) |
| htx | [@siebly/htx-api](https://www.npmjs.com/package/@siebly/htx-api) | [source](https://github.com/sieblyio/htx-api) |
| hyperliquid | [@siebly/hyperliquid-api](https://www.npmjs.com/package/@siebly/hyperliquid-api) | [source](https://github.com/sieblyio/hyperliquid-api) |

## Development

Use Node 24.15+ and npm. Run `npm ci`, `npm run typecheck`, `npm run build`, `npm run lint`, `npm test` and `npm run verify:package`. Offline tests intercept SDK traffic and generate ephemeral signing material. Package verification requires tar and npm registry access. The separate `RUN_LIVE_TESTS=1 npm run test:live` checks public trades on all ten venues without keys or orders. It fails if the opt-in is missing or any venue returns no valid trades.

[MIT license](LICENSE)
