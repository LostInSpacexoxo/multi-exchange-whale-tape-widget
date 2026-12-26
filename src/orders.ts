import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { market, type Side, settings, type Venue } from "./model.js";
import { connectOrderClient } from "./routing.js";

export const caps = Object.freeze({ orderUsd: 100, sessionUsd: 250, dayUsd: 500, openOrders: 3 });
export const feeNotice =
  "Hyperliquid: the SDK attempts the SIEBLY referral and applies a 0.1% builder fee when approved. A main wallet may auto-approve it.";
export interface OrderInput {
  venue: Venue;
  symbol: string;
  aggressor: Side;
  strategy: "follow" | "fade";
  price: string;
  size: string;
}
function units(value: string) {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,9})(?:\.\d{1,8})?$/.test(value))
    throw Error("Use positive plain decimals with up to 8 places");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(8, "0"));
}
export function planOrder(input: OrderInput) {
  const { venue, aggressor, strategy, price, size } = input;
  if (
    !input.symbol ||
    !["follow", "fade"].includes(strategy) ||
    !["buy", "sell"].includes(aggressor)
  )
    throw Error("Invalid order");
  const { symbol } = settings({ symbol: input.symbol, exchanges: [venue] });
  const product = units(price) * units(size);
  // Reserve whole cents, rounding upward without floating-point cap drift.
  const step = 10n ** 14n;
  const cents = Number((product + step - 1n) / step);
  if (cents <= 0 || cents > caps.orderUsd * 100) throw Error("Outside per-order cap");
  const side: Side = strategy === "follow" ? aggressor : aggressor === "buy" ? "sell" : "buy";
  return {
    venue,
    symbol,
    aggressor,
    strategy,
    price,
    size,
    side,
    instrument: market(symbol, venue),
    type: "limit" as const,
    usd: cents / 100,
  };
}
export type Plan = ReturnType<typeof planOrder>;
type Entry = {
  id: string;
  account: string;
  plan: Plan;
  at: number;
  state: "reserved" | "open" | "closed";
  orderId?: string;
  ownership?: string;
};

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[\w-]{1,128}$/.test(id);
}
async function locked<T>(fn: (entries: Entry[], save: () => void) => Promise<T>) {
  const dir = join(homedir(), ".whale-tape");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = join(dir, "orders.json"),
    lock = `${file}.lock`;
  closeSync(openSync(lock, "wx", 0o600));
  try {
    let entries: Entry[] = [];
    try {
      entries = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw Error("Unreadable journal");
    }
    if (
      !Array.isArray(entries) ||
      !entries.every(
        (e) =>
          validId(e.id) &&
          validId(e.account) &&
          Number.isSafeInteger(e.at) &&
          e.at > 0 &&
          ["reserved", "open", "closed"].includes(e.state) &&
          (e.state !== "open" || validId(e.orderId)) &&
          JSON.stringify(e.plan) === JSON.stringify(planOrder(e.plan)),
      )
    )
      throw Error("Invalid journal");
    return await fn(entries, () => {
      const tmp = `${file}.${randomUUID()}`;
      writeFileSync(tmp, JSON.stringify(entries), { mode: 0o600, flag: "wx", flush: true });
      renameSync(tmp, file);
    });
  } finally {
    unlinkSync(lock);
  }
}

function required(name: string) {
  const value = process.env[name];
  if (!value?.trim()) throw Error(`Missing ${name}`);
  return value;
}
function client(venue: Venue) {
  const prefix = venue.toUpperCase();
  const apiKey = venue === "hyperliquid" ? "" : required(`${prefix}_API_KEY`);
  const apiSecret =
    venue === "hyperliquid"
      ? required("HYPERLIQUID_PRIVATE_KEY")
      : required(`${prefix}_API_SECRET`);
  const apiPass = ["kucoin", "okx", "bitget"].includes(venue)
    ? required(`${prefix}_PASSPHRASE`)
    : "";
  const accountId = venue === "htx" ? required("HTX_ACCOUNT_ID") : "";
  const account = createHash("sha256")
    .update(JSON.stringify([venue, apiKey || apiSecret, accountId]))
    .digest("hex");
  // Authenticate the receipt independently of the mutable journal state.
  const ownership = (entry: Entry) =>
    createHmac("sha256", apiSecret)
      .update(
        JSON.stringify(["whale-tape/receipt/v1", account, entry.id, entry.plan, entry.orderId]),
      )
      .digest();
  return {
    account,
    ownership,
    route: connectOrderClient(venue, { apiKey, apiSecret, apiPass, accountId }),
  };
}
export async function executeOrder(input: OrderInput, options: { live?: boolean } = {}) {
  const plan = planOrder(input);
  if (options.live !== true) return { dryRun: true, plan };
  return locked(async (entries, save) => {
    const now = Date.now();
    const spent = (since: number) =>
      entries.reduce(
        (sum, e) => sum + (e.at >= since ? Math.round(e.plan.usd * 100) : 0),
        Math.round(plan.usd * 100),
      );
    if (spent(now - 3600000) > caps.sessionUsd * 100) throw Error("Rolling session cap");
    if (spent(now - 86400000) > caps.dayUsd * 100) throw Error("Rolling daily cap");
    if (entries.filter((e) => e.state !== "closed").length >= caps.openOrders)
      throw Error("Open order cap");
    const { account, ownership, route } = client(plan.venue);
    const entry: Entry = { id: randomUUID(), account, at: now, plan, state: "reserved" };
    entries.push(entry);
    save();
    try {
      const result = await route(plan);
      if (!validId(result.id)) throw Error();
      entry.orderId = result.id;
      entry.ownership = ownership(entry).toString("hex");
      entry.state = result.closed ? "closed" : "open";
      save();
      return { dryRun: false, plan, id: entry.id, state: entry.state };
    } catch {
      throw Error(`Submission unconfirmed. Capacity reserved. Reconcile ${entry.id}`);
    }
  });
}
export async function cancelOwnedOrder(id: string, options: { live?: boolean } = {}) {
  return locked(async (entries, save) => {
    const entry = entries.find((e) => e.id === id && e.state === "open");
    if (!entry?.orderId) throw Error("No matching owned open order");
    if (options.live !== true) return { dryRun: true, id };
    const { account, ownership, route } = client(entry.plan.venue);
    if (account !== entry.account) throw Error("Account mismatch");
    if (
      !entry.ownership ||
      !/^[a-f0-9]{64}$/.test(entry.ownership) ||
      !timingSafeEqual(ownership(entry), Buffer.from(entry.ownership, "hex"))
    )
      throw Error("Invalid order ownership");
    try {
      const result = await route(entry.plan, entry.orderId);
      if (result.id !== entry.orderId || !result.closed) throw Error();
    } catch {
      throw Error("Cancellation unconfirmed. Capacity retained.");
    }
    entry.state = "closed";
    save();
    return { dryRun: false, id };
  });
}
