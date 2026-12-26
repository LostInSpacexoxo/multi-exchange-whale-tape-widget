import { type Adapter, adapters } from "./adapters.js";
import {
  aggregate,
  fixtureSnapshot,
  type Options,
  type Print,
  settings,
  type Trade,
  type Venue,
} from "./model.js";

export * from "./model.js";

export async function snapshot(
  options: Options = {},
  sources: Partial<Record<Venue, Adapter>> = adapters,
) {
  const config = settings(options);
  if (config.fixture) return fixtureSnapshot(config);
  const trades: Partial<Record<Venue, Trade[]>> = {};
  const result = await Promise.allSettled(
    config.exchanges.map(async (venue) => {
      const source = sources[venue];
      if (!source) throw Error("Missing adapter");
      trades[venue] = await source(config.symbol);
    }),
  );
  return aggregate(
    trades,
    config,
    config.exchanges.filter((_, i) => result[i]?.status === "rejected"),
  );
}
function cell(value: string | number) {
  const raw = String(value);
  const safe = typeof value === "string" && /^(?:[\t\r\n]|\s*[=+@-])/.test(raw) ? "'" + raw : raw;
  return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
}
export function toCSV(rows: Print[]) {
  const fields = ["venue", "time", "side", "price", "size", "usd", "tier"] as const;
  return [fields.join(","), ...rows.map((row) => fields.map((k) => cell(row[k])).join(","))].join(
    "\r\n",
  );
}
