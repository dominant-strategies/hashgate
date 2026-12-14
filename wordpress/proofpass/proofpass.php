<?php
/**
 * Plugin Name: ProofPass
 * Plugin URI: https://proofpass.org/wordpress
 * Description: Check browser work on selected WordPress forms. Start in Observe mode and review results in Settings → ProofPass.
 * Version: 0.1.0
 * Requires at least: 6.3
 * Requires PHP: 8.0
 * License: GPL-3.0-or-later
 * Text Domain: proofpass
 */
namespace ProofPass;

defined('ABSPATH') || exit;

const VERSION = '0.1.0';
const FORMS = [
    'login' => 'Sign in',
    'register' => 'Account registration',
    'lostpassword' => 'Password reset requests',
    'comment' => 'Guest comments',
];
const TTL = 180;

function settings(): array {
    return array_merge(
        ['forms' => array_keys(FORMS), 'mode' => 'observe', 'attribution' => false],
        (array) get_option('proofpass_settings', [])
    );
}

function enabled(string $form): bool {
    return !(defined('PROOFPASS_DISABLE') && PROOFPASS_DISABLE)
        && isset(FORMS[$form]) && in_array($form, settings()['forms'] ?? [], true);
}

function field(string $key): string {
    $value = $_POST[$key] ?? '';
    return is_string($value) ? wp_unslash($value) : '';
}

// Fixed-cost local profile. No wallet, mining job, visitor identifier or HTTP 402 token.
function sign(string $form, string $payload): string {
    return hash_hmac('sha256', 'proofpass/wp-v1|' . get_current_blog_id() . '|' . $form . '|' . $payload, wp_salt('auth'));
}

function challenge(): void {
    $form = field('form');
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !enabled($form)) {
        wp_send_json_error(null, 400);
    }
    nocache_headers();
    $payload = time() . '.' . bin2hex(random_bytes(76));
    wp_send_json_success(['ticket' => $payload . '.' . sign($form, $payload)]);
}

function consume(string $form, string $ticket, string $answer): bool {
    global $wpdb;
    if (!preg_match('/\A([0-9]{10})\.([a-f0-9]{152})\.([a-f0-9]{64})\z/', $ticket, $p)
        || !preg_match('/\A[0-9a-f]{8}\z/', $answer)) {
        return false;
    }
    $age = time() - (int) $p[1];
    if ($age < 0 || $age >= TTL || !hash_equals(sign($form, $p[1] . '.' . $p[2]), $p[3])) {
        return false;
    }
    // The shared WASM solver compares little-endian 256-bit integers. Require 14 high zero bits.
    $digest = hash('sha256', hash('sha256', hex2bin($p[2] . $answer), true), true);
    if ($digest[31] !== "\0" || ord($digest[30]) > 3) {
        return false;
    }
    // The options table has a unique option_name index. Only the first insert wins,
    // even with concurrent submissions, an external object cache, or different PHP workers.
    $name = 'proofpass_used_' . $p[1] . '_' . $p[3];
    return 1 === $wpdb->query($wpdb->prepare(
        "INSERT IGNORE INTO {$wpdb->options} (option_name, option_value, autoload) VALUES (%s, '1', 'no')", $name
    ));
}

function prune(): void {
    global $wpdb;
    $wpdb->query($wpdb->prepare(
        "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s AND option_name < %s",
        $wpdb->esc_like('proofpass_used_') . '%', 'proofpass_used_' . (time() - TTL)
    ));
}

function render(string $form): void {
    if (!enabled($form)) {
        return;
    }
    $base = plugin_dir_url(__FILE__) . 'assets/';
    wp_enqueue_script('proofpass', $base . 'forms.js', [], VERSION, true);
    $s = settings();
    printf('<span data-proofpass="%s" data-endpoint="%s" data-wasm="%s" data-mode="%s" role="status" aria-live="polite"></span>',
        esc_attr($form), esc_url(admin_url('admin-ajax.php', 'relative')), esc_url($base . 'solver.wasm?ver=' . VERSION),
        esc_attr($s['mode']));
    if ($s['mode'] === 'enforce') {
        echo '<noscript>' . esc_html__('Enable JavaScript for the ProofPass browser check.', 'proofpass') . '</noscript>';
    }
    if (!empty($s['attribution'])) {
        echo '<small class="proofpass-credit" style="display:block;margin-top:6px;font-size:12px;">'
            . esc_html__('Protected by', 'proofpass')
            . ' <a href="https://proofpass.org/wordpress" rel="noopener">ProofPass</a></small>';
    }
}

function check(string $form): void {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !enabled($form)) {
        return;
    }
    $valid = consume($form, field('proofpass_ticket'), field('proofpass_answer'));
    $result = $valid ? 'passed' : 'missing or invalid';
    $key = 'proofpass_last_' . $form;
    if (get_option($key) !== $result) {
        update_option($key, $result, false);
    }
    if (!$valid && settings()['mode'] === 'enforce') {
        wp_die(esc_html__('The browser check failed. Enable JavaScript and try again.', 'proofpass'), 'ProofPass',
            ['response' => 403, 'back_link' => true]);
    }
}

add_action('wp_ajax_proofpass_challenge', __NAMESPACE__ . '\challenge');
add_action('wp_ajax_nopriv_proofpass_challenge', __NAMESPACE__ . '\challenge');
foreach (['login', 'register', 'lostpassword'] as $form) {
    add_action($form . '_form', static fn() => render($form));
    add_action('login_form_' . $form, static fn() => check($form));
}
unset($form);
add_action('login_form_retrievepassword', static fn() => check('lostpassword'));
add_action('comment_form_after_fields', static function () {
    if (!is_user_logged_in()) {
        render('comment');
    }
});
add_action('pre_comment_on_post', static function () {
    if (!is_user_logged_in() && ($GLOBALS['pagenow'] ?? '') === 'wp-comments-post.php') {
        check('comment');
    }
});
add_action('proofpass_cleanup', __NAMESPACE__ . '\prune');
register_activation_hook(__FILE__, static function ($network) {
    if ($network) {
        wp_die(esc_html__('Activate ProofPass per site.', 'proofpass'));
    }
    if (!wp_next_scheduled('proofpass_cleanup')) {
        wp_schedule_event(time() + 3600, 'hourly', 'proofpass_cleanup');
    }
});
register_deactivation_hook(__FILE__, static function () {
    wp_clear_scheduled_hook('proofpass_cleanup');
    prune();
});

add_action('admin_menu', static function () {
    add_options_page('ProofPass', 'ProofPass', 'manage_options', 'proofpass', __NAMESPACE__ . '\panel');
});
add_action('admin_init', static function () {
    register_setting('proofpass', 'proofpass_settings', ['sanitize_callback' => static function ($input) {
        $forms = array_filter((array) ($input['forms'] ?? []), 'is_string');
        return [
            'mode' => ($input['mode'] ?? '') === 'enforce' ? 'enforce' : 'observe',
            'forms' => array_values(array_intersect(array_keys(FORMS), $forms)),
            'attribution' => !empty($input['attribution']),
        ];
    }]);
});

function panel(): void {
    if (!current_user_can('manage_options')) {
        return;
    }
    $s = settings();
    ?>
    <div class="wrap">
      <h1><img src="<?php echo esc_url(plugin_dir_url(__FILE__) . 'assets/proofpass.svg'); ?>" width="30" height="30" alt=""> ProofPass</h1>
      <?php if (defined('PROOFPASS_DISABLE') && PROOFPASS_DISABLE) : ?>
        <p class="notice notice-warning">Protection is disabled in wp-config.php.</p>
      <?php endif; ?>
      <p>Observe records the last browser check without blocking. Test each form in a private window before enforcing.</p>
      <form action="options.php" method="post">
        <?php settings_fields('proofpass'); ?>
        <fieldset><legend><strong>Mode</strong></legend>
        <?php foreach (['observe', 'enforce'] as $mode) : ?>
          <label><input type="radio" name="proofpass_settings[mode]" value="<?php echo esc_attr($mode); ?>" <?php checked($s['mode'], $mode); ?>> <?php echo esc_html(ucfirst($mode)); ?></label>
        <?php endforeach; ?>
        </fieldset>
        <h2>Core forms</h2>
        <table class="widefat striped"><thead><tr><th>Check on submit</th><th>Last check</th></tr></thead><tbody>
        <?php foreach (FORMS as $id => $label) : ?>
          <tr><td><label><input type="checkbox" name="proofpass_settings[forms][]" value="<?php echo esc_attr($id); ?>" <?php checked(in_array($id, $s['forms'], true)); ?>> <?php echo esc_html($label); ?></label></td>
          <td><?php echo esc_html(get_option('proofpass_last_' . $id, 'No check yet')); ?></td></tr>
        <?php endforeach; ?>
        </tbody></table>
        <p><label><input type="checkbox" name="proofpass_settings[attribution]" value="1" <?php checked(!empty($s['attribution'])); ?>> Display an optional “Protected by ProofPass” link below protected forms (off by default)</label></p>
        <p>Enforce requires JavaScript and WebAssembly. Keep this session open to recover. To disable checks, add <code>define('PROOFPASS_DISABLE', true);</code> to wp-config.php before WordPress loads.</p>
        <?php submit_button(); ?>
      </form>
    </div>
    <?php
}
