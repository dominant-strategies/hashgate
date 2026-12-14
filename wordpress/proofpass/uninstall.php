<?php
defined('WP_UNINSTALL_PLUGIN') || exit;
global $wpdb;
wp_clear_scheduled_hook('proofpass_cleanup');
delete_option('proofpass_settings');
foreach (['login', 'register', 'lostpassword', 'comment'] as $form) {
    delete_option('proofpass_last_' . $form);
}
$wpdb->query($wpdb->prepare("DELETE FROM {$wpdb->options} WHERE option_name LIKE %s",
    $wpdb->esc_like('proofpass_used_') . '%'));
