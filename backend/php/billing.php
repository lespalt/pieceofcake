<?php
// Fetches project-scoped OpenAI spending and keeps a private, rolling 90-day billing cache.
declare(strict_types=1);

// Keep the reporting credential separate from the key used to run recipe requests.
function billingPage(string $query, #[SensitiveParameter] string $key, int $timeoutMs): array {
    $curl = curl_init('https://api.openai.com/v1/organization/costs?' . $query);
    $response = '';
    if (!curl_setopt_array($curl, [
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $key, 'Accept: application/json'],
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT_MS => 3500, CURLOPT_TIMEOUT_MS => $timeoutMs,
        CURLOPT_WRITEFUNCTION => static function ($ch, $chunk) use (&$response) {
            if (strlen($response) + strlen($chunk) > 4000000) return 0;
            $response .= $chunk;
            return strlen($chunk);
        }
    ]) || curl_exec($curl) === false) throw new RuntimeException();
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    return [$status, $status === 200 ? json_decode($response, true, 32, JSON_THROW_ON_ERROR) : null];
}

// A billed model can differ from the API model. Keep unmapped charges in the total.
// Never publish raw line items, fine-tuning IDs, provider errors or account identifiers.
function billingModel(array $item): string {
    $model = $item['model'] ?? null;
    if ($model === null && is_string($item['line_item'] ?? null)) {
        $parts = explode(',', $item['line_item'], 2);
        if (count($parts) === 2) $model = trim($parts[0]);
    }
    return is_string($model) && preg_match('/^(?:gpt|chatgpt|o[0-9]+|codex|dall-e|sora|whisper|text|tts|omni)(?:-[a-zA-Z0-9._-]{1,100})?$/D', $model)
        ? $model : '';
}

function billingDay(array $items, array $filters): array {
    if (!array_is_list($items)) throw new RuntimeException();
    $amounts = [];
    foreach ($items as $item) {
        // Request the IDs as grouping fields too, so no broader result can be counted.
        foreach ($filters as $field => $id) {
            if (($item[$field] ?? null) !== $id) throw new RuntimeException();
        }
        $amount = $item['amount'] ?? null;
        $usd = $amount['value'] ?? null;
        if (($amount['currency'] ?? null) !== 'usd' || (!is_int($usd) && !is_float($usd)) ||
            !is_finite($usd)) throw new RuntimeException();
        $model = billingModel($item);
        $amounts[$model] = ($amounts[$model] ?? 0) + $usd;
    }
    $models = [];
    foreach ($amounts as $model => $usd) $models[] = ['model' => $model ?: null, 'usd' => round($usd, 12)];
    return ['usd' => round(array_sum($amounts), 12), 'models' => $models];
}

// https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs
// Pages are sequences of daily UTC buckets. Only an explicit empty bucket counts as zero.
function billingFetch(array $filters, #[SensitiveParameter] string $key, int $start, int $end, callable $fetch): array {
    $query = http_build_query(['start_time' => $start, 'end_time' => $end, 'bucket_width' => '1d', 'limit' => 90,
        'project_ids' => $filters['project_id'], 'api_key_ids' => $filters['api_key_id'] ?? null],
        '', '&', PHP_QUERY_RFC3986) . '&group_by=line_item&group_by=project_id';
    if (isset($filters['api_key_id'])) $query .= '&group_by=api_key_id';
    $deadline = microtime(true) + 15;
    $days = $cursors = [];
    $page = '';
    for ($i = 0; $i < 8; $i++) {
        $timeout = (int)(1000 * ($deadline - microtime(true)));
        if ($timeout <= 0) break;
        [$status, $result] = $fetch($query . $page, $key, $timeout);
        if ($status !== 200) return [match ($status) {
            401, 403 => 'denied', 400, 422 => 'invalid', 429 => 'limited', default => 'unavailable'
        }, []];
        if (!is_bool($result['has_more'] ?? null) || !is_array($result['data'] ?? null) ||
            !array_is_list($result['data'])) throw new RuntimeException();
        foreach ($result['data'] as $bucket) {
            $time = $bucket['start_time'] ?? null;
            $until = $bucket['end_time'] ?? null;
            if (!is_int($time) || $time % 86400 !== 0 || $time < $start || $time >= $end ||
                !is_int($until) || $until <= $time || $until > $time + 86400 ||
                !is_array($bucket['results'] ?? null)) throw new RuntimeException();
            $date = gmdate('Y-m-d', $time);
            if (isset($days[$date])) throw new RuntimeException();
            $days[$date] = billingDay($bucket['results'], $filters);
        }
        if (!$result['has_more']) return ['ok', $days];
        $cursor = $result['next_page'] ?? null;
        if (!is_string($cursor) || $cursor === '' || strlen($cursor) > 4096 || isset($cursors[$cursor])) break;
        $cursors[$cursor] = true;
        $page = '&page=' . rawurlencode($cursor);
    }
    throw new RuntimeException();
}

function billingReport(string $home, bool $refresh = false, ?callable $fetch = null, ?int $now = null): array {
    $now ??= time();
    $today = $now - $now % 86400;
    $oldest = $today - 89 * 86400;
    $keyFile = $home . '/openai-admin.key';
    $configFile = $home . '/openai-costs.json';
    $file = $home . '/billing-cache.json';
    $answer = ['status' => 'unconfigured', 'syncedAt' => null, 'days' => (object)[], 'filteredByKey' => false];
    if (!is_file($keyFile) && !is_file($configFile)) return $answer;
    $answer['status'] = 'invalid';
    $lock = null;
    try {
        $key = trim((string)@file_get_contents($keyFile));
        $filters = json_decode((string)@file_get_contents($configFile), true, 8, JSON_THROW_ON_ERROR);
        if (!preg_match('/^sk-admin-[a-zA-Z0-9_-]{20,}$/D', $key) || !is_array($filters) ||
            array_diff(array_keys($filters), ['project_id', 'api_key_id']) ||
            !preg_match('/^proj_[a-zA-Z0-9_-]+$/D', $filters['project_id'] ?? '')) return $answer;
        if (array_key_exists('api_key_id', $filters)) {
            if (!preg_match('/^key_[a-zA-Z0-9_-]+$/D', $filters['api_key_id'])) return $answer;
            $answer['filteredByKey'] = true;
        }
        $answer['status'] = 'unavailable';
        $scope = hash('sha256', implode("\n", [$key, $filters['project_id'], $filters['api_key_id'] ?? '']));
        $lock = @fopen($home . '/billing.lock', 'c');
        $locked = $lock && flock($lock, LOCK_EX | LOCK_NB);
        $cache = is_file($file) ? json_decode((string)@file_get_contents($file), true) : null;
        if (($cache['scope'] ?? null) !== $scope) $cache = null;
        $synced = $cache['synced'] ?? 0;
        $days = array_filter($cache['days'] ?? [], static fn($date) =>
            $date >= gmdate('Y-m-d', $oldest) && $date <= gmdate('Y-m-d', $today), ARRAY_FILTER_USE_KEY);
        $answer['syncedAt'] = $synced ? gmdate('Y-m-d\TH:i:s\Z', $synced) : null;
        $answer['days'] = (object)$days;
        if (!$lock) return $answer;
        if (!$locked) return ['status' => 'busy'] + $answer;

        // A daily scan catches late adjustments and missed days. Within that day
        // automatically revisit the three latest buckets at most once an hour.
        $lastStatus = $cache['status'] ?? 'unavailable';
        $age = $now - ($cache['attempt'] ?? 0);
        $interval = $refresh ? 60 : ($lastStatus !== 'ok' ? 300 : ($synced < $today ? 0 : 3600));
        if ($age >= 0 && $age < $interval) return ['status' => $lastStatus] + $answer;
        $start = $refresh || $synced < $today ? $oldest : $today - 2 * 86400;
        try {
            [$status, $recent] = billingFetch($filters, $key, $start, $now, $fetch ?? billingPage(...));
        } catch (Throwable) {
            $status = 'unavailable';
        }
        if ($status === 'ok') {
            $synced = $now;
            $days = $recent + $days;
            ksort($days);
        }
        $json = json_encode(['scope' => $scope, 'attempt' => $now, 'status' => $status,
            'synced' => $synced, 'days' => $days], JSON_THROW_ON_ERROR);
        if (@file_put_contents($file . '.tmp', $json) !== strlen($json) || !@rename($file . '.tmp', $file)) return $answer;
        return ['status' => $status, 'syncedAt' => $synced ? gmdate('Y-m-d\TH:i:s\Z', $synced) : null,
            'days' => (object)$days, 'filteredByKey' => $answer['filteredByKey']];
    } catch (Throwable) {
        return $answer;
    } finally {
        if ($lock) fclose($lock);
    }
}
