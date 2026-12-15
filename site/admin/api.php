<?php
declare(strict_types=1);
require __DIR__ . '/../private/lib.php';

start_session();
$action = $_GET['action'] ?? '';
$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

// GET dışındaki her istek POST olmalı
if ($action !== 'status' && $method !== 'POST') fail('Geçersiz istek.', 405);

switch ($action) {

case 'status':
    json_out([
        'ok' => true,
        'setup' => is_setup_done(),
        'loggedIn' => !empty($_SESSION['admin']),
        'csrf' => $_SESSION['csrf'] ?? null,
        'user' => $_SESSION['admin'] ?? null,
        'maxUpload' => ini_get('upload_max_filesize'),
    ]);

case 'setup':
    if (is_setup_done()) fail('Kurulum zaten tamamlanmış.', 403);
    if (!rate_check('setup', 10, 900)) fail('Çok fazla deneme. 15 dakika sonra tekrar deneyin.', 429);
    $in = body_json();
    $token = trim((string)($in['token'] ?? ''));
    $expected = is_file(SETUP_TOKEN_FILE) ? trim((string)file_get_contents(SETUP_TOKEN_FILE)) : '';
    if ($expected === '' || !hash_equals($expected, $token)) {
        rate_hit('setup', 900);
        fail('Kurulum anahtarı hatalı.', 403);
    }
    $user = trim((string)($in['username'] ?? ''));
    $pass = (string)($in['password'] ?? '');
    if (!preg_match('/^[A-Za-z0-9._-]{3,32}$/', $user)) fail('Kullanıcı adı 3-32 karakter olmalı (harf, rakam, . _ -).');
    if (strlen($pass) < 10) fail('Şifre en az 10 karakter olmalı.');
    if (!save_config(['username' => $user, 'password_hash' => password_hash($pass, PASSWORD_DEFAULT)])) {
        fail('Ayarlar kaydedilemedi. private/ klasörünün yazma izni olduğundan emin olun.', 500);
    }
    @unlink(SETUP_TOKEN_FILE);
    session_regenerate_id(true);
    $_SESSION['admin'] = $user;
    $_SESSION['last'] = time();
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    json_out(['ok' => true, 'csrf' => $_SESSION['csrf'], 'user' => $user]);

case 'login':
    if (!is_setup_done()) fail('Önce kurulum yapılmalı.', 403);
    if (!rate_check('login', 5, 900)) fail('Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.', 429);
    $in = body_json();
    $c = load_config();
    $user = (string)($in['username'] ?? '');
    $pass = (string)($in['password'] ?? '');
    $okUser = hash_equals((string)$c['username'], $user);
    $okPass = password_verify($pass, (string)$c['password_hash']);
    if (!$okUser || !$okPass) {
        rate_hit('login', 900);
        usleep(400000);
        fail('Kullanıcı adı veya şifre hatalı.', 401);
    }
    rate_clear('login');
    if (password_needs_rehash($c['password_hash'], PASSWORD_DEFAULT)) {
        $c['password_hash'] = password_hash($pass, PASSWORD_DEFAULT);
        save_config($c);
    }
    session_regenerate_id(true);
    $_SESSION['admin'] = $c['username'];
    $_SESSION['last'] = time();
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    json_out(['ok' => true, 'csrf' => $_SESSION['csrf'], 'user' => $c['username']]);

case 'logout':
    $_SESSION = [];
    session_destroy();
    json_out(['ok' => true]);

case 'save':
    require_login(); require_csrf();
    $in = body_json();
    $data = $in['data'] ?? null;
    if (!is_array($data)) fail('Geçersiz içerik.');
    foreach (['settings', 'nav', 'hero', 'projects', 'documents', 'about', 'contact', 'footer'] as $k) {
        if (!isset($data[$k]) || !is_array($data[$k])) fail("Eksik bölüm: $k");
    }
    // Yedek al (son 30 sürüm saklanır)
    if (is_file(DATA_FILE)) {
        if (!is_dir(BACKUP_DIR)) @mkdir(BACKUP_DIR, 0755, true);
        @copy(DATA_FILE, BACKUP_DIR . '/site-' . date('Ymd-His') . '.json');
        $files = glob(BACKUP_DIR . '/site-*.json') ?: [];
        sort($files);
        while (count($files) > 30) @unlink(array_shift($files));
    }
    if (!write_json_file(DATA_FILE, $data)) fail('Kaydedilemedi. data/ klasörünün yazma izni olduğundan emin olun.', 500);
    json_out(['ok' => true, 'savedAt' => date('H:i:s')]);

case 'upload':
    require_login(); require_csrf();
    $kind = $_GET['kind'] ?? 'images';
    $rules = [
        'images'   => ['dir' => 'uploads/images',   'ext' => ['jpg', 'jpeg', 'png', 'webp', 'gif'], 'mime' => ['image/jpeg', 'image/png', 'image/webp', 'image/gif']],
        'projects' => ['dir' => 'uploads/projects', 'ext' => ['pdf'], 'mime' => ['application/pdf']],
        'cv'       => ['dir' => 'uploads/cv',       'ext' => ['pdf'], 'mime' => ['application/pdf']],
    ];
    if (!isset($rules[$kind])) fail('Geçersiz dosya türü.');
    $r = $rules[$kind];
    $f = $_FILES['file'] ?? null;
    if (!$f || !is_array($f)) fail('Dosya alınamadı. Dosya, sunucunun izin verdiği boyuttan (' . ini_get('upload_max_filesize') . ') büyük olabilir.');
    if ($f['error'] !== UPLOAD_ERR_OK) {
        $map = [UPLOAD_ERR_INI_SIZE => 'Dosya sunucu limitini (' . ini_get('upload_max_filesize') . ') aşıyor.', UPLOAD_ERR_FORM_SIZE => 'Dosya çok büyük.', UPLOAD_ERR_PARTIAL => 'Dosya yarım yüklendi.', UPLOAD_ERR_NO_FILE => 'Dosya seçilmedi.'];
        fail($map[$f['error']] ?? 'Yükleme hatası (' . $f['error'] . ').');
    }
    if ($f['size'] > 50 * 1024 * 1024) fail('Dosya 50 MB\'dan büyük olamaz.');
    $ext = strtolower(pathinfo((string)$f['name'], PATHINFO_EXTENSION));
    if (!in_array($ext, $r['ext'], true)) fail('İzin verilen uzantılar: ' . implode(', ', $r['ext']));
    $mime = '';
    if (class_exists('finfo')) $mime = (string)(new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    elseif (function_exists('mime_content_type')) $mime = (string)mime_content_type($f['tmp_name']);
    if ($mime !== '' && !in_array($mime, $r['mime'], true)) fail('Dosya içeriği uzantısıyla uyuşmuyor (' . $mime . ').');
    if ($ext === 'pdf') {
        $head = (string)file_get_contents($f['tmp_name'], false, null, 0, 5);
        if ($head !== '%PDF-') fail('Geçerli bir PDF değil.');
    } elseif (@getimagesize($f['tmp_name']) === false) {
        fail('Geçerli bir görsel değil.');
    }
    // Güvenli dosya adı: Türkçe karakterleri sadeleştir
    $base = pathinfo((string)$f['name'], PATHINFO_FILENAME);
    $base = strtr($base, ['ç'=>'c','Ç'=>'c','ğ'=>'g','Ğ'=>'g','ı'=>'i','İ'=>'i','ö'=>'o','Ö'=>'o','ş'=>'s','Ş'=>'s','ü'=>'u','Ü'=>'u']);
    $base = strtolower((string)preg_replace('/[^A-Za-z0-9]+/', '-', $base));
    $base = trim(substr($base, 0, 60), '-') ?: 'dosya';
    $name = $base . '-' . bin2hex(random_bytes(3)) . '.' . $ext;
    $dir = ROOT . '/' . $r['dir'];
    if (!is_dir($dir)) @mkdir($dir, 0755, true);
    if (!move_uploaded_file($f['tmp_name'], $dir . '/' . $name)) fail('Dosya kaydedilemedi. uploads/ klasörünün yazma izni olduğundan emin olun.', 500);
    json_out(['ok' => true, 'path' => $r['dir'] . '/' . $name, 'name' => $f['name']]);

case 'messages':
    require_login(); require_csrf();
    $msgs = read_json_file(MESSAGES_FILE, []);
    json_out(['ok' => true, 'messages' => array_reverse($msgs)]);

case 'messageUpdate':
    require_login(); require_csrf();
    $in = body_json();
    $id = (string)($in['id'] ?? '');
    $msgs = read_json_file(MESSAGES_FILE, []);
    $out = [];
    foreach ($msgs as $m) {
        if (($m['id'] ?? '') === $id) {
            if (!empty($in['delete'])) continue;
            if (isset($in['read'])) $m['read'] = (bool)$in['read'];
        }
        $out[] = $m;
    }
    write_json_file(MESSAGES_FILE, $out);
    json_out(['ok' => true]);

case 'password':
    require_login(); require_csrf();
    $in = body_json();
    $c = load_config();
    if (!password_verify((string)($in['current'] ?? ''), (string)$c['password_hash'])) fail('Mevcut şifre hatalı.', 403);
    $new = (string)($in['new'] ?? '');
    if (strlen($new) < 10) fail('Yeni şifre en az 10 karakter olmalı.');
    $user = trim((string)($in['username'] ?? $c['username']));
    if (!preg_match('/^[A-Za-z0-9._-]{3,32}$/', $user)) fail('Kullanıcı adı 3-32 karakter olmalı (harf, rakam, . _ -).');
    $c['username'] = $user;
    $c['password_hash'] = password_hash($new, PASSWORD_DEFAULT);
    if (!save_config($c)) fail('Kaydedilemedi.', 500);
    $_SESSION['admin'] = $user;
    json_out(['ok' => true]);

case 'backups':
    require_login(); require_csrf();
    $files = glob(BACKUP_DIR . '/site-*.json') ?: [];
    rsort($files);
    json_out(['ok' => true, 'backups' => array_map('basename', $files)]);

case 'restore':
    require_login(); require_csrf();
    $in = body_json();
    $name = basename((string)($in['name'] ?? ''));
    if (!preg_match('/^site-\d{8}-\d{6}\.json$/', $name) || !is_file(BACKUP_DIR . '/' . $name)) fail('Yedek bulunamadı.', 404);
    $data = read_json_file(BACKUP_DIR . '/' . $name, null);
    if (!is_array($data)) fail('Yedek okunamadı.');
    json_out(['ok' => true, 'data' => $data]);

default:
    fail('Bilinmeyen işlem.', 404);
}
