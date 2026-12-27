<?php
// Serves the admin cost dashboard and keeps a site-wide monthly spending warning in USD.
declare(strict_types=1);

function startCostDay(string $home): void {
    // A missing day before this installation is unknown, not a day of zero spending.
    $start = $home . '/costs-started';
    if (!is_file($start)) {
        $marker = @fopen($start, 'x');
        if ($marker) fclose($marker);
    }
    // On PHP-FPM, let the first session of the day update billing after the response.
    // Other servers catch up when an administrator opens Costs.
    if (!function_exists('fastcgi_finish_request') || !is_file($home . '/openai-admin.key') ||
        !is_file($home . '/openai-costs.json') ||
        @filemtime($home . '/billing-cache.json') >= intdiv(time(), 86400) * 86400) return;
    register_shutdown_function(static function () use ($home) {
        if (!fastcgi_finish_request()) return;
        try {
            require_once __DIR__ . '/billing.php';
            billingReport($home);
        } catch (Throwable) {
            // A reporting outage must never affect account access.
        }
    });
}

function costBudget(string $home, ?array $change = null): ?int {
    $file = $home . '/cost-warning.json';
    if ($change === null) {
        if (!is_file($file)) return null;
        $saved = json_decode((string)@file_get_contents($file), true);
        $cents = $saved['cents'] ?? null;
        return is_int($cents) && $cents > 0 && $cents <= 99999999 ? $cents : null;
    }
    $cents = $change['cents'] ?? null;
    if (count($change) !== 2 || !array_key_exists('cents', $change) ||
        ($cents !== null && (!is_int($cents) || $cents < 1 || $cents > 99999999))) {
        reply(400, ['error' => 'Invalid cost warning.']);
    }
    $temp = $file . '.' . bin2hex(random_bytes(8));
    $text = json_encode(['cents' => $cents], JSON_THROW_ON_ERROR);
    if (@file_put_contents($temp, $text) !== strlen($text) || !@rename($temp, $file)) {
        @unlink($temp);
        reply(503, ['error' => 'Unable to save cost warning.']);
    }
    return $cents;
}

function adminCosts(string $home, string $method): never {
    $refresh = false;
    if ($method === 'POST') {
        $change = body(256);
        if (($change['action'] ?? '') === 'warning') reply(200, ['budgetCents' => costBudget($home, $change)]);
        if ($change !== ['action' => 'refresh']) reply(400, ['error' => 'Unknown cost action.']);
        $refresh = true;
    } elseif ($method !== 'GET') {
        reply(405, ['error' => 'Method not allowed.']);
    }
    require_once __DIR__ . '/stats.php';
    require_once __DIR__ . '/billing.php';
    $now = time();
    $today = gmdate('Y-m-d', $now);
    $since = gmdate('Y-m-d', @filemtime($home . '/costs-started') ?: $now);
    $estimates = [];
    foreach (statsHistory($home, $now)['days'] as $date => $day) {
        $groups = array_values($day['costs'] ?? []);
        $added = $day['recipesAdded'] ?? 0;
        if ($groups || $added) $since = min($since, $date);
        $calls = 0;
        foreach ($day['ai'] ?? [] as $row) $calls += $row['ok'] + $row['failed'];
        if ($calls || $groups || $added) {
            $estimates[$date] = ['groups' => $groups, 'recipes' => $added,
                'legacy' => max(0, $calls - array_sum(array_column($groups, 'calls')))];
        }
    }
    try {
        $billing = billingReport($home, $refresh);
    } catch (Throwable) {
        $billing = ['status'=>'unavailable', 'syncedAt'=>null, 'days'=>(object)[], 'filteredByKey'=>false];
    }
    reply(200, ['today' => $today, 'since' => $since, 'priceDate' => PRICING_DATE, 'estimates' => (object)$estimates,
        'billing' => $billing, 'budgetCents' => costBudget($home)]);
}
