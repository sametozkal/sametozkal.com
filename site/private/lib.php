<?php
// Ortak yardımcılar. Bu klasör (private/) web'den erişime kapalıdır.
declare(strict_types=1);

define('ROOT', dirname(__DIR__));
define('PRIV', __DIR__);
define('DATA_FILE', ROOT . '/data/site.json');
define('CONFIG_FILE', PRIV . '/config.php');
define('SETUP_TOKEN_FILE', PRIV . '/setup-token.txt');
define('ATTEMPTS_FILE', PRIV . '/login-attempts.json');
define('MESSAGES_FILE', PRIV . '/messages.json');
define('BACKUP_DIR', PRIV . '/backups');

function start_session(): void {
    if (session_status() === PHP_SESSION_ACTIVE) return;
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    session_name('so_admin');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $https,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    session_start();
}

function json_out($data, int $code = 200): void {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function fail(string $msg, int $code = 400): void {
    json_out(['ok' => false, 'error' => $msg], $code);
}

function read_json_file(string $file, $default) {
    if (!is_file($file)) return $default;
    $raw = file_get_contents($file);
    $data = json_decode((string)$raw, true);
    return $data === null ? $default : $data;
}

function write_file_atomic(string $file, string $content): bool {
    $tmp = $file . '.tmp-' . bin2hex(random_bytes(4));
    if (file_put_contents($tmp, $content, LOCK_EX) === false) return false;
    if (!@rename($tmp, $file)) {
        // Windows/IIS bazen üzerine rename'e izin vermez
        @unlink($file);
        if (!@rename($tmp, $file)) { @unlink($tmp); return false; }
    }
    return true;
}

function write_json_file(string $file, $data): bool {
    $json = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return $json !== false && write_file_atomic($file, $json);
}

function load_config(): array {
    if (!is_file(CONFIG_FILE)) return [];
    $c = include CONFIG_FILE;
    return is_array($c) ? $c : [];
}

function save_config(array $config): bool {
    $php = "<?php\n// Otomatik oluşturuldu. Elle düzenlemeyin.\nreturn " . var_export($config, true) . ";\n";
    $ok = write_file_atomic(CONFIG_FILE, $php);
    if ($ok && function_exists('opcache_invalidate')) @opcache_invalidate(CONFIG_FILE, true);
    return $ok;
}

function is_setup_done(): bool {
    $c = load_config();
    return !empty($c['password_hash']);
}

function client_ip(): string {
    return (string)($_SERVER['REMOTE_ADDR'] ?? 'unknown');
}

function body_json(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') return [];
    if (strlen($raw) > 2_000_000) fail('İstek çok büyük.', 413);
    $d = json_decode($raw, true);
    return is_array($d) ? $d : [];
}

function require_login(): void {
    start_session();
    if (empty($_SESSION['admin'])) fail('Oturum açmanız gerekiyor.', 401);
    // 8 saat hareketsizlikte oturum düşer
    if (time() - ($_SESSION['last'] ?? 0) > 8 * 3600) {
        $_SESSION = [];
        session_destroy();
        fail('Oturum süresi doldu, tekrar giriş yapın.', 401);
    }
    $_SESSION['last'] = time();
}

function require_csrf(): void {
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (empty($_SESSION['csrf']) || !hash_equals($_SESSION['csrf'], (string)$sent)) {
        fail('Güvenlik doğrulaması başarısız. Sayfayı yenileyin.', 403);
    }
}

// Basit IP tabanlı deneme sınırlayıcı
function rate_check(string $bucket, int $max, int $windowSec): bool {
    $all = read_json_file(ATTEMPTS_FILE, []);
    $key = $bucket . ':' . client_ip();
    $now = time();
    $list = array_values(array_filter($all[$key] ?? [], fn($t) => $t > $now - $windowSec));
    return count($list) < $max;
}

function rate_hit(string $bucket, int $windowSec): void {
    $all = read_json_file(ATTEMPTS_FILE, []);
    $key = $bucket . ':' . client_ip();
    $now = time();
    // eski kayıtları temizle
    foreach ($all as $k => $times) {
        $all[$k] = array_values(array_filter($times, fn($t) => $t > $now - 86400));
        if (!$all[$k]) unset($all[$k]);
    }
    $all[$key][] = $now;
    write_json_file(ATTEMPTS_FILE, $all);
}

function rate_clear(string $bucket): void {
    $all = read_json_file(ATTEMPTS_FILE, []);
    unset($all[$bucket . ':' . client_ip()]);
    write_json_file(ATTEMPTS_FILE, $all);
}
