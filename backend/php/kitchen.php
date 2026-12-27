<?php
// Stores each member’s cookbook, shopping lists and photos and handles revision conflicts.
declare(strict_types=1);

function memberDirectory(string $home, array $account): string {
    if ($account['admin'] || !memberId($account['id'] ?? null)) throw new RuntimeException();
    $dir = $home . '/users/' . $account['id'];
    if (!is_dir($dir . '/photos')) throw new RuntimeException();
    return $dir;
}

// The old cookbook is copied into an unpublished account directory under
// the same lock used by the old server. An interrupted migration can retry.
function copyLegacyKitchen(string $home, string $target): void {
    $lock = fopen($home . '/kitchen.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException();
    try {
        $photos = $target . '/photos';
        if (is_dir($home . '/photos')) {
            foreach (new DirectoryIterator($home . '/photos') as $source) {
                $id = $source->getFilename();
                if (!preg_match('/^[a-f0-9]{64}$/D', $id)) continue;
                $dest = $photos . '/' . $id;
                if (is_file($dest) && hash_file('sha256', $dest) === $id) continue;
                if ($source->isLink() || !$source->isFile() || !copy($source->getPathname(), $dest) ||
                    hash_file('sha256', $dest) !== $id) throw new RuntimeException();
            }
        }
        foreach (['kitchen.json', 'previous.json'] as $name) {
            if (!is_file($home . '/' . $name)) continue;
            $raw = file_get_contents($home . '/' . $name);
            $snapshot = json_decode($raw, false, 64, JSON_THROW_ON_ERROR);
            if (!is_int($snapshot->version ?? null) || !validKitchen($snapshot->kitchen ?? null, $photos) ||
                file_put_contents($target . '/' . $name, $raw) !== strlen($raw)) throw new RuntimeException();
        }
    } finally {
        fclose($lock);
    }
}

function validKitchen(mixed $data, string $photos): bool {
    if (!is_object($data)) return false;
    $fields = ['recipes', 'groceries', 'favorites', 'pantry'];
    if (array_diff(array_keys((array)$data), $fields)) return false;
    foreach ($fields as $field) if (!is_array($data->$field ?? null)) return false;
    foreach ([$data->favorites, $data->pantry] as $list) foreach ($list as $line) if (!is_string($line)) return false;
    foreach ($data->groceries as $entry) {
        if (!is_string($entry->name ?? null) || !is_array($entry->sources ?? null)) return false;
        foreach ($entry->sources as $source) if (!is_string($source)) return false;
    }
    $ids = [];
    foreach ($data->recipes as $r) {
        if (!is_string($r->id ?? null) || !preg_match('/^\d+-\d+-\d+$/D', $r->id) || isset($ids[$r->id]) ||
            !is_string($r->name ?? null) || !is_array($r->ingredients ?? null) || !is_array($r->steps ?? null)
            || !is_object($r->swaps ?? null)) return false;
        $ids[$r->id] = true;
        foreach ($r->ingredients as $line) if (!is_string($line)) return false;
        foreach ($r->steps as $step) if (!is_string($step->text ?? null)) return false;
        foreach ($r->swaps as $line) if (!is_string($line)) return false;
        if (!empty($r->photo) && (!is_string($r->photo) || !preg_match('/^[a-f0-9]{64}$/D', $r->photo)
            || !is_file($photos . '/' . $r->photo))) return false;
    }
    return true;
}

function sharedPhoto(string $photos, string $path, string $method): never {
    if ($method === 'POST' && $path === 'api/photos') {
        if (($_SERVER['CONTENT_TYPE'] ?? '') !== 'image/jpeg') reply(415, ['error' => 'Expected a JPEG.']);
        $data = file_get_contents('php://input', false, null, 0, 4194305);
        if (strlen($data) > 4194304) reply(413, ['error' => 'Photo too large.']);
        $size = @getimagesizefromstring($data);
        if (!$size || $size[2] !== IMAGETYPE_JPEG || $size[0] > 1600 || $size[1] > 1600 ||
            !str_ends_with($data, "\xff\xd9")) reply(400, ['error' => 'Invalid photo.']);
        $id = hash('sha256', $data);
        $temp = $photos . '/' . bin2hex(random_bytes(12)) . '.tmp';
        if (!is_file($photos . '/' . $id) && (file_put_contents($temp, $data) !== strlen($data)
            || !rename($temp, $photos . '/' . $id))) throw new RuntimeException();
        reply(200, ['id' => $id]);
    }
    if ($method === 'GET' && preg_match('~^api/photos/([a-f0-9]{64})$~D', $path, $match) &&
        is_file($photos . '/' . $match[1])) {
        header('Content-Type: image/jpeg');
        readfile($photos . '/' . $match[1]);
        exit;
    }
    reply(404, ['error' => 'Photo not found.']);
}

// Each account has its own lock and compare-and-swap revision. All devices
// signed into that account share the snapshot.
function sharedKitchen(string $home, string $method, string $site): never {
    $file = $home . '/kitchen.json';
    if ($method === 'POST') {
        $raw = file_get_contents('php://input', false, null, 0, 4000001);
        if (strlen($raw) > 4000000) reply(413, ['error' => 'Cookbook too large.']);
        $next = json_decode($raw, false, 64);
        if (!is_int($next->version ?? null) || !validKitchen($next->kitchen ?? null, $home . '/photos')) {
            reply(400, ['error' => 'Invalid cookbook.']);
        }
    }
    $lock = fopen($home . '/kitchen.lock', 'c');
    if (!$lock || !flock($lock, $method === 'POST' ? LOCK_EX : LOCK_SH)) throw new RuntimeException();
    $previous = is_file($file) ? file_get_contents($file) :
        '{"version":0,"kitchen":{"recipes":[],"groceries":[],"favorites":[],"pantry":[]}}';
    $current = json_decode($previous, false, 64, JSON_THROW_ON_ERROR);
    if (!is_int($current->version ?? null) || !isset($current->kitchen)) throw new RuntimeException();
    if ($method !== 'POST') {
        if (($_GET['since'] ?? '') === (string)$current->version) { http_response_code(204); exit; }
        reply(200, (array)$current);
    }
    if ($next->version !== $current->version) reply(409, (array)$current);
    $version = $current->version + 1;
    $updated = json_encode(['version' => $version, 'kitchen' => $next->kitchen],
        JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
    foreach ([$home . '/previous.json' => $previous, $file => $updated] as $target => $data) {
        if (file_put_contents($target . '.tmp', $data) !== strlen($data) ||
            !rename($target . '.tmp', $target)) throw new RuntimeException();
    }
    // Count additions only after the revision was accepted. No recipe IDs leave the lock.
    $previousIds = array_fill_keys(array_column($current->kitchen->recipes, 'id'), true);
    $added = 0;
    foreach ($next->kitchen->recipes as $recipe) if (!isset($previousIds[$recipe->id])) $added++;
    fclose($lock);
    if ($added) {
        require_once __DIR__ . '/stats.php';
        updateStats($site, static function (array &$day) use ($added) {
            $day['recipesAdded'] = ($day['recipesAdded'] ?? 0) + $added;
        });
    }
    reply(200, ['version' => $version]);
}
