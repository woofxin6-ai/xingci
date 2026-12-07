/*!
 * 星慈・關係經營管理中心 — 正式部署版資料層（core/gas.js）
 *
 * 只在正式部署版載入（deploy/site）。設定檔 config.js 的 mode 為 'gas' 時啟用；單一 HTML 確認版與本機多檔版不載入本檔，維持 localStorage。
 *
 * 載入順序：config.js → core/gas.js → data.js → pricing.js → store.js → blobs.js → ui.js → …
 *
 *   XC.gas.adapter        遠端資料層（store.js 建立 XC.store 時採用）：load／call／fetchLineQuota
 *   XC.gas.BlobBackend    照片與截圖存放：Google 雲端硬碟（經 Apps Script，只有星慈看得到）
 *   XC.gas.identity()     目前登入者 {role:'admin'|'agent', email, agentId, name}
 *   XC.gas.signInWithCredential(credential)   Google 登入按鈕的回呼（ID token）；後端驗證並比對白名單
 *   XC.gas.signOut()      登出
 *   XC.gas.mountButton(el)                    在 el 內放 Google 登入按鈕（前台登入頁）
 *   XC.gas.call(action, payload)              直接呼叫資料中心（line.test、calendar.sync…）
 *   XC.gas.meta()         串接狀態（官方 LINE、行事曆、雲端硬碟、試算表）
 *
 * 規則
 *   - 每個寫入先在本機試算，再交給資料中心以最新資料重跑；資料中心寫入試算表後才顯示成功提示。
 *   - 寫入失敗：畫面換回資料中心的資料，跳出「這次的變更沒有存入」。網路中斷時同一筆寫入自動重送兩次（後端以 opId 避免重複執行）。
 *   - 多人同時使用：以資料中心為準，每 30 秒（config.pollSeconds）與切回頁面時檢查是否有新資料。
 *   - 資料不存在瀏覽器（不快取營運資料）；離線時顯示提示。
 */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  var CFG = root.XC_CONFIG || {};
  var doc = root.document;
  /* 部署版頁面帶有 XC_DEPLOY：即使 config.js 沒載入或填錯，也走資料中心模式並提示設定，不退回本機資料 */
  if (CFG.mode !== 'gas' && !root.XC_DEPLOY) { XC.gas = { active: false }; return; }

  var APP = (doc && doc.body && doc.body.getAttribute('data-app')) || 'home';

  /* ---------------------------------------------------------------- 初始化保護
   * 任何錯誤都不讓畫面空白：載入或初始化出錯、或畫面一直沒有內容時，顯示錯誤說明與「重新載入」。 */
  var fatalShown = false, bootT0 = Date.now();
  function viewEmpty() {
    var v = doc && doc.getElementById('view');
    var gateOpen = doc && doc.querySelector('.xc-gate.is-open');
    return !gateOpen && (!v || !v.innerHTML.trim());
  }
  function fatal(detail) {
    if (fatalShown || !doc || !doc.body) return;
    fatalShown = true;
    var st = doc.createElement('style');
    st.textContent = '.xc-fatal{position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;padding:24px;background:#F6F1E8;font-family:system-ui,-apple-system,"Noto Sans TC",sans-serif}' +
      '.xc-fatal__card{width:min(440px,100%);padding:36px 28px;background:#FFFDF9;border:1px solid rgba(184,151,90,.35);border-radius:20px;text-align:center;box-shadow:0 30px 60px -36px rgba(22,24,29,.45)}' +
      '.xc-fatal__t{margin:0 0 10px;font-size:20px;color:#16181D;letter-spacing:.04em}.xc-fatal__s{margin:0 0 8px;color:#4A4C52;font-size:14px;line-height:1.8}' +
      '.xc-fatal__d{margin:0 0 22px;color:#8A8C92;font-size:12px;line-height:1.7;word-break:break-all}' +
      '.xc-fatal__b{display:inline-block;margin:4px;padding:11px 22px;border-radius:999px;border:1px solid #16181D;background:#16181D;color:#F6F1E8;font-size:14px;cursor:pointer}' +
      '.xc-fatal__b--g{background:transparent;color:#16181D}';
    doc.head.appendChild(st);
    var box = doc.createElement('div'); box.className = 'xc-fatal'; box.setAttribute('role', 'alert');
    var msg = String((detail && (detail.message || detail)) || '未知的錯誤').slice(0, 300);
    box.innerHTML = '<div class="xc-fatal__card"><h1 class="xc-fatal__t">畫面載入失敗</h1>' +
      '<p class="xc-fatal__s">資料沒有受到影響。請按「重新載入」；若仍無法開啟，請確認網路連線，或先登出再重新登入。</p>' +
      '<p class="xc-fatal__d"></p><button type="button" class="xc-fatal__b" data-fatal="reload">重新載入</button>' +
      '<button type="button" class="xc-fatal__b xc-fatal__b--g" data-fatal="reset">登出後重新載入</button></div>';
    box.querySelector('.xc-fatal__d').textContent = '錯誤說明：' + msg;
    box.addEventListener('click', function (e) {
      var b = e.target.closest('[data-fatal]'); if (!b) return;
      if (b.getAttribute('data-fatal') === 'reset') { try { root.localStorage.removeItem('xc.gas.cred.' + APP); } catch (x) { /* */ } }
      root.location.reload();
    });
    doc.body.appendChild(box);
  }
  /* 錯誤發生在初始化期間，或發生後畫面沒有內容，才顯示（一般操作中的小錯誤不打斷使用） */
  var bootStarted = false;
  function onError(e) {
    var d = e && (e.error || e.reason || e.message) || e;
    var early = !bootStarted;   // 程式載入期間（初始化前）的錯誤：之後的畫面一定不完整
    setTimeout(function () { if (early || !booted || viewEmpty()) fatal(d); }, 300);
  }
  root.addEventListener('error', function (e) { if (e && e.target && e.target !== root && e.target.tagName) return; onError(e); });
  root.addEventListener('unhandledrejection', onError);
  /* 看門狗：開啟 12 秒後畫面仍空白（沒有內容也沒有登入畫面）→ 顯示錯誤說明 */
  if (doc) doc.addEventListener('DOMContentLoaded', function () {
    setTimeout(function () { if (APP !== 'home' && viewEmpty() && !(doc.querySelector('.xc-busy.is-open'))) fatal('資料載入逾時（' + Math.round((Date.now() - bootT0) / 1000) + ' 秒），請確認網路連線'); }, 12000);
  });
  var CRED_KEY = 'xc.gas.cred.' + APP;
  var POLL_MS = Math.max(10, Number(CFG.pollSeconds) || 30) * 1000;
  var GSI_SRC = 'https://accounts.google.com/gsi/client';

  var cred = null, identity = null, meta = {}, booted = false, authed = false, polling = null;
  var readyResolve, authedResolve;
  var ready = new Promise(function (r) { readyResolve = r; });
  var authedP = new Promise(function (r) { authedResolve = r; });

  function err(code, message) {
    var E = XC.StoreError;
    if (E) return new E(code, message);
    var e = new Error(message); e.code = code; return e;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function netError(write) {
    var off = root.navigator && root.navigator.onLine === false;
    if (!write) return err('offline', off ? '目前沒有網路連線，恢復連線後會自動更新' : '無法連線到資料中心，請確認網路後重新整理');
    return err('offline', off ? '目前沒有網路連線，這次的變更沒有存入。恢復連線後請再試一次'
      : '無法連線到資料中心，這次的變更沒有確認存入。請稍後重新整理，確認資料後再試');
  }
  function configured() { return !!(CFG.gasUrl && /^https:\/\//.test(CFG.gasUrl) || (CFG.gasUrl && /^http:\/\/(localhost|127\.0\.0\.1)/.test(CFG.gasUrl))); }

  /* ---------------------------------------------------------------- 傳輸
   * 一律 POST text/plain（不觸發 CORS 預檢）；身分以 Google ID token 放在內容中，不放網址 */
  function post(action, payload, opt) {
    if (!configured()) return Promise.reject(err('config', '尚未設定資料中心網址（config.js 的 gasUrl）'));
    var body = Object.assign({}, payload || {}, { action: action, app: APP, token: cred ? cred.credential : null });
    var tries = (opt && opt.retry) || 0, write = action === 'op' || action === 'blob.put';
    function attempt(n) {
      return root.fetch(CFG.gasUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body), cache: 'no-store', redirect: 'follow' })
        .then(function (r) {
          if (!r.ok) throw netError(write);
          return r.json().catch(function () { throw err('server', '資料中心回應格式不正確，請確認 Apps Script 已部署為網頁應用程式'); });
        })
        .then(function (j) {
          if (j && j.ok === false) {
            if (j.code === 'auth' && action !== 'auth') authLost(j.message);
            throw err(j.code || 'server', j.message || '資料中心處理失敗');
          }
          return j;
        }, function (e) {
          if (e && e.code && e.code !== 'offline') throw e;
          if (n < tries) return wait(800 * (n + 1)).then(function () { return attempt(n + 1); });
          throw netError(write);
        });
    }
    return attempt(0);
  }

  /* ---------------------------------------------------------------- 資料層 */
  var adapter = {
    remote: true,
    kind: 'gas',
    load: function () { return post('load', {}); },
    save: function () { return true; },
    commit: function () { /* 寫入改由 call() 送出 */ },
    backup: function () { return true; },
    clear: function () { },
    loadBackup: function () { return null; },
    /** op＝{method, args, opId, rev}；同一 opId 重送不會重複執行 */
    call: function (op) { return post('op', op, { retry: 2 }); },
    fetchLineQuota: function () {
      if (!authed || !identity || identity.role !== 'admin') return Promise.resolve(null);
      return post('lineQuota', {}).then(function (j) { return j.quota || null; }, function () { return null; });
    },
    requestFull: function () { setTimeout(poll, 0); }
  };

  /* ---------------------------------------------------------------- 照片與截圖：Google 雲端硬碟 */
  function blobToDataUrl(blob) {
    return new Promise(function (res, rej) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.onerror = function () { rej(fr.error); }; fr.readAsDataURL(blob); });
  }
  var getQueue = {}, getTimer = null;
  function flushGets() {
    getTimer = null;
    var batch = getQueue; getQueue = {};
    var ids = Object.keys(batch);
    if (!ids.length) return;
    authedP.then(function () { return post('blob.get', { ids: ids }, { retry: 1 }); }).then(function (j) {
      var files = (j && j.files) || {};
      ids.forEach(function (id) { var d = files[id]; batch[id].forEach(function (cb) { cb[0](d ? { url: d, size: d.length } : null); }); });
    }, function (e) { ids.forEach(function (id) { batch[id].forEach(function (cb) { cb[1](e); }); }); });
  }
  function BlobBackend() { }
  BlobBackend.prototype.kind = 'drive';
  BlobBackend.prototype.label = 'Google 雲端硬碟（只有星慈看得到）';
  BlobBackend.prototype.open = function () { return Promise.resolve(this); };
  BlobBackend.prototype.put = function (id, blob, m, dataUrl) {
    return (dataUrl ? Promise.resolve(dataUrl) : blobToDataUrl(blob)).then(function (d) {
      return authedP.then(function () {
        return post('blob.put', { id: id, kind: (m && m.kind) || 'photo', name: (m && m.name) || id, mime: blob.type || 'image/jpeg', base64: d.slice(d.indexOf(',') + 1) }, { retry: 1 });
      }).then(function () { return { id: id, url: d, size: blob.size }; }, function (e) {
        throw err('blob-failed', '圖片沒有存入雲端硬碟：' + ((e && e.message) || '請再試一次'));
      });
    });
  };
  BlobBackend.prototype.get = function (id) {
    return new Promise(function (res, rej) {
      (getQueue[id] = getQueue[id] || []).push([res, rej]);
      if (!getTimer) getTimer = setTimeout(flushGets, 40);
    });
  };
  BlobBackend.prototype.remove = function (id) { return post('blob.remove', { id: id }).then(function () { }, function () { }); };
  BlobBackend.prototype.list = function () { return Promise.resolve([]); };

  /* ---------------------------------------------------------------- 登入 */
  function loadCred() { try { var c = JSON.parse(root.localStorage.getItem(CRED_KEY)); return c && c.credential ? c : null; } catch (e) { return null; } }
  function saveCred(c) { try { root.localStorage.setItem(CRED_KEY, JSON.stringify(c)); } catch (e) { /* 無痕模式：只存在這次開啟 */ } }
  function clearCred() { cred = null; try { root.localStorage.removeItem(CRED_KEY); } catch (e) { /* */ } }
  function decodeJwt(t) {
    try {
      var p = String(t).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      while (p.length % 4) p += '=';
      var bin = root.atob(p), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) { return {}; }
  }
  function fresh(c) { return c && c.exp && c.exp * 1000 > Date.now() + 60000; }

  function authenticate() {
    busy(true, '正在載入資料…');
    return post('auth', {}).then(function (j) {
      identity = j.identity; meta = j.meta || {};
      authed = true; authedResolve();
      if (XC.store && XC.store.replaceState) XC.store.replaceState(j.state, j.rev);
      if (APP === 'desk') { gate(false); paintMe(); }
      busy(false);
      markReady();
      startPolling();
      if (XC.store && XC.store.refreshLineQuota && identity.role === 'admin') XC.store.refreshLineQuota().then(function () { if (XC.nav) XC.nav._dispatch(); }, function () { });
      return identity;
    }, function (e) {
      busy(false);
      throw e;
    });
  }
  function signInWithCredential(credential) {
    var claims = decodeJwt(credential);
    cred = { credential: credential, email: claims.email || '', exp: claims.exp || 0 };
    saveCred(cred);
    gateMsg('');
    return authenticate().then(function (me) {
      if (APP === 'order' && XC.session) {
        try { XC.session.signIn(me.agentId); } catch (e) { /* */ }
        if (XC.ui) XC.ui.toast('歡迎回來，' + (me.name || ''));
        if (XC.nav) { var c = XC.nav.current(); if (c.path === '/login' || c.path === '/') XC.nav.go('/shop', null, null, { replace: true }); else XC.nav._dispatch(); }
      }
      return me;
    }, function (e) {
      clearCred(); identity = null;
      var msg = (e && e.message) || '登入失敗，請再試一次';
      gateMsg(msg);
      if (XC.ui && APP === 'order') XC.ui.toast(msg, { type: 'error', duration: 6000 });
      if (root.google && root.google.accounts && root.google.accounts.id) try { root.google.accounts.id.disableAutoSelect(); } catch (x) { /* */ }
      throw e;
    });
  }
  function signOut() {
    clearCred(); identity = null; authed = false;
    try { if (root.google && root.google.accounts && root.google.accounts.id) root.google.accounts.id.disableAutoSelect(); } catch (e) { /* */ }
    stopPolling();
    /* 重新開啟頁面，記憶體中的資料一併清除 */
    var home = APP === 'order' ? '#/login' : '';
    setTimeout(function () { root.location.replace(root.location.pathname + home); root.location.reload(); }, 50);
  }
  function authLost(message) {
    if (!identity) return;
    clearCred(); identity = null; authed = false; stopPolling();
    authedP = new Promise(function (r) { authedResolve = r; });
    var msg = message || '登入已過期，請重新登入';
    if (APP === 'desk') { gate(true); gateMsg(msg); mountButton(doc.querySelector('.xc-gate [data-gsi]')); }
    else if (XC.nav) { if (XC.ui) XC.ui.toast(msg, { type: 'error', duration: 6000 }); XC.nav.go('/login', null, null, { replace: true }); }
  }

  /* Google Identity Services（Sign in with Google） */
  var gsiP = null, gsiInit = false;
  function loadGsi() {
    if (gsiP) return gsiP;
    gsiP = new Promise(function (res, rej) {
      if (root.google && root.google.accounts && root.google.accounts.id) return res(root.google);
      var s = doc.createElement('script'); s.src = GSI_SRC; s.async = true; s.defer = true;
      s.onload = function () { res(root.google); };
      s.onerror = function () { gsiP = null; rej(err('gsi', '無法載入 Google 登入，請確認網路連線後重新整理')); };
      doc.head.appendChild(s);
    });
    return gsiP;
  }
  function initGsi(g) {
    if (gsiInit) return;
    if (!CFG.googleClientId) throw err('config', '尚未設定 Google 登入用戶端 ID（config.js 的 googleClientId）');
    g.accounts.id.initialize({
      client_id: CFG.googleClientId,
      callback: function (r) { if (r && r.credential) signInWithCredential(r.credential).catch(function () { /* 已提示 */ }); },
      auto_select: true,
      cancel_on_tap_outside: false
    });
    gsiInit = true;
  }
  function mountButton(el) {
    if (!el) return;
    if (el.getAttribute('data-gsi-mounted') === '1' && el.childNodes.length) return;
    el.setAttribute('data-gsi-mounted', '1');
    loadGsi().then(function (g) {
      initGsi(g);
      var w = Math.min(320, Math.max(220, el.clientWidth || 300));
      g.accounts.id.renderButton(el, { type: 'standard', theme: APP === 'desk' ? 'filled_black' : 'outline', size: 'large', text: 'signin_with', shape: 'pill', width: w, locale: 'zh-TW' });
      try { g.accounts.id.prompt(); } catch (e) { /* */ }
    }, function (e) {
      el.removeAttribute('data-gsi-mounted');
      gateMsg(e.message);
      var m = el.parentNode && el.parentNode.querySelector('[data-gsi-msg]'); if (m) m.textContent = e.message;
    }).catch(function (e) { gateMsg((e && e.message) || '無法顯示 Google 登入'); });
  }

  /* ---------------------------------------------------------------- 同步（以資料中心為準） */
  function poll() {
    if (!authed || !XC.store) return Promise.resolve();
    if (doc && doc.visibilityState === 'hidden') return Promise.resolve();
    if (XC.store.pendingWrites && XC.store.pendingWrites() > 0) return Promise.resolve();
    if (cred && !fresh(cred) && root.google && root.google.accounts) { try { root.google.accounts.id.prompt(); } catch (e) { /* */ } }
    return post('load', { sinceRev: XC.store.revision() }).then(function (j) {
      if (j.meta) meta = j.meta;
      offline(false);
      if (j.unchanged || !j.state) return;
      if (XC.store.pendingWrites() > 0) return;
      XC.store.replaceState(j.state, j.rev, { type: 'sync', remote: true });
    }, function (e) { if (e && e.code === 'offline') offline(true); });
  }
  function startPolling() { stopPolling(); polling = setInterval(poll, POLL_MS); }
  function stopPolling() { if (polling) clearInterval(polling); polling = null; }
  if (doc) doc.addEventListener('visibilitychange', function () { if (doc.visibilityState === 'visible') poll(); });
  root.addEventListener('online', function () { offline(false); poll(); });
  root.addEventListener('offline', function () { offline(true); });

  /* ---------------------------------------------------------------- 畫面：登入閘門、儲存中、離線、錯誤 */
  var CSS = [
    '.xc-gate{position:fixed;inset:0;z-index:900;display:none;align-items:center;justify-content:center;padding:24px;background:radial-gradient(120% 90% at 50% 0%,#FDFBF7 0%,#F6F1E8 55%,#EFE6D6 100%)}',
    '.xc-gate.is-open{display:flex}',
    '.xc-gate__card{width:min(420px,100%);text-align:center;padding:44px 32px 36px;background:#FFFDF9;border:1px solid rgba(184,151,90,.35);border-radius:22px;box-shadow:0 30px 60px -36px rgba(22,24,29,.45)}',
    '.xc-gate__logo{width:88px;height:auto;margin:0 auto 18px;display:block}',
    '.xc-gate__t{margin:0;font:600 22px/1.4 var(--xc-serif,serif);color:#16181D;letter-spacing:.06em}',
    '.xc-gate__s{margin:8px 0 26px;color:#6B6E75;font-size:14px;line-height:1.8}',
    '.xc-gate__btn{display:flex;justify-content:center;min-height:44px}',
    '.xc-gate__msg{min-height:1.6em;margin:16px 0 0;color:#A4432F;font-size:13px;line-height:1.7}',
    '.xc-gate__rule{height:1px;margin:26px auto 14px;width:60%;background:linear-gradient(90deg,transparent,#B8975A,transparent)}',
    '.xc-gate__fine{color:#8A8C92;font-size:12px}',
    '.xc-busy{position:fixed;inset:0;z-index:950;display:none;align-items:center;justify-content:center;background:rgba(246,241,232,.55);backdrop-filter:blur(1.5px)}',
    '.xc-busy.is-open{display:flex}',
    '.xc-busy__pill{display:flex;align-items:center;gap:10px;padding:12px 20px;border-radius:999px;background:#16181D;color:#F6F1E8;font-size:14px;letter-spacing:.04em;box-shadow:0 16px 40px -18px rgba(0,0,0,.6)}',
    '.xc-busy__dot{width:14px;height:14px;border-radius:50%;border:2px solid rgba(232,211,162,.35);border-top-color:#E8D3A2;animation:xcspin .8s linear infinite}',
    '@keyframes xcspin{to{transform:rotate(360deg)}}',
    '.xc-offline{position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:960;display:none;padding:9px 16px;border-radius:999px;background:#7A5A1E;color:#FFF8E8;font-size:13px;box-shadow:0 10px 30px -12px rgba(0,0,0,.5)}',
    '.xc-offline.is-open{display:block}',
    '.xc-gas-out{margin-top:8px;font-size:12px;color:inherit;opacity:.75;background:none;border:0;padding:0;cursor:pointer;text-decoration:underline;text-underline-offset:3px}'
  ].join('\n');
  function injectCss() {
    if (!doc || doc.getElementById('xc-gas-css')) return;
    var st = doc.createElement('style'); st.id = 'xc-gas-css'; st.textContent = CSS; doc.head.appendChild(st);
  }
  function el(cls, html) { var d = doc.createElement('div'); d.className = cls; d.innerHTML = html || ''; doc.body.appendChild(d); return d; }
  var gateEl = null, busyEl = null, offEl = null, busyTimer = null;
  function gate(open) {
    if (APP !== 'desk' || !doc) return;
    if (!gateEl) {
      var root0 = (doc.querySelector('meta[name="xc-root"]') || { getAttribute: function () { return '../'; } }).getAttribute('content');
      gateEl = el('xc-gate', '<div class="xc-gate__card" role="dialog" aria-modal="true" aria-label="登入經營後台">' +
        '<img class="xc-gate__logo" src="' + root0 + 'assets/img/logo-mark.png" alt="星慈">' +
        '<h1 class="xc-gate__t">星慈・經營後台</h1>' +
        '<p class="xc-gate__s">請以星慈本人的 Google 帳號登入<br>資料存放於星慈的 Google 試算表</p>' +
        '<div class="xc-gate__btn" data-gsi></div><p class="xc-gate__msg" data-gsi-msg role="alert"></p>' +
        '<div class="xc-gate__rule"></div><div class="xc-gate__fine">關係經營管理中心</div></div>');
    }
    gateEl.classList.toggle('is-open', !!open);
    if (open && configured()) mountButton(gateEl.querySelector('[data-gsi]'));
  }
  function gateMsg(text) {
    if (!doc) return;
    doc.querySelectorAll('[data-gsi-msg]').forEach(function (m) { m.textContent = text || ''; });
  }
  function busy(on, text) {
    if (!doc || !doc.body) return;
    if (!busyEl) busyEl = el('xc-busy', '<div class="xc-busy__pill" role="status" aria-live="polite"><span class="xc-busy__dot"></span><span data-busy-t>儲存中…</span></div>');
    clearTimeout(busyTimer);
    if (on) {
      busyEl.querySelector('[data-busy-t]').textContent = text || '儲存中…';
      busyTimer = setTimeout(function () { busyEl.classList.add('is-open'); }, 200);
    } else busyEl.classList.remove('is-open');
  }
  function offline(on) {
    if (!doc || !doc.body) return;
    if (!offEl) offEl = el('xc-offline', '目前離線：登入、送出與更新資料需要網路，恢復連線後自動更新');
    offEl.classList.toggle('is-open', !!on);
  }
  function paintMe() {
    var box = doc && doc.getElementById('me');
    if (!box || !identity || box.querySelector('.xc-gas-out')) return;
    var b = doc.createElement('button'); b.type = 'button'; b.className = 'xc-gas-out'; b.textContent = '登出 ' + (identity.email || '');
    b.addEventListener('click', signOut);
    box.appendChild(b);
  }
  function showSaveError(e) {
    if (!XC.ui || !XC.ui.modal) return;
    XC.ui.modal({
      title: '這次的變更沒有存入',
      body: '<p class="xc-meta" style="margin:0 0 10px;color:var(--xc-ink,#16181D)">' + XC.ui.esc((e && e.message) || '資料中心沒有確認這次的變更') + '</p>' +
        '<p class="xc-fine" style="margin:0">畫面已換回資料中心的最新資料，請確認後再操作一次。</p>',
      foot: [{ label: '知道了' }]
    });
  }

  /* ---------------------------------------------------------------- 啟動 */
  function markReady() { if (!booted) { booted = true; readyResolve(); } if (XC.nav && XC.nav._dispatch) XC.nav._dispatch(); }
  function holdRouter() {
    if (!booted) return true;
    if (APP === 'desk' && !authed) return true;
    return false;
  }
  function boot() {
    injectCss();
    if (root.navigator && root.navigator.onLine === false) offline(true);
    if (XC.store && XC.store.subscribe) XC.store.subscribe(function (ev) {
      if (!ev) return;
      if (APP === 'desk') setTimeout(paintMe, 0);   // 側欄個人區重繪後補回「登出」
      if (ev.type === 'saving') busy(true, '儲存中…');
      else if ((ev.type === 'saved' || ev.type === 'sync') && ev.remote && !XC.store.pendingWrites()) busy(false);
      else if (ev.type === 'save.error') { busy(false); if (ev.error && ev.error.code !== 'auth') showSaveError(ev.error); }
    });
    if (!configured()) {
      booted = true;
      var msg = '尚未完成設定：請在 config.js 填入資料中心網址（gasUrl）與 Google 登入用戶端 ID（googleClientId）';
      if (APP === 'desk') { gate(true); gateMsg(msg); } else { readyResolve(); if (XC.nav) XC.nav._dispatch(); setTimeout(function () { gateMsg(msg); }, 0); }
      return;
    }
    var c = loadCred();
    if (fresh(c)) {
      cred = c;
      authenticate().catch(function (e) {
        clearCred(); identity = null;
        if (APP === 'desk') { gate(true); gateMsg(e.code === 'auth' ? '' : ((e && e.message) || '')); }
        markReady();
        if (e.code === 'offline') offline(true);
      });
    } else {
      if (c) clearCred();
      if (APP === 'desk') gate(true);
      markReady();
    }
  }
  function safeBoot() { bootStarted = true; try { boot(); } catch (e) { fatal(e); } }
  if (doc) {
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', safeBoot); else setTimeout(safeBoot, 0);
  }

  XC.gas = {
    active: true,
    fatal: fatal,
    app: APP,
    config: CFG,
    adapter: adapter,
    BlobBackend: BlobBackend,
    ready: ready,
    holdRouter: holdRouter,
    identity: function () { return identity; },
    agentId: function () { return identity && identity.role === 'agent' ? identity.agentId : null; },
    meta: function () { return meta; },
    signInWithCredential: signInWithCredential,
    signOut: signOut,
    mountButton: mountButton,
    call: function (action, payload) { return post(action, payload, { retry: 1 }); },
    /** 發送測試訊息給星慈本人的 LINE（後台 LINE 預覽「測試給自己」） */
    lineTest: function (text) { return post('line.test', { text: text }); },
    /** 立即同步（重新取得資料中心的資料） */
    refresh: poll
  };
})(typeof window !== 'undefined' ? window : globalThis);
