// Package dashboard serves the Counterflare admin console.
//
// console.html is generated: edit ui/console.html, ui/console.css and ui/js/*.js, then run
// `node scripts/build-console.mjs` (also part of `npm run build`).
package dashboard

import _ "embed"

// DashboardHTML is the self-contained admin console served at /__counterflare/dashboard.
//
//go:embed console.html
var DashboardHTML string
