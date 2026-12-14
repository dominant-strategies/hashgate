=== ProofPass ===
Contributors: proofpass
Tags: spam, bot-protection, captcha, login-security, comments
Requires at least: 6.3
Tested up to: 6.7
Requires PHP: 8.0
Stable tag: 0.1.0
License: GPL-3.0-or-later
License URI: https://www.gnu.org/licenses/gpl-3.0.html

Stop automated spam and brute-force abuse on core WordPress forms with a silent, first-party browser work check—no CAPTCHA puzzles or tracking.

== Description ==
ProofPass adds a short, local WebAssembly work calculation to core WordPress forms:

* Sign-in (`wp-login.php`)
* New account registration
* Lost-password reset requests
* Guest comments (`wp-comments-post.php`)

Unlike hosted CAPTCHA widgets, ProofPass serves its 3.1 KB WebAssembly solver directly from your own WordPress site and verifies a site-signed single-use ticket locally in PHP using `wp_salt('auth')`. There are no image puzzles, no external JavaScript origins, no API keys, no telemetry, and no cryptocurrency mining.

Documentation and self-hosted HTTP 402 gateway: https://proofpass.org/wordpress

== Installation ==
1. Upload `proofpass.zip` through Plugins → Add New Plugin → Upload Plugin. Activate it for this site (single-site activation).
2. Open Settings → ProofPass. Leave **Observe** selected. Clear page caches.
3. In a private window submit each selected form and check its last result in Settings → ProofPass. Keep an administrator signed in.
4. Enable **Enforce** only after testing. Clear page caches again after changing enabled forms or mode.

== Frequently Asked Questions ==

= Do I need to change my DNS, hosting, or theme? =
No. ProofPass runs locally inside WordPress on your existing host and domain.

= Does ProofPass send visitor IPs or form data to external servers, or mine cryptocurrency? =
No. The WordPress plugin verifies a local 14-bit double-SHA-256 challenge signed with your site's own authentication salt. Zero network calls leave your server and zero mining jobs run.

= How do I recover if my Content-Security-Policy blocks WebAssembly or JavaScript? =
Add `define('PROOFPASS_DISABLE', true);` to `wp-config.php` before WordPress loads (or deactivate the plugin) to bypass checks immediately.

= Does the plugin add any public links to my forms? =
Not by default. An optional "Protected by ProofPass" credit link is available in Settings → ProofPass and stays unchecked unless an administrator explicitly enables it.

== Limitations ==
This preview covers the standard WordPress login, sign-up, password reset request and anonymous comment forms. It does not cover custom forms, REST, XML-RPC, WooCommerce or multisite network activation. Use site-level activation. Sites that customize markup or intercept submission need integration testing.

Enforce requires JavaScript, WebAssembly, `requestSubmit`, access to `admin-ajax.php` and same-origin plugin assets. Allow WASM in your content security policy. To recover, place `define('PROOFPASS_DISABLE', true);` in `wp-config.php` before WordPress loads, or deactivate the plugin.

== How it works ==
On submit, the browser tries up to 262144 double SHA-256 hashes in short batches to solve a random, site-signed challenge. This is local work. There are no mining jobs, payments, accounts, remote scripts, or telemetry. The PHP verifier runs after WordPress has loaded. This adds friction to repeated submissions and does not establish human identity or absorb traffic floods. For route-level admission before PHP runs, see the self-hosted ProofPass HTTP gateway at https://proofpass.org/docs.

Each challenge lasts three minutes and can succeed once. Both modes store the last check result per form and temporary identifiers for redeemed challenges without names, IP addresses or form contents. WP-Cron prunes expired identifiers hourly. Uninstall removes this data on the site.

== Source ==
Plugin code is GPL-3.0-or-later. The bundled solver and its source under `source/` are Apache-2.0. From the extracted plugin directory with Node.js 22 or newer run:
`node --input-type=module -e "import {compileSolverWasm} from './source/compile-wasm.mjs'; import {writeFileSync} from 'node:fs'; writeFileSync('assets/solver.wasm',compileSolverWasm())"`

== Changelog ==

= 0.1.0 =
* Initial developer preview: Observe and Enforce modes for WordPress login, registration, password reset, and guest comment forms with bundled 3.1 KB WebAssembly SHA-256d solver and atomic `wp_options` single-use ticket redemption.
