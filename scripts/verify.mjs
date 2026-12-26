import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = mkdtempSync(join(tmpdir(), "whale-verify-"));
const name = "multi-exchange-whale-tape-widget";
function run(command, args, cwd = root) {
  return execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 5e6 });
}
try {
  const manifest = JSON.parse(
    run("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", root], process.cwd()),
  )[0];
  const archive = join(root, manifest.filename);
  const files = run("tar", ["-tzf", archive]).trim().split("\n");
  for (const file of files) {
    assert.match(
      file,
      /^package\/(?:README\.md|LICENSE|package\.json|dist\/(?:[a-z]+\.(?:d\.ts|js)|widget\/(?:index\.html|widget\.css|widget\.js)))$/,
    );
    assert.ok(!/(test|spec|coverage|\.env)/i.test(file), "Unexpected artifact");
  }
  const content = run("tar", ["-xOzf", archive]);
  const forbidden =
    /\/workspace|\/home\/box|-----BEGIN [\w ]*PRIVATE KEY-----|(?:gh[pousr]_|npm_)[\w-]{30,}|AKIA[A-Z\d]{16}|(?:api[_-]?(?:secret|key)|private[_-]?key|pass(?:word|phrase)|token)["']?\s*[:=]\s*["'][^"'\n]{8,}["']/i;
  assert.ok(!forbidden.test(content), "Potential secret or local path found in package");
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify({ name: "whale-consumer", type: "module", private: true }),
  );
  run("npm", ["install", "--ignore-scripts", "--no-fund", "--no-audit", archive]);
  const installed = join(root, "node_modules", name, "dist");
  for (const file of ["index.d.ts", "widget/widget.js", "widget/widget.css", "widget/index.html"]) {
    assert.ok(readFileSync(join(installed, file)).length > 0, file);
  }
  assert.match(run(join(root, "node_modules", ".bin", name), ["--help"]), /snapshot/);
  const consumer = `import {snapshot,adapters,renderWidgetHTML,executeOrder,planOrder,cancelOwnedOrder} from '${name}'
 import {mountWhaleTapeWidget} from '${name}/browser'
 const tape=await snapshot({fixture:true})
 const net=tape.meter.netUsd
 if(!Number.isFinite(net)||!tape.prints.length||Object.keys(adapters).length!==10||!renderWidgetHTML().includes('widget.js')||
 [mountWhaleTapeWidget,executeOrder,planOrder,cancelOwnedOrder].some(fn=>typeof fn!=='function'))throw Error('Missing exports')`;
  run(process.execPath, ["--input-type=module", "-e", consumer]);
  writeFileSync(join(root, "consumer.mts"), `${consumer}\nconst typedNet:number=net\n`);
  run(resolve("node_modules/.bin/tsc"), [
    "--strict",
    "--target",
    "ES2022",
    "--module",
    "NodeNext",
    "--noEmit",
    "consumer.mts",
  ]);
  console.log(
    `Verified ${manifest.filename} (${files.length} files), CLI, ESM, assets and declarations.`,
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
