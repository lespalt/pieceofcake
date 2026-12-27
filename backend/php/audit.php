<?php
// Records and retrieves recent administrative events and inference outcomes.
declare(strict_types=1);

// Keep a small, bounded history. Never include request or response bodies,
// attempted usernames, addresses, tokens, cookies or provider errors.
const LOG_LIMIT = 200;
function recentEvents(string $home): array {
    $file = $home . '/events.json';
    if (!is_file($file)) return [];
    $cutoff = gmdate('Y-m-d\TH:i:s\Z', time() - 90 * 86400);
    return array_values(array_filter(readJson($file), static fn($row) => $row['time'] >= $cutoff));
}

function adminEvents(string $home): array {
    return ['events' => recentEvents($home), 'limit' => LOG_LIMIT];
}

function recordAdminEvent(string $home, string $event, ?string $username = null, array $details = []): void {
    // Logging failures must never undo a login, account change or paid request.
    $lock = @fopen($home . '/events.lock', 'c');
    if (!$lock) return;
    try {
        if (!flock($lock, LOCK_EX)) return;
        $row = ['time' => gmdate('Y-m-d\TH:i:s\Z'), 'event' => $event];
        if ($username !== null && $event !== 'login-failed') $row['username'] = $username;
        if ($event === 'inference') {
            $row += array_intersect_key($details, array_flip(['task', 'model', 'result', 'ms']));
        }
        $events = recentEvents($home);
        array_unshift($events, $row);
        $json = json_encode(array_slice($events, 0, LOG_LIMIT), JSON_THROW_ON_ERROR);
        $file = $home . '/events.json';
        if (@file_put_contents($file . '.tmp', $json) === strlen($json)) @rename($file . '.tmp', $file);
    } catch (Throwable) {
        // Leave an unreadable log untouched for recovery.
    } finally {
        fclose($lock);
    }
}
