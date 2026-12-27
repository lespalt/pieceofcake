<?php
// Handles sign-in, member accounts, sessions and rate limits for the hosted site.
declare(strict_types=1);
require_once __DIR__ . '/audit.php';

// Hold the lock only while changing a counter. Never hold it while waiting on
// OpenAI. A malformed counter file stops further usage instead of resetting it.
function takeSlot(string $file, string $window, int $max): bool {
    $lock = fopen($file . '.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException();
    try {
        $previous = is_file($file) ? readJson($file) : [];
        $used = ($previous['window'] ?? '') === $window ? $previous['count'] : 0;
        if (!is_int($used) || $used >= $max) return false;
        $data = json_encode(['window' => $window, 'count' => $used + 1], JSON_THROW_ON_ERROR);
        if (file_put_contents($file . '.tmp', $data) !== strlen($data) ||
            !rename($file . '.tmp', $file)) throw new RuntimeException();
        return true;
    } finally {
        fclose($lock);
    }
}

function memberUsername(mixed $name): bool {
    return is_string($name) && preg_match('/^[a-z][a-z0-9._-]{1,31}$/D', $name) === 1 &&
        $name !== 'admin';
}

function validCredential(mixed $record): bool {
    return is_string($record['salt'] ?? null) && $record['salt'] !== '' &&
        is_string($record['hash'] ?? null) && preg_match('/^[a-f0-9]{64}$/D', $record['hash']) === 1;
}

function memberId(mixed $id): bool {
    return is_string($id) && preg_match('/^[a-f0-9]{32}$/D', $id) === 1;
}

function memberRecords(string $file): array {
    $members = readJson($file);
    $ids = [];
    foreach ($members as $username => $record) {
        if (!memberUsername($username) || !validCredential($record) || !memberId($record['id'] ?? null) ||
            isset($ids[$record['id']])) throw new RuntimeException();
        $ids[$record['id']] = true;
    }
    return $members;
}

function writeMembers(string $file, array $members): void {
    $json = json_encode((object)$members, JSON_THROW_ON_ERROR);
    if (file_put_contents($file . '.tmp', $json) !== strlen($json) ||
        !rename($file . '.tmp', $file)) throw new RuntimeException();
}

function newMemberId(string $users): string {
    $id = bin2hex(random_bytes(16));
    if (!mkdir($users . '/' . $id, 0700) || !mkdir($users . '/' . $id . '/photos', 0700)) {
        throw new RuntimeException();
    }
    return $id;
}

// Only the first upgrade reads legacy credentials. Publish the entire new
// directory atomically so a failed copy cannot expose a partial cookbook.
// The original files stay untouched as a backup. Never fall back to them
// once users/ exists, even after the last account has been removed.
function initializeMembers(string $home): void {
    $users = $home . '/users';
    if (is_dir($users)) return;
    $lock = fopen($home . '/members.json.lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException();
    try {
        clearstatcache();
        if (is_dir($users)) return;
        $old = is_file($home . '/members.json') ? readJson($home . '/members.json') : [];
        if (isset($old['household'])) throw new RuntimeException();
        if (is_file($home . '/access.json')) {
            $old['household'] = readJson($home . '/access.json');
        } elseif (is_file($home . '/kitchen.json')) {
            // A legacy cookbook without a valid owner needs manual recovery.
            throw new RuntimeException();
        }
        $stage = $home . '/users.pending';
        if (!is_dir($stage) && !mkdir($stage, 0700)) throw new RuntimeException();
        $index = $stage . '/members.json';
        $pending = is_file($index) ? memberRecords($index) : [];
        $members = [];
        foreach ($old as $name => $record) {
            if (!memberUsername($name) || !validCredential($record)) throw new RuntimeException();
            $id = $pending[$name]['id'] ?? newMemberId($stage);
            $members[$name] = ['id' => $id, 'salt' => $record['salt'], 'hash' => $record['hash']];
        }
        writeMembers($index, $members);
        if (isset($members['household'])) {
            require_once __DIR__ . '/kitchen.php';
            copyLegacyKitchen($home, $stage . '/' . $members['household']['id']);
        }
        if (!rename($stage, $users)) throw new RuntimeException();
        if ($old) recordAdminEvent($home, 'migration', null);
    } finally {
        fclose($lock);
    }
}

function readMembers(string $home): array {
    initializeMembers($home);
    return memberRecords($home . '/users/members.json');
}

// A member cannot change its role. Only the separate admin credential can
// grant administrative access, and it has no cookbook identifier.
function accountRecord(string $home, string $username): ?array {
    $admin = false;
    if ($username === 'admin') {
        if (!is_file($home . '/admin.json')) return null;
        $credential = readJson($home . '/admin.json');
        $admin = true;
    } elseif (memberUsername($username)) {
        $credential = readMembers($home)[$username] ?? null;
    } else {
        return null;
    }
    if (!validCredential($credential)) return null;
    return ['username' => $username, 'admin' => $admin, 'id' => $admin ? null : $credential['id'],
        'salt' => $credential['salt'], 'hash' => $credential['hash']];
}

function accountHash(string $password, string $salt): string {
    return hash_pbkdf2('sha256', $password, $salt, 600000, 64);
}

function manageAccounts(string $home, string $method): never {
    if ($method === 'GET') {
        $members = readMembers($home);
    } elseif ($method === 'POST') {
        $input = body(4096);
        $action = $input['action'] ?? null;
        $username = $input['username'] ?? null;
        if (!memberUsername($username)) {
            reply(400, ['error' => 'Choose another username.', 'code' => 'INVALID_USERNAME']);
        }
        $removing = $action === 'remove';
        $fields = $removing ? ['action', 'username'] : ['action', 'username', 'password'];
        if (!in_array($action, ['create', 'reset', 'remove'], true) || array_diff(array_keys($input), $fields)) {
            reply(400, ['error' => 'Invalid account change.']);
        }
        if (!$removing) {
            $password = $input['password'] ?? null;
            if (!is_string($password) || !preg_match('/^[^\r\n]{12,200}$/uD', $password) || !preg_match('/\S/u', $password)) {
                reply(400, ['error' => 'Use a password of 12 to 200 characters.', 'code' => 'INVALID_PASSWORD']);
            }
            // A fresh salt also revokes existing sessions on reset or recreation.
            $salt = bin2hex(random_bytes(20));
            $record = ['salt' => $salt, 'hash' => accountHash($password, $salt)];
        }
        initializeMembers($home);
        $file = $home . '/users/members.json';
        $lock = fopen($file . '.lock', 'c');
        if (!$lock || !flock($lock, LOCK_EX)) throw new RuntimeException();
        try {
            $members = readMembers($home);
            if ($action === 'create' && isset($members[$username])) {
                reply(409, ['error' => 'Username already in use.', 'code' => 'DUPLICATE']);
            }
            if ($action !== 'create' && !isset($members[$username])) {
                reply(404, ['error' => 'Account not found.', 'code' => 'NOT_FOUND']);
            }
            // Removal retires the directory. Reusing the name never grants
            // the new account access to the previous account's data.
            if ($removing) unset($members[$username]);
            else {
                $record['id'] = $action === 'reset' ? $members[$username]['id'] : newMemberId($home . '/users');
                $members[$username] = $record;
            }
            writeMembers($file, $members);
        } finally {
            fclose($lock);
        }
        recordAdminEvent($home, $action, $username);
    } else {
        reply(405, ['error' => 'Method not allowed.']);
    }
    $names = array_keys($members);
    sort($names, SORT_STRING);
    reply(200, ['members' => $names]);
}

function loginPage(?string $failedName = null): never {
    header('Content-Type: text/html; charset=utf-8');
    // The preference cookie affects only the wording on this public form.
    [$lang, $title, $username, $password, $failure] = match ($_COOKIE['CakeLanguage'] ?? '') {
        'fr' => ['fr-CA', 'Se connecter', 'Nom d’utilisateur', 'Mot de passe',
            'Vérifiez votre nom d’utilisateur et votre mot de passe.'],
        'de' => ['de', 'Anmelden', 'Benutzername', 'Passwort', 'Bitte überprüfe Benutzername und Passwort.'],
        default => ['en', 'Sign in', 'Username', 'Password', 'Check your username and password and try again.']
    };
    $error = $failedName === null ? '' : '<p role="alert">' . $failure . '</p>';
    $name = htmlspecialchars($failedName ?? '', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    $cake = file_get_contents(__DIR__ . '/cake.svg');
    $cakeIcon = base64_encode($cake);
    echo <<<HTML
    <!doctype html>
    <html lang="$lang"><head>
      <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
      <title>$title · Piece of Cake</title>
      <meta name="apple-mobile-web-app-title" content="Piece of Cake">
      <link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">
      <link rel="manifest" href="./manifest.webmanifest">
      <link rel="icon" href="data:image/svg+xml;base64,$cakeIcon">
      <style>
        *{box-sizing:border-box}
        body{margin:0;min-height:100svh;display:grid;place-items:center;background:#fffcf7;color:#30241e;font:16px/1.5 system-ui,sans-serif}
        main{width:min(380px,88%);margin:2rem auto 6vh}
        svg{display:block;width:68px;margin:auto}
        h1{font:700 clamp(2.2rem,10vw,3rem)/1.2 Georgia,serif;text-align:center;letter-spacing:-.05em;margin:16px 0 36px}
        label,button{font-weight:600}
        input,button{font:inherit;width:100%;padding:13px 16px}
        input{border:1px solid #cfc0b6;border-radius:12px;background:white;margin:7px 0 20px}
        button{border:0;border-radius:40px;background:#c83d21;color:white;cursor:pointer;font-weight:650}
        button:hover{background:#ac301a} :focus-visible{outline:3px solid #c83d21;outline-offset:3px}
        p{font-size:.92rem;margin:0 0 18px}
        [role=alert]{color:#ae3017}
      </style>
    </head><body><main>
      $cake
      <h1>Piece of Cake</h1>
      <form method="post" action="./login">
        <label for="username">$username</label>
        <input type="text" name="username" id="username" autocomplete="username" autocapitalize="none"
          autocorrect="off" spellcheck="false" maxlength="32" required value="$name">
        <label for="password">$password</label>
        <input type="password" name="password" id="password" autocomplete="current-password" maxlength="200" required>
        $error
        <button>$title</button>
      </form>
    </main></body></html>
    HTML;
    exit;
}

function sessionAccount(string $home, array $session): ?array {
    if (!is_int($session['expires'] ?? null) || $session['expires'] <= time()) return null;
    $username = $session['username'] ?? null;
    if (!is_string($username)) return null;
    $account = accountRecord($home, $username);
    if (!$account || ($session['version'] ?? null) !== $account['salt']) return null;
    return ['username' => $account['username'], 'admin' => $account['admin'], 'id' => $account['id']];
}

function authorize(string $home, string $path, string $method): array {
    $duration = 30 * 86400;
    session_name('PieceOfCake');
    session_save_path($home . '/sessions');
    session_cache_limiter('');
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    ini_set('session.gc_maxlifetime', (string)$duration);
    $cookie = ['path' => BASE, 'secure' => true, 'httponly' => true, 'samesite' => 'Lax'];
    session_set_cookie_params($cookie + ['lifetime' => $duration]);
    if ($path === 'login' && $method === 'POST') {
        $address = hash('sha256', $_SERVER['REMOTE_ADDR']);
        if (!takeSlot($home . '/sessions/login-' . substr($address, 0, 3), (string)intdiv(time(), 600), 15)) {
            reply(429, ['error' => 'Too many attempts. Try again in ten minutes.']);
        }
        $name = $_POST['username'] ?? '';
        $name = is_string($name) ? strtolower(trim($name)) : null;
        $account = $name === null ? null : accountRecord($home, $name);
        $password = $_POST['password'] ?? '';
        // Unknown usernames do the same password work and return the same error.
        if (!is_string($password) || strlen($password) > 800 ||
            !hash_equals($account['hash'] ?? str_repeat('0', 64),
                accountHash($password, $account['salt'] ?? bin2hex(random_bytes(20)))) || !$account) {
            recordAdminEvent($home, 'login-failed', null);
            http_response_code(401);
            loginPage($name !== null && strlen($name) <= 32 ? $name : '');
        }
        if ($account['admin']) $duration = 3600;
        session_set_cookie_params($cookie + ['lifetime' => $duration]);
        if (!session_start() || !session_regenerate_id(true)) throw new RuntimeException();
        $_SESSION = ['username' => $account['username'], 'expires' => time() + $duration, 'version' => $account['salt']];
        session_write_close();
        recordAdminEvent($home, 'login', $account['username']);
        header('Location: ' . BASE, true, 303);
        exit;
    }
    if (isset($_COOKIE[session_name()]) && session_start()) {
        $active = sessionAccount($home, $_SESSION);
        if ($path === 'logout' && $method === 'POST') {
            session_destroy();
            if ($active) recordAdminEvent($home, 'logout', $active['username']);
            setcookie(session_name(), '', $cookie + ['expires' => 1]);
            header('Location: ' . BASE, true, 303);
            exit;
        }
        session_write_close();
        if ($active) return $active;
    }
    if ($path === '' && $method === 'GET') loginPage();
    reply(401, ['error' => 'Please sign in.']);
}
