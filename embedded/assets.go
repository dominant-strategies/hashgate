package embedded

import _ "embed"

//go:embed solver.wasm
var SolverWASM []byte

//go:embed interstitial.html
var InterstitialHTML []byte

//go:embed proofpass-fetch.mjs
var FetchHelperJS []byte

//go:embed widget.js
var WidgetJS []byte
