<?php
// Stable public entry point. All other code, configuration, and files live
// above public_html. Publish an activation only after uploading every file.
declare(strict_types=1);
ini_set('display_errors', '0');
umask(0077);
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header('Referrer-Policy: same-origin');
header('X-Robots-Tag: noindex, nofollow');
header("Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; worker-src 'none'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
const ORIGIN = 'https://__SITE_HOST__';
const BASE = '/pieceofcake/';
if (strtolower($_SERVER['HTTP_HOST'] ?? '') !== '__SITE_HOST__') {
    http_response_code(404);
    exit;
}
if (empty($_SERVER['HTTPS']) || $_SERVER['HTTPS'] === 'off') {
    header('Location: ' . ORIGIN . BASE, true, 303);
    exit;
}
$path = explode('?', $_SERVER['REQUEST_URI'], 2)[0];
if (!str_starts_with($path, BASE)) {
    http_response_code(404);
    exit;
}
$path = substr($path, strlen(BASE));
$home = '__PRIVATE_PATH__';
try {
    $files = glob($home . '/activations/*.live');
    $release = $files ? trim(file_get_contents(end($files))) : '';
    if (!preg_match('/^[a-f0-9]{24}$/D', $release)) throw new RuntimeException();
    $dir = $home . '/releases/' . $release;
    require $dir . '/app.php';
} catch (Throwable $e) {
    // Do not echo paths, inputs, keys, or upstream errors to the browser.
    if (!headers_sent()) {
        http_response_code(503);
        header('Content-Type: application/json');
        echo '{"error":"Piece of Cake is unavailable."}';
    }
}
