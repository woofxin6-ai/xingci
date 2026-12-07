/*!
 * 星慈・關係經營管理中心 — 商品照片（core/photos.js）
 *
 * 前台與後台共用：照片網址解析、品牌佔位圖、上傳壓縮、照片存放位置（storage）、放大檢視、淡入。
 *
 *   XC.photos.src(src)                    預設照片的相對路徑轉成本頁可用的網址（dataURL 與 http 原樣）
 *   XC.photos.frame(product, opt)         商品圖框 HTML（有照片顯示主圖，沒有顯示佔位圖）
 *   XC.photos.placeholder(product)        品牌佔位圖 SVG（香檳金細線瓶身剪影＋品名縮寫）
 *   XC.photos.compress(file, opt)         上傳壓縮：長邊 800px、JPEG 品質 0.82 → Promise<{src, w, h, bytes, name}>
 *   XC.photos.upload(file, meta)          壓縮後交給 storage.put 存放 → Promise<photo>（再交給 XC.store.addPhoto）
 *   XC.photos.lightbox(product, index)    放大檢視（多張可左右切換、鍵盤與手勢）
 *
 * 照片存放位置（storage）
 *   目前：LocalPhotoStorage — dataURL 直接寫入 store（localStorage）。
 *   預留：DrivePhotoStorage — 改存 Google 雲端硬碟。部署 Apps Script 後：
 *     XC.photos.setStorage(new XC.photos.DrivePhotoStorage({ url: 'https://script.google.com/macros/s/…/exec', folderId: '…' }));
 *   後端需實作 action=photo.put（收 {name, mime, base64}，回 {fileId, url}）與 action=photo.remove（收 {fileId}）。
 *   store 只記錄 photo.src（雲端網址）與 photo.drive（{fileId}），畫面不需修改。
 */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  var doc = root.document;

  function esc(s) { return String(s === null || s === undefined ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function appRoot() { var m = doc && doc.querySelector('meta[name="xc-root"]'); return m ? m.getAttribute('content') : './'; }
  /* 照片網址：xcblob: 參照（照片空間）解析成可顯示的網址；尚未載入時回傳空字串 */
  function src(s) {
    if (!s) return '';
    if (XC.blobs && XC.blobs.isRef(s)) return XC.blobs.url(s) || '';
    if (/^(data:|blob:|https?:|\/)/.test(s)) return s;
    /* 單一 HTML 版：預設商品照內嵌在檔案內，依相對路徑取用（XC.assetUrl 由單檔外殼提供） */
    if (XC.assetUrl) { var u = XC.assetUrl(s); if (u) return u; }
    return appRoot().replace(/\/?$/, '/') + s;
  }
  function photosOf(p) {
    if (!p) return [];
    if (p.photos && p.photos.length) return p.photos;
    return p.photo ? [{ id: 'legacy', src: p.photo }] : [];
  }

  /* ================================================================
   * 品牌佔位圖：香檳金細線瓶身剪影＋品名縮寫
   *   形狀依 product.shape；縮寫依 product.short（沒有時取品名去掉括號與「大地種草」等系列字後的前 2–3 字）
   * ================================================================ */
  var GOLD = '#B8975A', GOLD_D = '#8C6E37';
  var uid = 0;
  function shortName(p) {
    if (p.short) return p.short;
    var n = String(p.name || '').replace(/^\(.*?\)/, '').replace(/^(大地種草|聚光燈|純・真)/, '').replace(/[（(].*$/, '').trim();
    if (/^[A-Za-z]/.test(n)) return n.split(/\s+/)[0].slice(0, 4).toUpperCase();
    return n.slice(0, n.length > 3 ? 2 : 3) || '星慈';
  }
  function tagOf(p) {
    var m = String(p.name || '').match(/^\((.*?)\)/);
    if (m) return m[1] === '試' ? '試用' : m[1];
    return p.category === '體驗品' ? '體驗' : '';
  }
  /* 每個形狀：path（剪影）、extra（細節線）、label（縮寫位置 {x, y, w, h}） */
  var SHAPES = {
    bottle: {
      body: 'M158 176 Q158 158 176 152 L186 150 L186 128 L214 128 L214 150 L224 152 Q242 158 242 176 L242 318 Q242 330 230 330 L170 330 Q158 330 158 318 Z',
      extra: '<rect x="180" y="112" width="40" height="16" rx="3"/><path d="M220 118 L254 118 L254 124"/><path d="M200 112 L200 100"/>',
      label: { x: 168, y: 210, w: 64, h: 74 }
    },
    dropper: {
      body: 'M162 196 Q162 176 182 172 L182 160 L218 160 L218 172 Q238 176 238 196 L238 318 Q238 330 226 330 L174 330 Q162 330 162 318 Z',
      extra: '<rect x="186" y="96" width="28" height="64" rx="14"/><path d="M186 140 L214 140"/>',
      label: { x: 170, y: 222, w: 60, h: 70 }
    },
    jar: {
      body: 'M138 238 L262 238 L262 316 Q262 330 248 330 L152 330 Q138 330 138 316 Z',
      extra: '<rect x="130" y="204" width="140" height="34" rx="8"/><path d="M142 222 L258 222" stroke-opacity=".45"/>',
      label: { x: 150, y: 252, w: 100, h: 62 }
    },
    tube: {
      body: 'M150 104 L250 104 L236 292 L164 292 Z',
      extra: '<path d="M150 104 L150 94 L250 94 L250 104"/><path d="M156 100 L244 100" stroke-opacity=".5"/><rect x="176" y="292" width="48" height="38" rx="5"/>',
      label: { x: 168, y: 170, w: 64, h: 80 }
    },
    sachet: {
      body: 'M136 112 L264 112 L264 322 Q264 330 256 330 L144 330 Q136 330 136 322 Z',
      extra: '<path d="M136 112 L146 102 L156 112 L166 102 L176 112 L186 102 L196 112 L206 102 L216 112 L226 102 L236 112 L246 102 L256 112 L264 104"/><rect x="148" y="128" width="104" height="186" rx="4" stroke-opacity=".45"/>',
      label: { x: 158, y: 188, w: 84, h: 70 }
    },
    capsule: {
      body: 'M156 170 L244 170 L244 318 Q244 330 232 330 L168 330 Q156 330 156 318 Z',
      extra: '<rect x="164" y="124" width="72" height="46" rx="6"/><path d="M164 140 L236 140 M164 154 L236 154" stroke-opacity=".45"/>' +
        '<g transform="rotate(-32 276 304)"><rect x="256" y="294" width="42" height="18" rx="9"/><path d="M277 294 L277 312"/></g>',
      label: { x: 166, y: 206, w: 68, h: 82 }
    },
    vial: {
      body: 'M134 318 L134 176 Q134 166 144 166 L256 166 Q266 166 266 176 L266 318 Q266 330 254 330 L146 330 Q134 330 134 318 Z',
      extra: [0, 1, 2, 3, 4, 5].map(function (i) { var x = 146 + i * 19; return '<rect x="' + x + '" y="112" width="13" height="54" rx="6.5" stroke-opacity=".8"/><path d="M' + (x + 3) + ' 124 L' + (x + 10) + ' 124" stroke-opacity=".5"/>'; }).join(''),
      label: { x: 150, y: 214, w: 100, h: 72 }
    },
    diffuser: {
      body: 'M164 250 Q164 222 190 218 L190 200 L210 200 L210 218 Q236 222 236 250 L236 316 Q236 330 222 330 L178 330 Q164 330 164 316 Z',
      extra: '<path d="M196 200 L156 78 M199 200 L182 66 M201 200 L206 62 M203 200 L230 70 M205 200 L252 86"/>',
      label: { x: 172, y: 246, w: 56, h: 66 }
    },
    mist: {
      body: 'M162 176 Q162 160 180 156 L186 156 L186 140 L214 140 L214 156 L220 156 Q238 160 238 176 L238 318 Q238 330 226 330 L174 330 Q162 330 162 318 Z',
      extra: '<path d="M180 140 L180 114 Q180 106 188 106 L222 106 L222 122 L214 126 L214 140"/><path d="M222 112 L232 112 M234 108 L240 104 M234 116 L240 120" stroke-opacity=".6"/>',
      label: { x: 170, y: 206, w: 60, h: 78 }
    },
    envelope: {
      body: 'M112 172 L288 172 L288 318 Q288 326 280 326 L120 326 Q112 326 112 318 Z',
      extra: '<path d="M112 176 L200 248 L288 176"/><path d="M112 322 L176 262 M288 322 L224 262" stroke-opacity=".5"/>',
      label: { x: 160, y: 272, w: 80, h: 44 }
    }
  };
  function placeholder(p, opt) {
    p = p || {}; opt = opt || {};
    var sh = SHAPES[p.shape] || SHAPES.bottle;
    var trial = p.category === '體驗品';
    var id = 'xcph' + (++uid);
    var abbr = shortName(p);
    var latin = /^[A-Za-z]/.test(abbr);
    var len = abbr.length;
    var lb = sh.label;
    var fs = latin ? Math.min(lb.w / (len * 0.68), 24) : Math.min(lb.w / (len * 1.08), len <= 2 ? 26 : 21);
    var cx = lb.x + lb.w / 2, cy = lb.y + lb.h / 2;
    var line = trial ? '#B7A98F' : GOLD;
    var ink = trial ? '#8E8676' : GOLD_D;
    var tag = tagOf(p);
    var svg =
      '<svg class="xc-ph-art" viewBox="40 48 320 336" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + esc(p.name || '') + '" xmlns="http://www.w3.org/2000/svg">' +
      '<defs>' +
        '<linearGradient id="' + id + 'b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="' + (trial ? '#F5F3EF' : '#FBF6EC') + '"/><stop offset="1" stop-color="' + (trial ? '#E9E6E0' : '#EFE4CF') + '"/></linearGradient>' +
        '<radialGradient id="' + id + 'f" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="' + (trial ? '#8E8676' : '#8C6E37') + '" stop-opacity=".22"/><stop offset="1" stop-color="#8C6E37" stop-opacity="0"/></radialGradient>' +
      '</defs>' +
      /* 地面陰影 */
      '<ellipse cx="200" cy="334" rx="96" ry="9" fill="url(#' + id + 'f)"/>' +
      /* 剪影 */
      '<g fill="none" stroke="' + line + '" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round">' +
        '<path d="' + sh.body + '" fill="url(#' + id + 'b)"/>' + sh.extra +
      '</g>' +
      /* 高光：剪影內左側一道細光帶 */
      '<clipPath id="' + id + 'c"><path d="' + sh.body + '"/></clipPath>' +
      '<rect x="' + (lb.x - 5) + '" y="60" width="6" height="280" fill="#FFFFFF" opacity=".75" clip-path="url(#' + id + 'c)"/>' +
      /* 標籤與縮寫 */
      '<g>' +
        '<rect x="' + (lb.x) + '" y="' + (lb.y) + '" width="' + lb.w + '" height="' + lb.h + '" rx="3" fill="#FFFFFF" fill-opacity=".55" stroke="' + line + '" stroke-opacity=".55" stroke-width="1"/>' +
        '<path d="M' + (cx - 10) + ' ' + (lb.y + 11) + ' L' + (cx + 10) + ' ' + (lb.y + 11) + '" stroke="' + line + '" stroke-width="1"/>' +
        '<path d="M' + cx + ' ' + (lb.y + lb.h - 15) + ' l2.2 3.8 3.8 2.2 -3.8 2.2 -2.2 3.8 -2.2 -3.8 -3.8 -2.2 3.8 -2.2z" fill="' + line + '" transform="translate(0 -4) scale(1)"/>' +
        '<text x="' + cx + '" y="' + (cy + fs * 0.34) + '" text-anchor="middle" font-family="' + (latin ? "'XC Num', Inter, sans-serif" : "'XC Serif', 'Noto Serif TC', 'Noto Serif CJK TC', serif") + '" font-size="' + fs.toFixed(1) + '" font-weight="' + (latin ? 500 : 600) + '" letter-spacing="' + (latin ? 2 : 1) + '" fill="' + ink + '">' + esc(abbr) + '</text>' +
      '</g>' +
      /* 角落星芒 */
      '<path d="M318 86 l3 9 9 3 -9 3 -3 9 -3 -9 -9 -3 9 -3z" fill="' + line + '" opacity=".75"/>' +
      '<path d="M88 300 l1.6 4.8 4.8 1.6 -4.8 1.6 -1.6 4.8 -1.6 -4.8 -4.8 -1.6 4.8 -1.6z" fill="' + line + '" opacity=".5"/>' +
      (tag ? '<g><rect x="164" y="356" width="72" height="22" rx="11" fill="none" stroke="' + line + '" stroke-opacity=".6"/><text x="200" y="371.5" text-anchor="middle" font-family="\'XC Sans\', \'Noto Sans TC\', sans-serif" font-size="11" letter-spacing="3" fill="' + ink + '">' + esc(tag) + '</text></g>'
        : '<text x="200" y="372" text-anchor="middle" font-family="\'XC Serif\', serif" font-size="10" letter-spacing="5" fill="' + ink + '" opacity=".7">XINGCI</text>') +
      '</svg>';
    return svg;
  }

  /* ================================================================
   * 圖框
   *   opt.size：'card'（前台商品卡 4:3）｜'thumb'（後台縮圖 1:1）｜'square'
   *   opt.zoom：點擊放大（data-photo-zoom）
   *   opt.index：顯示第幾張（預設主圖）
   * ================================================================ */
  function frame(p, opt) {
    opt = opt || {};
    var list = photosOf(p);
    var ph = list[opt.index || 0];
    var cls = 'xc-ph xc-ph--' + (opt.size || 'card') + (p && p.category === '體驗品' ? ' xc-ph--trial' : '') + (opt.cls ? ' ' + opt.cls : '');
    var attrs = opt.zoom ? ' data-photo-zoom="' + esc(p.id) + '" role="button" tabindex="0" aria-label="放大檢視 ' + esc(p.name) + '"' : '';
    var count = opt.badge !== false && list.length > 1 && opt.size === 'card' ? '<span class="xc-ph__count" aria-hidden="true">' + list.length + '</span>' : '';
    if (!ph) return '<div class="' + cls + ' is-placeholder"' + attrs + '>' + placeholder(p) + '</div>';
    /* 照片空間的參照還沒載入：先放佔位圖，載入後由 _hydrate 原地換成照片 */
    if (XC.blobs && XC.blobs.isRef(ph.src) && !XC.blobs.url(ph.src)) return '<div class="' + cls + ' is-placeholder"' + attrs + ' data-blob-frame="' + esc(ph.src) + '" data-ph-pid="' + esc(p.id) + '" data-ph-fit="' + esc(ph.fit || '') + '">' + placeholder(p) + count + '</div>';
    return '<div class="' + cls + '"' + attrs + '><img class="xc-ph__img' + (ph.fit === 'cover' ? ' xc-ph__img--cover' : '') + '" src="' + esc(src(ph.src)) + '" alt="' + esc(p.name) + '" loading="' + (opt.eager ? 'eager' : 'lazy') + '" decoding="async" data-ph-pid="' + esc(p.id) + '">' + count + '</div>';
  }

  function hydrateFrames(scope) {
    (scope || doc).querySelectorAll('[data-blob-frame]').forEach(function (box) {
      var ref = box.getAttribute('data-blob-frame'), u = XC.blobs && XC.blobs.url(ref);
      if (!u) return;
      var p = XC.store && XC.store.getProduct(box.getAttribute('data-ph-pid'));
      var count = box.querySelector('.xc-ph__count');
      box.classList.remove('is-placeholder'); box.removeAttribute('data-blob-frame');
      box.innerHTML = '<img class="xc-ph__img' + (box.getAttribute('data-ph-fit') === 'cover' ? ' xc-ph__img--cover' : '') + '" src="' + esc(u) + '" alt="' + esc(p ? p.name : '') + '" decoding="async" data-ph-pid="' + esc(box.getAttribute('data-ph-pid')) + '">' + (count ? count.outerHTML : '');
    });
  }

  /* 淡入：載入完成加 is-ready；載入失敗改用佔位圖 */
  if (doc) {
    doc.addEventListener('load', function (ev) {
      var t = ev.target; if (t && t.classList && t.classList.contains('xc-ph__img')) t.classList.add('is-ready');
    }, true);
    doc.addEventListener('error', function (ev) {
      var t = ev.target; if (!t || !t.classList || !t.classList.contains('xc-ph__img')) return;
      var box = t.parentNode; var p = XC.store && XC.store.getProduct(t.getAttribute('data-ph-pid'));
      if (box && p) { box.classList.add('is-placeholder'); box.innerHTML = placeholder(p); }
    }, true);
    /* 已在快取中的圖片（插入時 complete 已為 true）也要淡入 */
    var mark = function () { doc.querySelectorAll('img.xc-ph__img:not(.is-ready)').forEach(function (img) { if (img.complete && img.naturalWidth) img.classList.add('is-ready'); }); };
    if (root.MutationObserver) new MutationObserver(function () { root.requestAnimationFrame ? root.requestAnimationFrame(mark) : mark(); }).observe(doc.documentElement, { childList: true, subtree: true });
  }

  /* ================================================================
   * 上傳壓縮
   * ================================================================ */
  var DEFAULT_COMPRESS = { maxEdge: 800, quality: 0.82, mime: 'image/jpeg', background: '#F6F2EA' };
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve({ img: img, url: url }); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('這個檔案無法讀取，請改用 JPG 或 PNG 照片')); };
      img.src = url;
    });
  }
  function compress(file, opt) {
    opt = Object.assign({}, DEFAULT_COMPRESS, opt || {});
    if (!file || !/^image\//.test(file.type || '') && !/\.(jpe?g|png|webp|heic|gif)$/i.test(file.name || '')) return Promise.reject(new Error('請選擇照片檔案'));
    return loadImage(file).then(function (r) {
      var w = r.img.naturalWidth, h = r.img.naturalHeight;
      var k = Math.min(1, opt.maxEdge / Math.max(w, h));
      var cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
      var c = doc.createElement('canvas'); c.width = cw; c.height = ch;
      var g = c.getContext('2d');
      g.fillStyle = opt.background; g.fillRect(0, 0, cw, ch);       // 透明背景（PNG 去背圖）補淡色底
      g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      g.drawImage(r.img, 0, 0, cw, ch);
      URL.revokeObjectURL(r.url);
      var data = c.toDataURL(opt.mime, opt.quality);
      return { src: data, w: cw, h: ch, bytes: Math.round((data.length - data.indexOf(',') - 1) * 3 / 4), name: file.name || null };
    });
  }

  /* ================================================================
   * 照片存放位置
   * ================================================================ */
  function LocalPhotoStorage() {}
  LocalPhotoStorage.prototype.kind = 'local';
  /* 預設：存入照片空間（XC.blobs：IndexedDB，不可用時退回 localStorage 獨立鍵）；回傳的 src 是 xcblob: 參照，主狀態只存參照 */
  LocalPhotoStorage.prototype.put = function (compressed) {
    if (!XC.blobs) return Promise.resolve(Object.assign({ kind: 'upload', drive: null }, compressed));
    return XC.blobs.put(compressed.src, { kind: 'photo', name: compressed.name }).then(function (ref) {
      return Object.assign({ kind: 'upload', drive: null }, compressed, { src: ref });
    });
  };
  LocalPhotoStorage.prototype.remove = function (photo) { return XC.blobs && photo ? XC.blobs.remove(photo.src).then(function () { return true; }) : Promise.resolve(true); };

  /* 預留：Google 雲端硬碟（透過 Apps Script Web App 上傳；store 只存網址與 fileId） */
  function DrivePhotoStorage(opt) { this.url = opt && opt.url; this.folderId = opt && opt.folderId || null; }
  DrivePhotoStorage.prototype.kind = 'drive';
  DrivePhotoStorage.prototype.put = function (compressed) {
    var self = this;
    var base64 = compressed.src.slice(compressed.src.indexOf(',') + 1);
    return fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'photo.put', folderId: self.folderId, name: compressed.name || 'product.jpg', mime: 'image/jpeg', base64: base64 }) })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (!res || !res.url) throw new Error('上傳到雲端硬碟失敗');
        return { src: res.url, w: compressed.w, h: compressed.h, bytes: compressed.bytes, name: compressed.name, kind: 'upload', drive: { fileId: res.fileId } };
      });
  };
  DrivePhotoStorage.prototype.remove = function (photo) {
    if (!photo || !photo.drive || !photo.drive.fileId) return Promise.resolve(true);
    return fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'photo.remove', fileId: photo.drive.fileId }) }).then(function () { return true; });
  };

  var storage = new LocalPhotoStorage();
  function upload(file, opt) { return compress(file, opt).then(function (c) { return storage.put(c); }); }

  /* ================================================================
   * 放大檢視
   * ================================================================ */
  var lb = null;
  function lightbox(p, index) {
    if (typeof p === 'string') p = XC.store && XC.store.getProduct(p);
    if (!p) return;
    var list = photosOf(p);
    var i = Math.max(0, Math.min(index || 0, list.length - 1));
    close();
    lb = doc.createElement('div');
    lb.className = 'xc-lb';
    lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', p.name);
    var prevFocus = doc.activeElement;
    function paint() {
      var cur = list[i];
      var u = cur ? src(cur.src) : '';
      var stage = cur ? '<img class="xc-lb__img"' + (XC.blobs && XC.blobs.isRef(cur.src) ? ' data-blob-src="' + esc(cur.src) + '"' : '') + (u ? ' src="' + esc(u) + '"' : '') + ' alt="' + esc(p.name) + '">' : '<div class="xc-lb__art">' + placeholder(p) + '</div>';
      lb.innerHTML =
        '<div class="xc-lb__scrim" data-lb="close"></div>' +
        '<figure class="xc-lb__fig">' +
          '<div class="xc-lb__stage">' + stage +
            (list.length > 1 ? '<button type="button" class="xc-lb__nav xc-lb__nav--prev" data-lb="prev" aria-label="上一張">‹</button><button type="button" class="xc-lb__nav xc-lb__nav--next" data-lb="next" aria-label="下一張">›</button>' : '') +
          '</div>' +
          '<figcaption class="xc-lb__cap"><div><div class="xc-lb__name">' + esc(p.name) + (p.spec ? '<span>' + esc(p.spec) + '</span>' : '') + '</div>' +
            (list.length > 1 ? '<div class="xc-lb__dots">' + list.map(function (x, k) { return '<button type="button" data-lb="go" data-i="' + k + '" class="' + (k === i ? 'is-active' : '') + '" aria-label="第 ' + (k + 1) + ' 張"></button>'; }).join('') + '</div>' : '') +
          '</div>' + (list.length > 1 ? '<span class="xc-lb__count">' + (i + 1) + ' / ' + list.length + '</span>' : '') + '</figcaption>' +
        '</figure>' +
        '<button type="button" class="xc-lb__close" data-lb="close" aria-label="關閉">×</button>';
    }
    function go(n) { if (!list.length) return; i = (n + list.length) % list.length; paint(); }
    function close() {
      if (!lb) return;
      var el = lb; lb = null;
      el.classList.remove('is-open');
      doc.removeEventListener('keydown', onKey, true);
      setTimeout(function () { el.remove(); }, 260);
      if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* */ }
    }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); close(); }
      else if (ev.key === 'ArrowLeft') go(i - 1);
      else if (ev.key === 'ArrowRight') go(i + 1);
    }
    paint();
    lb.addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-lb]'); if (!b) return;
      var a = b.getAttribute('data-lb');
      if (a === 'close') close(); else if (a === 'prev') go(i - 1); else if (a === 'next') go(i + 1); else if (a === 'go') go(+b.getAttribute('data-i'));
    });
    var x0 = null;
    lb.addEventListener('touchstart', function (ev) { x0 = ev.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', function (ev) { if (x0 === null) return; var dx = ev.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) go(i + (dx < 0 ? 1 : -1)); });
    doc.addEventListener('keydown', onKey, true);
    doc.body.appendChild(lb);
    root.requestAnimationFrame(function () { lb && lb.classList.add('is-open'); var c = lb && lb.querySelector('.xc-lb__close'); if (c) c.focus(); });
    XC.photos._closeLightbox = close;
  }
  function close() { if (XC.photos && XC.photos._closeLightbox) XC.photos._closeLightbox(); }

  /* 任何 data-photo-zoom 元素：點擊或 Enter 放大 */
  if (doc) {
    doc.addEventListener('click', function (ev) {
      var el = ev.target.closest && ev.target.closest('[data-photo-zoom]');
      if (!el) return;
      ev.preventDefault();
      lightbox(el.getAttribute('data-photo-zoom'), +(el.getAttribute('data-photo-index') || 0));
    });
    doc.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      var el = ev.target.closest && ev.target.closest('[data-photo-zoom]');
      if (!el || el !== ev.target) return;
      ev.preventDefault(); el.click();
    });
  }

  XC.photos = {
    src: src, list: photosOf, frame: frame, placeholder: placeholder, shortName: shortName, SHAPES: Object.keys(SHAPES),
    compress: compress, upload: upload, lightbox: lightbox, close: close,
    LocalPhotoStorage: LocalPhotoStorage, DrivePhotoStorage: DrivePhotoStorage,
    _hydrate: function (scope) { if (doc) hydrateFrames(scope); },
    getStorage: function () { return storage; },
    setStorage: function (s) { storage = s; },
    COMPRESS: DEFAULT_COMPRESS
  };
})(typeof window !== 'undefined' ? window : globalThis);
