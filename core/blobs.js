/*!
 * 星慈・關係經營管理中心 — 照片與截圖存放區（core/blobs.js）
 *
 * 照片、付款截圖等大型二進位資料不放進 localStorage 的主狀態，改存這裡；主狀態只存參照「xcblob:<id>」。
 *
 *   存放位置（依序嘗試，可用 XC.blobs.setBackend() 指定）
 *     IdbBackend      IndexedDB（預設；容量通常為數百 MB 以上）
 *     LocalBackend    localStorage 的獨立鍵 xc.blob.<id>（IndexedDB 無法使用時的退回方案，例如部分瀏覽器以 file:// 開啟）
 *     MemoryBackend   只存在記憶體（兩者都無法使用時；重新整理即消失，畫面會提示）
 *     DriveBackend    預留：Google 雲端硬碟（Apps Script 實作 blob.put／blob.remove，回傳網址；主狀態改存網址）
 *
 *   API
 *     XC.blobs.ready                Promise：存放位置開啟並載入索引後完成
 *     XC.blobs.put(data, meta)      data＝dataURL 字串或 Blob → Promise<參照>；寫入後讀回比對大小，失敗丟出 code 'storage-full'｜'blob-failed'
 *     XC.blobs.url(ref)             同步取得可放進 <img src> 的網址；尚未載入時回傳 null 並在背景載入（載入後通知 onChange）
 *     XC.blobs.get(ref)             Promise<網址>
 *     XC.blobs.remove(ref)          Promise
 *     XC.blobs.usage()              Promise<{backend, label, count, bytes, quota, used}>
 *     XC.blobs.onChange(fn)         背景載入完成或存放位置切換時呼叫（ui.js 據此重繪）
 *     XC.blobs.migrateStore(store)  把舊版存在主狀態裡的 dataURL 搬到這裡，主狀態改存參照
 */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  var PREFIX = 'xcblob:';
  var LS_PREFIX = 'xc.blob.';

  function isRef(s) { return typeof s === 'string' && s.indexOf(PREFIX) === 0; }
  function idOf(ref) { return String(ref).slice(PREFIX.length).split('#')[0]; }
  function newId() { return 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function err(code, message) {
    var E = XC.StoreError;
    if (E) return new E(code, message);
    var e = new Error(message); e.code = code; return e;
  }
  var FULL_MSG = '照片空間不足，這張圖片沒有存入。請先刪除部分照片，或改用雲端硬碟存放';
  function isQuota(e) {
    if (!e) return false;
    var n = e.name || (e.target && e.target.error && e.target.error.name) || '';
    return /Quota/i.test(n) || e.code === 22 || e.code === 1014;
  }
  function dataUrlToBlob(d) {
    var i = d.indexOf(','), head = d.slice(5, i), b64 = /;base64/.test(head);
    var mime = head.split(';')[0] || 'application/octet-stream';
    var raw = b64 ? root.atob(d.slice(i + 1)) : decodeURIComponent(d.slice(i + 1));
    var buf = new Uint8Array(raw.length);
    for (var k = 0; k < raw.length; k++) buf[k] = raw.charCodeAt(k);
    return new Blob([buf], { type: mime });
  }
  function blobToDataUrl(b) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error); };
      fr.readAsDataURL(b);
    });
  }
  function withTimeout(p, ms, what) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error(what + ' 逾時')); }, ms);
      p.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  /* ---------------------------------------------------------------- IndexedDB */
  function IdbBackend(name) { this.name = name || 'xc-blobs'; this.db = null; }
  IdbBackend.prototype.kind = 'indexeddb';
  IdbBackend.prototype.label = '瀏覽器照片空間（IndexedDB）';
  IdbBackend.prototype.open = function () {
    var self = this;
    var has = false; try { has = !!root.indexedDB; } catch (e) { has = false; }   // 封鎖網站資料、沙箱預覽：讀取 indexedDB 本身就會丟錯
    if (!has) return Promise.reject(new Error('沒有 IndexedDB'));
    var p = new Promise(function (resolve, reject) {
      var req;
      try { req = root.indexedDB.open(self.name, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () { var db = req.result; if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs', { keyPath: 'id' }); };
      req.onsuccess = function () { self.db = req.result; resolve(self); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 無法開啟')); };
      req.onblocked = function () { reject(new Error('IndexedDB 被其他分頁佔用')); };
    });
    /* 開啟後實際寫入、讀回、刪除一筆，確認這個環境真的可以存（部分瀏覽器以 file:// 或無痕模式開啟時可開不可寫） */
    return withTimeout(p, 4000, 'IndexedDB 開啟').then(function () {
      var probe = { id: '__probe', blob: new Blob(['ok'], { type: 'text/plain' }), type: 'text/plain', size: 2, at: Date.now() };
      return self._put(probe).then(function () { return self._get('__probe'); }).then(function (r) {
        if (!r || !r.blob || r.blob.size !== 2) throw new Error('IndexedDB 讀回失敗');
        return self._remove('__probe');
      });
    }).then(function () { return self; });
  };
  IdbBackend.prototype._tx = function (mode, fn) {
    var self = this;
    return new Promise(function (resolve, reject) {
      var tx;
      try { tx = self.db.transaction('blobs', mode); } catch (e) { reject(e); return; }
      var out;
      tx.oncomplete = function () { resolve(out); };
      tx.onabort = tx.onerror = function () { reject(tx.error || new Error('IndexedDB 寫入失敗')); };
      try { out = fn(tx.objectStore('blobs'), function (v) { out = v; }); } catch (e) { try { tx.abort(); } catch (x) { /* */ } reject(e); }
    });
  };
  IdbBackend.prototype._put = function (rec) { return this._tx('readwrite', function (os) { os.put(rec); }); };
  IdbBackend.prototype._get = function (id) {
    return this._tx('readonly', function (os, set) { var r = os.get(id); r.onsuccess = function () { set(r.result || null); }; });
  };
  IdbBackend.prototype._remove = function (id) { return this._tx('readwrite', function (os) { os.delete(id); }); };
  IdbBackend.prototype.put = function (id, blob, meta) {
    var self = this;
    var rec = { id: id, blob: blob, type: blob.type, size: blob.size, at: Date.now(), kind: (meta && meta.kind) || null, name: (meta && meta.name) || null };
    return self._put(rec).then(function () { return self._get(id); }).then(function (r) {
      if (!r || !r.blob || r.blob.size !== blob.size) throw err('blob-failed', '照片沒有存入，請再試一次');
      return { id: id, url: URL.createObjectURL(r.blob), size: r.blob.size };
    }, function (e) { throw isQuota(e) ? err('storage-full', FULL_MSG) : err('blob-failed', '照片沒有存入：' + (e && e.message || '寫入失敗')); });
  };
  IdbBackend.prototype.get = function (id) { return this._get(id).then(function (r) { return r && r.blob ? { url: URL.createObjectURL(r.blob), size: r.blob.size } : null; }); };
  IdbBackend.prototype.remove = function (id) { return this._remove(id); };
  IdbBackend.prototype.list = function () {
    return this._tx('readonly', function (os, set) {
      var out = [], cur = os.openCursor();
      cur.onsuccess = function () { var c = cur.result; if (c) { out.push({ id: c.value.id, size: c.value.size, blob: c.value.blob }); c.continue(); } else set(out); };
    });
  };

  /* ---------------------------------------------------------------- localStorage（退回方案） */
  function LocalBackend() {}
  LocalBackend.prototype.kind = 'localstorage';
  LocalBackend.prototype.label = '瀏覽器本機儲存（容量較小）';
  LocalBackend.prototype.open = function () {
    try { var k = LS_PREFIX + '__probe'; root.localStorage.setItem(k, '1'); var ok = root.localStorage.getItem(k) === '1'; root.localStorage.removeItem(k); if (!ok) throw new Error('讀回失敗'); }
    catch (e) { return Promise.reject(e); }
    return Promise.resolve(this);
  };
  LocalBackend.prototype.put = function (id, blob, meta, dataUrl) {
    var go = dataUrl ? Promise.resolve(dataUrl) : blobToDataUrl(blob);
    return go.then(function (d) {
      var key = LS_PREFIX + id;
      try { root.localStorage.setItem(key, d); }
      catch (e) { try { root.localStorage.removeItem(key); } catch (x) { /* */ } throw err('storage-full', FULL_MSG); }
      if (root.localStorage.getItem(key) !== d) { try { root.localStorage.removeItem(key); } catch (x) { /* */ } throw err('blob-failed', '照片沒有存入，請再試一次'); }
      return { id: id, url: d, size: d.length };
    });
  };
  LocalBackend.prototype.get = function (id) { var d = null; try { d = root.localStorage.getItem(LS_PREFIX + id); } catch (e) { /* */ } return Promise.resolve(d ? { url: d, size: d.length } : null); };
  LocalBackend.prototype.remove = function (id) { try { root.localStorage.removeItem(LS_PREFIX + id); } catch (e) { /* */ } return Promise.resolve(); };
  LocalBackend.prototype.list = function () {
    var out = [];
    try { for (var i = 0; i < root.localStorage.length; i++) { var k = root.localStorage.key(i); if (k && k.indexOf(LS_PREFIX) === 0 && k !== LS_PREFIX + '__probe') { var v = root.localStorage.getItem(k) || ''; out.push({ id: k.slice(LS_PREFIX.length), size: v.length, url: v }); } } } catch (e) { /* */ }
    return Promise.resolve(out);
  };

  /* ---------------------------------------------------------------- 記憶體 */
  function MemoryBackend() { this.map = {}; }
  MemoryBackend.prototype.kind = 'memory';
  MemoryBackend.prototype.label = '暫存於記憶體（重新整理後消失）';
  MemoryBackend.prototype.open = function () { return Promise.resolve(this); };
  MemoryBackend.prototype.put = function (id, blob, meta, dataUrl) {
    var self = this;
    return (dataUrl ? Promise.resolve(dataUrl) : blobToDataUrl(blob)).then(function (d) { self.map[id] = d; return { id: id, url: d, size: d.length }; });
  };
  MemoryBackend.prototype.get = function (id) { var d = this.map[id]; return Promise.resolve(d ? { url: d, size: d.length } : null); };
  MemoryBackend.prototype.remove = function (id) { delete this.map[id]; return Promise.resolve(); };
  MemoryBackend.prototype.list = function () { var m = this.map; return Promise.resolve(Object.keys(m).map(function (k) { return { id: k, size: m[k].length, url: m[k] }; })); };

  /* ---------------------------------------------------------------- 預留：Google 雲端硬碟
   * Apps Script 需實作：action=blob.put（{name, mime, base64, folderId} → {url, fileId}）、action=blob.remove（{fileId}）
   * 使用 DriveBackend 時 put() 直接回傳雲端網址（https://…），主狀態存網址，不再經過本機快取。 */
  function DriveBackend(opt) { this.url = opt && opt.url; this.folderId = (opt && opt.folderId) || null; }
  DriveBackend.prototype.kind = 'drive';
  DriveBackend.prototype.label = 'Google 雲端硬碟';
  DriveBackend.prototype.open = function () { return this.url ? Promise.resolve(this) : Promise.reject(new Error('尚未設定雲端硬碟網址')); };
  DriveBackend.prototype.put = function (id, blob, meta, dataUrl) {
    var self = this;
    return (dataUrl ? Promise.resolve(dataUrl) : blobToDataUrl(blob)).then(function (d) {
      return fetch(self.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'blob.put', folderId: self.folderId, name: (meta && meta.name) || id, mime: blob.type, base64: d.slice(d.indexOf(',') + 1) }) });
    }).then(function (r) { return r.json(); }).then(function (res) {
      if (!res || !res.url) throw err('blob-failed', '上傳到雲端硬碟失敗');
      return { id: id, url: res.url, size: blob.size, remoteRef: res.url, fileId: res.fileId };
    });
  };
  DriveBackend.prototype.get = function () { return Promise.resolve(null); };
  DriveBackend.prototype.remove = function () { return Promise.resolve(); };
  DriveBackend.prototype.list = function () { return Promise.resolve([]); };

  /* ---------------------------------------------------------------- 對外 */
  var backend = null, cache = {}, sizes = {}, loading = {}, missing = {}, listeners = [], readyResolve;
  /* 其他分頁新存入的照片：清掉「找不到」紀錄，下次顯示時重新讀取 */
  if (root.addEventListener) root.addEventListener('storage', function (e) { if (e.key === 'xc.state.v1') missing = {}; });
  var blobs = XC.blobs = {
    PREFIX: PREFIX, isRef: isRef, idOf: idOf,
    IdbBackend: IdbBackend, LocalBackend: LocalBackend, MemoryBackend: MemoryBackend, DriveBackend: DriveBackend,
    ready: new Promise(function (r) { readyResolve = r; }),
    backend: function () { return backend; },
    onChange: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
    setBackend: function (b) {
      return b.open().then(function () { backend = b; cache = {}; sizes = {}; notify(); return b; });
    },
    url: function (ref) {
      if (!isRef(ref)) return ref || null;
      var id = idOf(ref);
      if (cache[id]) return cache[id];
      if (backend && !loading[id] && !missing[id]) {
        loading[id] = backend.get(id).then(function (r) { if (r) { cache[id] = r.url; sizes[id] = r.size; notify(); } else missing[id] = Date.now(); })
          .catch(function () { missing[id] = Date.now(); }).then(function () { delete loading[id]; });
      }
      return null;
    },
    get: function (ref) {
      if (!isRef(ref)) return Promise.resolve(ref || null);
      return blobs.ready.then(function () {
        var id = idOf(ref);
        if (cache[id]) return cache[id];
        return backend.get(id).then(function (r) { if (r) { cache[id] = r.url; sizes[id] = r.size; return r.url; } return null; });
      });
    },
    /** data：dataURL 或 Blob；meta：{kind:'photo'|'screenshot', name} */
    put: function (data, meta) {
      return blobs.ready.then(function () {
        var blob, dataUrl = null;
        if (typeof data === 'string') { if (!/^data:/.test(data)) return data; dataUrl = data; blob = dataUrlToBlob(data); }
        else blob = data;
        if (!blob || !blob.size) throw err('invalid', '圖片是空的，請重新選擇');
        var id = newId();
        return backend.put(id, blob, meta, dataUrl).then(function (r) {
          if (r.remoteRef) return r.remoteRef;
          cache[id] = r.url; sizes[id] = r.size;
          return PREFIX + id;
        });
      });
    },
    remove: function (ref) {
      if (!isRef(ref)) return Promise.resolve();
      var id = idOf(ref);
      return blobs.ready.then(function () { delete cache[id]; delete sizes[id]; return backend.remove(id); }).catch(function () { /* */ });
    },
    usage: function () {
      return blobs.ready.then(function () { return backend.list(); }).then(function (list) {
        var bytes = list.reduce(function (s, x) { return s + (x.size || 0); }, 0);
        var est = root.navigator && root.navigator.storage && root.navigator.storage.estimate ? root.navigator.storage.estimate().catch(function () { return {}; }) : Promise.resolve({});
        return est.then(function (e) {
          var stateChars = 0; try { stateChars = (root.localStorage.getItem('xc.state.v1') || '').length; } catch (x) { /* */ }
          return { backend: backend.kind, label: backend.label, count: list.length, bytes: bytes, quota: e.quota || null, used: e.usage || null, stateChars: stateChars };
        });
      });
    },
    /** 舊版資料：主狀態裡的 dataURL（商品照片、付款截圖）搬到存放區，主狀態改存參照 */
    migrateStore: function (store) {
      if (!store || !store.snapshot || !store.relinkBinary) return Promise.resolve(0);
      var snap = store.snapshot(), found = {};
      (snap.products || []).concat(snap.retiredProducts || []).forEach(function (p) {
        (p.photos || []).forEach(function (ph) { if (ph && /^data:/.test(ph.src || '')) found[ph.src] = 'photo'; });
        if (p.photo && /^data:/.test(p.photo)) found[p.photo] = 'photo';
      });
      (snap.payments || []).forEach(function (p) { if (p.screenshot && /^data:/.test(p.screenshot)) found[p.screenshot] = 'screenshot'; });
      var list = Object.keys(found);
      if (!list.length) return Promise.resolve(0);
      var map = {};
      return list.reduce(function (p, src) {
        return p.then(function () { return blobs.put(src, { kind: found[src] }).then(function (ref) { map[src] = ref; }).catch(function () { /* 無法搬移的留在原處 */ }); });
      }, Promise.resolve()).then(function () {
        if (!Object.keys(map).length) return 0;
        store.relinkBinary(map);
        return Object.keys(map).length;
      });
    }
  };
  function notify() { listeners.slice().forEach(function (fn) { try { fn(); } catch (e) { if (root.console) console.error(e); } }); hydrate(); }

  /* 畫面上的參照：<img data-blob-src="xcblob:…"> 載入後補上 src；[data-blob-frame] 由 photos.js 換成照片（原地替換，不重繪整頁） */
  function hydrate(scope) {
    var doc = root.document; if (!doc) return;
    (scope || doc).querySelectorAll('img[data-blob-src]').forEach(function (img) {
      var u = blobs.url(img.getAttribute('data-blob-src'));
      if (u && img.getAttribute('src') !== u) { img.setAttribute('src', u); img.removeAttribute('data-blob-wait'); }
    });
    if (XC.photos && XC.photos._hydrate) XC.photos._hydrate(scope);
  }
  blobs.hydrate = hydrate;
  if (root.document && root.MutationObserver) {
    var pending = false;
    new root.MutationObserver(function () {
      if (pending) return; pending = true;
      (root.requestAnimationFrame || setTimeout)(function () { pending = false; if (root.document.querySelector('img[data-blob-src]:not([src]), img[data-blob-wait], [data-blob-frame]')) hydrate(); });
    }).observe(root.document.documentElement, { childList: true, subtree: true });
  }

  /* 啟動：IndexedDB → localStorage → 記憶體 */
  function boot() {
    var order = [];
    /* 正式部署版：照片與截圖存星慈的 Google 雲端硬碟（經 Apps Script，只有她看得到；畫面經由資料中心讀取） */
    if (XC.gas && XC.gas.active && XC.gas.BlobBackend) order.push(function () { return new XC.gas.BlobBackend(); });
    if (root.XC_BLOB_BACKEND !== 'local' && root.XC_BLOB_BACKEND !== 'memory') order.push(function () { return new IdbBackend(); });
    if (root.XC_BLOB_BACKEND !== 'memory') order.push(function () { return new LocalBackend(); });
    order.push(function () { return new MemoryBackend(); });
    var i = 0;
    function next() {
      var b = order[i++]();
      return b.open().then(function () { return b; }, function () { return i < order.length ? next() : b; });
    }
    return next().then(function (b) {
      backend = b;
      return b.list().then(function (list) {
        list.forEach(function (x) { if (x.blob) cache[x.id] = URL.createObjectURL(x.blob); else if (x.url) cache[x.id] = x.url; sizes[x.id] = x.size; });
      }).catch(function () { /* */ });
    });
  }
  if (root.document) boot().then(function () { readyResolve(); notify(); }, function () { backend = new MemoryBackend(); readyResolve(); notify(); });
  else { backend = new MemoryBackend(); readyResolve(); }
})(typeof window !== 'undefined' ? window : globalThis);
