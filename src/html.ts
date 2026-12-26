import { type Options, settings } from "./model.js";

export function renderWidgetHTML(options: Options = {}) {
  const { symbol, minUsd, exchanges, fixture } = settings(options);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Whale Tape</title>
<link rel="stylesheet" href="./widget.css">
</head>
<body class="whale-preview">
<script src="./widget.js" data-symbol="${symbol}" data-min-usd="${minUsd}" data-exchanges="${exchanges.join(",")}" data-fixture="${fixture}"></script>
</body>
</html>`;
}
