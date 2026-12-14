=== ProofPass ===
Requires at least: 6.3
Requires PHP: 8.0
Stable tag: 0.1.0
License: GPL-3.0-or-later

Add a short local browser check to core WordPress forms.

== Installation ==
1. Upload proofpass.zip through Plugins → Add New Plugin → Upload Plugin. Activate it for this site.
2. Open Settings → ProofPass. Leave Observe selected. Clear page caches.
3. In a private window submit each selected form and check its last result. Keep an administrator signed in.
4. Enable Enforce only after testing. Clear page caches again after changing enabled forms or mode.

== Limitations ==
This preview covers the standard WordPress login, sign-up, password reset request and anonymous comment forms. It does not cover custom forms, REST, XML-RPC, WooCommerce or multisite network activation. Use site-level activation. Sites that customize markup or intercept submission need integration testing.

Enforce requires JavaScript, WebAssembly, requestSubmit, access to admin-ajax.php and same-origin plugin assets. Allow WASM in your content security policy. To recover, place define('PROOFPASS_DISABLE', true); in wp-config.php before WordPress loads, or deactivate the plugin.

== How it works ==
On submit, the browser tries up to 262144 double SHA-256 hashes in short batches to solve a random, site-signed challenge. This is local work. There are no mining jobs, payments, accounts, remote scripts, or telemetry. The PHP verifier runs after WordPress has loaded. This adds friction to repeated submissions and does not establish human identity or absorb traffic floods.

Each challenge lasts three minutes and can succeed once. Both modes store the last check result per form and temporary identifiers for redeemed challenges without names, IP addresses or form contents. WP-Cron prunes expired identifiers hourly. Uninstall removes this data on the site.

== Source ==
Plugin code is GPL-3.0-or-later. The bundled solver and its source under source/ are Apache-2.0. From the extracted plugin directory with Node.js 22 or newer run
node --input-type=module -e "import {compileSolverWasm} from './source/compile-wasm.mjs'; import {writeFileSync} from 'node:fs'; writeFileSync('assets/solver.wasm',compileSolverWasm())"
