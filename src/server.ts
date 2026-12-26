import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { renderWidgetHTML } from "./html.js";
import { type Options, settings, snapshot, type Venue } from "./tape.js";

export interface ServerOptions extends Options {
  port?: number;
  allowOrigin?: string;
}
function query(params: URLSearchParams, defaults: Options) {
  for (const key of params.keys()) {
    if (
      !["symbol", "minUsd", "exchanges", "fixture"].includes(key) ||
      params.getAll(key).length !== 1
    )
      throw Error();
  }
  const fixture = params.get("fixture");
  const min = params.get("minUsd");
  if (
    (fixture !== null && !["true", "false"].includes(fixture)) ||
    (min !== null && !/^\d+(?:\.\d+)?$/.test(min))
  )
    throw Error();
  return settings({
    symbol: params.get("symbol") ?? defaults.symbol,
    minUsd: min === null ? defaults.minUsd : Number(min),
    exchanges: (params.get("exchanges")?.split(",") as Venue[] | undefined) ?? defaults.exchanges,
    fixture: fixture === null ? defaults.fixture : fixture === "true",
  });
}
export async function serve(options: ServerOptions = {}) {
  const defaults = settings(options);
  const { port = 8787, allowOrigin } = options;
  if (
    allowOrigin &&
    (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(allowOrigin) ||
      new URL(allowOrigin).origin !== allowOrigin)
  )
    throw Error("Expected exact loopback origin");
  const assets = new Map(
    ["/widget.js", "/widget.css"].map((path) => [
      path,
      readFileSync(new URL(`./widget${path}`, import.meta.url)),
    ]),
  );
  let active = 0;
  const server = createServer(async (req, res) => {
    const send = (status: number, body: string | Buffer, type = "text/plain") => {
      res.writeHead(status, {
        "Content-Type": `${type}; charset=utf-8`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
      });
      res.end(body);
    };
    const { host, origin } = req.headers;
    if (
      !host ||
      ![`127.0.0.1:${req.socket.localPort}`, `localhost:${req.socket.localPort}`].includes(host) ||
      (origin && origin !== `http://${host}` && origin !== allowOrigin)
    )
      return send(403, "Forbidden");
    if (origin) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Vary", "Origin");
    }
    if (req.method !== "GET") return send(405, "GET only");
    if (
      req.headers.authorization !== undefined ||
      req.headers["x-api-key"] !== undefined ||
      req.headers["transfer-encoding"] ||
      Number(req.headers["content-length"] ?? 0) !== 0
    )
      return send(400, "Public requests only");
    const raw = req.url ?? "";
    const [path] = raw.split("?");
    if (!path || !["/", "/iframe", "/api/tape", "/widget.js", "/widget.css"].includes(path))
      return send(404, "Not found");
    try {
      const params = new URL(raw, "http://127.0.0.1").searchParams;
      const asset = assets.get(path);
      if (asset) {
        if (params.size) return send(400, "Unexpected query");
        return send(200, asset, path.endsWith(".js") ? "text/javascript" : "text/css");
      }
      const config = query(params, defaults);
      if (defaults.fixture) config.fixture = true;
      if (path !== "/api/tape") return send(200, renderWidgetHTML(config), "text/html");
      if (!origin && req.headers["sec-fetch-site"] === "cross-site") return send(403, "Forbidden");
      if (active >= 4) return send(429, "Busy");
      active++;
      try {
        return send(200, JSON.stringify(await snapshot(config)), "application/json");
      } finally {
        active--;
      }
    } catch {
      return send(400, "Invalid request");
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No loopback address");
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((e) => (e ? reject(e) : resolve()));
        server.closeAllConnections();
      }),
  };
}
