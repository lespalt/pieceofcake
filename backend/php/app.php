<?php
// Routes requests to the signed-in account’s APIs and serves files from the active release.
declare(strict_types=1);
require_once __DIR__ . '/access.php';

function reply(int $status, array $data): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    exit;
}

function readJson(string $file): array {
    return json_decode(file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
}

function body(int $limit): array {
    if (($_SERVER['CONTENT_TYPE'] ?? '') !== 'application/json') reply(415, ['error' => 'Expected JSON.']);
    if (($_SERVER['CONTENT_LENGTH'] ?? 0) > $limit) reply(413, ['error' => 'Request too large.']);
    $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
    if (strlen($raw) > $limit) reply(413, ['error' => 'Request too large.']);
    $data = json_decode($raw, true, 64);
    if (!is_array($data) || array_is_list($data)) reply(400, ['error' => 'Invalid request.']);
    return $data;
}

$method = $_SERVER['REQUEST_METHOD'];
if (!in_array($method, ['GET', 'HEAD', 'POST'], true)) reply(405, ['error' => 'Method not allowed.']);
if ($method === 'POST' && ($_SERVER['HTTP_ORIGIN'] ?? '') !== ORIGIN) reply(403, ['error' => 'Invalid origin.']);
// iOS can request Home Screen metadata without the browser's session cookie.
$installFile = $method !== 'POST' && in_array($path, [
    'apple-touch-icon.png', 'manifest.webmanifest', 'app-192.png', 'app-512.png'
], true);
$account = $installFile ? null : authorize($home, $path, $method);
header('X-Piece-Release: ' . $release);

if ($path === 'api/session') {
    if ($method !== 'GET') reply(405, ['error' => 'Method not allowed.']);
    require_once __DIR__ . '/costs.php';
    startCostDay($home);
    reply(200, ['username' => $account['username'], 'admin' => $account['admin'], 'id' => $account['id']]);
}

$checkModels = $path === 'api/recipe' && ($_SERVER['HTTP_X_PIECE_CHECK'] ?? '') === 'models';
if (str_starts_with($path, 'api/admin/') || ($path === 'api/stats' && $method !== 'POST') || $checkModels) {
    if (!($account['admin'] ?? false)) reply(403, ['error' => 'Administrator access required.']);
}
$kitchenRequest = $path === 'api/kitchen' || str_starts_with($path, 'api/photos');
if ($kitchenRequest || ($method === 'POST' && in_array($path, ['api/recipe', 'api/stats'], true))) {
    if ($account['admin']) reply(403, ['error' => 'Member access required.']);
    // Cookies are shared between tabs. An old tab must never read or write
    // a different cookbook after someone signs into another account.
    if (($_SERVER['HTTP_X_PIECE_ACCOUNT'] ?? '') !== $account['id']) {
        reply(401, ['error' => 'Account changed. Reload this tab.']);
    }
}
if ($path === 'api/admin/accounts') manageAccounts($home, $method);
if ($path === 'api/admin/costs') {
    require_once __DIR__ . '/costs.php';
    adminCosts($home, $method);
}
if ($path === 'api/admin/logs' || $path === 'api/admin/prompts') {
    if ($method !== 'GET') reply(405, ['error' => 'Method not allowed.']);
    if ($path === 'api/admin/logs') reply(200, adminEvents($home));
    require_once __DIR__ . '/models.php';
    reply(200, adminPrompts($home));
}
if ($path === 'api/admin/models' || $path === 'api/admin/model-options') {
    require_once __DIR__ . '/models.php';
    $key = is_file($home . '/openai.key') ? trim(file_get_contents($home . '/openai.key')) : '';
    if ($path === 'api/admin/models') manageModels($home, $key, $method);
    if ($method !== 'GET') reply(405, ['error' => 'Method not allowed.']);
    modelOptions($home, $key);
}

if ($path === 'api/stats') {
    require_once __DIR__ . '/stats.php';
    if ($method === 'GET') reply(200, statsSnapshot($home));
    if ($method !== 'POST') reply(405, ['error' => 'Method not allowed.']);
    if (!recordPage($home, body(512))) reply(503, ['error' => 'Statistics unavailable.']);
    reply(200, ['ok' => true]);
}

if ($kitchenRequest) {
    require_once __DIR__ . '/kitchen.php';
    $dir = memberDirectory($home, $account);
    if ($path === 'api/kitchen') sharedKitchen($dir, $method, $home);
    sharedPhoto($dir . '/photos', $path, $method);
}

if ($path === 'api/recipe') {
    $key = is_file($home . '/openai.key') ? trim(file_get_contents($home . '/openai.key')) : '';
    $enabled = $key !== '' && extension_loaded('curl') && extension_loaded('mbstring') && extension_loaded('dom');
    if ($enabled && $method === 'GET' && $checkModels) {
        require_once __DIR__ . '/models.php';
        if (!takeSlot($home . '/model-checks', (string)intdiv(time(), 600), 6)) reply(429, ['error' => 'Check later.']);
        reply(200, ['enabled' => true, 'models' => checkModels($home, $key)]);
    }
    if ($method === 'GET') reply(200, ['enabled' => $enabled]);
    if ($method !== 'POST' || !$enabled) reply(403, ['error' => 'Recipe assistance is disabled.']);
    require_once __DIR__ . '/recipe.php';
    recipe($home, $key, body(3500000));
}
if ($method === 'POST') reply(405, ['error' => 'Method not allowed.']);
$assets = readJson(__DIR__ . '/assets.json');
if ($path === '') $path = 'index.html';
if (!isset($assets[$path])) reply(404, ['error' => 'Not found.']);
$entry = $assets[$path];
$file = $home . '/objects/' . $entry['hash'];
if (!is_file($file)) throw new RuntimeException();
header('Content-Type: ' . $entry['type']);
if ($path !== 'index.html') {
    $tag = '"' . $entry['hash'] . '"';
    header('Cache-Control: private, no-cache');
    header('ETag: ' . $tag);
    if (($_SERVER['HTTP_IF_NONE_MATCH'] ?? '') === $tag) {
        http_response_code(304);
        exit;
    }
}
header('Content-Length: ' . filesize($file));
if ($method === 'GET') readfile($file);
