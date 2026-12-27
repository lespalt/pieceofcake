<?php
// Checks a temporary PHP release for valid inference templates, URL handling and cookbook storage.
declare(strict_types=1);
// No network access or live credentials. Run against a temporary release.
$dir = $argv[1];
function readJson(string $path): array {
    return json_decode(file_get_contents($path), true, 64, JSON_THROW_ON_ERROR);
}
function reply(int $status, array $response): never {
    throw new Exception('Unexpected HTTP ' . $status);
}
require $dir . '/access.php';
require $dir . '/kitchen.php';
require $dir . '/recipe.php';

function check(bool $result): void {
    if (!$result) throw new Exception('Failed check at line ' . debug_backtrace()[0]['line']);
}

foreach (['127.0.0.1','0.0.0.0','224.1.1.1','169.254.169.254','192.168.10.1','100.64.10.10',
    '10.24.0.1','172.16.0.2','168.63.129.16','::1','::ffff:127.0.0.1'] as $ip) check(!publicIPv4($ip));
check(publicIPv4('8.8.8.8'));
foreach (['http://127.1/', 'https://localhost', 'ftp://example.com/', 'https://[::1]/', 'https://site.test/',
    'https://example.com:81/', 'http://user@example.com/', 'http://example.org\@internal/',
    'https://0x7f000001/','https://foo.internal/', 'https://example.org%2fother/'] as $url) {
    try { pageTarget($url); throw new Exception('Accepted ' . $url); } catch (PageFailure) {}
}
check(pageTarget('https://Example.com:443/a#b') === ['https://example.com/a','example.com',443]);
$page = recipeExcerpt('<html><head><meta property="og:image" content="/fig.jpg"></head><body>
    <script type="application/ld+json">{"@graph":[{"@type":"Recipe","name":"Flan",
    "recipeIngredient":["2 œufs"],"recipeInstructions":["Mélanger."]}]}</script>other</body></html>');
check(str_contains($page['text'], '2 œufs') && !str_contains($page['text'], 'other') && $page['images'] === ['/fig.jpg']);
$plain = recipeExcerpt('<nav>Avoid</nav><main><h1>Rice</h1><p>Ingredients</p><p>1 cup rice</p><p>Cook.</p></main>');
check(str_contains($plain['text'], '1 cup rice') && !str_contains($plain['text'], 'Avoid'));

// Register a future task only in the temporary release. Dispatch, model
// defaults and the read-only prompt catalog must discover it together.
$templates = readJson($dir . '/templates.json');
$future = $templates['text-de'];
$future['instructions'] = 'Future test task.';
$future['input'][0]['content'][0]['text'] = 'Input: {{new_input}}';
$templates['new_task-de'] = $future;
file_put_contents($dir . '/templates.json', json_encode($templates, JSON_THROW_ON_ERROR));
$p = null;
$private = 'fixture $1 {{new_input}}';
[$request] = requestData(['mode'=>'new_task', 'language'=>'de', 'text'=>$private], $p);
check($request['instructions'] === 'Future test task.');
check($request['input'][0]['content'][0]['text'] === 'Input: ' . $private);
check(modelDefaults()['new_task'] === $request['model']);

$draft = ['name'=>'Cake','ingredients'=>['2 eggs'], 'steps'=>['Beat.','Cook.']];
$input = $draft + ['mode'=>'translate', 'language'=>'fr', 'source'=>'sensitive', 'model'=>'bad', 'photo'=>'sensitive'];
$p = null;
[$body] = requestData($input, $p);
check($body['model'] === 'gpt-6-luna' && $body['store'] === false && !isset($body['tools']));
check(!str_contains(json_encode($body), 'sensitive'));
check($body['text']['format']['strict'] && str_contains($body['instructions'], 'Canadian French'));
$rows = json_decode($body['input'][0]['content'][0]['text'], true);
check(translatedRecipe($input, $rows) === $draft);
[$cover] = requestData(['mode'=>'cover'] + $input, $p);
check($cover['n'] === 1 && $cover['quality'] === 'low' && $cover['output_format'] === 'jpeg' &&
    str_contains($cover['prompt'], 'Beat.') && !str_contains($cover['prompt'], 'sensitive'));
[$text] = requestData(['mode'=>'text','text'=>'soup'], $p);
check($text['input'][0]['content'][0]['type'] === 'input_text' && !isset($text['tools']));
[$photo] = requestData(['mode'=>'photo','image'=>'data:image/jpeg;base64,/9j/2Q=='], $p);
check($photo['input'][0]['content'][0]['type'] === 'input_image' && !isset($photo['tools']));
$models = modelDefaults();
check($models['translate'] === $body['model'] && $models['cover'] === $cover['model']);
check($text['reasoning']['effort'] === 'low' && $body['reasoning']['effort'] === 'medium');
check(selectedSettings($dir)['efforts']['new_task'] === 'low');
// The selector intersects the signed-in project's actual pages with the set
// of models that support the application's request types and parameters.
$pages = [];
$options = availableModelOptions(static function ($after) use (&$pages) {
    $pages[] = $after;
    if ($after === null) return [200, ['has_more' => true, 'last_id' => 'gpt-4.1',
        'data' => [['id' => 'gpt-6-luna'], ['id' => 'gpt-6-luna-unverified'], ['id' => 'gpt-4.1']]]];
    return [200, ['data' => [['id' => 'gpt-image-2'], ['id' => 'gpt-6-luna'], ['id' => 'gpt-image-unknown'],
        ['id' => 'gpt-6-luna-healthcare'], ['id' => 'audio'], ['id' => []]]]];
});
check($pages === [null, 'gpt-4.1']);
check($options['text'] === ['gpt-4.1','gpt-6-luna'] && $options['cover'] === ['gpt-image-2']);
check(count((array)$options['capabilities']) === 3);
check($options['capabilities']->{'gpt-4.1'}['efforts'] === []);
check($options['capabilities']->{'gpt-image-2'}['qualities'] === ['auto','low','medium','high']);
check(availableModelOptions(fn($after) => [503, []]) === null);
check(availableModelOptions(fn($after) => [200, ['data'=>[], 'has_more'=>true]]) === null);
check(availableModelOptions(fn($after) => [200, ['data'=>[], 'has_more'=>true, 'last_id'=>'repeat']]) === null);

file_put_contents($dir . '/models.json', json_encode(['translate' => 'gpt-4.1', 'photo' => 'gpt-5.5-pro',
    'cover' => 'gpt-image-2']));
$translated = withSelectedModel($dir, 'translate', $body);
check($translated['model'] === 'gpt-4.1' && !isset($translated['reasoning']));
check(withSelectedModel($dir, 'photo', $photo)['model'] === 'gpt-5.5-pro');
check(withSelectedModel($dir, 'photo', $photo)['reasoning']['effort'] === 'medium');
check(withSelectedModel($dir, 'text', $text) === $text);
check(withSelectedModel($dir, 'cover', $cover)['model'] === 'gpt-image-2');
$configured = selectedSettings($dir);
$configured['efforts']['photo'] = 'high';
$configured['quality'] = 'medium';
saveSettings($dir, $configured);
check(withSelectedModel($dir, 'photo', $photo)['reasoning']['effort'] === 'high');
check(withSelectedModel($dir, 'cover', $cover)['quality'] === 'medium');
$entries = adminPrompts($dir)['prompts'];
check(count($entries) === count($templates));
$catalog = [];
foreach ($entries as $entry) {
    $task = $entry['task'];
    $key = $task . ($entry['language'] === null ? '' : '-' . $entry['language']);
    $catalog[$key] = $entry;
    check($entry['request'] === withSelectedModel($dir, $task, $templates[$key]));
    check($entry['model'] === $entry['request']['model']);
    check($entry['prompt'] === ($entry['request']['instructions'] ?? $entry['request']['prompt']));
}
check(!array_diff_key($templates, $catalog));
check($catalog['new_task-de']['request'] === $future);
check(!isset($catalog['translate-fr']['request']['reasoning']));
check($catalog['photo-fr']['model'] === 'gpt-5.5-pro' && $catalog['text-fr']['model'] === $text['model']);
check($catalog['photo-fr']['request']['reasoning']['effort'] === 'high');
check($catalog['cover']['request']['quality'] === 'medium');
check(fillRecipeTemplate($catalog['translate-fr']['request'], $body['input'][0]['content'][0]['text']) === $translated);
check(fillRecipeTemplate($catalog['cover']['request'], json_encode($draft)) === withSelectedModel($dir, 'cover', $cover));
check(fillRecipeTemplate($catalog['photo-fr']['request'], 'data:image/jpeg;base64,/9j/2Q==') === withSelectedModel($dir, 'photo', $photo));
check(fillRecipeTemplate($catalog['text-fr']['request'], 'soup') === $text);
$serialized = json_encode($entries);
foreach (['sensitive', $private, 'Beat.'] as $literal) check(!str_contains($serialized, $literal));
unlink($dir . '/models.json');
unlink($dir . '/inference.json');
foreach ([$text, $photo] as $request) {
    check(in_array('yield', $request['text']['format']['schema']['required'], true));
    check(str_contains($request['instructions'], 'Never infer servings'));
}
$withYield = normalizeDraft($draft + ['note'=>'', 'yield'=>' 4–6 portions '], 'fr', null);
check($withYield['facts'] === ['yield'=>'4–6 portions', 'prepMinutes'=>null, 'cookMinutes'=>null]);
$noYield = normalizeDraft($draft + ['note'=>'', 'yield'=>''], 'fr', null);
check(!isset($noYield['facts']));
$plainDraft = normalizeDraft($draft + ['note'=>'', 'source'=>'https://example.org/recipe'], 'en', null);
check(!isset($plainDraft['source']) && !isset($plainDraft['cover']));
$parsed = normalizeDraft($draft + ['note'=>'', 'stepIngredients'=>[[0],[0]], 'stepInputs'=>[[],[0]],
    'yield'=>'4 portions', 'cookMinutes'=>15], 'en', ['url'=>'https://example.org/cake','images'=>[]]);
check($parsed['source'] === 'https://example.org/cake' &&
    $parsed['steps'][0]['ingredientIndexes'] === [0] && !isset($parsed['steps'][1]['ingredientIndexes']) &&
    $parsed['steps'][1]['inputSteps'] === [0] && $parsed['facts']['cookMinutes'] === 15);

$limit = $dir . '/limit';
for ($i = 0; $i < 25; $i++) check(takeSlot($limit, '2026-03-20', 25));
check(!takeSlot($limit, '2026-03-20', 25) && takeSlot($limit, '2026-03-21', 25));
$kitchen = json_decode('{"recipes":[{"name":"Eggs","id":"1-2-3","ingredients":[],"steps":[],"swaps":{}}],"groceries":[],"favorites":[],"pantry":[]}');
check(validKitchen($kitchen, $dir));
$kitchen->recipes[0]->photo = '../access.json';
check(!validKitchen($kitchen, $dir));
