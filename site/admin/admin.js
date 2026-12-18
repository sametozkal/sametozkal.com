// Yönetim paneli: sitedeki her metni, görseli, PDF'i ve bölümü buradan düzenleyebilirsiniz.
(function () {
  'use strict';
  const app = document.getElementById('app');
  let csrf = null, user = null, data = null, dirty = false, current = 'general', unread = 0;

  /* ---------- Yardımcılar ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k in el && (typeof v !== 'string' || k === 'value')) el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  }
  const ic = (n) => { const s = document.createElement('span'); s.style.display = 'contents'; s.innerHTML = window.icon(n); return s; };
  const uid = () => Math.random().toString(36).slice(2, 9);

  function toast(msg, type = 'ok') {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = h('div', { class: 'toast ' + type }, msg);
    document.body.append(t);
    setTimeout(() => t.remove(), 3000);
  }

  async function api(action, body) {
    const opts = { method: action === 'status' ? 'GET' : 'POST', credentials: 'same-origin', headers: {} };
    if (csrf) opts.headers['X-CSRF-Token'] = csrf;
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    let r, j;
    try { r = await fetch('api.php?action=' + action, opts); } catch (e) { throw new Error('Sunucuya ulaşılamadı.'); }
    try { j = await r.json(); } catch (e) { throw new Error('Sunucu beklenmeyen bir yanıt verdi (' + r.status + '). PHP desteğinin açık olduğundan emin olun.'); }
    if (r.status === 401 && action !== 'login') { csrf = null; showLogin('Oturumunuz sona erdi, lütfen tekrar giriş yapın.'); }
    if (!r.ok || !j.ok) throw new Error(j.error || 'İşlem başarısız.');
    return j;
  }

  function upload(file, kind, onProgress) {
    return new Promise((resolve, reject) => {
      const fd = new FormData();
      fd.append('file', file);
      const x = new XMLHttpRequest();
      x.open('POST', 'api.php?action=upload&kind=' + encodeURIComponent(kind));
      x.setRequestHeader('X-CSRF-Token', csrf);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress && onProgress(e.loaded / e.total);
      x.onload = () => {
        let j = {};
        try { j = JSON.parse(x.responseText); } catch (e) {}
        if (x.status === 200 && j.ok) resolve(j);
        else reject(new Error(j.error || (x.status === 413 ? 'Dosya sunucunun izin verdiğinden büyük.' : 'Yükleme başarısız (' + x.status + ').')));
      };
      x.onerror = () => reject(new Error('Bağlantı hatası.'));
      x.send(fd);
    });
  }

  function markDirty() {
    dirty = true;
    const s = document.getElementById('save-status');
    if (s) { s.textContent = 'Kaydedilmemiş değişiklikler var'; s.className = 'status dirty'; }
    const b = document.getElementById('save-btn');
    if (b) b.disabled = false;
  }
  window.addEventListener('beforeunload', (e) => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && data) { e.preventDefault(); save(); }
  });

  async function save() {
    if (!dirty) return;
    const b = document.getElementById('save-btn');
    b.disabled = true;
    try {
      const j = await api('save', { data });
      dirty = false;
      const s = document.getElementById('save-status');
      s.textContent = 'Kaydedildi · ' + j.savedAt; s.className = 'status ok';
      toast('Değişiklikler yayında!');
    } catch (e) { b.disabled = false; toast(e.message, 'err'); }
  }

  /* ---------- Alan oluşturucular ---------- */
  // def: {key, label, type, hint, ...}; obj: düzenlenen nesne
  function field(def, obj) {
    const val = obj[def.key];
    const set = (v) => { obj[def.key] = v; markDirty(); if (def.onChange) def.onChange(v); };
    const wrap = (control) => h('label', { class: 'f' + (def.full ? ' full' : '') }, h('span', {}, def.label), control, def.hint ? h('small', {}, def.hint) : null);

    switch (def.type) {
      case 'textarea':
        return wrap(h('textarea', { rows: def.rows || 4, value: val ?? '', oninput: (e) => set(e.target.value) }));
      case 'number':
        return wrap(h('input', { type: 'number', value: val ?? '', min: def.min, max: def.max, oninput: (e) => set(Number(e.target.value)) }));
      case 'range': {
        const out = h('output', {}, '%' + (val ?? 0));
        return wrap(h('div', { class: 'range-row' }, h('input', { type: 'range', min: 0, max: 100, value: val ?? 0, oninput: (e) => { out.textContent = '%' + e.target.value; set(Number(e.target.value)); } }), out));
      }
      case 'color':
        return wrap(h('input', { type: 'color', value: val || '#3b82f6', oninput: (e) => set(e.target.value) }));
      case 'select':
        return wrap(h('select', { onchange: (e) => set(e.target.value) }, def.options.map(([v, t]) => h('option', { value: v, selected: v === val }, t))));
      case 'toggle':
        return h('label', { class: 'toggle' + (def.full ? ' full' : '') }, h('input', { type: 'checkbox', checked: val !== false, onchange: (e) => set(e.target.checked) }), h('span', { class: 'sw' }), h('span', {}, def.label));
      case 'tags': return wrap(tagsInput(obj, def.key));
      case 'file': return wrap(fileInput(obj, def));
      case 'icon': return wrap(iconPicker(obj, def.key));
      case 'list': return h('div', { class: 'full' }, h('span', { class: 'f', style: 'display:block;font-size:.84rem;font-weight:600;color:var(--muted);margin-bottom:8px' }, def.label), listEditor(obj, def));
      default:
        return wrap(h('input', { type: def.type || 'text', value: val ?? '', placeholder: def.placeholder || '', oninput: (e) => set(e.target.value) }));
    }
  }

  function tagsInput(obj, key) {
    if (!Array.isArray(obj[key])) obj[key] = [];
    const box = h('div', { class: 'tags' });
    const input = h('input', { placeholder: 'Yazıp Enter\'a basın…' });
    const draw = () => {
      box.innerHTML = '';
      obj[key].forEach((t, i) => box.append(h('span', { class: 'tag' }, t, h('button', { type: 'button', 'aria-label': 'Sil', onclick: () => { obj[key].splice(i, 1); markDirty(); draw(); } }, '×'))));
      box.append(input);
    };
    const add = () => {
      const parts = input.value.split(',').map((s) => s.trim()).filter(Boolean);
      if (!parts.length) return;
      obj[key].push(...parts); input.value = ''; markDirty(); draw(); input.focus();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
      if (e.key === 'Backspace' && !input.value && obj[key].length) { obj[key].pop(); markDirty(); draw(); input.focus(); }
    });
    input.addEventListener('blur', add);
    draw();
    return box;
  }

  function fileInput(obj, def) {
    const kind = def.kind || 'images';
    const isImg = kind === 'images';
    const accept = isImg ? 'image/jpeg,image/png,image/webp,image/gif' : 'application/pdf';
    const pv = h('div', { class: 'pv' + (def.checker ? ' checker' : '') });
    const info = h('div', { class: 'info' });
    const bar = h('i');
    const prog = h('div', { class: 'progress', style: 'display:none' }, bar);
    const picker = h('input', { type: 'file', accept, style: 'display:none' });
    const box = h('div', { class: 'file' }, pv, h('div', { class: 'info-wrap', style: 'flex:1;min-width:0' }, info, prog),
      h('div', { class: 'acts' },
        h('button', { type: 'button', class: 'btn sm', onclick: () => picker.click() }, ic('download'), 'Yükle'),
        h('button', { type: 'button', class: 'btn sm danger', title: 'Kaldır', onclick: () => { if (confirm('Bu dosya alandan kaldırılsın mı? (Dosya sunucuda kalır)')) { obj[def.key] = ''; markDirty(); draw(); } } }, ic('close'))),
      picker);
    const draw = () => {
      const v = obj[def.key];
      info.innerHTML = '';
      if (!v) { pv.style.backgroundImage = ''; pv.innerHTML = window.icon(isImg ? 'monitor' : 'file'); info.append(h('b', {}, 'Dosya seçilmedi'), 'Sürükleyip bırakabilir veya Yükle\'ye tıklayabilirsiniz.'); return; }
      if (isImg) { pv.innerHTML = ''; pv.style.backgroundImage = `url("../${v.replace(/"/g, '')}")`; if (!def.checker) pv.style.backgroundColor = '#fff'; }
      else pv.innerHTML = window.icon('file');
      info.append(h('b', {}, v.split('/').pop()), h('a', { href: '../' + v, target: '_blank', rel: 'noopener' }, 'Görüntüle'));
    };
    const doUpload = async (file) => {
      prog.style.display = 'block'; bar.style.width = '0';
      try {
        const j = await upload(file, kind, (p) => bar.style.width = (p * 100) + '%');
        obj[def.key] = j.path; markDirty(); draw(); toast('Dosya yüklendi. Yayına almak için Kaydet\'e basın.');
      } catch (e) { toast(e.message, 'err'); }
      prog.style.display = 'none';
    };
    picker.onchange = () => picker.files[0] && doUpload(picker.files[0]);
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('drag'); });
    box.addEventListener('dragleave', () => box.classList.remove('drag'));
    box.addEventListener('drop', (e) => { e.preventDefault(); box.classList.remove('drag'); e.dataTransfer.files[0] && doUpload(e.dataTransfer.files[0]); });
    draw();
    return box;
  }

  function iconPicker(obj, key) {
    const box = h('div', { class: 'icon-pick' });
    const skip = ['left', 'right', 'up', 'down', 'close', 'menu', 'copy', 'check', 'expand', 'external', 'quote', 'eye', 'eyeoff', 'arrow', 'sun', 'moon'];
    Object.keys(window.ICONS).filter((k) => !skip.includes(k)).forEach((k) => {
      const b = h('button', { type: 'button', title: k, class: obj[key] === k ? 'on' : '', html: window.icon(k), onclick: () => {
        obj[key] = k; markDirty(); box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      } });
      box.append(b);
    });
    return box;
  }

  // Sıralanabilir, açılır-kapanır liste
  function listEditor(obj, def) {
    if (!Array.isArray(obj[def.key])) obj[def.key] = [];
    const arr = obj[def.key];
    const wrap = h('div', { class: 'list' });
    const openSet = new Set();
    const draw = () => {
      wrap.innerHTML = '';
      arr.forEach((item, i) => {
        if (!item.__k) Object.defineProperty(item, '__k', { value: uid(), enumerable: false, writable: true });
        const schema = typeof def.schema === 'function' ? def.schema(item) : def.schema;
        const title = (def.titleOf ? def.titleOf(item, i) : item.title) || '(başlıksız)';
        const el = h('div', { class: 'item' + (openSet.has(item.__k) ? ' open' : '') + (item.active === false ? ' off' : '') });
        const eye = h('button', { type: 'button', class: 'btn sm icon eye', onclick: (e) => {
          e.stopPropagation();
          item.active = item.active === false; markDirty();
          el.classList.toggle('off', item.active === false); paintEye();
        } });
        const paintEye = () => {
          const off = item.active === false;
          eye.innerHTML = window.icon(off ? 'eyeoff' : 'eye');
          eye.title = off ? 'Pasif: sitede görünmüyor. Aktif yapmak için tıklayın.' : 'Aktif: sitede görünüyor. Gizlemek için tıklayın.';
          eye.classList.toggle('is-off', off);
        };
        paintEye();
        const head = h('div', { class: 'item-head', onclick: (e) => {
          if (e.target.closest('button')) return;
          openSet.has(item.__k) ? openSet.delete(item.__k) : openSet.add(item.__k);
          el.classList.toggle('open');
        } },
          def.typeOf ? h('span', { class: 'type' }, def.typeOf(item)) : null,
          h('span', { class: 't' }, title),
          h('span', { class: 'off-badge' }, 'Pasif'),
          eye,
          h('button', { type: 'button', class: 'btn sm icon', title: 'Yukarı', disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; markDirty(); draw(); } }, ic('up')),
          h('button', { type: 'button', class: 'btn sm icon', title: 'Aşağı', disabled: i === arr.length - 1, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; markDirty(); draw(); } }, ic('down')),
          h('button', { type: 'button', class: 'btn sm icon danger', title: 'Sil', onclick: () => { if (confirm(`"${title}" silinsin mi?`)) { arr.splice(i, 1); markDirty(); draw(); } } }, ic('close')),
          h('span', { class: 'chev' }, ic('down')));
        const body = h('div', { class: 'item-body' }, h('div', { class: 'grid' }, schema.map((f) => {
          const fe = field({ ...f, onChange: f.key === (def.titleKey || 'title') ? (v) => { head.querySelector('.t').textContent = v || '(başlıksız)'; } : null }, item);
          if (f.full || ['textarea', 'list', 'file', 'icon', 'tags'].includes(f.type)) fe.classList.add('full');
          return fe;
        })));
        el.append(head, body);
        wrap.append(el);
      });
      if (!arr.length) wrap.append(h('div', { class: 'empty', style: 'padding:18px' }, 'Henüz öğe yok.'));
      wrap.append(addRow());
    };
    const addRow = () => {
      if (def.types) {
        const sel = h('select', {}, def.types.map(([v, t]) => h('option', { value: v }, t)));
        return h('div', { class: 'add-row' }, sel, h('button', { type: 'button', class: 'btn sm primary', onclick: () => {
          const it = def.newItem(sel.value); arr.push(it);
          Object.defineProperty(it, '__k', { value: uid(), enumerable: false, writable: true }); openSet.add(it.__k);
          markDirty(); draw();
        } }, '+ ', def.addLabel || 'Ekle'));
      }
      return h('div', { class: 'add-row' }, h('button', { type: 'button', class: 'btn sm primary', onclick: () => {
        const it = def.newItem(); arr.push(it);
        Object.defineProperty(it, '__k', { value: uid(), enumerable: false, writable: true }); openSet.add(it.__k);
        markDirty(); draw();
      } }, '+ ', def.addLabel || 'Ekle'));
    };
    draw();
    return wrap;
  }

  function card(title, hint, fields, obj) {
    return h('div', { class: 'card' }, h('h2', {}, title), hint ? h('p', { class: 'hint' }, hint) : null,
      h('div', { class: 'grid' }, fields.map((f) => {
        const el = field(f, obj);
        if (f.full || ['textarea', 'list', 'tags'].includes(f.type)) el.classList.add('full');
        return el;
      })));
  }
  const RICH = '**kalın**, *italik*, [bağlantı](https://...) kullanabilirsiniz. Paragraf için bir satır boş bırakın.';

  /* ---------- Hakkımda blok şemaları ---------- */
  const BLOCKS = {
    text: { name: 'Metin', schema: [{ key: 'title', label: 'Başlık' }, { key: 'text', label: 'Metin', type: 'textarea', rows: 6, hint: RICH }], make: () => ({ type: 'text', title: 'Yeni başlık', text: '' }) },
    highlights: { name: 'İkonlu kartlar', schema: [{ key: 'title', label: 'Başlık (isteğe bağlı)' }, { key: 'items', label: 'Kartlar', type: 'list', addLabel: 'Kart ekle', newItem: () => ({ icon: 'star', title: 'Yeni kart', text: '' }), schema: [{ key: 'title', label: 'Başlık' }, { key: 'text', label: 'Açıklama' }, { key: 'icon', label: 'İkon', type: 'icon' }] }], make: () => ({ type: 'highlights', title: '', items: [] }) },
    stats: { name: 'Sayılar', schema: [{ key: 'title', label: 'Başlık (isteğe bağlı)' }, { key: 'items', label: 'Sayılar', type: 'list', addLabel: 'Sayı ekle', titleOf: (x) => `${x.value} · ${x.label}`, titleKey: 'label', newItem: () => ({ value: '10+', label: 'Açıklama' }), schema: [{ key: 'value', label: 'Değer (ör. 5+)' }, { key: 'label', label: 'Açıklama' }] }], make: () => ({ type: 'stats', title: '', items: [] }) },
    quote: { name: 'Alıntı', schema: [{ key: 'text', label: 'Alıntı', type: 'textarea', rows: 3 }, { key: 'author', label: 'Kimden' }], make: () => ({ type: 'quote', text: '', author: '' }) },
    skills: { name: 'Yetenek çubukları', schema: [{ key: 'title', label: 'Başlık' }, { key: 'items', label: 'Yetenekler', type: 'list', addLabel: 'Yetenek ekle', titleOf: (x) => `${x.name} · %${x.level}`, titleKey: 'name', newItem: () => ({ name: 'Yeni yetenek', level: 70 }), schema: [{ key: 'name', label: 'Yetenek' }, { key: 'level', label: 'Seviye', type: 'range' }] }], make: () => ({ type: 'skills', title: 'Yetkinlikler', items: [] }) },
    timeline: { name: 'Zaman çizelgesi', schema: [{ key: 'title', label: 'Başlık' }, { key: 'items', label: 'Adımlar', type: 'list', addLabel: 'Adım ekle', newItem: () => ({ date: '2026', title: 'Yeni adım', text: '' }), schema: [{ key: 'date', label: 'Tarih' }, { key: 'title', label: 'Başlık' }, { key: 'text', label: 'Açıklama', type: 'textarea', rows: 2 }] }], make: () => ({ type: 'timeline', title: 'Deneyim', items: [] }) },
    image: { name: 'Görsel', schema: [{ key: 'title', label: 'Başlık (isteğe bağlı)' }, { key: 'image', label: 'Görsel', type: 'file', kind: 'images' }, { key: 'caption', label: 'Alt yazı' }], make: () => ({ type: 'image', title: '', image: '', caption: '' }) },
  };

  /* ---------- Sekmeler ---------- */
  const TABS = {
    general: { name: 'Genel Ayarlar', icon: 'settings', render: () => [
      card('Site kimliği', 'Tarayıcı sekmesinde ve Google aramalarında görünen bilgiler.', [
        { key: 'siteTitle', label: 'Site başlığı', full: true },
        { key: 'metaDescription', label: 'Site açıklaması (Google için)', type: 'textarea', rows: 2 },
      ], data.settings),
      card('Logo (imza)', 'Koyu temada beyaz imza, aydınlık temada siyah imza gösterilir. Şeffaf PNG önerilir.', [
        { key: 'logoForDark', label: 'Koyu tema logosu (beyaz)', type: 'file', kind: 'images', checker: true },
        { key: 'logoForLight', label: 'Aydınlık tema logosu (siyah)', type: 'file', kind: 'images' },
      ], data.settings),
      card('Görünüm', null, [
        { key: 'defaultTheme', label: 'Varsayılan tema', type: 'select', options: [['dark', 'Koyu'], ['light', 'Aydınlık']] },
        { key: 'accentColor', label: 'Vurgu rengi', type: 'color' },
        { key: 'aboutAlwaysLight', label: 'Hakkımda bölümüne gelince ekran beyaza dönsün', type: 'toggle', full: true },
      ], data.settings),
      card('CV ve LinkedIn', 'Menüdeki "CV İndir" düğmesi buradaki PDF\'i indirir.', [
        { key: 'cvFile', label: 'CV dosyası (PDF)', type: 'file', kind: 'cv', full: true },
        { key: 'linkedin', label: 'LinkedIn adresi', type: 'url', full: true },
        { key: 'showFloatingLinkedin', label: 'Menüde LinkedIn ikonu göster', type: 'toggle', full: true },
      ], data.settings),
      card('Menü yazıları', null, [
        { key: 'documents', label: 'Dokümanlar' }, { key: 'projects', label: 'Projeler' }, { key: 'about', label: 'Hakkımda' },
        { key: 'contact', label: 'İletişim' }, { key: 'cv', label: 'CV düğmesi' },
        { key: 'cvMissing', label: 'CV yokken çıkan uyarı', full: true },
      ], data.nav),
      card('Alt bilgi', null, [{ key: 'text', label: 'Alt bilgi yazısı', full: true }], data.footer),
    ] },
    hero: { name: 'Ana Sayfa', icon: 'monitor', render: () => [
      card('Karşılama alanı', 'Sitenin en üstünde, imzanın ve menünün altında görünen alan.', [
        { key: 'eyebrow', label: 'Üst küçük yazı' },
        { key: 'title', label: 'Büyük başlık' },
        { key: 'subtitle', label: 'Alt yazı', type: 'textarea', rows: 3 },
        { key: 'primaryCta', label: 'Birinci düğme (sitede görünen ilk bölüme gider)' },
        { key: 'secondaryCta', label: 'İkinci düğme (İletişime gider, boşsa gizlenir)' },
      ], data.hero),
    ] },
    projects: { name: 'Projeler', icon: 'code', render: () => [
      card('Bölüm', 'Geliştirdiğiniz yazılım projeleri. Kartlar 3\'lü dizilir; tıklanınca detay penceresi açılır.', [
        { key: 'enabled', label: 'Projeler bölümünü sitede göster', type: 'toggle', full: true },
        { key: 'eyebrow', label: 'Üst küçük yazı' }, { key: 'title', label: 'Başlık' },
        { key: 'intro', label: 'Açıklama', type: 'textarea', rows: 2 },
        { key: 'detailLabel', label: 'Kart düğme yazısı (ör. İncele)' },
      ], data.projects),
      card('Detaydaki iletişim kutusu', 'Ziyaretçi düğmeye basınca iletişim formuna gider ve konu "Proje hakkında: …" olarak dolar.', [
        { key: 'ctaTitle', label: 'Başlık', full: true },
        { key: 'ctaText', label: 'Açıklama', type: 'textarea', rows: 2 },
        { key: 'ctaLabel', label: 'Düğme yazısı', full: true },
      ], data.projects),
      h('div', { class: 'card' }, h('h2', {}, 'Projeler'), h('p', { class: 'hint' }, 'Göz ikonu ile bir projeyi silmeden pasife alıp sitede gizleyebilirsiniz.'),
        listEditor(data.projects, {
          key: 'items', addLabel: 'Yeni proje ekle',
          newItem: () => ({ id: uid(), active: true, title: 'Yeni proje', summary: '', description: '', features: [], tech: [], cover: '', icon: 'code', link: '', linkLabel: '', date: String(new Date().getFullYear()) }),
          schema: [
            { key: 'title', label: 'Proje adı' }, { key: 'date', label: 'Tarih' },
            { key: 'summary', label: 'Kısa özet (detayda başlığın altında)', full: true },
            { key: 'description', label: 'Detaylı açıklama (kartta sığdığı kadarı görünür)', type: 'textarea', rows: 7, hint: RICH },
            { key: 'features', label: 'Öne çıkan özellikler', type: 'tags' },
            { key: 'tech', label: 'Kullanılan teknolojiler', type: 'tags' },
            { key: 'cover', label: 'Kapak görseli (boşsa renkli ikonlu kapak gösterilir)', type: 'file', kind: 'images', checker: true },
            { key: 'icon', label: 'Kapak ikonu (görsel yoksa)', type: 'icon' },
            { key: 'link', label: 'Demo / proje bağlantısı (isteğe bağlı)', type: 'url' },
            { key: 'linkLabel', label: 'Bağlantı düğme yazısı' },
          ],
        })),
    ] },
    documents: { name: 'Dokümanlar', icon: 'book', render: () => [
      card('Bölüm', 'Teknik PDF dokümanlarınız. Kartlar 3\'lü dizilir; tıklanınca doküman sayfa sayfa okunur.', [
        { key: 'enabled', label: 'Dokümanlar bölümünü sitede göster', type: 'toggle', full: true },
        { key: 'eyebrow', label: 'Üst küçük yazı' }, { key: 'title', label: 'Başlık' },
        { key: 'intro', label: 'Açıklama', type: 'textarea', rows: 2 },
        { key: 'moreLabel', label: 'Kart düğme yazısı (ör. Oku)' },
        { key: 'openLabel', label: '"Yeni sekmede aç" düğme yazısı' },
      ], data.documents),
      h('div', { class: 'card' }, h('h2', {}, 'Dokümanlar'), h('p', { class: 'hint' }, 'Kapak görseli yüklemezseniz PDF\'in ilk sayfası kapak olarak kullanılır. Göz ikonu ile silmeden gizleyebilirsiniz.'),
        listEditor(data.documents, {
          key: 'items', addLabel: 'Yeni doküman ekle',
          newItem: () => ({ id: uid(), active: true, title: 'Yeni doküman', summary: '', description: '', pdf: '', cover: '', date: String(new Date().getFullYear()) }),
          schema: [
            { key: 'title', label: 'Doküman adı' }, { key: 'date', label: 'Tarih' },
            { key: 'summary', label: 'Kısa özet', full: true },
            { key: 'description', label: 'Açıklama', type: 'textarea', rows: 6, hint: RICH },
            { key: 'pdf', label: 'PDF dosyası', type: 'file', kind: 'projects' },
            { key: 'cover', label: 'Kapak görseli (isteğe bağlı)', type: 'file', kind: 'images', checker: true },
          ],
        })),
    ] },
    about: { name: 'Hakkımda', icon: 'users', render: () => [
      card('Profil', 'Fotoğrafın arka planı beyazsa bu bölümün beyaz zemininde kaybolur.', [
        { key: 'eyebrow', label: 'Üst küçük yazı' }, { key: 'title', label: 'Başlık' },
        { key: 'name', label: 'Ad Soyad' }, { key: 'role', label: 'Unvan' },
        { key: 'photo', label: 'Profil fotoğrafı', type: 'file', kind: 'images', full: true },
        { key: 'intro', label: 'Giriş yazısı', type: 'textarea', rows: 4, hint: RICH },
      ], data.about),
      h('div', { class: 'card' }, h('h2', {}, 'İçerik blokları'), h('p', { class: 'hint' }, 'Hakkımda alanını bloklarla oluşturun: metin, ikonlu kartlar, sayılar, alıntı, yetenek çubukları, zaman çizelgesi veya görsel. Sırayı oklarla değiştirebilirsiniz. Göz ikonu ile bir bloğu (veya içindeki tek bir öğeyi) silmeden pasife alıp gizleyebilirsiniz.'),
        listEditor(data.about, {
          key: 'blocks', addLabel: 'Blok ekle',
          types: Object.entries(BLOCKS).map(([k, b]) => [k, b.name]),
          newItem: (t) => BLOCKS[t].make(),
          typeOf: (b) => (BLOCKS[b.type] || {}).name || b.type,
          titleOf: (b) => b.title || b.text?.slice(0, 50) || (BLOCKS[b.type] || {}).name,
          schema: (b) => (BLOCKS[b.type] || BLOCKS.text).schema,
        })),
    ] },
    contact: { name: 'İletişim', icon: 'mail', render: () => [
      card('İletişim bölümü', null, [
        { key: 'eyebrow', label: 'Üst küçük yazı' }, { key: 'title', label: 'Başlık' },
        { key: 'text', label: 'Açıklama', type: 'textarea', rows: 2 },
        { key: 'email', label: 'E-posta', type: 'email' }, { key: 'linkedin', label: 'LinkedIn', type: 'url' },
        { key: 'phone', label: 'Telefon (boşsa gizlenir)' }, { key: 'location', label: 'Konum (boşsa gizlenir)' },
      ], data.contact),
      card('İletişim formu', 'Gönderilen mesajlar "Mesajlar" sekmesine düşer; hosting destekliyorsa e-postanıza da bildirim gelir.', [
        { key: 'formEnabled', label: 'İletişim formunu göster', type: 'toggle', full: true },
        { key: 'formTitle', label: 'Form başlığı' },
        { key: 'formSuccess', label: 'Gönderim sonrası mesaj', type: 'textarea', rows: 2 },
        { key: 'formEndpoint', label: 'Form adresi (GitHub Pages için, ör. https://formsubmit.co/ajax/e-posta). Boşsa PHP kullanılır.', type: 'url', full: true },
      ], data.contact),
    ] },
    messages: { name: 'Mesajlar', icon: 'send', render: renderMessages },
    security: { name: 'Güvenlik', icon: 'lock', render: renderSecurity },
  };

  function renderMessages() {
    const box = h('div', { class: 'card' }, h('h2', {}, 'Gelen mesajlar'), h('div', { class: 'empty' }, 'Yükleniyor…'));
    api('messages').then((j) => {
      const list = j.messages;
      box.lastChild.remove();
      unread = list.filter((m) => !m.read).length; updateBadge();
      if (!list.length) return box.append(h('div', { class: 'empty' }, 'Henüz mesaj yok.'));
      list.forEach((m) => {
        const el = h('div', { class: 'msg' + (m.read ? '' : ' unread') },
          h('header', {}, h('b', {}, m.name), h('a', { href: 'mailto:' + m.email }, m.email), h('small', {}, new Date(m.date).toLocaleString('tr-TR'))),
          m.subject ? h('div', { class: 'subj' }, m.subject) : null,
          h('div', { class: 'body' }, m.message),
          h('div', { class: 'acts' },
            h('a', { class: 'btn sm primary', href: `mailto:${m.email}?subject=${encodeURIComponent('Re: ' + (m.subject || 'Mesajınız'))}` }, ic('mail'), 'Yanıtla'),
            h('button', { class: 'btn sm', onclick: async () => {
              await api('messageUpdate', { id: m.id, read: !m.read }).catch((e) => toast(e.message, 'err'));
              m.read = !m.read; showTab('messages');
            } }, m.read ? 'Okunmadı yap' : 'Okundu yap'),
            h('button', { class: 'btn sm danger', onclick: async () => {
              if (!confirm('Bu mesaj kalıcı olarak silinsin mi?')) return;
              await api('messageUpdate', { id: m.id, delete: true }).catch((e) => toast(e.message, 'err'));
              showTab('messages');
            } }, 'Sil')));
        box.append(el);
      });
    }).catch((e) => { box.lastChild.textContent = e.message; });
    return [box];
  }

  function renderSecurity() {
    const f = { username: user, current: '', new: '', again: '' };
    const err = h('p', { class: 'err' });
    const pw = h('div', { class: 'card' }, h('h2', {}, 'Kullanıcı adı ve şifre'), h('p', { class: 'hint' }, 'Şifreniz en az 10 karakter olmalı.'),
      h('div', { class: 'grid' },
        h('label', { class: 'f' }, h('span', {}, 'Kullanıcı adı'), h('input', { value: user, autocomplete: 'username', oninput: (e) => f.username = e.target.value })),
        h('label', { class: 'f' }, h('span', {}, 'Mevcut şifre'), h('input', { type: 'password', autocomplete: 'current-password', oninput: (e) => f.current = e.target.value })),
        h('label', { class: 'f' }, h('span', {}, 'Yeni şifre'), h('input', { type: 'password', autocomplete: 'new-password', oninput: (e) => f.new = e.target.value })),
        h('label', { class: 'f' }, h('span', {}, 'Yeni şifre (tekrar)'), h('input', { type: 'password', autocomplete: 'new-password', oninput: (e) => f.again = e.target.value })),
        h('div', { class: 'full' }, err, h('button', { class: 'btn primary', onclick: async () => {
          err.textContent = '';
          if (f.new !== f.again) { err.textContent = 'Yeni şifreler aynı değil.'; return; }
          try { await api('password', { username: f.username, current: f.current, new: f.new }); user = f.username; toast('Bilgileriniz güncellendi.'); showTab('security'); }
          catch (e) { err.textContent = e.message; }
        } }, 'Güncelle'))));
    const bk = h('div', { class: 'card' }, h('h2', {}, 'Yedekler'), h('p', { class: 'hint' }, 'Her kayıtta önceki içerik otomatik yedeklenir (son 30 kayıt). Bir yedeği yükleyip Kaydet\'e basarak geri dönebilirsiniz.'));
    api('backups').then((j) => {
      if (!j.backups.length) return bk.append(h('div', { class: 'empty', style: 'padding:14px' }, 'Henüz yedek yok.'));
      const sel = h('select', {}, j.backups.map((b) => {
        const m = b.match(/site-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/);
        return h('option', { value: b }, m ? `${m[3]}.${m[2]}.${m[1]} ${m[4]}:${m[5]}:${m[6]}` : b);
      }));
      bk.append(h('div', { class: 'add-row' }, sel, h('button', { class: 'btn', onclick: async () => {
        if (!confirm('Bu yedek düzenleyiciye yüklensin mi? Kaydet\'e basana kadar sitede değişiklik olmaz.')) return;
        try { const r = await api('restore', { name: sel.value }); data = r.data;
          for (const k of ['settings', 'nav', 'hero', 'projects', 'documents', 'about', 'contact', 'footer']) data[k] = data[k] || {};
          markDirty(); toast('Yedek yüklendi. Kontrol edip Kaydet\'e basın.'); showTab('general'); }
        catch (e) { toast(e.message, 'err'); }
      } }, 'Bu yedeği yükle')));
    }).catch(() => {});
    return [pw, bk];
  }

  /* ---------- Ekranlar ---------- */
  function authScreen(title, sub, fields, btnText, onSubmit, extra) {
    const err = h('p', { class: 'err' });
    const vals = {};
    const form = h('form', { onsubmit: async (e) => {
      e.preventDefault(); err.textContent = '';
      const b = form.querySelector('button'); b.disabled = true;
      try { await onSubmit(vals); } catch (x) { err.textContent = x.message; }
      b.disabled = false;
    } },
      fields.map((f) => h('label', { class: 'f' }, h('span', {}, f.label), h('input', { type: f.type || 'text', autocomplete: f.ac || 'off', required: true, oninput: (e) => vals[f.key] = e.target.value }))),
      err, h('button', { class: 'btn primary', type: 'submit' }, btnText));
    app.innerHTML = '';
    app.append(h('div', { class: 'center' }, h('div', { class: 'auth' },
      h('img', { src: '../uploads/images/imza-beyaz.png', alt: '' }),
      h('h1', {}, title), h('p', { class: 'sub' }, sub), extra || null, form)));
    form.querySelector('input').focus();
  }

  function showSetup() {
    authScreen('İlk kurulum', 'Yönetici hesabınızı oluşturun.', [
      { key: 'token', label: 'Kurulum anahtarı' },
      { key: 'username', label: 'Kullanıcı adı', ac: 'username' },
      { key: 'password', label: 'Şifre (en az 10 karakter)', type: 'password', ac: 'new-password' },
      { key: 'again', label: 'Şifre (tekrar)', type: 'password', ac: 'new-password' },
    ], 'Hesabı oluştur', async (v) => {
      if (v.password !== v.again) throw new Error('Şifreler aynı değil.');
      const j = await api('setup', { token: v.token, username: v.username, password: v.password });
      csrf = j.csrf; user = j.user; startEditor();
    }, h('div', { class: 'help', style: 'margin-bottom:18px' }, 'Kurulum anahtarı, sunucudaki ', h('code', {}, 'private/setup-token.txt'), ' dosyasında yazar. Kurulumdan sonra bu dosya otomatik silinir.'));
  }

  function showLogin(msg) {
    authScreen('Yönetim Paneli', msg || 'Devam etmek için giriş yapın.', [
      { key: 'username', label: 'Kullanıcı adı', ac: 'username' },
      { key: 'password', label: 'Şifre', type: 'password', ac: 'current-password' },
    ], 'Giriş yap', async (v) => {
      const j = await api('login', v);
      csrf = j.csrf; user = j.user; startEditor();
    });
  }

  function updateBadge() {
    const t = document.querySelector('.tab[data-tab="messages"]');
    if (!t) return;
    t.querySelector('.badge')?.remove();
    if (unread) t.append(h('span', { class: 'badge' }, unread));
  }

  function showTab(name) {
    current = name;
    document.querySelectorAll('.tab[data-tab]').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    document.getElementById('page-title').textContent = TABS[name].name;
    const c = document.getElementById('content');
    c.innerHTML = '';
    c.append(...TABS[name].render());
    document.querySelector('.side').classList.remove('open');
    window.scrollTo(0, 0);
  }

  async function startEditor() {
    try {
      const r = await fetch('../data/site.json?_=' + Date.now(), { cache: 'no-store' });
      data = await r.json();
    } catch (e) { app.innerHTML = '<div class="center">İçerik dosyası (data/site.json) okunamadı.</div>'; return; }
    for (const k of ['settings', 'nav', 'hero', 'projects', 'documents', 'about', 'contact', 'footer']) data[k] = data[k] || {};
    dirty = false;
    app.innerHTML = '';
    const side = h('nav', { class: 'side' },
      h('div', { class: 'brand' }, h('img', { src: '../uploads/images/imza-beyaz.png', alt: '' }), h('span', {}, 'Yönetim')),
      ['general', 'hero', 'documents', 'projects', 'about', 'contact', 'messages', 'security'].map((k) => [k, TABS[k]]).map(([k, t]) => h('button', { class: 'tab', 'data-tab': k, onclick: () => showTab(k) }, ic(t.icon), t.name)),
      h('div', { class: 'spacer' }),
      h('div', { class: 'who' }, 'Giriş: ', h('b', {}, user)),
      h('button', { class: 'tab', onclick: async () => {
        if (dirty && !confirm('Kaydedilmemiş değişiklikler kaybolacak. Çıkılsın mı?')) return;
        dirty = false; await api('logout', {}).catch(() => {}); csrf = null; showLogin('Çıkış yaptınız.');
      } }, ic('external'), 'Çıkış yap'));
    const top = h('div', { class: 'topbar' },
      h('button', { class: 'btn icon menu-btn', onclick: () => side.classList.toggle('open') }, ic('menu')),
      h('h1', { id: 'page-title' }),
      h('span', { id: 'save-status', class: 'status' }, 'Tüm değişiklikler kayıtlı'),
      h('a', { class: 'btn view-site', href: '../', target: '_blank' }, ic('external'), h('span', {}, 'Siteyi gör')),
      h('button', { id: 'save-btn', class: 'btn primary', disabled: true, onclick: save, title: 'Ctrl+S' }, ic('check'), 'Kaydet'));
    app.append(h('div', { class: 'layout' }, side, h('div', { class: 'main' }, top, h('div', { class: 'content', id: 'content' }))));
    showTab(current);
    api('messages').then((j) => { unread = j.messages.filter((m) => !m.read).length; updateBadge(); }).catch(() => {});
  }

  /* ---------- Başlat ---------- */
  api('status').then((s) => {
    if (!s.setup) return showSetup();
    if (!s.loggedIn) return showLogin();
    csrf = s.csrf; user = s.user; startEditor();
  }).catch((e) => {
    app.innerHTML = '';
    app.append(h('div', { class: 'center' }, h('div', { class: 'auth' }, h('h1', {}, 'Bağlantı sorunu'), h('p', { class: 'sub' }, e.message))));
  });
})();
