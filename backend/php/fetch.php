<?php
// Fetches public recipe pages and images and extracts recipe text and cover candidates.
declare(strict_types=1);

class PageFailure extends RuntimeException {}

// Rebuild from a narrow, unambiguous authority before handing a URL to cURL.
// Hostnames only. No numeric IP forms, userinfo, local suffixes or custom ports.
function pageTarget(string $url): array {
    $url = explode('#', $url, 2)[0];
    if (strlen($url) > 8192 || preg_match('/[\x00-\x20\x7f\\\\]/', $url) ||
        !preg_match('~^(https?)://([a-z0-9.-]+)(?::([0-9]+))?([/?].*)?$~iD', $url, $parts)) {
        throw new PageFailure('INVALID_URL');
    }
    $scheme = strtolower($parts[1]);
    $port = $scheme === 'https' ? 443 : 80;
    $host = strtolower($parts[2]);
    if (!filter_var($host, FILTER_VALIDATE_DOMAIN, FILTER_FLAG_HOSTNAME) ||
        !preg_match('/\.[a-z][a-z-]+$/D', $host) ||
        preg_match('/\.(?:localhost|local|localdomain|internal|lan|home|arpa|invalid|onion|test)$/D', $host) ||
        (($parts[3] ?? '') !== '' && $parts[3] !== (string)$port)) throw new PageFailure('INVALID_URL');
    return [$scheme . '://' . $host . ($parts[4] ?? '/'), $host, $port];
}

function publicIPv4(string $ip): bool {
    return (bool)filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4 | FILTER_FLAG_GLOBAL_RANGE)
        && (int)explode('.', $ip)[0] < 224 && $ip !== '168.63.129.16';
}

function downloadPage(string $target, float $until, bool $image = false): array {
    $limit = 4194304;
    for ($hop = 0; $hop <= 4; $hop++) {
        [$url, $host, $port] = pageTarget($target);
        if (microtime(true) >= $until) break;
        // Only use A records, validate every candidate, and connect to just
        // the pinned address. A new handle is used for each redirect.
        $ips = gethostbynamel($host . '.');
        if (!$ips) break;
        foreach ($ips as $ip) if (!publicIPv4($ip)) throw new PageFailure('INVALID_URL');
        $left = (int)(1000 * ($until - microtime(true)));
        if ($left < 1) break;
        $data = '';
        $overflow = false;
        $curl = curl_init($url);
        $ok = curl_setopt_array($curl, [
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS | CURLPROTO_HTTP,
            CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4,
            CURLOPT_RESOLVE => [$host . ':' . $port . ':' . $ips[0]],
            CURLOPT_PROXY => '', CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT_MS => min(4000, $left), CURLOPT_TIMEOUT_MS => $left,
            CURLOPT_ENCODING => '', CURLOPT_USERAGENT => 'PieceOfCake/1.0',
            CURLOPT_MAXFILESIZE => $limit,
            CURLOPT_WRITEFUNCTION => static function ($handle, $chunk) use (&$data, &$overflow, $limit) {
                if (strlen($data) + strlen($chunk) > $limit) {
                    $overflow = true;
                    return 0;
                }
                $data .= $chunk;
                return strlen($chunk);
            }
        ]);
        if (!$ok || curl_exec($curl) === false) {
            if ($overflow || curl_errno($curl) === CURLE_FILESIZE_EXCEEDED) throw new PageFailure('PAGE_TOO_LARGE');
            break;
        }
        $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if (in_array($status, [301, 302, 303, 307, 308], true)) {
            $target = curl_getinfo($curl, CURLINFO_REDIRECT_URL);
            if (!$target) break;
            continue;
        }
        if ($status !== 200 || $data === '') break;
        $header = (string)curl_getinfo($curl, CURLINFO_CONTENT_TYPE);
        $type = strtolower(trim(explode(';', $header)[0]));
        if ($image) {
            if (!in_array($type, ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'], true)
                || (@getimagesizefromstring($data)['mime'] ?? '') !== $type) break;
            return ['cover' => 'data:' . $type . ';base64,' . base64_encode($data)];
        }
        if (!in_array($type, ['text/html', 'application/xhtml+xml'], true)) break;
        if (preg_match('/charset\s*=\s*["\']?([\w-]+)/i', $header, $m)) {
            try { $data = mb_convert_encoding($data, 'UTF-8', $m[1]); }
            catch (ValueError) { break; }
        }
        return ['url' => $url] + recipeExcerpt($data);
    }
    throw new PageFailure('PAGE_UNAVAILABLE');
}

function recipeExcerpt(string $html): array {
    $doc = new DOMDocument();
    $doc->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NONET | LIBXML_NOERROR | LIBXML_NOWARNING | LIBXML_COMPACT);
    $x = new DOMXPath($doc);
    $images = [];
    $text = '';
    // Prefer schema.org data. Never follow external JSON-LD references.
    $walk = static function ($item, int $depth = 0) use (&$walk): ?array {
        if (!is_array($item) || $depth > 14) return null;
        foreach ((array)($item['@type'] ?? []) as $type) {
            if (is_string($type) && preg_match('~(?:^|[/#:])Recipe$~i', $type)
                && (!empty($item['recipeIngredient']) || !empty($item['recipeInstructions']))) return $item;
        }
        foreach ($item as $child) {
            if (is_array($child) && ($found = $walk($child, $depth + 1))) return $found;
        }
        return null;
    };
    foreach ($x->query('//script[contains(@type,"ld+json")]') as $index => $node) {
        if ($index >= 80) break;
        if (strlen($node->textContent) > 524288) continue;
        $item = $walk(json_decode($node->textContent, true, 48));
        if (!$item) continue;
        $fields = array_intersect_key($item, array_flip(['name', 'recipeYield', 'prepTime', 'cookTime',
            'totalTime', 'recipeIngredient', 'recipeInstructions', 'ingredients', 'instructions']));
        $text = json_encode($fields, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        $image = $item['image'] ?? [];
        foreach (is_array($image) && array_is_list($image) ? $image : [$image] as $entry) {
            $images[] = is_string($entry) ? $entry : ($entry['contentUrl'] ?? $entry['url'] ?? '');
        }
        break;
    }
    foreach ($x->query('//meta[@property="og:image" or @name="twitter:image" or @property="og:image:secure_url"]') as $meta) {
        $images[] = $meta->getAttribute('content');
    }
    if ($text === '') {
        foreach ($x->query('//script|//style|//noscript|//template|//nav|//footer|//iframe|//svg|//button|//*[@hidden or @aria-hidden="true"]') as $node) {
            $node->parentNode?->removeChild($node);
        }
        $root = $x->query('//*[@itemtype="https://schema.org/Recipe" or @id="recipe"]')->item(0)
            ?? $x->query('//article')->item(0) ?? $x->query('//main')->item(0) ?? $doc;
        foreach ($x->query('.//text()[normalize-space()]', $root) as $node) {
            $text .= trim(preg_replace('/\s+/', ' ', $node->nodeValue)) . "\n";
            if (strlen($text) > 64000) break;
        }
        if (!preg_match('/ingredients?|ingrédients?|zutaten|instructions?|directions?|méthode|préparation|zubereitung|\d\s*(?:g|ml|tsp|cup|tbsp)\b/iu', $text)) $text = '';
    }
    return ['text' => mb_substr(trim($text), 0, 16000), 'images' => $images];
}

function optionalCover(array $page): array {
    $until = microtime(true) + 6;
    try {
        $base = parse_url($page['url']);
        $origin = $base['scheme'] . '://' . $base['host'];
        $folder = substr($base['path'] ?? '/', 0, strrpos($base['path'] ?? '/', '/') + 1);
        foreach (array_slice($page['images'], 0, 3) as $image) {
            if (!is_string($image) || !$image) continue;
            if (str_starts_with($image, '//')) $image = $base['scheme'] . ':' . $image;
            elseif (str_starts_with($image, '/')) $image = $origin . $image;
            elseif (!preg_match('~^https?://~i', $image)) $image = $origin . $folder . $image;
            try { return downloadPage($image, $until, true); } catch (PageFailure) {}
        }
    } catch (Throwable) { /* A missing cover should never lose a recipe. */ }
    return [];
}
