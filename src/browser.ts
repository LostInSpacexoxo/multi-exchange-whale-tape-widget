import type { Venue } from "./model.js";
import { mountWhaleTapeWidget } from "./widget.js";

declare global {
  interface Window {
    mountWhaleTapeWidget: typeof mountWhaleTapeWidget;
  }
}
const script = document.currentScript as HTMLScriptElement;
const origin = new URL(script.src).origin;
window.mountWhaleTapeWidget = (el, options) => mountWhaleTapeWidget(el, { origin, ...options });
if (script.dataset.auto !== "false") {
  const { symbol, minUsd, exchanges, fixture } = script.dataset;
  const el = document.createElement("div");
  if (script.parentElement === document.head)
    document.addEventListener("DOMContentLoaded", () => document.body.append(el), { once: true });
  else script.before(el);
  window.mountWhaleTapeWidget(el, {
    symbol,
    minUsd: minUsd === undefined ? undefined : Number(minUsd),
    exchanges: exchanges?.split(",") as Venue[] | undefined,
    fixture: fixture === "true",
  });
}
