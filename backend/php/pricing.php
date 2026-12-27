<?php
// Estimates hosted AI costs from reported tokens and saves daily task and model totals.
declare(strict_types=1);
require_once __DIR__ . '/model-capabilities.php';

// Standard USD per million tokens, checked against the pricing table and individual model pages.
// https://developers.openai.com/api/docs/pricing/
// https://developers.openai.com/api/docs/models/
// https://developers.openai.com/api/docs/guides/prompt-caching/
const PRICING_DATE = '2026-12-27';
const RESPONSE_RATES = [
    // Model                       Input    Cached   Output
    'gpt-4o'                 => [   2.50,   1.25,    10.00],
    'gpt-4o-mini'            => [   0.15,   0.075,    0.60],
    'gpt-4.1'                => [   2.00,   0.50,     8.00],
    'gpt-4.1-mini'           => [   0.40,   0.10,     1.60],
    'gpt-5.1'                => [   1.25,   0.125,   10.00],
    'gpt-5.2'                => [   1.75,   0.175,   14.00],
    'gpt-5.4'                => [   2.50,   0.25,    15.00],
    'gpt-5.4-mini'           => [   0.75,   0.075,    4.50],
    'gpt-5.4-nano'           => [   0.20,   0.02,     1.25],
    'gpt-5.5'                => [   5.00,   0.50,    30.00],
    'gpt-5.5-pro'            => [  30.00,   null,   180.00],
    'gpt-5.6'                => [   5.00,   0.50,    30.00],
    'gpt-5.6-sol'            => [   5.00,   0.50,    30.00],
    'gpt-5.6-luna'           => [   0.20,   0.02,     1.20],
    'gpt-5.6-terra'          => [   2.00,   0.20,    12.00],
    'gpt-6-astra'            => [  10.00,   1.00,    50.00],
    'gpt-6-luna'             => [   0.10,   0.01,     0.50],
    'gpt-6-sol'              => [   2.00,   0.20,    10.00],
    'gpt-6.1-sol'            => [   2.00,   0.10,    10.00],
    'gpt-6.1-terra'          => [   1.00,   0.05,     5.00],
    'gpt-6.2-astra'          => [   8.00,   0.40,    40.00],
    'gpt-6.2-sol'            => [   2.00,   0.10,    10.00],
    'gpt-6.3-astra'          => [   8.00,   0.40,    40.00],
];

function costTokenCount(mixed $n): bool {
    return is_int($n) && $n >= 0 && $n <= 1000000000;
}

// Extract only numeric counters. The two endpoints expose different usage details.
function costTokens(?array $usage, bool $cover): ?array {
    $input = $usage['input_tokens'] ?? null;
    $output = $usage['output_tokens'] ?? null;
    $in = $usage['input_tokens_details'] ?? [];
    $out = $usage['output_tokens_details'] ?? [];
    $cached = $in['cached_tokens'] ?? 0;
    $cacheWrite = $in['cache_write_tokens'] ?? 0;
    $writes = $in['cache_write_tokens_details'] ?? [];
    $cacheWrite12h = $writes['ttl_12h_tokens'] ?? 0;
    // Cover requests have a text prompt and an image result if no finer split is provided.
    $imageInput = $in['image_tokens'] ?? 0;
    $imageOutput = $out['image_tokens'] ?? ($cover ? $output : 0);
    $tokens = compact('input', 'output', 'cached', 'cacheWrite', 'cacheWrite12h', 'imageInput', 'imageOutput');
    foreach ($tokens as $count) if (!costTokenCount($count)) return null;
    if (!is_array($in) || !is_array($out) || !is_array($writes) || $cached + $cacheWrite > $input ||
        $cacheWrite12h > $cacheWrite || $imageInput > $input || $imageOutput > $output ||
        (isset($writes['ttl_30m_tokens']) && $writes['ttl_30m_tokens'] !== $cacheWrite - $cacheWrite12h) ||
        ($cover && isset($in['text_tokens']) && $in['text_tokens'] !== $input - $imageInput) ||
        ($cover && isset($out['text_tokens']) && $out['text_tokens'] !== $output - $imageOutput)) return null;
    return $tokens;
}

// Only known snapshots inherit the published rate of their base model.
function estimateUsd(string $model, array $tokens): ?float {
    if (!modelCapabilities($model)) return null;
    $base = preg_replace('/-\d{4}-\d{2}-\d{2}$/D', '', $model);
    $input = $tokens['input'];
    $cached = $tokens['cached'];
    $write = $tokens['cacheWrite'];
    if (in_array($base, ['gpt-image-2', 'gpt-image-2.5-flare', 'gpt-image-2.5-sunburst',
        'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'], true)) {
        $images = $tokens['imageInput'];
        // A combined cache count for a mixed prompt cannot be assigned to either input rate.
        if ($write || ($cached && $images && $images !== $input)) return null;
        $text = $input - $images;
        $cachedImages = $images ? $cached : 0;
        $cachedText = $cached - $cachedImages;
        $inputCost = ($text - $cachedText) * 5 + $cachedText * 1.25
            + ($images - $cachedImages) * 8 + $cachedImages * 2;
        return ($inputCost + $tokens['imageOutput'] * 30) / 1000000;
    }
    if (!isset(RESPONSE_RATES[$base])) return null;
    [$inRate, $cacheRate, $outRate] = RESPONSE_RATES[$base];
    if ($cached && $cacheRate === null) return null;
    $supportsWrites = str_starts_with($base, 'gpt-5.6') || str_starts_with($base, 'gpt-6');
    if ($write && !$supportsWrites) return null;
    $long = $input > 272000 && ($supportsWrites || in_array($base, ['gpt-5.4', 'gpt-5.5', 'gpt-5.5-pro'], true));
    $extended = $tokens['cacheWrite12h'];
    $ordinary = $input - $cached - $write;
    $inputCost = ($ordinary + ($write - $extended) * 1.25 + $extended * 2.5) * $inRate + $cached * ($cacheRate ?? 0);
    // Reasoning tokens are already part of output_tokens.
    return ($inputCost * ($long ? 2 : 1) + $tokens['output'] * $outRate * ($long ? 1.5 : 1)) / 1000000;
}

function recordInferenceCost(array &$day, string $task, string $model, ?string $quality, ?string $effort, ?array $usage): void {
    $priceDate = PRICING_DATE;
    $key = implode('|', [$task, $model, $quality, $effort, $priceDate]);
    $day['costs'][$key] ??= compact('task', 'model', 'quality', 'effort', 'priceDate') + [
        'calls'=>0, 'reported'=>0, 'priced'=>0, 'usd'=>0, 'input'=>0, 'output'=>0, 'cached'=>0,
        'cacheWrite'=>0, 'cacheWrite12h'=>0, 'imageInput'=>0, 'imageOutput'=>0
    ];
    $row = &$day['costs'][$key];
    $row['calls']++;
    $tokens = costTokens($usage, $task === 'cover');
    if ($tokens === null) return;
    $row['reported']++;
    foreach ($tokens as $name => $count) $row[$name] += $count;
    if (!in_array($usage['service_tier'] ?? 'default', ['default', 'standard'], true)) return;
    $usd = estimateUsd($model, $tokens);
    if ($usd === null) return;
    $row['priced']++;
    // Keep small charges at sub-cent precision and preserve the original rate across releases.
    $row['usd'] = round($row['usd'] + $usd, 12);
}
