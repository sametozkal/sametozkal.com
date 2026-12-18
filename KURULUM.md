# sametozkal.com: Kurulum ve Yönetim Rehberi

Sunucuya yüklenecek her şey `site` klasöründe. Bu klasörün dışındaki dosyalar (orijinal PDF'ler, imzalar, fotoğraf) yalnızca senin bilgisayarında kalır.

## Gereksinim

- PHP 7.4 veya üstü (8.x önerilir). Linux ve Windows hosting paketlerinin ikisinde de vardır.
- Veritabanı gerekmez. Tüm içerik `site/data/site.json` dosyasında tutulur.

## 1. Alan adını hosting'e bağla

1. Güzel Hosting hesabının bilgilerinde yazan **nameserver (DNS) adreslerini** not et (genelde `ns1.…` ve `ns2.…` gibi).
2. Natro'da **Hesabım → Alan Adlarım → sametozkal.com → DNS / Nameserver** bölümüne gir ve bu adresleri yaz.
3. Değişikliğin yayılması birkaç saat (en fazla 24-48 saat) sürebilir.

## 2. Dosyaları yükle

1. Hosting kontrol panelinde (cPanel veya Plesk) **Dosya Yöneticisi**ni ya da bir FTP programı (ör. FileZilla) aç.
2. `site` klasörünün **içindeki her şeyi** sitenin kök klasörüne yükle: Linux'ta (cPanel) `public_html`, Windows'ta (Plesk) `httpdocs`.
   - Gizli dosyaları da yükle: `.htaccess` (Linux) ve `web.config` (Windows).
3. Şu klasörlerin **yazma izni** olmalı: `data`, `uploads` (alt klasörleriyle) ve `private`.
   - cPanel'de klasör izni 755 genelde yeterlidir.
   - Plesk'te klasöre sağ tıkla, **İzinleri değiştir** de ve uygulama havuzu kullanıcısına "Yazma" izni ver.

## 3. SSL (https)

Hosting panelinden ücretsiz SSL'i (Let's Encrypt) etkinleştir. Sonra Linux hosting kullanıyorsan `.htaccess` dosyasının sonundaki üç satırın başındaki `#` işaretlerini kaldır. Bu, ziyaretçileri otomatik olarak https'e yönlendirir.

## 4. Yönetim paneli ilk kurulum

1. `https://sametozkal.com/admin/` adresine git.
2. **Kurulum anahtarı**nı gir. Anahtar, bilgisayarındaki `site/private/setup-token.txt` dosyasında yazıyor.
3. Kullanıcı adı ve en az 10 karakterlik bir şifre belirle. Kurulum bitince anahtar dosyası sunucudan otomatik silinir.

> Dosyaları yükledikten hemen sonra bu adımı yap. Anahtar dosyası yalnızca senin bilgisayarında ve sunucunun erişime kapalı `private` klasöründe durur.

## Ücretsiz yayın: GitHub Pages

Site hosting almadan GitHub Pages üzerinden ücretsiz yayınlanabilir. `.github/workflows/pages.yml`, `main` dalına her gönderimde `site` klasörünü yayına alır. PHP gerektiren `admin`, `api` ve `private` klasörleri yayına alınmaz.

1. GitHub'da repo **Settings → Pages → Build and deployment → Source** alanını **GitHub Actions** yap. (Ücretsiz hesapta Pages için repo herkese açık olmalı.)
2. Aynı sayfada **Custom domain** alanına `sametozkal.com` yaz (repo içindeki `site/CNAME` dosyası da bunu söyler).
3. Natro'da **DNS kayıtları**nı düzenle:
   - `A` kayıtları, `@` için: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - `CNAME` kaydı, `www` için: `sametozkal.github.io`
4. DNS yayılınca Pages sayfasında **Enforce HTTPS** kutusunu işaretle.

**İletişim formu:** PHP olmadığı için mesajlar FormSubmit ile doğrudan e-postana gelir (`site.json` → `contact.formEndpoint`). İlk mesajda FormSubmit e-postana bir onay bağlantısı gönderir; ona bir kez tıklaman yeterli. Alanı boşaltırsan form eski PHP yöntemine döner.

**İçerik düzenleme:** Paneli bilgisayarında çalıştır: `site` klasöründe `php -S localhost:8000` yaz, `http://localhost:8000/admin/` adresini aç, kaydet, sonra değişiklikleri GitHub'a gönder. Ya da `site/data/site.json` dosyasını doğrudan GitHub'da düzenle.

## Panelden neler yapılır?

| Sekme | İçerik |
|---|---|
| Genel Ayarlar | Site başlığı, Google açıklaması, beyaz/siyah imza logosu, varsayılan tema, vurgu rengi, "Hakkımda'da beyaza dön" ayarı, **CV dosyası**, LinkedIn, menü yazıları, alt bilgi |
| Ana Sayfa | Büyük başlık, alt yazı, etiketler, düğme yazıları |
| Projeler | Proje ekleme/silme/sıralama, açıklama, etiketler, PDF yükleme |
| Hakkımda | Fotoğraf, ad, unvan, giriş yazısı ve bloklar: metin, ikonlu kartlar, sayılar, alıntı, yetenek çubukları, zaman çizelgesi, görsel |
| İletişim | E-posta, LinkedIn, telefon, konum, iletişim formu ayarları |
| Mesajlar | İletişim formundan gelen mesajlar |
| Güvenlik | Kullanıcı adı/şifre değiştirme, eski sürüme geri dönme (son 30 kayıt yedeklenir) |

Değişiklik yaptıktan sonra sağ üstteki **Kaydet** düğmesine bas (veya Ctrl+S). Kaydettiğin an sitede görünür.

Metin alanlarında `**kalın**`, `*italik*` ve `[bağlantı](https://...)` yazabilirsin.

## Güvenlik notları

- 15 dakika içinde 5 hatalı giriş denemesi yapan IP adresi 15 dakika engellenir.
- `private` klasörü (şifre, mesajlar, yedekler) web'den erişime kapalıdır.
- `uploads` klasöründe betik (PHP vb.) çalıştırılamaz. Panel yalnızca PDF ve görsel kabul eder.
- Şifreni unutursan sunucudaki `private/config.php` dosyasını sil, `private/setup-token.txt` adında yeni bir dosya oluştur, içine uzun rastgele bir metin yaz ve kurulumu tekrar yap. İçeriğin silinmez.
