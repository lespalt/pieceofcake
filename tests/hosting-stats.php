<?php
// Simulates provider outcomes so the hosting tests can inspect recorded usage and statistics.
declare(strict_types=1);
// A temporary private directory and a fixture provider. No network or API key.
[, $home, $action] = $argv;
require $home . '/access.php';
require $home . '/recipe.php';
function readJson(string $file): array {
    return json_decode(file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);
}
function reply(int $status, array $data): never {
    http_response_code($status);
    echo $status;
    exit;
}

if ($action === 'snapshot') exit(json_encode(statsSnapshot($home), JSON_THROW_ON_ERROR));
if (in_array($action, ['text','translate','cover','invalid-recipe','search'], true)) {
    $input = ['mode'=>$action, 'name'=>'private recipe', 'ingredients'=>[], 'steps'=>[], 'language'=>'en', 'text'=>'private text'];
    recipe($home, 'secret', $input, static function ($key, $body, $cover, &$usage) {
        if ($cover) throw new RuntimeException('provider failure');
        $usage = ['input_tokens'=>20, 'output_tokens'=>5, 'other'=>'sensitive'];
        if ($body['reasoning']['effort'] === 'low') {
            $usage['model'] = 'gpt-4.1-2025-04-14';
            $usage['input_tokens_details'] = ['cached_tokens'=>8];
        }
        // A valid draft, but missing indexed rows for the translation path.
        return ['text'=>'{"name":"private recipe","ingredients":["private"],"steps":[],"note":""}'];
    });
}
$event = ['page'=>$action === 'view' ? 'recipe' : 'groceries', 'event'=>$action, 'visit'=>$action === 'open'];
if ($action === 'extra') $event = ['event'=>'open', 'private'=>'secret'] + $event;
if ($action === 'page') $event = ['page'=>'recipe/123', 'event'=>'open', 'visit'=>true];
if ($action === 'visit') $event = ['event'=>'open', 'visit'=>1] + $event;
reply(recordPage($home, $event) ? 200 : 503, []);
