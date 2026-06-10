<?php
/**
 * Plugin Name: Mindflow Integration
 * Description: Custom endpoints for bookings, purchases, opt-ins, assets loading, and Clarity tracking integration.
 * Version: 1.0.0
 * Author: Victor Lequeux
 * License: GPL2
 */

if (!defined('ABSPATH')) {
    exit;
}

// 1. Asset enqueuing
add_action('wp_enqueue_scripts', function () {
    if (is_front_page() || is_page('boutique') || is_page('thank-you') || is_page(11) || is_page(12)) {
        wp_enqueue_style(
            'mindflow-boutique-css',
            plugin_dir_url(__FILE__) . 'assets/boutique.css',
            [],
            '1.0.1'
        );
        wp_enqueue_script(
            'mindflow-boutique-js',
            plugin_dir_url(__FILE__) . 'assets/boutique.js',
            [],
            '1.0.1',
            true
        );
    }
});

// 2. Custom REST API Routes
add_action('rest_api_init', function () {
    register_rest_route('mindflow/v1', '/slots', [
        'methods' => 'GET',
        'callback' => 'mindflow_plugin_handle_slots',
        'permission_callback' => '__return_true'
    ]);

    register_rest_route('mindflow/v1', '/booking', [
        'methods' => 'POST',
        'callback' => 'mindflow_plugin_handle_booking',
        'permission_callback' => '__return_true'
    ]);

    register_rest_route('mindflow/v1', '/purchase', [
        'methods' => 'POST',
        'callback' => 'mindflow_plugin_handle_purchase',
        'permission_callback' => '__return_true'
    ]);

    register_rest_route('mindflow/v1', '/optin', [
        'methods' => 'POST',
        'callback' => 'mindflow_plugin_handle_optin',
        'permission_callback' => '__return_true'
    ]);
});

function mindflow_plugin_handle_slots(WP_REST_Request $request) {
    $timezone = sanitize_text_field($request->get_param('timezone'));
    if (empty($timezone)) {
        $timezone = 'Europe/Paris';
    }

    $available_slots = [];
    $start_date = new DateTime('tomorrow', new DateTimeZone($timezone));
    
    for ($i = 0; $i < 7; $i++) {
        // Exclude Sundays (0)
        if ($start_date->format('w') == 0) {
            $start_date->modify('+1 day');
            continue;
        }

        $date_str = $start_date->format('Y-m-d');
        $available_slots[$date_str] = [
            ['start' => "$date_str 10:00:00", 'end' => "$date_str 11:00:00"],
            ['start' => "$date_str 11:00:00", 'end' => "$date_str 12:00:00"],
            ['start' => "$date_str 14:00:00", 'end' => "$date_str 15:00:00"],
            ['start' => "$date_str 15:00:00", 'end' => "$date_str 16:00:00"],
            ['start' => "$date_str 16:00:00", 'end' => "$date_str 17:00:00"]
        ];

        $start_date->modify('+1 day');
    }

    return rest_ensure_response([
        'available_slots' => $available_slots
    ]);
}

function mindflow_plugin_add_crm_subscriber($email, $name, $tag_slug) {
    global $wpdb;
    
    // Split name
    $parts = explode(' ', trim($name), 2);
    $first_name = $parts[0];
    $last_name = isset($parts[1]) ? $parts[1] : '';

    // Check if subscriber exists
    $subscriber_id = $wpdb->get_var($wpdb->prepare("SELECT id FROM {$wpdb->prefix}fc_subscribers WHERE email = %s", $email));
    
    if (!$subscriber_id) {
        $wpdb->insert(
            "{$wpdb->prefix}fc_subscribers",
            [
                'hash' => wp_generate_password(16, false),
                'email' => $email,
                'first_name' => $first_name,
                'last_name' => $last_name,
                'status' => 'subscribed',
                'created_at' => current_time('mysql'),
                'updated_at' => current_time('mysql')
            ]
        );
        $subscriber_id = $wpdb->insert_id;
    } else {
        $wpdb->update(
            "{$wpdb->prefix}fc_subscribers",
            [
                'first_name' => $first_name,
                'last_name' => $last_name,
                'status' => 'subscribed',
                'updated_at' => current_time('mysql')
            ],
            ['id' => $subscriber_id]
        );
    }

    // Get tag ID
    $tag_id = $wpdb->get_var($wpdb->prepare("SELECT id FROM {$wpdb->prefix}fc_tags WHERE slug = %s", $tag_slug));
    if ($tag_id) {
        // Add relation if not exists
        $relation_exists = $wpdb->get_var($wpdb->prepare(
            "SELECT id FROM {$wpdb->prefix}fc_subscriber_pivot WHERE subscriber_id = %d AND object_id = %d AND object_type = 'FluentCrm\\\\App\\\\Models\\\\Tag'",
            $subscriber_id,
            $tag_id
        ));
        if (!$relation_exists) {
            $wpdb->insert(
                "{$wpdb->prefix}fc_subscriber_pivot",
                [
                    'subscriber_id' => $subscriber_id,
                    'object_id' => $tag_id,
                    'object_type' => 'FluentCrm\\App\\Models\\Tag',
                    'created_at' => current_time('mysql'),
                    'updated_at' => current_time('mysql')
                ]
            );
        }
    }

    return $subscriber_id;
}

function mindflow_plugin_handle_booking(WP_REST_Request $request) {
    $name = sanitize_text_field($request->get_param('name'));
    $email = sanitize_email($request->get_param('email'));
    
    // Parse event_time if sent by the front end
    $event_time = sanitize_text_field($request->get_param('event_time'));
    if (!empty($event_time)) {
        $parts = explode(' ', $event_time);
        $date = $parts[0];
        $time = isset($parts[1]) ? substr($parts[1], 0, 5) : '';
    } else {
        $date = sanitize_text_field($request->get_param('date'));
        $time = sanitize_text_field($request->get_param('time'));
    }
    
    if (empty($name) || empty($email) || empty($date) || empty($time)) {
        $debug_msg = sprintf(
            'Veuillez remplir tous les champs obligatoires. (Debug - Name: "%s", Email: "%s", Date: "%s", Time: "%s", EventTime: "%s")',
            $name, $email, $date, $time, $event_time
        );
        return new WP_Error('missing_fields', $debug_msg, ['status' => 400]);
    }

    $start_datetime = $date . ' ' . $time . ':00';

    // 1. Insert Booking via Fluent Booking Service to ensure all tables (including hosts) are populated
    try {
        $calendarSlot = \FluentBooking\App\Models\CalendarSlot::find(1);
        $bookingData = [
            'email' => $email,
            'name' => $name,
            'start_time' => $start_datetime,
            'person_time_zone' => 'Europe/Paris',
            'payment_method' => 'stripe',
            'payment_status' => 'paid',
            'source' => 'web'
        ];
        
        $booking = \FluentBooking\App\Services\BookingService::createBooking($bookingData, $calendarSlot);
        $booking_id = $booking->id;
        $booking_hash = $booking->hash;
    } catch (\Exception $e) {
        return new WP_Error('booking_failed', 'Erreur lors de la création de la réservation : ' . $e->getMessage(), ['status' => 500]);
    }

    // 2. Sync to FluentCRM
    mindflow_plugin_add_crm_subscriber($email, $name, 'coaching-booking');

    return rest_ensure_response([
        'success' => true,
        'message' => 'Réservation et paiement enregistrés avec succès !',
        'booking' => [
            'id' => $booking_id,
            'hash' => $booking_hash
        ]
    ]);
}

function mindflow_plugin_handle_purchase(WP_REST_Request $request) {
    $name = sanitize_text_field($request->get_param('name'));
    $email = sanitize_email($request->get_param('email'));
    $product = sanitize_text_field($request->get_param('product')); // 'ebook' or 'course'
    
    if (empty($name) || empty($email) || empty($product)) {
        return new WP_Error('missing_fields', 'Veuillez remplir tous les champs obligatoires.', ['status' => 400]);
    }

    $tag_slug = ($product === 'ebook') ? 'ebook-purchased' : 'course-purchased';

    // Sync to FluentCRM
    mindflow_plugin_add_crm_subscriber($email, $name, $tag_slug);

    return rest_ensure_response([
        'success' => true,
        'message' => 'Achat enregistré avec succès !'
    ]);
}

function mindflow_plugin_handle_optin(WP_REST_Request $request) {
    $name = sanitize_text_field($request->get_param('name'));
    $email = sanitize_email($request->get_param('email'));
    
    if (empty($name) || empty($email)) {
        return new WP_Error('missing_fields', 'Veuillez remplir tous les champs obligatoires.', ['status' => 400]);
    }

    // Sync to FluentCRM
    mindflow_plugin_add_crm_subscriber($email, $name, 'lead-magnet');

    return rest_ensure_response([
        'success' => true,
        'message' => 'Inscription enregistrée !'
    ]);
}
