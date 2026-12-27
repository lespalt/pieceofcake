<?php
// Aggregates visits and inference usage and counts items across active cookbooks.
declare(strict_types=1);
require_once __DIR__ . '/audit.php';
require_once __DIR__ . '/pricing.php';

const RECIPE_DAILY_LIMIT = 25;

// Only daily totals live here. The private file survives release switches.
function statsHistory(string $home, int $now): array {
    $file = $home . '/stats.json';
    if (!is_file($file)) return ['since' => null, 'days' => []];
    $stats = readJson($file);
    if (!is_string($stats['since'] ?? null) || !is_array($stats['days'] ?? null)) throw new RuntimeException();
    $oldest = gmdate('Y-m-d', $now - 89 * 86400);
    $today = gmdate('Y-m-d', $now);
    foreach ($stats['days'] as $date => $_) {
        if ($date < $oldest || $date > $today) unset($stats['days'][$date]);
    }
    return $stats;
}

// Preserve the old inventory counters as site-wide totals. Only counts leave
// the server. Retired directories and archived snapshots are never included.
function cookbookTotals(string $home): ?array {
    $totals = ['recipes'=>0, 'photos'=>0, 'generated'=>0, 'translations'=>0,
        'toBuy'=>0, 'checked'=>0, 'favorites'=>0, 'pantry'=>0];
    try {
        foreach (readMembers($home) as $member) {
            $file = $home . '/users/' . $member['id'] . '/kitchen.json';
            if (!is_file($file)) continue;
            $kitchen = readJson($file)['kitchen'];
            $totals['recipes'] += count($kitchen['recipes']);
            foreach ($kitchen['recipes'] as $recipe) {
                if (!empty($recipe['photo'])) {
                    $totals['photos']++;
                    if (!empty($recipe['generatedPhoto'])) $totals['generated']++;
                }
                if (is_array($recipe['translations'] ?? null)) $totals['translations'] += count($recipe['translations']);
            }
            foreach ($kitchen['groceries'] as $item) $totals[empty($item['checked']) ? 'toBuy' : 'checked']++;
            $totals['favorites'] += count($kitchen['favorites']);
            $totals['pantry'] += count($kitchen['pantry']);
            unset($kitchen);
        }
        return $totals;
    } catch (Throwable) {
        return null;
    }
}

function statsSnapshot(string $home): array {
    $now = time();
    $today = gmdate('Y-m-d', $now);
    $stats = statsHistory($home, $now);
    $stats['days'] = (object)$stats['days'];
    // The quota may predate collection, or include a request still running.
    $used = 0;
    if (is_file($home . '/usage')) {
        try {
            $quota = readJson($home . '/usage');
            if (!is_string($quota['window'] ?? null) || !is_int($quota['count'] ?? null) ||
                $quota['count'] < 0 || $quota['count'] > RECIPE_DAILY_LIMIT) throw new RuntimeException();
            if ($quota['window'] === $today) $used = $quota['count'];
        } catch (Throwable) {
            $used = null;
        }
    }
    return $stats + ['today' => $today, 'totals' => cookbookTotals($home),
        'quota' => ['used' => $used, 'limit' => RECIPE_DAILY_LIMIT]];
}

// Writers serialize only the read/modify/rename. Readers always get a full
// snapshot, and a disk error must never change the outcome of an AI request.
function updateStats(string $home, callable $update, ?int $when = null): bool {
    $lock = @fopen($home . '/stats.lock', 'c');
    if (!$lock) return false;
    try {
        if (!flock($lock, LOCK_EX)) return false;
        $now = time();
        $stats = statsHistory($home, $now);
        $when ??= $now;
        $since = gmdate('Y-m-d\TH:i:s\Z', $when);
        if ($stats['since'] === null || $since < $stats['since']) $stats['since'] = $since;
        $date = gmdate('Y-m-d', $when);
        $stats['days'][$date] ??= [];
        $update($stats['days'][$date]);
        $json = json_encode($stats, JSON_THROW_ON_ERROR);
        $file = $home . '/stats.json';
        return file_put_contents($file . '.tmp', $json) === strlen($json) && rename($file . '.tmp', $file);
    } catch (Throwable) {
        return false;
    } finally {
        fclose($lock);
    }
}

function recordPage(string $home, array $input): bool {
    $page = $input['page'] ?? null;
    $event = $input['event'] ?? null;
    if (count($input) !== 3 || !is_bool($input['visit'] ?? null) ||
        !in_array($page, ['recipes', 'recipe', 'groceries', 'ingredients', 'favorites', 'pantry'], true) ||
        !in_array($event, ['open', 'reload', 'view'], true)) {
        reply(400, ['error' => 'Invalid page event.']);
    }
    return updateStats($home, static function (array &$day) use ($page, $event, $input) {
        $day['views'][$page] = ($day['views'][$page] ?? 0) + 1;
        if ($event !== 'view') $day['loads'] = ($day['loads'] ?? 0) + 1;
        if ($event === 'reload') $day['reloads'] = ($day['reloads'] ?? 0) + 1;
        if ($input['visit']) $day['visits'] = ($day['visits'] ?? 0) + 1;
    });
}

function blockedRecipe(string $home, string $message, string $code = 'DAILY_LIMIT'): never {
    updateStats($home, static function (array &$day) {
        $day['blocked'] = ($day['blocked'] ?? 0) + 1;
    });
    reply(429, ['error' => $message, 'code' => $code]);
}

// reply() exits even on a validation error after inference. Count the final
// outcome once, on the same UTC day that claimed the quota slot.
function trackInference(string $home, string $mode, int $when, ?array &$usage,
    string $model, ?string $quality, ?string $effort): void {
    $start = hrtime(true);
    register_shutdown_function(static function () use ($home, $mode, $when, $start, &$usage, $model, $quality, $effort) {
        $ms = (int)round((hrtime(true) - $start) / 1000000);
        $status = http_response_code() === 200 ? 'ok' : 'failed';
        // The Responses API can serve a dated snapshot. Images may omit the model ID.
        $served = $usage['model'] ?? null;
        if (is_string($served) && preg_match('/^gpt-[a-z0-9._-]{1,96}$/D', $served)) $model = $served;
        recordAdminEvent($home, 'inference', null,
            ['task' => $mode, 'model' => $model, 'result' => $status, 'ms' => $ms]);
        updateStats($home, static function (array &$day) use ($mode, $ms, $status, $usage, $model, $quality, $effort) {
            $day['ai'][$mode] ??= ['ok'=>0, 'failed'=>0, 'ms'=>0, 'input'=>0, 'output'=>0, 'reported'=>0];
            $row = &$day['ai'][$mode];
            $row[$status]++;
            $row['ms'] += $ms;
            $input = $usage['input_tokens'] ?? null;
            $output = $usage['output_tokens'] ?? null;
            if (is_int($input) && $input >= 0 && is_int($output) && $output >= 0) {
                $row['reported']++;
                $row['input'] += $input;
                $row['output'] += $output;
            }
            recordInferenceCost($day, $mode, $model, $quality, $effort, $usage);
        }, $when);
    });
}
