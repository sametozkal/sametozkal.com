// Samet Özkal - CV sitesi. Tüm içerik data/site.json dosyasından gelir (admin panelden düzenlenir).
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.4.168/build/';
const $ = (s, r = document) => r.querySelector(s);
const ic = (n, c) => window.icon(n, c);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Güvenli metin yardımcıları ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function safeUrl(u) {
  u = String(u ?? '').trim();
  if (!u) return '';
  if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return ''; // javascript: vb. engelle
  return u; // göreli yol
}
// **kalın**, *italik*, [metin](link), satır sonları
function rich(s) {
  return String(s ?? '').split(/\n{2,}/).map((p) => {
    let h = esc(p.trim());
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>');
    h = h.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, u) => {
      const url = safeUrl(u.replace(/&amp;/g, '&'));
      return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${t}</a>` : t;
    });
    return h ? `<p>${h.replace(/\n/g, '<br>')}</p>` : '';
  }).join('');
}
const text = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v ?? ''; };
function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2500);
}

/* ---------- Tema ---------- */
let userTheme = 'dark';
let inLightZone = false;
let aboutLight = true;
function applyTheme() {
  const eff = inLightZone && aboutLight ? 'light' : userTheme;
  document.documentElement.setAttribute('data-theme', eff);
  $('meta[name="theme-color"]').setAttribute('content', eff === 'light' ? '#ffffff' : '#0a0d14');
  document.querySelectorAll('.js-theme').forEach((btn) => {
    btn.innerHTML = ic(userTheme === 'dark' ? 'sun' : 'moon');
    btn.setAttribute('aria-label', userTheme === 'dark' ? 'Aydınlık temaya geç' : 'Koyu temaya geç');
    btn.title = btn.getAttribute('aria-label');
  });
}
// Yönetim panelinde pasife alınan öğeler sitede gösterilmez
const on = (arr) => (Array.isArray(arr) ? arr : []).filter((x) => x && x.active !== false);
// Kart önizlemesi için biçimlendirmesiz düz metin
const plain = (s) => String(s ?? '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\*(.+?)\*/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();

/* ---------- PDF görüntüleyici ---------- */
let pdfjsPromise = null;
function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import(PDFJS + 'pdf.min.mjs').then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
      return lib;
    });
  }
  return pdfjsPromise;
}
const docCache = new Map();
function loadDoc(url) {
  if (!docCache.has(url)) {
    docCache.set(url, getPdfjs().then((lib) => lib.getDocument({ url }).promise));
  }
  return docCache.get(url);
}

class Viewer {
  constructor(el, url, opts = {}) {
    this.el = el; this.url = url; this.page = opts.page || 1; this.total = 0;
    this.fit = opts.fit || 'width';
    this.onChange = opts.onChange || (() => {});
    el.classList.add('viewer');
    el.tabIndex = 0;
    el.setAttribute('aria-label', 'PDF görüntüleyici. Sayfa değiştirmek için ok tuşlarını kullanın.');
    el.innerHTML = `<div class="v-loading"><div class="spinner"></div>Doküman yükleniyor…</div>`;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); this.go(1); }
      if (e.key === 'ArrowLeft') { e.preventDefault(); this.go(-1); }
    });
    let sx = null, sy = null;
    el.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) this.go(dx < 0 ? 1 : -1);
      sx = null;
    });
    this.ro = new ResizeObserver(() => { clearTimeout(this.rt); this.rt = setTimeout(() => this.total && this.render(), 150); });
  }
  async load() {
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        this.doc = await loadDoc(this.url);
        this.total = this.doc.numPages;
        if (this.fit === 'width') {
          const p = await this.doc.getPage(1);
          const v = p.getViewport({ scale: 1 });
          this.el.style.aspectRatio = `${v.width} / ${v.height}`;
        }
        this.el.innerHTML = `
          <canvas></canvas>
          <button class="v-arrow v-prev" aria-label="Önceki sayfa">${ic('left')}</button>
          <button class="v-arrow v-next" aria-label="Sonraki sayfa">${ic('right')}</button>
          <span class="v-count"></span>
          <div class="v-bar"><i></i></div>`;
        this.canvas = $('canvas', this.el);
        $('.v-prev', this.el).onclick = () => this.go(-1);
        $('.v-next', this.el).onclick = () => this.go(1);
        this.ro.observe(this.el);
        await this.render();
      } catch (err) {
        console.warn('PDF.js yüklenemedi, yerleşik görüntüleyiciye geçiliyor', err);
        this.el.innerHTML = `<iframe src="${esc(this.url)}#view=FitH" title="PDF" style="width:100%;height:100%;border:0"></iframe>`;
      }
    })();
    return this.loading;
  }
  go(d) {
    const n = Math.min(this.total, Math.max(1, this.page + d));
    if (n !== this.page) { this.page = n; this.render(); }
  }
  async render() {
    if (!this.doc || !this.canvas) return;
    const num = this.page;
    const page = await this.doc.getPage(num);
    const box = this.el.getBoundingClientRect();
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(box.width / base.width, box.height / base.height) || 1;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const vp = page.getViewport({ scale: scale * dpr });
    if (this.task) { try { this.task.cancel(); } catch (e) {} }
    // Çift tampon: önce görünmeyen tuvale çiz, sonra kopyala (titreme olmasın)
    const off = document.createElement('canvas');
    off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
    this.task = page.render({ canvasContext: off.getContext('2d'), viewport: vp });
    try { await this.task.promise; } catch (e) { return; }
    if (num !== this.page) return;
    const c = this.canvas;
    c.width = off.width; c.height = off.height;
    c.style.width = Math.floor(vp.width / dpr) + 'px';
    c.style.height = Math.floor(vp.height / dpr) + 'px';
    c.getContext('2d').drawImage(off, 0, 0);
    $('.v-count', this.el).textContent = `${this.page} / ${this.total}`;
    $('.v-bar i', this.el).style.width = (this.page / this.total * 100) + '%';
    $('.v-prev', this.el).disabled = this.page <= 1;
    $('.v-next', this.el).disabled = this.page >= this.total;
    this.onChange(this.page);
    // Sonraki sayfayı önceden hazırla
    if (this.page < this.total) this.doc.getPage(this.page + 1);
  }
  destroy() { this.ro.disconnect(); if (this.task) try { this.task.cancel(); } catch (e) {} }
}

/* ---------- Tam ekran ---------- */
let lbViewer = null, lbSource = null;
function openLightbox(item, fromViewer) {
  const lb = $('#lightbox');
  lb.hidden = false;
  document.body.style.overflow = 'hidden';
  text('lb-title', item.title);
  $('#lb-open').href = safeUrl(item.pdf);
  $('#lb-open').innerHTML = ic('external');
  $('#lb-close').innerHTML = ic('close');
  const stage = $('#lb-stage');
  stage.innerHTML = '<div></div>';
  lbSource = fromViewer;
  lbViewer = new Viewer(stage.firstChild, item.pdf, {
    page: fromViewer ? fromViewer.page : 1, fit: 'contain',
    onChange: (p) => text('lb-count', `${p} / ${lbViewer.total}`),
  });
  lbViewer.load().then(() => lbViewer.el.focus());
}
function closeLightbox() {
  const lb = $('#lightbox');
  if (lb.hidden) return;
  lb.hidden = true;
  document.body.style.overflow = $('#modal').hidden ? '' : 'hidden';
  if (lbSource && lbViewer && lbViewer.page !== lbSource.page) { lbSource.page = lbViewer.page; lbSource.render(); }
  if (lbViewer) lbViewer.destroy();
  lbViewer = null;
}

/* ---------- Bölümleri çiz ---------- */
// Bölüm kapalıysa veya aktif öğe yoksa bölümü ve menü bağlantısını kaldır
function hideSection(id) {
  document.getElementById(id)?.remove();
  // Yalnızca menü bağlantılarını kaldır (ana sayfa düğmeleri ayrıca yönlendirilir)
  document.querySelectorAll(`.nav-links a[href="#${id}"]`).forEach((a) => a.remove());
}
// Bir bölümde hata olursa sitenin geri kalanı yine de çizilsin
function safely(name, fn) {
  try { fn(); } catch (e) { console.error(name + ' bölümü çizilemedi', e); }
}

// PDF'in ilk sayfasından kapak görseli üret
async function pdfCover(url, box) {
  try {
    const doc = await loadDoc(url);
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = (box.clientWidth * Math.min(devicePixelRatio || 1, 2)) / base.width;
    const vp = page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    box.innerHTML = '';
    box.appendChild(c);
    box.classList.add('ready');
  } catch (e) { box.classList.add('ready'); }
}

function cardEl({ cover, pdf, iconName, num, date, title, desc, more, label, onOpen }) {
  const el = document.createElement('article');
  el.className = 'card reveal';
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  el.setAttribute('aria-label', `${title} - ${label}`);
  const img = safeUrl(cover);
  el.innerHTML = `
    <div class="card-cover${img ? ' ready' : ''}${!img && !pdf ? ' art' : ''}">
      ${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : pdf ? '<div class="spinner"></div>' : ic(iconName || 'code')}
    </div>
    <div class="card-body">
      <div class="card-meta"><span class="card-num">${num}</span>${date ? `<span>${esc(date)}</span>` : ''}</div>
      <h3>${esc(title)}</h3>
      <p class="card-desc">${esc(desc)}</p>
      <span class="card-more">${esc(more)} ${ic('arrow')}</span>
    </div>`;
  el.onclick = onOpen;
  el.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } };
  if (!img && pdf) {
    const io = new IntersectionObserver((ents) => {
      if (ents.some((e) => e.isIntersecting)) { io.disconnect(); pdfCover(pdf, $('.card-cover', el)); }
    }, { rootMargin: '300px' });
    io.observe(el);
  }
  return el;
}

/* ---------- Detay penceresi ---------- */
let modalViewer = null, modalReturn = null;
function openModal(html, cls, after) {
  const m = $('#modal');
  modalReturn = document.activeElement;
  $('#modal-body').innerHTML = html;
  $('.modal-panel', m).className = 'modal-panel ' + (cls || '');
  m.hidden = false;
  document.body.style.overflow = 'hidden';
  $('#modal-body').scrollTop = 0;
  requestAnimationFrame(() => m.classList.add('open'));
  if (after) after($('#modal-body'));
  $('#modal-close').focus({ preventScroll: true });
}
function closeModal() {
  const m = $('#modal');
  if (m.hidden) return;
  m.classList.remove('open');
  m.hidden = true;
  document.body.style.overflow = '';
  if (modalViewer) { modalViewer.destroy(); modalViewer = null; }
  if (modalReturn && modalReturn.focus) modalReturn.focus({ preventScroll: true });
}

function openDocument(it, p) {
  const pdf = safeUrl(it.pdf);
  openModal(`
    <article class="project">
      <div class="project-info">
        ${it.date ? `<span class="meta-date">${esc(it.date)}</span>` : ''}
        <h3 id="modal-title">${esc(it.title)}</h3>
        ${it.summary ? `<p class="summary">${esc(it.summary)}</p>` : ''}
        <div class="desc rich">${rich(it.description)}</div>
        <div class="project-actions">
          ${pdf ? `<a class="btn btn-primary" href="${esc(pdf)}" target="_blank" rel="noopener">${ic('external')}<span>${esc(p.openLabel || 'Yeni sekmede aç')}</span></a>
          <button class="btn btn-ghost js-full">${ic('expand')}<span>Tam ekran</span></button>` : ''}
        </div>
      </div>
      <div class="project-view">${pdf ? '<div class="pv"></div>' : ''}</div>
    </article>`, 'is-doc', (body) => {
    if (!pdf) return;
    modalViewer = new Viewer($('.pv', body), pdf);
    modalViewer.load();
    const v = modalViewer;
    $('.js-full', body).onclick = () => openLightbox(it, v);
  });
}

function openProject(it, p) {
  const cover = safeUrl(it.cover);
  const link = safeUrl(it.link);
  const feats = (it.features || []).filter(Boolean);
  const tech = (it.tech || []).filter(Boolean);
  openModal(`
    <article class="sp">
      <div class="sp-hero${cover ? '' : ' art'}">${cover ? `<img src="${esc(cover)}" alt="">` : ic(it.icon || 'code')}</div>
      <div class="sp-grid">
        <div class="sp-main">
          ${it.date ? `<span class="meta-date">${esc(it.date)}</span>` : ''}
          <h3 id="modal-title">${esc(it.title)}</h3>
          ${it.summary ? `<p class="summary">${esc(it.summary)}</p>` : ''}
          <div class="desc rich">${rich(it.description)}</div>
          ${feats.length ? `<h4>Öne çıkan özellikler</h4><ul class="feat">${feats.map((f) => `<li>${ic('check')}<span>${esc(f)}</span></li>`).join('')}</ul>` : ''}
        </div>
        <aside class="sp-side">
          ${tech.length ? `<div class="sp-box"><h4>Kullanılan teknolojiler</h4><ul class="tech">${tech.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
          <div class="sp-box sp-cta">
            <h4>${esc(p.ctaTitle || 'Bu projeyi kullanmak ister misiniz?')}</h4>
            ${p.ctaText ? `<p>${esc(p.ctaText)}</p>` : ''}
            <button class="btn btn-primary js-ask">${ic('mail')}<span>${esc(p.ctaLabel || 'İletişime geç')}</span></button>
            ${link ? `<a class="btn btn-ghost" href="${esc(link)}" target="_blank" rel="noopener">${ic('external')}<span>${esc(it.linkLabel || 'Projeyi görüntüle')}</span></a>` : ''}
          </div>
        </aside>
      </div>
    </article>`, 'is-project', (body) => {
    $('.js-ask', body).onclick = () => {
      closeModal();
      const subj = $('#contact-form input[name=subject]');
      if (subj) subj.value = `Proje hakkında: ${it.title}`;
      document.getElementById('iletisim')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' });
      setTimeout(() => $('#contact-form textarea')?.focus({ preventScroll: true }), 700);
    };
  });
}

function renderDocuments(p) {
  const items = on(p.items);
  if (p.enabled === false || !items.length) return hideSection('dokumanlar');
  text('documents-eyebrow', p.eyebrow);
  text('documents-title', p.title);
  text('documents-intro', p.intro);
  const list = $('#document-list');
  list.innerHTML = '';
  items.forEach((it, i) => list.appendChild(cardEl({
    cover: it.cover, pdf: safeUrl(it.pdf), iconName: 'file', num: String(i + 1).padStart(2, '0'), date: it.date,
    title: it.title, desc: plain(it.description) || it.summary, more: p.moreLabel || 'Oku', label: 'dokümanı aç',
    onOpen: () => openDocument(it, p),
  })));
}

function renderProjects(p) {
  const items = on(p.items);
  if (p.enabled === false || !items.length) return hideSection('projeler');
  text('projects-eyebrow', p.eyebrow);
  text('projects-title', p.title);
  text('projects-intro', p.intro);
  const list = $('#project-list');
  list.innerHTML = '';
  items.forEach((it, i) => list.appendChild(cardEl({
    cover: it.cover, iconName: it.icon, num: String(i + 1).padStart(2, '0'), date: it.date,
    title: it.title, desc: plain(it.description) || it.summary, more: p.detailLabel || 'İncele', label: 'detayları aç',
    onOpen: () => openProject(it, p),
  })));
}

function renderBlock(b) {
  const title = b.title ? `<h3>${esc(b.title)}</h3>` : '';
  if (Array.isArray(b.items)) { b = { ...b, items: on(b.items) }; if (!b.items.length) return ''; }
  switch (b.type) {
    case 'text':
      return `${title}<div class="block-text rich">${rich(b.text)}</div>`;
    case 'highlights':
      return `${title}<div class="highlights">${(b.items || []).map((x) => `
        <div class="hl"><div class="hl-icon">${ic(x.icon)}</div><h4>${esc(x.title)}</h4><p>${esc(x.text)}</p></div>`).join('')}</div>`;
    case 'quote':
      return `<blockquote class="quote">${ic('quote')}<p>${esc(b.text)}</p>${b.author ? `<span>— ${esc(b.author)}</span>` : ''}</blockquote>`;
    case 'skills':
      return `${title}<div class="skills">${(b.items || []).map((x) => {
        const lv = Math.max(0, Math.min(100, Number(x.level) || 0));
        return `<div><div class="skill-top"><span>${esc(x.name)}</span><span>%${lv}</span></div><div class="skill-bar"><i style="--w:${lv}%"></i></div></div>`;
      }).join('')}</div>`;
    case 'timeline':
      return `${title}<div class="timeline">${(b.items || []).map((x) => `
        <div class="tl-item"><span class="tl-date">${esc(x.date)}</span><h4>${esc(x.title)}</h4><p>${esc(x.text)}</p></div>`).join('')}</div>`;
    case 'stats':
      return `${title}<div class="stats">${(b.items || []).map((x) => `<div class="stat"><strong>${esc(x.value)}</strong><span>${esc(x.label)}</span></div>`).join('')}</div>`;
    case 'image': {
      const src = safeUrl(b.image);
      return src ? `${title}<div class="img-block"><figure><img src="${esc(src)}" alt="${esc(b.caption || b.title || '')}" loading="lazy">${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure></div>` : '';
    }
    default: return '';
  }
}

function renderAbout(a) {
  text('about-eyebrow', a.eyebrow);
  text('about-title', a.title);
  text('about-name', a.name);
  text('about-role', a.role);
  const img = $('#about-photo');
  img.src = safeUrl(a.photo); img.alt = a.name || '';
  $('#about-intro').innerHTML = rich(a.intro);
  $('#about-blocks').innerHTML = on(a.blocks).map(renderBlock).filter(Boolean).map((h) => `<div class="block reveal">${h}</div>`).join('');
}

function renderContact(c, s) {
  text('contact-eyebrow', c.eyebrow);
  text('contact-title', c.title);
  text('contact-text', c.text);
  const cards = [];
  if (c.email) cards.push(`<div class="c-card"><span class="c-icon">${ic('mail')}</span><div><small>E-posta</small><a href="mailto:${esc(c.email)}"><b>${esc(c.email)}</b></a></div><button class="icon-btn js-copy" data-copy="${esc(c.email)}" aria-label="E-postayı kopyala">${ic('copy')}</button></div>`);
  const li = safeUrl(c.linkedin || s.linkedin);
  if (li) cards.push(`<a class="c-card" href="${esc(li)}" target="_blank" rel="noopener"><span class="c-icon li">${ic('linkedin')}</span><div><small>LinkedIn</small><b>${esc(li.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</b></div>${ic('external')}</a>`);
  if (c.phone) cards.push(`<a class="c-card" href="tel:${esc(c.phone.replace(/\s/g, ''))}"><span class="c-icon">${ic('send')}</span><div><small>Telefon</small><b>${esc(c.phone)}</b></div></a>`);
  if (c.location) cards.push(`<div class="c-card"><span class="c-icon">${ic('pin')}</span><div><small>Konum</small><b>${esc(c.location)}</b></div></div>`);
  $('#contact-cards').innerHTML = cards.join('');
  document.querySelectorAll('.js-copy').forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); b.innerHTML = ic('check'); toast('E-posta adresi kopyalandı'); setTimeout(() => b.innerHTML = ic('copy'), 1800); } catch (e) {}
  });
  const form = $('#contact-form');
  if (c.formEnabled === false) { form.remove(); $('.contact-grid').style.gridTemplateColumns = 'minmax(0, 560px)'; $('.contact-grid').style.justifyContent = 'center'; return; }
  text('form-title', c.formTitle);
  const opened = Date.now();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const st = $('#form-status');
    const fd = Object.fromEntries(new FormData(form));
    if (!fd.name.trim() || !/^\S+@\S+\.\S+$/.test(fd.email) || fd.message.trim().length < 5) {
      st.className = 'form-status err'; st.textContent = 'Lütfen adınızı, geçerli bir e-posta ve mesajınızı yazın.'; return;
    }
    const btn = $('button[type=submit]', form);
    btn.disabled = true; st.className = 'form-status'; st.textContent = 'Gönderiliyor…';
    try {
      // Bot tuzağı ve çok hızlı gönderim: sessizce başarılı say
      if (fd.website || Date.now() - opened < 3000) { form.reset(); st.className = 'form-status ok'; st.textContent = c.formSuccess || 'Mesajınız gönderildi.'; return; }
      // c.formEndpoint varsa (statik yayın, ör. GitHub Pages) mesaj FormSubmit üzerinden e-postaya gider; yoksa PHP kullanılır.
      const ep = c.formEndpoint ? safeUrl(c.formEndpoint) : '';
      const payload = ep
        ? { name: fd.name, email: fd.email, _replyto: fd.email, _subject: 'sametozkal.com: ' + (fd.subject || 'Yeni mesaj'), _template: 'table', _captcha: 'false', message: fd.message }
        : { ...fd, t: Date.now() - opened };
      const r = await fetch(ep || 'api/contact.php', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !(j.ok || j.success === true || j.success === 'true')) throw new Error(j.error || 'Mesaj gönderilemedi.');
      form.reset(); st.className = 'form-status ok'; st.textContent = c.formSuccess || 'Mesajınız gönderildi.';
    } catch (err) {
      st.className = 'form-status err';
      st.textContent = (err.message || 'Mesaj gönderilemedi.') + (c.email ? ` Dilerseniz ${c.email} adresine yazabilirsiniz.` : '');
    } finally { btn.disabled = false; }
  };
}

function render(d) {
  const s = d.settings || {};
  document.title = s.siteTitle || 'Samet Özkal';
  $('meta[name="description"]').setAttribute('content', s.metaDescription || '');
  if (s.accentColor && /^#[0-9a-f]{3,8}$/i.test(s.accentColor)) document.documentElement.style.setProperty('--accent', s.accentColor);
  aboutLight = s.aboutAlwaysLight !== false;

  const ld = $('#logo-dark'), ll = $('#logo-light');
  ld.src = safeUrl(s.logoForDark || s.logoForLight); ll.src = safeUrl(s.logoForLight || s.logoForDark);
  if (!reduceMotion) { ld.classList.add('draw'); ll.classList.add('draw'); }

  $('#mini-logo-dark').src = ld.src; $('#mini-logo-light').src = ll.src;

  // Menü
  const n = d.nav || {};
  document.querySelectorAll('[data-nav]').forEach((a) => a.textContent = n[a.dataset.nav] || '');
  // Menüdeki LinkedIn ikonu
  const li = safeUrl(s.linkedin);
  const liBtn = $('#nav .nav-li');
  if (li && s.showFloatingLinkedin !== false) { liBtn.href = li; liBtn.innerHTML = ic('linkedin'); liBtn.title = 'LinkedIn'; }
  else liBtn.remove();
  applyTheme();

  // Bölümler (menü kopyalanmadan önce: gizlenen bölümlerin bağlantıları da kalkar)
  safely('Dokümanlar', () => renderDocuments(d.documents || {}));
  safely('Projeler', () => renderProjects(d.projects || {}));

  // Aynı menüyü ince sabit çubuğa da kopyala
  const miniNav = $('#nav-row').cloneNode(true);
  miniNav.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
  miniNav.removeAttribute('id');
  $('#minibar').appendChild(miniNav);
  const cvUrl = safeUrl(s.cvFile);
  document.querySelectorAll('.btn-cv').forEach((cv) => {
    cv.innerHTML = `${ic('download')}<span>${esc(n.cv || 'CV İndir')}</span>`;
    if (cvUrl) {
      cv.href = cvUrl;
      cv.setAttribute('download', (d.about?.name || 'CV').replace(/\s+/g, '-') + '-CV.pdf');
    } else {
      cv.classList.add('disabled');
      cv.removeAttribute('href');
      cv.onclick = (e) => { e.preventDefault(); toast(n.cvMissing || 'CV yakında eklenecek'); };
    }
  });

  // Hero
  const h = d.hero || {};
  text('hero-eyebrow', h.eyebrow);
  text('hero-title', h.title);
  text('hero-subtitle', h.subtitle);
  // Ana sayfa düğmesi ve kaydırma oku, sitede görünen ilk bölüme gider
  const firstSec = '#' + ($('main section:not(#home)')?.id || 'iletisim');
  const cta1 = $('#hero-cta1');
  if (cta1) { cta1.href = firstSec; cta1.innerHTML = `<span>${esc(h.primaryCta || 'İncele')}</span>${ic('down')}`; }
  const hint = $('.scroll-hint');
  if (hint) hint.href = firstSec;
  text('hero-cta2', h.secondaryCta);
  if (!h.secondaryCta) $('#hero-cta2')?.remove();

  safely('Hakkımda', () => renderAbout(d.about || {}));
  safely('İletişim', () => renderContact(d.contact || {}, s));
  text('footer-text', d.footer?.text);
  $('.to-top').innerHTML = ic('up');
}

/* ---------- Etkileşimler ---------- */
function setupInteractions() {
  // Büyük menü ekrandan çıkınca ince menüyü göster (sayfa düzeni değişmez, titreme olmaz)
  const mini = $('#minibar'), bigNav = $('#nav-row');
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { mini.classList.toggle('show', bigNav.getBoundingClientRect().bottom < 0); ticking = false; });
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  mini.classList.toggle('show', bigNav.getBoundingClientRect().bottom < 0);

  // Belirme animasyonları
  const rio = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); }
  }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
  document.querySelectorAll('.reveal').forEach((el) => rio.observe(el));

  // Hakkımda bölümüne gelince ekranı aydınlat + aktif menü
  const links = document.querySelectorAll('.nav-links a');
  const sio = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (e.isIntersecting) {
      links.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === '#' + e.target.id));
      inLightZone = e.target.id === 'hakkimda';
      applyTheme();
    }
  }), { rootMargin: '-45% 0px -50% 0px' });
  document.querySelectorAll('main section').forEach((s) => sio.observe(s));

  document.querySelectorAll('.js-theme').forEach((b) => b.onclick = () => {
    userTheme = userTheme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('theme', userTheme); } catch (e) {}
    applyTheme();
  });
  $('#modal-close').innerHTML = ic('close');
  document.querySelectorAll('#modal [data-close]').forEach((b) => b.onclick = closeModal);
  // Pencere açıkken menü bağlantısına tıklanırsa pencereyi kapat
  document.querySelectorAll('a[href^="#"]').forEach((a) => a.addEventListener('click', () => { closeModal(); }));
  $('#lb-close').onclick = closeLightbox;
  addEventListener('keydown', (e) => {
    if ($('#lightbox').hidden) {
      if (e.key === 'Escape') closeModal();
      return;
    }
    if (e.key === 'Escape') closeLightbox();
    if (e.key === 'ArrowRight' && lbViewer && document.activeElement !== lbViewer.el) lbViewer.go(1);
    if (e.key === 'ArrowLeft' && lbViewer && document.activeElement !== lbViewer.el) lbViewer.go(-1);
  });
}

/* ---------- Arka plan: hareketli ağ ---------- */
function networkBackground() {
  const c = $('#bg-net'); const ctx = c.getContext('2d');
  let w, h, pts = [], raf;
  const init = () => {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = innerWidth; h = innerHeight;
    c.width = w * dpr; c.height = h * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const count = Math.min(70, Math.floor(w * h / 18000));
    pts = Array.from({ length: count }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .3, vy: (Math.random() - .5) * .3 }));
  };
  const draw = () => {
    const col = getComputedStyle(document.documentElement).getPropertyValue('--net').trim() || '120,160,255';
    ctx.clearRect(0, 0, w, h);
    for (const p of pts) {
      p.x += p.vx; p.y += p.vy;
      if (p.x < 0 || p.x > w) p.vx *= -1;
      if (p.y < 0 || p.y > h) p.vy *= -1;
    }
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      for (let j = i + 1; j < pts.length; j++) {
        const b = pts[j], dx = a.x - b.x, dy = a.y - b.y, d = dx * dx + dy * dy;
        if (d < 20000) {
          ctx.strokeStyle = `rgba(${col},${(1 - d / 20000) * .35})`;
          ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      ctx.fillStyle = `rgba(${col},.8)`; ctx.beginPath(); ctx.arc(a.x, a.y, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    if (!reduceMotion) raf = requestAnimationFrame(draw);
  };
  init(); draw();
  addEventListener('resize', () => { cancelAnimationFrame(raf); init(); draw(); });
  document.addEventListener('visibilitychange', () => { cancelAnimationFrame(raf); if (!document.hidden) draw(); });
}

/* ---------- Başlat ---------- */
(async function start() {
  networkBackground();
  let data;
  try {
    const r = await fetch('data/site.json', { cache: 'no-cache' });
    data = await r.json();
  } catch (e) {
    document.querySelector('main').innerHTML = '<p style="text-align:center;padding:120px 20px">İçerik yüklenemedi. Lütfen sayfayı yenileyin.</p>';
    return;
  }
  let saved = null;
  try { saved = localStorage.getItem('theme'); } catch (e) {}
  userTheme = saved || data.settings?.defaultTheme || 'dark';
  applyTheme();
  try { render(data); } catch (e) { console.error('Sayfa çizilirken hata', e); }
  setupInteractions();
})();
