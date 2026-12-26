if (process.env.RUN_LIVE_TESTS !== "1") {
  console.error("Refusing public network requests. Set RUN_LIVE_TESTS=1 to opt in.");
  process.exit(1);
}
const { snapshot, venues } = await import("../dist/index.js");
const { prints } = await snapshot({ minUsd: 0 });
for (const venue of venues) {
  const count = prints.filter((p) => p.venue === venue).length;
  console.log(venue, count ? "PASS" : "FAIL", count, "trades");
  if (!count) process.exitCode = 1;
}
