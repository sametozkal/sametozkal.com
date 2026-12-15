<?php
declare(strict_types=1);
require __DIR__ . '/../private/lib.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') fail('Geçersiz istek.', 405);

$in = body_json();
// Bot tuzağı: gizli alan doluysa sessizce kabul et
if (!empty($in['website'])) json_out(['ok' => true]);
// Formu 3 saniyeden kısa sürede gönderen botları ele
if (isset($in['t']) && is_numeric($in['t']) && (int)$in['t'] < 3000) json_out(['ok' => true]);

if (!rate_check('contact', 5, 3600)) fail('Çok fazla mesaj gönderdiniz. Lütfen daha sonra tekrar deneyin.', 429);

$name = trim((string)($in['name'] ?? ''));
$email = trim((string)($in['email'] ?? ''));
$subject = trim((string)($in['subject'] ?? ''));
$message = trim((string)($in['message'] ?? ''));

if ($name === '' || mb_strlen($name) > 100) fail('Lütfen adınızı yazın.');
if (!filter_var($email, FILTER_VALIDATE_EMAIL) || strlen($email) > 200) fail('Geçerli bir e-posta adresi yazın.');
if (mb_strlen($subject) > 200) fail('Konu çok uzun.');
if (mb_strlen($message) < 5 || mb_strlen($message) > 5000) fail('Mesajınız 5 ile 5000 karakter arasında olmalı.');

rate_hit('contact', 3600);

$msgs = read_json_file(MESSAGES_FILE, []);
$msgs[] = [
    'id' => bin2hex(random_bytes(8)),
    'name' => $name,
    'email' => $email,
    'subject' => $subject,
    'message' => $message,
    'date' => date('c'),
    'read' => false,
];
if (count($msgs) > 1000) $msgs = array_slice($msgs, -1000);
if (!write_json_file(MESSAGES_FILE, $msgs)) fail('Mesaj kaydedilemedi, lütfen e-posta ile ulaşın.', 500);

// İsteğe bağlı e-posta bildirimi (hosting mail() destekliyorsa)
$site = read_json_file(DATA_FILE, []);
$to = $site['contact']['email'] ?? '';
if ($to && filter_var($to, FILTER_VALIDATE_EMAIL) && function_exists('mail')) {
    $clean = fn($s) => str_replace(["\r", "\n"], ' ', $s);
    $host = preg_replace('/[^A-Za-z0-9.-]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'localhost'));
    $headers = "From: Web Sitesi <no-reply@$host>\r\nReply-To: " . $clean($email) . "\r\nContent-Type: text/plain; charset=UTF-8";
    @mail($to, '=?UTF-8?B?' . base64_encode('Siteden yeni mesaj: ' . $clean($subject ?: $name)) . '?=',
        "Gönderen: $name <$email>\nKonu: $subject\n\n$message", $headers);
}

json_out(['ok' => true]);
