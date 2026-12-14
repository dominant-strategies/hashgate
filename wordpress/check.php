<?php
// Offline verifier checks. Use only from the CLI. No real database or WordPress installation needed.
if (PHP_SAPI !== 'cli') exit;
define('ABSPATH', __DIR__);
function wp_salt($name) { return 'test-only'; }
function get_current_blog_id() { return 1; }
function add_action(...$args) {}
function register_activation_hook(...$args) {}
function register_deactivation_hook(...$args) {}
$wpdb = new class {
    public $options = 'wp_options';
    public $keys = [];
    function prepare($sql, $key) { return $key; }
    function query($key) {
        if (isset($this->keys[$key])) return 0;
        $this->keys[$key] = true;
        return 1;
    }
};
require __DIR__ . '/proofpass/proofpass.php';
function expect_result($got, $expected) {
    if ($got !== $expected) throw new RuntimeException('Unexpected verifier result');
}
$prefix = str_repeat('ab', 76);
function ticket($stamp) {
    global $prefix;
    $payload = $stamp . '.' . $prefix;
    return $payload . '.' . ProofPass\sign('login', $payload);
}
for ($n = 0; $n < 262144; ++$n) {
    $bytes = pack('V', $n);
    $work = hash('sha256', hash('sha256', hex2bin($prefix) . $bytes, true), true);
    if (unpack('v', substr($work, -2))[1] < 4) break;
}
$answer = bin2hex($bytes);
$valid = ticket(time());
expect_result(ProofPass\consume('comment', $valid, $answer), false);
expect_result(ProofPass\consume('login', ticket(time() - 181), $answer), false);
expect_result(ProofPass\consume('login', ticket(time() + 60), $answer), false);
expect_result(ProofPass\consume('login', $valid . 'x', $answer), false);
expect_result(ProofPass\consume('login', $valid, 'bad'), false);
expect_result(ProofPass\consume('login', $valid, $answer), true);
expect_result(ProofPass\consume('login', $valid, $answer), false);
echo "WordPress ticket checks passed\n";
