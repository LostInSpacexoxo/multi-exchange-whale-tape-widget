import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const home = mkdtempSync(join(tmpdir(), "whale-cli-"));
test.after(() => rmSync(home, { recursive: true, force: true }));
function cli(...args) {
  return spawnSync(process.execPath, ["dist/cli.js", ...args], {
    encoding: "utf8",
    env: { HOME: home },
  });
}
test("CLI snapshot formats, previews and missing live credentials", () => {
  const snapshot = ["snapshot", "--fixture", "--exchanges", "htx"];
  assert.equal(JSON.parse(cli(...snapshot, "--json").stdout).exchanges[0], "htx");
  assert.match(cli(...snapshot, "--csv").stdout, /^venue,time/);
  assert.match(cli(...snapshot, "--table").stdout, /Imbalance/);
  const order = [
    "--exchange",
    "binance",
    "--symbol",
    "BTC/USDT",
    "--strategy",
    "fade",
    "--aggressor",
    "sell",
    "--price",
    "50000",
    "--size",
    "0.001",
  ];
  for (const cmd of ["plan-order", "execute-order"])
    assert.equal(JSON.parse(cli(cmd, ...order).stdout).dryRun, true);
  assert.equal(cli("plan-order", ...order, "--live").status, 1);
  const result = cli("execute-order", ...order, "--live");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing BINANCE_API_KEY/);
  assert.match(result.stderr, /SIEBLY.*0.1%/);
});
