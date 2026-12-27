<?php
// Tests scoped billing, UTC reconciliation and safe failure handling without contacting OpenAI.
declare(strict_types=1);
require __DIR__ . '/../backend/php/billing.php';

function expect(bool $condition, string $test): void {
    if (!$condition) throw new RuntimeException($test);
}

[, $home, $scenario] = $argv;
$today = gmmktime(0, 0, 0, 1, 15, 2027);
$now = $today + 3600;
$oldest = $today - 89 * 86400;
$project = ['project_id' => 'proj_example'];
$filters = $project + ['api_key_id' => 'key_example'];
$secret = 'sk-admin-' . str_repeat('D', 25);
$config = $home . '/openai-costs.json';
$cache = $home . '/billing-cache.json';
$requests = $pages = [];
$fetch = static function (string $query, string $key, int $timeout) use (&$requests, &$pages, $secret): array {
    $requests[] = [$query, $key === $secret, $timeout];
    return array_shift($pages) ?? [500, null];
};
$check = static function (string $expected, bool $refresh = false) use (&$now, $home, $cache, $fetch): array {
    $report = billingReport($home, $refresh, $fetch, $now);
    expect($report['status'] === $expected, 'Expected ' . $expected . ', got ' . $report['status']);
    $out = json_encode($report) . (is_file($cache) ? file_get_contents($cache) : '');
    expect(!preg_match('/sk-admin|proj_example|key_example|secret|private|cursor|line_item/i', $out), 'Private data escaped');
    expect(is_object($report['days']), 'Expected days keyed by UTC date');
    $report['days'] = (array)$report['days'];
    return $report;
};
$item = static fn($scope, $usd, $model) => $scope + ['model' => $model, 'amount' => ['currency' => 'usd', 'value' => $usd],
    'list_amount' => ['currency' => 'usd', 'value' => 999], 'line_item' => 'private', 'user_id' => 'secret'];
$bucket = static fn($time, $items) => ['start_time' => $time, 'end_time' => $time + 86400, 'results' => $items];
$page = static fn($buckets, $cursor = null) => [200, ['has_more' => $cursor !== null, 'next_page' => $cursor, 'data' => $buckets]];

if ($scenario === 'configuration') {
    expect($check('unconfigured')['days'] === [], 'Missing setup');
    file_put_contents($config, json_encode($project));
    $check('invalid');
    file_put_contents($home . '/openai-admin.key', 'sk-proj-' . str_repeat('p', 25));
    $check('invalid');
    file_put_contents($home . '/openai-admin.key', $secret);
    foreach ([[], ['project_id' => ''], ['project_id' => 'proj_abc&foo'], ['project_id' => []],
        ['api_key_id' => 'key_example'], $project + ['api_key_id' => ''], $project + ['api_key_id' => $secret],
        $project + ['api_key_ids' => ['key_example']]] as $invalid) {
        file_put_contents($config, json_encode($invalid));
        $check('invalid');
    }
    expect(!$requests && !is_file($cache), 'Invalid settings must never perform a request or cache data');
    exit('ok');
}
file_put_contents($config, json_encode($filters));
file_put_contents($home . '/openai-admin.key', $secret . "\n");
$pages[] = $page([$bucket($oldest, []), $bucket($today - 86400, [$item($filters, 0.05, 'gpt-4.1')])], 'cursor+=&');
$pages[] = $page([$bucket($today, [
    $item($filters, 0.01, 'gpt-6-luna'), $item($filters, 0.0042, 'gpt-6-luna'),
    ['line_item' => 'gpt-image-2.6-flare, output_tokens'] + $item($filters, 0.6, null),
    $item($filters, -0.02, null), $item($filters, 0.001, 'ft:private')
])]);
$initial = $check('ok');
$todayKey = gmdate('Y-m-d', $today);
$oldestKey = gmdate('Y-m-d', $oldest);
expect(count($requests) === 2 && $initial['filteredByKey'], 'Pagination and key filtering');
expect($initial['syncedAt'] === '2027-01-15T01:00:00Z' && count($initial['days']) === 3, 'Only known buckets');
expect($initial['days'][$oldestKey]['usd'] == 0, 'Confirmed empty day');
expect($initial['days'][$todayKey] === ['usd' => 0.5952, 'models' => [
    ['model' => 'gpt-6-luna', 'usd' => 0.0142], ['model' => 'gpt-image-2.6-flare', 'usd' => 0.6],
    ['model' => null, 'usd' => -0.019]
]], 'Use reported amount, include credits and preserve unattributed charges');

if ($scenario === 'reconciliation') {
    [$query, $credential, $timeout] = $requests[0];
    expect($credential && $timeout > 0 && $timeout <= 15000, 'Private authorization and bounded timeout');
    expect(str_contains($query, "start_time=$oldest&end_time=$now&bucket_width=1d&limit=90"), 'Initial 90 days');
    expect(str_contains($query, 'project_ids=proj_example&api_key_ids=key_example'), 'Explicit filters');
    expect(str_contains($query, 'group_by=line_item&group_by=project_id&group_by=api_key_id'), 'Group and verify filters');
    expect($requests[1][0] === $query . '&page=cursor%2B%3D%26', 'Same query for every page');
    $now += 59;
    $check('ok', true);
    $now += 3540;
    $check('ok');
    expect(count($requests) === 2, 'Manual and automatic cooldowns');
    $now++;
    $pages[] = $page([$bucket($today, [$item($filters, 0.2, 'gpt-4.1')])]);
    $updated = $check('ok');
    expect(str_contains($requests[2][0], 'start_time=' . ($today - 2 * 86400)), 'Hourly refresh revisits recent days');
    expect($updated['days'][$todayKey]['usd'] === 0.2 && count($updated['days']) === 3, 'Replace adjusted day without double-counting');
    $now = $today + 86400 - 5;
    $pages[] = $page([$bucket($today, [])]);
    expect($check('ok', true)['days'][$todayKey]['usd'] == 0, 'Manual refresh accepts corrected zero');
    $now += 12;
    $pages[] = $page([$bucket($today - 86400, [$item($filters, 0.083, 'gpt-4.1')])]);
    $days = $check('ok')['days'];
    expect(str_contains($requests[4][0], 'start_time=' . ($oldest + 86400)), 'New UTC day forces a full reconciliation');
    expect(!isset($days[$oldestKey]) && $days['2027-01-14']['usd'] === 0.083, 'Prune expired days');
    file_put_contents($config, json_encode($project));
    $pages[] = $page([$bucket($today, [$item($project, 0.39, 'gpt-4.1')])]);
    $report = $check('ok');
    expect(!$report['filteredByKey'] && count($report['days']) === 1 && !str_contains($requests[5][0], 'api_key_id'), 'Scope change invalidates prior data');
    unlink($home . '/openai-admin.key');
    expect(!$check('invalid')['days'], 'Removing credentials hides the cache');
} elseif ($scenario === 'recovery') {
    $now += 3600;
    $lock = fopen($home . '/billing.lock', 'c');
    flock($lock, LOCK_EX);
    expect($check('busy')['days'] == $initial['days'] && count($requests) === 2, 'No concurrent fetch');
    fclose($lock);
    $pages[] = $page([$bucket($today, [])], 'cursor');
    $pages[] = [403, ['error' => 'secret']];
    expect($check('denied')['days'] == $initial['days'], 'Keep last good bill when a later page fails');
    $now += 299;
    $check('denied');
    expect(count($requests) === 4, 'Cooldown after error');
    $now++;
    $pages[] = [429, null];
    $check('limited');
    foreach ([
        [$page([], 'cursor'), $page([], 'cursor')], [[503, ['error' => 'secret']]],
        [$page([$bucket($today, [$item($project, 9.99, null)])])],
        [$page([$bucket($today, [$item(['project_id' => 'proj_other'] + $filters, 10.1, null)])])],
        [$page([$bucket($today, [['amount' => ['currency' => 'eur', 'value' => 1]] + $filters])])],
        [$page([$bucket($today, []), $bucket($today, [])])], [$page([$bucket($today - 91 * 86400, [])])]
    ] as $pages) {
        $now += 61;
        $report = $check('unavailable', true);
        expect($report['syncedAt'] === $initial['syncedAt'] && $report['days'] == $initial['days'], 'Never publish an invalid result');
    }
    $now += 61;
    $report = billingReport($home, true, static fn() => throw new RuntimeException('secret'), $now);
    expect($report['status'] === 'unavailable' && !str_contains(json_encode($report), 'secret'), 'Sanitize transport errors');
    file_put_contents($config, json_encode(['project_id' => 'proj_new']));
    $pages[] = [401, []];
    expect(!$check('denied')['days'], 'No stale data from another project');
} else throw new RuntimeException('Unknown scenario');
echo 'ok';
