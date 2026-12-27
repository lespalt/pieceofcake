<?php
// Validates recipe requests, calls OpenAI and checks results before returning them to the app.
declare(strict_types=1);
require_once __DIR__ . '/fetch.php';
require_once __DIR__ . '/stats.php';
require_once __DIR__ . '/models.php';

function nonblank(mixed $value): bool {
    return is_string($value) && trim($value) !== '';
}

function strings(mixed $lines): bool {
    if (!is_array($lines) || !array_is_list($lines)) return false;
    foreach ($lines as $line) if (!nonblank($line)) return false;
    return true;
}

function recipeMode(array $input): string {
    $mode = $input['mode'] ?? null;
    if (!is_string($mode) || !isset(inferenceTemplates()[$mode])) {
        reply(400, ['error' => 'Invalid recipe mode.']);
    }
    return $mode;
}

// Fill one dynamic slot in a copy of the exact template shown to the admin.
// A callback inserts the value literally, even if a pasted recipe contains
// replacement syntax or a second placeholder. No user data enters the registry.
function fillRecipeTemplate(array $body, string $input): array {
    $slots = 0;
    array_walk_recursive($body, static function (&$value) use ($input, &$slots) {
        if (!is_string($value) || !str_contains($value, '{{')) return;
        $value = preg_replace_callback('/\{\{[a-z_]+\}\}/', static fn() => $input, $value, -1, $count);
        $slots += $count;
    });
    if ($slots !== 1) throw new RuntimeException();
    return $body;
}

function requestData(array $input, ?array &$page): array {
    $mode = recipeMode($input);
    $variants = inferenceTemplates()[$mode];
    $region = $input['region'] ?? 'ca';
    $language = $input['language'] ?? ($region === 'de' ? 'en' : 'fr');
    if (!in_array($region, ['ca','de'], true) || !in_array($language, ['en','fr','de'], true)) reply(400, ['error' => 'Invalid recipe preferences.']);
    $body = $variants[$language] ?? $variants[''] ?? throw new RuntimeException();

    if ($mode === 'cover' || $mode === 'translate') {
        if (!nonblank($input['name'] ?? null) || !strings($input['ingredients'] ?? null) ||
            !strings($input['steps'] ?? null) || ($mode === 'translate' && !isset($input['language']))) {
            reply(400, ['error' => 'Invalid recipe.']);
        }
        $recipe = ['name' => $input['name'], 'ingredients' => $input['ingredients'], 'steps' => $input['steps']];
        if ($mode === 'translate') {
            $length = mb_strlen(implode("\n", array_merge([$recipe['name']], $recipe['ingredients'], $recipe['steps'])));
            if ($length > 16000) reply(413, ['error' => 'Recipe too long.']);
            foreach (['ingredients', 'steps'] as $field) {
                foreach ($recipe[$field] as $i => $line) $recipe[$field][$i] = ['index' => $i, 'text' => $line];
            }
        }
        $value = json_encode($recipe, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        if ($mode === 'cover' && mb_strlen($value) > 16000) reply(413, ['error' => 'Recipe too long.']);
    } elseif ($mode === 'photo') {
        $value = $input['image'] ?? '';
        if (!is_string($value) || strlen($value) > 3400000 ||
            !preg_match('~^data:image/jpeg;base64,/9j/[a-zA-Z0-9+/]*={0,2}$~D', $value)) reply(400, ['error' => 'Invalid image.']);
    } elseif ($mode === 'link') {
        $url = $input['url'] ?? '';
        if (!nonblank($url) || strlen($url) > 4096) throw new PageFailure('INVALID_URL');
        $page = downloadPage(trim($url), microtime(true) + 12);
        $value = $page['text'];
        if (!nonblank($value)) throw new PageFailure('NO_RECIPE');
    } else {
        $value = $input['text'] ?? null;
        if (!nonblank($value) || mb_strlen($value) > 16000) {
            reply(400, ['error' => 'Invalid recipe text.']);
        }
    }
    return [fillRecipeTemplate($body, $value), $language];
}

function askProvider(string $key, array $body, bool $cover, ?array &$usage): array {
    $endpoint = $cover ? 'images/generations' : 'responses';
    $curl = curl_init('https://api.openai.com/v1/' . $endpoint);
    $response = '';
    if (!curl_setopt_array($curl, [
        CURLOPT_POST => true,
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $key, 'Content-Type: application/json'],
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_CONNECTTIMEOUT => 8, CURLOPT_TIMEOUT => $cover ? 110 : 45,
        CURLOPT_WRITEFUNCTION => static function ($ch, $chunk) use (&$response) {
            if (strlen($response) + strlen($chunk) > 8000000) return 0;
            $response .= $chunk;
            return strlen($chunk);
        }
    ]) || curl_exec($curl) === false) throw new RuntimeException();
    $result = json_decode($response, true, 64, JSON_THROW_ON_ERROR);
    // Capture billing details before parsing the recipe. A rejected draft can still be billable.
    $usage = is_array($result['usage'] ?? null) ? $result['usage'] : [];
    $usage['model'] = $result['model'] ?? null;
    $usage['service_tier'] = $result['service_tier'] ?? null;
    if (curl_getinfo($curl, CURLINFO_RESPONSE_CODE) !== 200) throw new RuntimeException();
    if ($cover) {
        $encoded = $result['data'][0]['b64_json'] ?? '';
        $bytes = base64_decode($encoded, true);
        if (!$bytes || strlen($bytes) > 4194304 || !str_starts_with($bytes, "\xff\xd8\xff")
            || !str_ends_with($bytes, "\xff\xd9")) throw new RuntimeException();
        return ['cover' => 'data:image/jpeg;base64,' . $encoded];
    }
    if (($result['status'] ?? '') !== 'completed') throw new RuntimeException();
    foreach ($result['output'] ?? [] as $message) {
        if ($message['type'] !== 'message') continue;
        foreach ($message['content'] as $part) if ($part['type'] === 'output_text' && nonblank($part['text'])) return $part;
    }
    throw new RuntimeException();
}

function translatedRecipe(array $input, array $result): array {
    $invalid = static fn() => reply(502, ['error' => 'Translation mismatch.', 'code' => 'TRANSLATION_MISMATCH']);
    if (!nonblank($result['name'] ?? null)) $invalid();
    $copy = ['name' => trim($result['name'])];
    foreach (['ingredients','steps'] as $field) {
        if (!is_array($result[$field] ?? null) || count($result[$field]) !== count($input[$field])) $invalid();
        $copy[$field] = [];
        foreach ($result[$field] as $row) {
            if (($row['index'] ?? null) !== count($copy[$field]) || !nonblank($row['text'] ?? null)) $invalid();
            $copy[$field][] = trim($row['text']);
        }
    }
    // The browser runs the same tri-lingual measurement check as Vite.
    return $copy;
}

function normalizeDraft(array $result, string $language, ?array $page): array {
    if (!is_string($result['name'] ?? null) || !is_string($result['note'] ?? null) ||
        !is_array($result['ingredients'] ?? null) || !is_array($result['steps'] ?? null)) throw new RuntimeException();
    $draft = ['name' => trim($result['name']), 'note' => trim($result['note']), 'ingredients' => [], 'steps' => []];
    $ingredients = $steps = $used = [];
    foreach ($result['ingredients'] as $i => $line) {
        if (!nonblank($line)) continue;
        $ingredients[$i] = count($draft['ingredients']);
        $draft['ingredients'][] = trim($line);
    }
    foreach ($result['steps'] as $i => $line) {
        if (!nonblank($line)) continue;
        $step = ['text' => trim($line), 'translations' => [$language => trim($line)]];
        $row = $result['stepIngredients'][$i] ?? null;
        if (is_array($row) && count($result['stepIngredients']) === count($result['steps'])) {
            $fresh = [];
            foreach ($row as $idx) {
                if (!is_int($idx) || !isset($ingredients[$idx])) { $fresh = []; break; }
                if (!isset($used[$idx])) $fresh[$idx] = $ingredients[$idx];
            }
            if ($fresh) $step['ingredientIndexes'] = array_values($fresh);
            $used += $fresh;
        }
        $inputs = $result['stepInputs'][$i] ?? null;
        if (is_array($inputs) && count($result['stepInputs']) === count($result['steps'])) {
            $valid = [];
            foreach ($inputs as $idx) if (is_int($idx) && isset($steps[$idx])) $valid[$idx] = $steps[$idx];
            if (!$inputs || $valid) $step['inputSteps'] = array_values($valid);
        }
        $steps[$i] = count($draft['steps']);
        $draft['steps'][] = $step;
    }
    $yield = $result['yield'] ?? '';
    if (!is_string($yield)) throw new RuntimeException();
    $yield = trim($yield);
    if ($page) {
        if (!$draft['name'] || !$draft['ingredients'] || !$draft['steps']) throw new PageFailure('NO_RECIPE');
        $draft['source'] = $page['url'];
        $facts = ['yield' => $yield];
        foreach (['prepMinutes','cookMinutes'] as $field) {
            $value = $result[$field] ?? null;
            if ($value !== null && (!is_int($value) || $value < 0)) throw new RuntimeException();
            $facts[$field] = $value;
        }
        $draft['facts'] = $facts;
        $draft += optionalCover($page);
    } else {
        if (!$draft['name'] && !$draft['ingredients'] && !$draft['steps']) throw new RuntimeException();
        if ($yield !== '') $draft['facts'] = ['yield' => $yield, 'prepMinutes' => null, 'cookMinutes' => null];
    }
    return $draft;
}

function recipe(string $home, string $key, array $input, ?callable $provider = null): never {
    $mode = recipeMode($input);
    $cover = $mode === 'cover';
    set_time_limit(115);
    // Saving a recipe starts background work. Keep the importer available.
    $slot = match ($mode) { 'cover' => 'cover', 'translate' => 'translation', default => 'recipe' };
    $lock = fopen($home . '/' . $slot . '.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) blockedRecipe($home, 'A request of this type is already running.', 'BUSY');
    try {
        $page = null;
        [$body, $language] = requestData($input, $page);
        $body = withSelectedModel($home, $mode, $body);
        $when = time();
        if (!takeSlot($home . '/usage', gmdate('Y-m-d', $when), RECIPE_DAILY_LIMIT)) {
            blockedRecipe($home, 'Daily recipe limit reached.');
        }
        $usage = null;
        $provider ??= askProvider(...);
        trackInference($home, $mode, $when, $usage, $body['model'],
            $body['quality'] ?? null, $body['reasoning']['effort'] ?? null);
        $output = $provider($key, $body, $cover, $usage);
        if ($cover) reply(200, $output);
        $result = json_decode($output['text'], true, 64, JSON_THROW_ON_ERROR);
        if ($mode === 'translate') reply(200, translatedRecipe($input, $result));
        reply(200, normalizeDraft($result, $language, $page));
    } catch (PageFailure $err) {
        $status = ['INVALID_URL'=>400, 'PAGE_TOO_LARGE'=>413, 'PAGE_UNAVAILABLE'=>422, 'NO_RECIPE'=>422];
        reply($status[$err->getMessage()] ?? 422, ['error' => 'Could not read recipe.', 'code' => $err->getMessage()]);
    } catch (Throwable) {
        reply(502, ['error' => 'Recipe assistance unavailable.', 'code' => 'AI_UNAVAILABLE']);
    }
}
