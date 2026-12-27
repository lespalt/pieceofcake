<?php
// Checks hosted recipe cost estimates against offline usage samples and reviewed model IDs.
declare(strict_types=1);
require $argv[1] . '/pricing.php';

function expectCost(bool $ok): void {
    if (!$ok) throw new RuntimeException('Cost check failed on line ' . debug_backtrace()[0]['line']);
}

$plain = ['input_tokens'=>1000, 'output_tokens'=>500];
$ids = file_get_contents($argv[1] . '/model-capabilities.php');
preg_match_all("/case '([^']+)':/", $ids, $matches);
expectCost((bool)$matches[1]);
foreach ($matches[1] as $id) {
    $tokens = costTokens($plain, modelCapabilities($id)['kind'] === 'cover');
    expectCost(estimateUsd($id, $tokens) > 0);
}
expectCost(estimateUsd('gpt-6-luna-2099-12-01', costTokens($plain, false)) === null);
expectCost(estimateUsd('gpt-5.4', costTokens(['input_tokens'=>272001, 'output_tokens'=>100], false))
    === (272001 * 5 + 100 * 22.5) / 1000000);

$text = ['input_tokens'=>12000, 'output_tokens'=>1000,
    'input_tokens_details'=>['cached_tokens'=>4000, 'cache_write_tokens'=>7000,
        'cache_write_tokens_details'=>['ttl_30m_tokens'=>4500, 'ttl_12h_tokens'=>2500]],
    'output_tokens_details'=>['reasoning_tokens'=>400]];
$day = [];
foreach ([$text, $text, null] as $usage) recordInferenceCost($day, 'translate', 'gpt-6-luna', null, 'medium', $usage);
$first = array_values($day['costs'])[0];
expectCost($first['calls'] === 3 && $first['priced'] === 2 && $first['reported'] === 2);
expectCost($first['cached'] === 8000 && $first['cacheWrite'] === 14000 && $first['cacheWrite12h'] === 5000);
expectCost($first['usd'] === 0.003655 && $first['priceDate'] === PRICING_DATE);
expectCost((bool)preg_match('/^\d{4}-\d{2}-\d{2}$/D', PRICING_DATE));
recordInferenceCost($day, 'translate', 'gpt-6-luna', null, 'low', $text);
recordInferenceCost($day, 'link', 'gpt-6-luna', null, 'medium', $text);
recordInferenceCost($day, 'translate', 'gpt-6-sol', null, 'medium', $text);
expectCost(count($day['costs']) === 4 && array_values($day['costs'])[0] === $first);

$image = ['input_tokens'=>100, 'output_tokens'=>1500,
    'input_tokens_details'=>['text_tokens'=>30, 'image_tokens'=>70],
    'output_tokens_details'=>['text_tokens'=>500, 'image_tokens'=>1000]];
$day = [];
recordInferenceCost($day, 'cover', 'gpt-image-2.6-flare', 'low', null, $image);
recordInferenceCost($day, 'cover', 'gpt-image-2.6-flare', 'high', null, $plain);
[$low, $high] = array_values($day['costs']);
expectCost($low['usd'] === 0.03071 && $low['imageInput'] === 70 && $low['imageOutput'] === 1000);
expectCost($high['usd'] === 0.02);
$cachedImage = $plain + ['input_tokens_details'=>['cached_tokens'=>400]];
expectCost(estimateUsd('gpt-image-2.6-flare', costTokens($cachedImage, true)) === 0.0185);
$cachedImage['input_tokens_details']['image_tokens'] = 1000;
expectCost(estimateUsd('gpt-image-2.6-flare', costTokens($cachedImage, true)) === 0.0206);
$cachedImage['input_tokens_details']['image_tokens'] = 500;
expectCost(estimateUsd('gpt-image-2.6-flare', costTokens($cachedImage, true)) === null);

$day = [];
recordInferenceCost($day, 'text', 'gpt-future', null, null, $plain);
recordInferenceCost($day, 'text', 'gpt-6-luna', null, null, $plain + ['service_tier'=>'priority']);
recordInferenceCost($day, 'text', 'gpt-6-luna', null, null, $plain + ['input_tokens_details'=>['cached_tokens'=>1001]]);
foreach ($day['costs'] as $row) expectCost($row['priced'] === 0 && $row['usd'] === 0);
