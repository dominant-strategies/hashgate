# ProofPass for WordPress

Stop bots, spam and automated abuse without making your visitors solve CAPTCHAs.

This is a staging preview for the core sign-in, registration, password recovery and guest comment forms. The plugin verifies locally after PHP starts. Your DNS, hosting and theme stay in place. No gateway, account or external payment service is required.

## Build and install

From the repository root with Node.js 22+ and Python 3, run

```sh
npm run build
npm run build:wordpress
```

Upload `dist/proofpass.zip` via **Plugins → Add New Plugin → Upload Plugin**. The packaging step includes the shared WebAssembly solver, source and license notices. Copying the plugin source directory alone omits the generated solver.

Keep a signed-in administrator session open. Select forms under **Settings → ProofPass**, leave **Observe** on, clear caches and use a private window to submit each form. Refresh settings and check the last result for each selected form. Enable **Enforce** only once these checks pass. Clear page caches after changing mode or form coverage.

To recover, deactivate the plugin or add `define('PROOFPASS_DISABLE', true);` to `wp-config.php` before WordPress loads. For scope, browser support and data retention see the [plugin readme](proofpass/readme.txt).

## Acceptance checks

Run `node --test test/wordpress.test.mjs` and `php wordpress/check.php`. The first runs the packaged browser logic with a form fixture and the shared solver. The second exercises the verifier with a minimal database stub. Neither substitutes for the following integration checks.

1. On a staging site use two browsers, one with an active administrator session. Try the four core forms, including a failed password and a second submission.
2. Confirm Observe preserves ordinary form processing if the check fails. Confirm Enforce rejects missing proofs. Turn off one form, flush caches and confirm it submits without work.
3. Check an anonymous cached article, reload, submit a guest comment and confirm a logged-in comment still works. Check reset requests separately from password changes.
4. Verify the recovery switch restores sign-in with scripts disabled. Check cleanup after expiry and removal after uninstall. Repeat with the site's real caching and object-cache settings.

The acceptance target is WordPress 6.3+ and PHP 8.0+. Test locally before deployment. Network activation, custom forms, REST and XML-RPC are outside this profile.
