import { chmod, copyFile, readFile, writeFile } from "node:fs/promises";
import { build } from "esbuild";
import { renderWidgetHTML } from "../dist/html.js";

await build({
  entryPoints: ["src/browser.ts"],
  bundle: true,
  define: { __WHALE_CSS__: JSON.stringify(await readFile("src/widget.css", "utf8")) },
  outfile: "dist/widget/widget.js",
  minify: true,
  target: "es2022",
});
await copyFile("src/widget.css", "dist/widget/widget.css");
await writeFile("dist/widget/index.html", renderWidgetHTML());
await chmod("dist/cli.js", 0o755);
