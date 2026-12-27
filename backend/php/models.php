<?php
// Manages inference settings, queries the model catalog and prepares the admin prompt viewer.
declare(strict_types=1);
require_once __DIR__ . '/model-capabilities.php';

// All inference dispatch, model settings and prompt inspection share the same
// private, release-specific registry. A bare task key is language independent.
function inferenceTemplates(): array {
    static $registry;
    if (isset($registry)) return $registry;
    $tasks = [];
    foreach (readJson(__DIR__ . '/templates.json') as $key => $body) {
        if (!preg_match('/^([a-z][a-z0-9_-]*?)(?:-([a-z]{2}))?$/D', $key, $parts) ||
            !is_string($body['model'] ?? null) || !is_string($body['instructions'] ?? $body['prompt'] ?? null)) {
            throw new RuntimeException();
        }
        $tasks[$parts[1]][$parts[2] ?? ''] = $body;
    }
    return $registry = $tasks;
}

function modelDefaults(): array {
    $models = [];
    foreach (inferenceTemplates() as $mode => $variants) $models[$mode] = reset($variants)['model'];
    return $models;
}

// Existing task defaults come directly from the same templates dispatched
// by recipe.php. Resolve optional controls against the selected model too.
function supportedLevel(array $levels, mixed $override, string $default): string {
    foreach ([$override, $default, 'medium'] as $level) {
        if (in_array($level, $levels, true)) return $level;
    }
    return $levels[0] ?? '';
}

function modelSettings(array $overrides): array {
    $defaults = modelDefaults();
    $models = array_replace($defaults, array_intersect_key($overrides['models'] ?? [], $defaults));
    $capabilities = [];
    foreach ([...array_values($defaults), ...array_values($models)] as $id) {
        if (!is_string($id) || !preg_match('/^[a-z0-9][a-z0-9._-]{1,99}$/D', $id)) throw new RuntimeException();
        $capabilities[$id] ??= modelCapabilities($id);
    }
    $efforts = $defaultEfforts = [];
    $quality = $defaultQuality = '';
    foreach (inferenceTemplates() as $mode => $variants) {
        $template = reset($variants);
        $support = $capabilities[$models[$mode]];
        $base = $capabilities[$defaults[$mode]];
        if ($mode === 'cover') {
            $defaultQuality = supportedLevel($base['qualities'] ?? [], null, $template['quality']);
            $quality = supportedLevel($support['qualities'] ?? [], $overrides['quality'] ?? null, $defaultQuality);
            continue;
        }
        $level = supportedLevel($base['efforts'] ?? [], null, $template['reasoning']['effort'] ?? 'medium');
        if ($level !== '') $defaultEfforts[$mode] = $level;
        if (!empty($support['efforts'])) {
            $efforts[$mode] = supportedLevel($support['efforts'], $overrides['efforts'][$mode] ?? null, $level);
        }
    }
    return compact('models', 'defaults', 'efforts', 'defaultEfforts', 'quality', 'defaultQuality', 'capabilities');
}

function selectedSettings(string $home): array {
    // Keep the older release's models-only file intact for rollback. Once
    // saved, the new file is authoritative even when all overrides are reset.
    if (is_file($home . '/inference.json')) return modelSettings(readJson($home . '/inference.json'));
    $file = $home . '/models.json';
    return modelSettings(is_file($file) ? ['models' => readJson($file)] : []);
}

function adminPrompts(string $home): array {
    $settings = selectedSettings($home);
    $prompts = [];
    foreach (inferenceTemplates() as $task => $variants) {
        foreach ($variants as $language => $template) {
            $request = withSelectedModel($home, $task, $template, $settings);
            $prompts[] = [
                'task' => $task, 'language' => $language === '' ? null : $language,
                'model' => $request['model'], 'prompt' => $request['instructions'] ?? $request['prompt'],
                'request' => $request
            ];
        }
    }
    return ['prompts' => $prompts];
}

function validModels(array $models, array $current): bool {
    if (count($current) !== count($models)) return false;
    foreach ($current as $mode => $id) {
        $selected = $models[$mode] ?? null;
        if (!is_string($selected)) return false;
        // A legacy ID can be kept as-is while another task is updated. Its
        // optional settings stay disabled until a known model is selected.
        if ($selected === $id) continue;
        $support = modelCapabilities($selected);
        if (!$support || $support['kind'] !== ($mode === 'cover' ? 'cover' : 'text')) return false;
        if ($mode === 'photo' && !$support['vision']) return false;
    }
    return true;
}

// Metadata requests use the server credential and never submit a prompt.
function modelMetadata(string $key, ?string $id = null, ?string $after = null): array {
    if (!$key || !extension_loaded('curl')) return [0, []];
    $url = 'https://api.openai.com/v1/models' . ($id === null ? '' : '/' . rawurlencode($id));
    if ($after !== null) $url .= '?after=' . rawurlencode($after);
    $curl = curl_init($url);
    curl_setopt_array($curl, [
        CURLOPT_HTTPHEADER => ['Authorization: Bearer ' . $key],
        CURLOPT_FOLLOWLOCATION => false, CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 4, CURLOPT_TIMEOUT => 8
    ]);
    $body = curl_exec($curl);
    $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    return [$status, is_string($body) ? (json_decode($body, true) ?? []) : []];
}

function checkModels(string $home, string $key): array {
    $status = [];
    foreach (array_unique(selectedSettings($home)['models']) as $id) {
        [$code, $metadata] = modelMetadata($key, $id);
        $status[$id] = $code === 200 && ($metadata['id'] ?? '') !== $id ? 0 : $code;
    }
    return $status;
}

// The provider lists IDs, not supported parameters or input modalities.
// Only offer known-compatible models returned by this project's catalog.
function availableModelOptions(callable $fetchPage): ?array {
    $options = ['text' => [], 'cover' => [], 'capabilities' => []];
    $after = null;
    $seen = [];
    for ($page = 0; $page < 8; $page++) {
        [$code, $result] = $fetchPage($after);
        if ($code !== 200 || !is_array($result['data'] ?? null)) return null;
        foreach ($result['data'] as $entry) {
            $id = $entry['id'] ?? null;
            if (!is_string($id) || isset($options['capabilities'][$id])) continue;
            $support = modelCapabilities($id);
            if (!$support) continue;
            $options[$support['kind']][] = $id;
            $options['capabilities'][$id] = $support;
        }
        if (empty($result['has_more'])) {
            sort($options['text'], SORT_NATURAL);
            sort($options['cover'], SORT_NATURAL);
            $options['capabilities'] = (object)$options['capabilities'];
            return $options;
        }
        $after = $result['last_id'] ?? null;
        if (!is_string($after) || $after === '' || isset($seen[$after])) return null;
        $seen[$after] = true;
    }
    return null;
}

function modelOptions(string $home, string $key): never {
    if (!takeSlot($home . '/model-options', (string)intdiv(time(), 600), 30)) reply(429, ['error' => 'Check later.']);
    $options = availableModelOptions(static fn($after) => modelMetadata($key, null, $after));
    if (!$options) reply(503, ['error' => 'Model list unavailable.']);
    reply(200, $options);
}

function saveSettings(string $home, array $settings): void {
    $changes = ['models' => array_diff_assoc($settings['models'], $settings['defaults']),
        'efforts' => array_diff_assoc($settings['efforts'], $settings['defaultEfforts'])];
    if ($settings['quality'] !== $settings['defaultQuality']) $changes['quality'] = $settings['quality'];
    $temp = tempnam($home, 'inference-');
    if (!$temp) throw new RuntimeException();
    try {
        $json = json_encode((object)array_filter($changes), JSON_THROW_ON_ERROR);
        if (file_put_contents($temp, $json) !== strlen($json) || !rename($temp, $home . '/inference.json')) {
            throw new RuntimeException();
        }
    } finally {
        if (is_file($temp)) unlink($temp);
    }
}

function manageModels(string $home, string $key, string $method): never {
    $settings = selectedSettings($home);
    if ($method === 'POST') {
        $input = body(4096);
        $requested = $input['models'] ?? null;
        if (array_diff(array_keys($input), ['models','efforts','quality']) ||
            !is_array($requested) || !validModels($requested, $settings['models'])) {
            reply(400, ['error' => 'Invalid model selection.', 'code' => 'INVALID_MODEL']);
        }
        // An older admin tab sends just the model names. Preserve any
        // compatible settings in that case, and validate modern saves exactly.
        if (count($input) === 1) {
            $next = modelSettings($input + $settings);
        } else {
            $next = modelSettings($input);
            $efforts = $input['efforts'] ?? null;
            if (!is_array($efforts) || count($efforts) !== count($next['efforts'])) {
                reply(400, ['error' => 'Invalid reasoning effort.', 'code' => 'INVALID_EFFORT']);
            }
            foreach ($next['efforts'] as $task => $level) {
                if (($efforts[$task] ?? null) !== $level) {
                    reply(400, ['error' => 'Invalid reasoning effort.', 'code' => 'INVALID_EFFORT']);
                }
            }
            if (($input['quality'] ?? null) !== $next['quality']) {
                reply(400, ['error' => 'Invalid image quality.', 'code' => 'INVALID_QUALITY']);
            }
        }
        // Restoring defaults must work even when the provider is unavailable.
        $changes = array_diff_assoc($requested, $settings['defaults']);
        $changed = array_unique(array_diff_assoc($changes, $settings['models']));
        if ($changed && !takeSlot($home . '/model-saves', (string)intdiv(time(), 600), 12)) {
            reply(429, ['error' => 'Check later.']);
        }
        foreach ($changed as $id) {
            [$code, $metadata] = modelMetadata($key, $id);
            if ($code !== 200 || ($metadata['id'] ?? '') !== $id) {
                reply(422, ['error' => 'Model unavailable.', 'code' => 'UNAVAILABLE_MODEL']);
            }
        }
        saveSettings($home, $next);
        if ($next !== $settings) recordAdminEvent($home, 'models', 'admin');
        $settings = $next;
    } elseif ($method !== 'GET') {
        reply(405, ['error' => 'Method not allowed.']);
    }
    $settings['efforts'] = (object)$settings['efforts'];
    $settings['defaultEfforts'] = (object)$settings['defaultEfforts'];
    reply(200, $settings);
}

// The request body may contain untrusted fields. Only server settings choose
// the model and controls, both for real requests and admin previews.
function withSelectedModel(string $home, string $mode, array $body, ?array $settings = null): array {
    $settings ??= selectedSettings($home);
    $body['model'] = $settings['models'][$mode];
    if (isset($settings['efforts'][$mode])) $body['reasoning']['effort'] = $settings['efforts'][$mode];
    else unset($body['reasoning']);
    if ($mode === 'cover' && $settings['quality'] !== '') $body['quality'] = $settings['quality'];
    else unset($body['quality']);
    return $body;
}
