/*!
 * 星慈・關係經營管理中心 — 畫面共用工具（core/ui.js）
 *
 *   XC.fmt   數字、金額、日期格式（日期一律 yyyy.mm.dd）
 *   XC.nav   導覽與深連結協定（hash route＋查詢參數）
 *   XC.ui    元件小工具：esc/html、tag、money、countUp、toast、modal、confirm、mount、icon
 *
 * 需先載入 data.js → pricing.js → store.js。用法見 CORE_GUIDE.md。
 */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  var doc = root.document;

  /* ================================================================
   * XC.fmt
   * ================================================================ */
  var fmt = XC.fmt = {
    num: function (n) { return (Math.round(Number(n) || 0)).toLocaleString('en-US'); },
    money: function (n) { var v = Math.round(Number(n) || 0); return (v < 0 ? '－' : '') + 'NT$ ' + Math.abs(v).toLocaleString('en-US'); },
    signed: function (n) { var v = Math.round(Number(n) || 0); return (v > 0 ? '＋' : v < 0 ? '－' : '') + Math.abs(v).toLocaleString('en-US'); },
    date: function (iso) { return iso ? String(iso).slice(0, 10).replace(/-/g, '.') : '—'; },
    datetime: function (iso) { if (!iso) return '—'; var s = String(iso); return s.slice(0, 10).replace(/-/g, '.') + (s.length > 10 ? ' ' + s.slice(11, 16) : ''); },
    md: function (iso) { return iso ? String(iso).slice(5, 10).replace('-', '.') : '—'; },
    pct: function (v, digits) { return ((Number(v) || 0) * 100).toFixed(digits === undefined ? 0 : digits) + '%'; },
    days: function (n) { if (n === 0) return '今天'; return n > 0 ? n + ' 天後' : '逾期 ' + (-n) + ' 天'; },
    /** 收件資料：{name, phone, address} 或一段文字 → 「收件人｜電話｜地址」（沒有資料回傳空字串） */
    shipTo: function (v) {
      if (!v) return '';
      if (typeof v !== 'object') return String(v);
      return [v.name, v.phone, v.address].filter(function (x) { return x && String(x).trim(); }).join('｜');
    }
  };

  /* ================================================================
   * XC.nav — 導覽與深連結協定
   *   網址：  #/路徑?鍵=值&鍵=值1,值2
   *   範例：  #/orders?status=待確認&agent=明潔
   *   跨區：  ../desk/index.html#/orders?status=待出貨（由 XC.nav.href(path, query, 'desk') 產生）
   *   元素：  <a data-nav="/orders" data-q-status="待確認">…</a>
   *           <div class="xc-stat" data-nav="#/accounts?status=偏低">…</div>
   * ================================================================ */
  function encodeQuery(q) {
    if (!q) return '';
    var parts = [];
    Object.keys(q).forEach(function (k) {
      var v = q[k];
      if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) return;
      if (Array.isArray(v)) v = v.join(',');
      parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)).replace(/%2C/g, ','));
    });
    return parts.length ? '?' + parts.join('&') : '';
  }
  function decodeQuery(s) {
    var q = {};
    if (!s) return q;
    s.replace(/^\?/, '').split('&').forEach(function (pair) {
      if (!pair) return;
      var i = pair.indexOf('=');
      var k = decodeURIComponent(i < 0 ? pair : pair.slice(0, i));
      var v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
      q[k] = v;
    });
    return q;
  }
  function currentApp() { return (doc && doc.body && doc.body.getAttribute('data-app')) || 'home'; }
  /* 單一 HTML 版（<meta name="xc-single">）：首頁、前台、後台是同一份文件的三個區段，網址為 #/home、#/order/…、#/desk/…
   *   路由表照舊寫 '/shop'、'/orders'；nav.current() 去掉區段前綴，href() 補上區段前綴。多檔版本不受影響。 */
  var SINGLE = !!(doc && doc.querySelector('meta[name="xc-single"]'));
  var SEC_RE = /^\/(home|order|desk)(?=[\/?]|$)/;
  function appRoot() {
    var m = doc && doc.querySelector('meta[name="xc-root"]');
    return m ? m.getAttribute('content') : './';
  }

  var routes = [], routerOpt = null, lastCtx = null, dirty = false, toastQueue = [];
  /* 頁面表單或抽屜內的欄位有輸入過、尚未儲存 → 視為編輯中（重繪後歸零）
   * 輸入即存的欄位（叫貨數量 data-qty、叫貨草稿 data-cart-field、回報草稿 data-draft）重繪後會帶回原值，不算 */
  function autoSaved(t) { return t.hasAttribute('data-search') || t.hasAttribute('data-qty') || t.hasAttribute('data-cart-field') || t.hasAttribute('data-draft') || t.type === 'checkbox' || t.type === 'file'; }
  if (doc) doc.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.closest || autoSaved(t)) return;
    if (t.closest('.dk-drawer') || (t.closest('form') && t.closest('#view'))) dirty = true;
  }, true);

  /* 改寫網址（不留歷史）：預覽環境（沙箱 iframe、about:srcdoc）不允許 replaceState，改用 hash；hash 也不能改時回傳 false，不中斷畫面 */
  function safeReplace(url, setHash) {
    try { root.history.replaceState(null, '', url); return true; } catch (e) { /* 預覽環境 */ }
    if (setHash) { try { root.location.hash = url; } catch (e) { /* */ } }
    return false;
  }
  var nav = XC.nav = {
    /* 正式部署版的資料夾名稱由 config.js 的 paths 指定（前台、後台網址不同）；本機版維持 order／desk */
    APPS: (function (p) { p = p || {}; return { home: 'index.html', order: (p.order || 'order') + '/index.html', desk: (p.desk || 'desk') + '/index.html' }; })(root.XC_CONFIG && root.XC_CONFIG.paths),
    encodeQuery: encodeQuery,
    decodeQuery: decodeQuery,
    /** 產生連結；app 省略＝目前這一區 */
    single: SINGLE,
    href: function (path, query, app) {
      path = path || '/';
      if (path.charAt(0) !== '/') path = '/' + path;
      if (SINGLE) {
        if (SEC_RE.test(path)) return '#' + path + encodeQuery(query);   /* 已帶區段前綴（例如 data-nav="#/desk/orders"） */
        app = app || currentApp();
        return app === 'home' ? '#/home' : '#/' + app + (path === '/' ? '' : path) + encodeQuery(query);
      }
      var hash = '#' + path + encodeQuery(query);
      if (!app || app === currentApp()) return hash;
      return appRoot() + (nav.APPS[app] || app + '/index.html') + (app === 'home' && path === '/' ? '' : hash);
    },
    /** 前往；options.replace＝不留歷史 */
    go: function (path, query, app, options) {
      var url = nav.href(path, query, app);
      /* 單一 HTML 版跨區段：改 hash，由區段切換（xc-single 外殼）重新啟動目標區段 */
      if (SINGLE && app && app !== currentApp()) { root.location.hash = url; return; }
      if (url.charAt(0) === '#') {
        if (options && options.replace && root.history && root.history.replaceState && safeReplace(url)) {
          nav._dispatch();
        } else if (root.location.hash === url) { nav._dispatch(); }
        else root.location.hash = url;
      } else root.location.href = url;
    },
    /** 目前路由：{path, query, params} */
    current: function () {
      var h = (root.location.hash || '').replace(/^#/, '') || '/';
      if (SINGLE) h = h.replace(SEC_RE, '') || '/';
      var i = h.indexOf('?');
      var path = i < 0 ? h : h.slice(0, i);
      return { path: path || '/', query: decodeQuery(i < 0 ? '' : h.slice(i)), params: {} };
    },
    /** 只改查詢參數（篩選列用）；值為 null 代表移除 */
    setQuery: function (patch, options) {
      var c = nav.current();
      var q = Object.assign({}, c.query);
      Object.keys(patch).forEach(function (k) { if (patch[k] === null || patch[k] === '') delete q[k]; else q[k] = patch[k]; });
      nav.go(c.path, q, null, options || { replace: true });
    },
    /** 查詢參數 → 陣列（逗號分隔） */
    list: function (v) { return v ? String(v).split(',').filter(Boolean) : []; },
    /** 樣板用：產生 data-nav 屬性字串 */
    attr: function (path, query, app) { return 'data-nav="' + XC.ui.esc(nav.href(path, query, app)) + '"'; },
    /**
     * 註冊路由並啟動
     *   table：{ '/orders': fn(ctx), '/agents/:id': fn(ctx), '*': fn(ctx) }
     *   opt：{ outlet: Element, default: '/', rerenderOnStore: true, onChange: fn(ctx) }
     *   fn 回傳 HTML 字串或 Node；ctx = {path, query, params, outlet}
     */
    router: function (table, opt) {
      routes = Object.keys(table).map(function (pattern) {
        var keys = [];
        var re = pattern === '*' ? /.*/ : new RegExp('^' + pattern.replace(/\/:([^/]+)/g, function (_, k) { keys.push(k); return '/([^/]+)'; }) + '/?$');
        return { pattern: pattern, re: re, keys: keys, fn: table[pattern] };
      });
      routerOpt = Object.assign({ rerenderOnStore: true }, opt || {});
      root.addEventListener('hashchange', nav._dispatch);
      if (routerOpt.rerenderOnStore && XC.store) {
        /* 其他分頁寫入（sync）時：沒有在編輯就原地重繪；正在填表單、開著視窗或抽屜裡有輸入，就保留畫面，改顯示「資料已更新」讓使用者自己決定 */
        XC.store.subscribe(function (ev) {
          if (!lastCtx) return;
          if (ev && ev.type === 'sync' && nav.isEditing()) { nav.syncNotice(); return; }
          render(lastCtx, true);
        });
      }
      if (!root.location.hash && routerOpt.default) safeReplace('#' + routerOpt.default, true);
      else if (SINGLE && nav.current().path === '/' && routerOpt.default) safeReplace(nav.href(routerOpt.default), true);
      nav._dispatch();
    },
    _dispatch: function () {
      if (!routerOpt) return;
      /* 正式部署版：登入與載入資料完成前不繪製頁面（XC.gas 完成後會再呼叫） */
      if (XC.gas && XC.gas.active && XC.gas.holdRouter()) return;
      var c = nav.current();
      for (var i = 0; i < routes.length; i++) {
        var r = routes[i], m = c.path.match(r.re);
        if (m && r.pattern !== '*') {
          r.keys.forEach(function (k, j) { c.params[k] = decodeURIComponent(m[j + 1]); });
          c.route = r; return render(c, false);
        }
      }
      var star = routes.filter(function (r) { return r.pattern === '*'; })[0];
      if (star) { c.route = star; render(c, false); }
    },
    /** 是否正在編輯：開著視窗、抽屜或頁面內的欄位有輸入過或正在輸入 */
    isEditing: function () {
      if (!doc) return false;
      if (doc.querySelector('.xc-overlay')) return true;
      var a = doc.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && !autoSaved(a) && a.closest && a.closest('#view, .dk-drawer')) return true;
      return dirty;
    },
    /** 「資料已更新」提示：按「重新整理畫面」才原地重繪（不重新載入整頁，輸入中的內容由使用者決定是否捨棄） */
    syncNotice: function () {
      if (!doc) return;
      var bar = doc.querySelector('.xc-syncbar');
      if (!bar) {
        bar = doc.createElement('div'); bar.className = 'xc-syncbar'; bar.setAttribute('role', 'status');
        bar.innerHTML = '<span class="xc-syncbar__dot"></span><span class="xc-syncbar__t">資料已更新：其他分頁有新的變更，畫面保留填寫中的內容</span>' +
          '<button type="button" class="xc-btn xc-btn--sm" data-sync="refresh">重新整理畫面</button><button type="button" class="xc-btn xc-btn--sm xc-btn--ghost" data-sync="later">稍後</button>';
        bar.addEventListener('click', function (e) {
          var b = e.target.closest('[data-sync]'); if (!b) return;
          if (b.getAttribute('data-sync') === 'refresh') { dirty = false; if (lastCtx) render(lastCtx, true); }
          nav.hideSyncNotice();
        });
        doc.body.appendChild(bar);
      }
      root.requestAnimationFrame(function () { bar.classList.add('is-open'); });
    },
    hideSyncNotice: function () { var bar = doc && doc.querySelector('.xc-syncbar'); if (bar) bar.remove(); },
    _highlight: function (path) {
      if (!doc) return;
      var els = doc.querySelectorAll('[data-route]');
      /* 子路徑只亮最相符的一項：/performance/agents 不同時點亮 /performance */
      var all = []; els.forEach(function (el) { all.push(el.getAttribute('data-route')); });
      var exact = all.indexOf(path) >= 0;
      els.forEach(function (el) {
        var r = el.getAttribute('data-route');
        var on = r === path || (!exact && r !== '/' && path.indexOf(r + '/') === 0);
        el.classList.toggle('is-active', on);
        if (on) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
      });
    }
  };
  function render(ctx, isRefresh) {
    var outlet = routerOpt.outlet;
    ctx.outlet = outlet;
    lastCtx = ctx;
    dirty = false; nav.hideSyncNotice();
    var y = root.scrollY;
    var out = ctx.route.fn(ctx);
    if (out !== undefined && outlet) {
      if (typeof out === 'string') outlet.innerHTML = out; else { outlet.innerHTML = ''; outlet.appendChild(out); }
      if (!isRefresh) { outlet.classList.remove('xc-view-enter'); void outlet.offsetWidth; outlet.classList.add('xc-view-enter'); root.scrollTo(0, 0); }
      else root.scrollTo(0, y);
      XC.ui.animateNumbers(outlet, isRefresh);
    }
    nav._highlight(ctx.path);
    if (routerOpt.onChange) routerOpt.onChange(ctx);
  }

  /* 全域點擊委派：任何 [data-nav] 元素都能深連結 */
  function navFromEl(el) {
    var target = el.getAttribute('data-nav');
    var q = {};
    Array.prototype.forEach.call(el.attributes, function (a) {
      if (a.name.indexOf('data-q-') === 0) q[a.name.slice(7)] = a.value;
    });
    var app = el.getAttribute('data-app-target');
    if (target.charAt(0) === '#') {
      var h = target.slice(1), i = h.indexOf('?');
      var base = decodeQuery(i < 0 ? '' : h.slice(i));
      nav.go(i < 0 ? h : h.slice(0, i), Object.assign(base, q), app);
    } else if (/^(\.\.?\/|https?:)/.test(target)) {
      root.location.href = target;
    } else {
      nav.go(target, q, app);
    }
  }
  if (doc) {
    doc.addEventListener('click', function (e) {
      var el = e.target.closest && e.target.closest('[data-nav]');
      if (!el || e.defaultPrevented) return;
      if (e.target.closest('button, input, select, textarea, label, a') && e.target.closest('button, input, select, textarea, label, a') !== el) return;
      if (e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      navFromEl(el);
    });
    doc.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var el = e.target;
      if (!el.hasAttribute || !el.hasAttribute('data-nav') || el.tagName === 'A' || el.tagName === 'BUTTON') return;
      e.preventDefault(); navFromEl(el);
    });
    /* 非連結元素自動補上鍵盤可及性 */
    var a11y = function (scope) {
      (scope || doc).querySelectorAll('[data-nav]:not(a):not(button):not([tabindex])').forEach(function (el) {
        el.setAttribute('tabindex', '0'); el.setAttribute('role', 'link');
      });
    };
    if (root.MutationObserver) new MutationObserver(function () { a11y(); }).observe(doc.documentElement, { childList: true, subtree: true });
    doc.addEventListener('DOMContentLoaded', function () { a11y(); });
  }

  /* ================================================================
   * XC.ui
   * ================================================================ */
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return s === null || s === undefined ? '' : String(s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); }
  function Raw(s) { this.s = s; }
  Raw.prototype.toString = function () { return this.s; };

  /* 狀態 → 標籤樣式 */
  var TAG_MAP = {
    ok: ['已完成', '已出貨', '已入帳', '充足', '已送出', '已綁定', '上架', '已回覆'],
    warn: ['待確認', '待核對', '即將到期', '偏低', '預扣中', '待出貨', '已排程', '價格未填', '需留意'],
    danger: ['已逾期', '用完', '發送失敗', '需補資料', '已退回', '需處理', '貨款不足', '疑似重複回報'],
    muted: ['已取消', '已暫停', '已封存', '未到期', '已結清', '下架', '未綁定', '未綁定 LINE', '未開放', '僅紀錄', '已更正', '已沖正', '未啟用'],
    info: ['今日節點', '備貨中', '已送出叫貨'],
    gold: ['新品', '直屬代理', '合作夥伴', '尊爵', '皇家', 'CEO']
  };
  function tagVariant(text) {
    for (var k in TAG_MAP) if (TAG_MAP[k].indexOf(text) >= 0) return k;
    return null;
  }

  var ICONS = {
    cart: '<path d="M3 4h2l2.2 10.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.2L20.5 7H6.2"/><circle cx="9.5" cy="19.5" r="1.2"/><circle cx="17" cy="19.5" r="1.2"/>',
    truck: '<path d="M2.5 6.5h11v9h-11z"/><path d="M13.5 9.5h4l3 3v3h-7"/><circle cx="6.5" cy="17.5" r="1.8"/><circle cx="17" cy="17.5" r="1.8"/>',
    wallet: '<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 9.5h18M16 14h2"/><path d="M6 6l9-2.5 1.5 2.5"/>',
    chart: '<path d="M4 20h16"/><path d="M6 16l4-5 3.5 3L19 7"/><path d="M15 7h4v4"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
    users: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.5 14.2A4.4 4.4 0 0 1 21 18.5"/>',
    star: '<path d="M12 2.5c.5 5 4.5 9 9.5 9.5-5 .5-9 4.5-9.5 9.5-.5-5-4.5-9-9.5-9.5 5-.5 9-4.5 9.5-9.5z"/>',
    home: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V20h12V9.5"/>',
    message: '<path d="M4 5.5h16v10H9l-4 3.5v-3.5H4z"/>',
    calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
    box: '<path d="M3.5 7.5L12 3l8.5 4.5v9L12 21l-8.5-4.5z"/><path d="M3.5 7.5L12 12l8.5-4.5M12 12v9"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
    ledger: '<path d="M6 3.5h12v17H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>'
  };

  var ui = XC.ui = {
    esc: esc,
    raw: function (s) { return new Raw(s); },
    /** 安全樣板：插入值自動跳脫；陣列會串接；用 XC.ui.raw() 插入已處理的 HTML */
    html: function (strings) {
      var out = strings[0];
      for (var i = 1; i < arguments.length; i++) {
        var v = arguments[i];
        if (Array.isArray(v)) v = v.map(function (x) { return x instanceof Raw ? x.s : esc(x); }).join('');
        else v = v instanceof Raw ? v.s : esc(v);
        out += v + strings[i];
      }
      return new Raw(out);
    },
    icon: function (name, cls) {
      return '<svg class="' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || '') + '</svg>';
    },
    tagVariant: tagVariant,
    /** 狀態標籤：variant 省略時依文字自動判斷 */
    tag: function (text, variant) {
      var v = variant || tagVariant(text) || 'muted';
      return '<span class="xc-tag xc-tag--' + v + '">' + esc(text) + '</span>';
    },
    /** 金額 HTML（單位縮小）；opt.count＝加上數字滾動 */
    money: function (n, opt) {
      opt = opt || {};
      var v = Math.round(Number(n) || 0);
      var numHtml = '<span' + (opt.count ? ' data-count="' + v + '"' : '') + '>' + Math.abs(v).toLocaleString('en-US') + '</span>';
      return '<span class="xc-money ' + (opt.cls || '') + '"><span class="xc-money__unit">' + (v < 0 ? '－' : '') + 'NT$</span>' + numHtml + '</span>';
    },
    /** 數字滾動 */
    countUp: function (el, to, opt) {
      opt = opt || {};
      var from = el.__xcVal !== undefined ? el.__xcVal : (opt.from !== undefined ? opt.from : 0);
      var dur = opt.duration || 900;
      var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.__xcVal = to;
      var format = opt.format || function (v) { return Math.round(v).toLocaleString('en-US'); };
      if (reduce || from === to) { el.textContent = format(to); return; }
      var t0 = null;
      function step(t) {
        if (!t0) t0 = t;
        var p = Math.min(1, (t - t0) / dur);
        var e = 1 - Math.pow(1 - p, 4);
        el.textContent = format(from + (to - from) * e);
        if (p < 1) root.requestAnimationFrame(step);
      }
      root.requestAnimationFrame(step);
    },
    /** 自動處理容器內 [data-count]；refresh＝只從舊值滾到新值 */
    animateNumbers: function (scope, refresh) {
      (scope || doc).querySelectorAll('[data-count]').forEach(function (el) {
        var to = Number(el.getAttribute('data-count'));
        var key = el.getAttribute('data-count-key');
        var prev = key && ui._numCache[key];
        if (refresh && prev === undefined) { el.textContent = Math.round(to).toLocaleString('en-US'); if (key) ui._numCache[key] = to; return; }
        el.__xcVal = prev !== undefined ? prev : 0;
        ui.countUp(el, to);
        if (key) ui._numCache[key] = to;
      });
    },
    _numCache: {},
    /** 水位條 */
    meter: function (value, max, opt) {
      var p = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
      var cls = (opt && opt.status === '用完') ? ' xc-meter--empty' : (opt && opt.status === '偏低') ? ' xc-meter--low' : '';
      return '<div class="xc-meter' + cls + '" role="meter" aria-valuemin="0" aria-valuemax="' + max + '" aria-valuenow="' + value + '"><div class="xc-meter__bar" style="width:' + (p * 100).toFixed(1) + '%"></div></div>';
    },
    avatar: function (name, cls) { return '<span class="xc-avatar ' + (cls || '') + '" aria-hidden="true">' + esc(String(name || '').replace(/\s*(小姐|先生)$/, '').slice(-1) || '·') + '</span>'; },
    /** 提示 */
    toast: function (message, opt) {
      /* 正式部署版：寫入尚未得到資料中心確認時，成功提示先保留，確認後才顯示；寫入失敗則捨棄（不假成功） */
      if ((!opt || (opt.type !== 'error' && !opt.now)) && XC.store && XC.store.pendingWrites && XC.store.pendingWrites() > 0) { toastQueue.push([message, opt]); return; }
      opt = opt || {};
      var box = doc.querySelector('.xc-toasts');
      if (!box) { box = doc.createElement('div'); box.className = 'xc-toasts'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite'); doc.body.appendChild(box); }
      var t = doc.createElement('div');
      t.className = 'xc-toast' + (opt.type === 'error' ? ' xc-toast--error' : '');
      t.innerHTML = '<span class="xc-toast__icon">' + (opt.type === 'error' ? '!' : '✓') + '</span><span>' + esc(message) + '</span>';
      box.appendChild(t);
      root.requestAnimationFrame(function () { t.classList.add('is-in'); });
      setTimeout(function () { t.classList.remove('is-in'); setTimeout(function () { t.remove(); }, 300); }, opt.duration || 2600);
    },
    /**
     * 視窗
     *   opt：{ title, body (HTML|Node), foot: [{label, variant:'primary'|'line'|'ghost'|'danger', onClick(close) }], wide, className, onClose }
     *   回傳：{ el, body, close }
     */
    modal: function (opt) {
      var ov = doc.createElement('div');
      ov.className = 'xc-overlay';
      ov.innerHTML = '<div class="xc-modal ' + (opt.wide ? 'xc-modal--wide ' : '') + (opt.className || '') + '" role="dialog" aria-modal="true" aria-label="' + esc(opt.title || '') + '">' +
        (opt.title !== undefined ? '<div class="xc-modal__head"><h2 class="xc-h2">' + esc(opt.title) + '</h2><button class="xc-modal__close" type="button" aria-label="關閉">×</button></div>' : '') +
        '<div class="xc-modal__body"></div>' + (opt.foot ? '<div class="xc-modal__foot"></div>' : '') + '</div>';
      var body = ov.querySelector('.xc-modal__body');
      if (typeof opt.body === 'string') body.innerHTML = opt.body; else if (opt.body) body.appendChild(opt.body);
      var prevFocus = doc.activeElement;
      function close(result) {
        ov.classList.remove('is-open');
        doc.removeEventListener('keydown', onKey);
        setTimeout(function () { ov.remove(); if (prevFocus && prevFocus.focus) prevFocus.focus(); }, 260);
        if (opt.onClose) opt.onClose(result);
      }
      function onKey(e) { if (e.key === 'Escape') close(); }
      if (opt.foot) {
        var foot = ov.querySelector('.xc-modal__foot');
        opt.foot.forEach(function (b) {
          var btn = doc.createElement('button');
          btn.type = 'button';
          btn.className = 'xc-btn' + (b.variant && b.variant !== 'primary' ? ' xc-btn--' + b.variant : '');
          btn.textContent = b.label;
          btn.addEventListener('click', function () { if (b.onClick) b.onClick(close, btn); else close(); });
          foot.appendChild(btn);
        });
      }
      var x = ov.querySelector('.xc-modal__close'); if (x) x.addEventListener('click', function () { close(); });
      ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
      doc.addEventListener('keydown', onKey);
      doc.body.appendChild(ov);
      root.requestAnimationFrame(function () { ov.classList.add('is-open'); var f = ov.querySelector('input, textarea, select, button:not(.xc-modal__close)'); if (f) f.focus({ preventScroll: true }); });
      return { el: ov, body: body, close: close };
    },
    /** 確認視窗 → Promise<boolean> */
    confirm: function (opt) {
      return new Promise(function (resolve) {
        var done = false;
        ui.modal({
          title: opt.title || '確認', body: '<p style="margin:0;color:var(--xc-ink-2)">' + esc(opt.message || '') + '</p>',
          foot: [
            { label: opt.cancelLabel || '返回', variant: 'ghost', onClick: function (c) { done = true; resolve(false); c(); } },
            { label: opt.confirmLabel || '確認', variant: opt.danger ? 'danger' : 'primary', onClick: function (c) { done = true; resolve(true); c(); } }
          ],
          onClose: function () { if (!done) resolve(false); }
        });
      });
    },
    /** 月結對帳列（前台與後台的對帳圖共用）：[[名稱, 金額文字, 是否為期末合計]]；＋／－標示增減 */
    statementLines: function (st) {
      return (st.rows || []).map(function (r) {
        var v = r.value || 0, t;
        if (r.kind === 'add') t = (v ? '＋' : '') + fmt.money(v);
        else if (r.kind === 'sub') t = (v ? '－' : '') + fmt.money(v);
        else if (r.kind === 'signed') t = (v > 0 ? '＋' : v < 0 ? '－' : '') + fmt.money(Math.abs(v));
        else t = fmt.money(v);
        /* kind 'part'：上一列金額中的運費說明（不計入平衡式），名稱前加全形空白縮排 */
        if (r.kind === 'part') return ['　' + r.label, fmt.money(v), false, 'part'];
        return [r.label, t, !!r.strong];
      });
    },
    /** 執行 store 動作並處理錯誤提示；成功時顯示 okMessage */
    act: function (fn, okMessage) {
      try { var r = fn(); if (okMessage) ui.toast(okMessage); return r; }
      catch (e) { ui.toast(e.message || '操作失敗', { type: 'error' }); if (!(e instanceof (XC.StoreError || Error))) throw e; return null; }
    },
    /** 掛載區塊：資料變動時自動重繪；回傳取消函式 */
    mount: function (el, renderFn) {
      function paint(refresh) {
        var out = renderFn(XC.store);
        if (typeof out === 'string') el.innerHTML = out; else if (out) { el.innerHTML = ''; el.appendChild(out); }
        ui.animateNumbers(el, refresh);
      }
      paint(false);
      return XC.store.subscribe(function () { paint(true); });
    },
    shake: function (el) { el.classList.remove('xc-shake'); void el.offsetWidth; el.classList.add('xc-shake'); }
  };

  if (XC.store && XC.store.init) XC.store.init();
  var REMOTE = !!(XC.gas && XC.gas.active);
  /* 舊版資料：主狀態裡的照片與截圖（dataURL）搬到照片空間，主狀態改存參照（正式部署版資料在後端，不需搬移） */
  if (!REMOTE && XC.blobs && XC.store && XC.store.relinkBinary) XC.blobs.ready.then(function () { return XC.blobs.migrateStore(XC.store); }).catch(function () { /* 搬不動的留在原處 */ });
  /* 保留中的成功提示：資料中心確認後顯示，失敗時捨棄 */
  if (XC.store && XC.store.subscribe) XC.store.subscribe(function (ev) {
    if (!ev || !toastQueue.length) return;
    if (ev.type === 'save.error') { toastQueue = []; return; }
    if (ev.remote && (ev.type === 'saved' || ev.type === 'sync') && !XC.store.pendingWrites()) { var q = toastQueue; toastQueue = []; q.forEach(function (t) { ui.toast(t[0], t[1]); }); }
  });
})(typeof window !== 'undefined' ? window : globalThis);

/* ================================================================
 * XC.session — 前台目前登入的代理（Google 登入串接前的本機替代）
 *   白名單：後台「綁定帳號與 LINE → 前台登入帳號」已填 Google 帳號、未封存的直屬代理（allowed）
 *   網址參數（?as=）不能登入、也不能切換身分；每次讀取 agentId() 都重新檢查白名單，移除帳號立即失效
 *   signIn(id)               以白名單內的代理登入（確認版登入視窗、登入頁「登入身分・切換」用）
 *   確認版帳號（代理代號@confirm.local）：確認版登入視窗「以期初代理快速開通並登入」建立；正式部署版不認
 *   signInWithGoogle(email)  串接 Google 後以登入信箱比對 findAgentByGoogle
 *   switchTo(id)             已登入時切換為另一位白名單代理
 *   handoff(id)              後台「開啟叫貨專區」：寫入一次性交接（2 分鐘內有效），前台開啟時登入該代理
 * ================================================================ */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  var KEY = 'xc.session.agent', SIGN = 'xc.order.signedIn', HAND = 'xc.session.handoff';
  function get(k) { try { return root.localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { if (v === null) root.localStorage.removeItem(k); else root.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  function deny(msg) { throw new XC.StoreError('not-allowed', msg || '這位代理尚未開通叫貨專區登入帳號'); }
  /* 正式部署版：身分來自 Google 登入（XC.gas 驗證後的代理），不可切換身分、不經後台交接 */
  function remote() { return !!(XC.gas && XC.gas.active); }
  function remoteId() { var me = remote() && XC.gas.identity(); return me && me.role === 'agent' ? me.agentId : null; }
  var session = XC.session = {
    /** 是否在前台登入白名單內 */
    allowed: function (id) {
      var a = id && XC.store.getAgent(id);
      /* 正式部署版不認確認版帳號（@confirm.local） */
      return !!(a && a.relation === '直屬' && a.status === 'active' && a.googleAccount && String(a.googleAccount).trim() && !(remote() && XC.store.isConfirmAccount && XC.store.isConfirmAccount(a.googleAccount)));
    },
    whitelist: function () { var r = remote() ? remoteId() : null; return XC.store.listAgents({ relation: '直屬' }).filter(function (a) { return session.allowed(a.id) && (!remote() || a.id === r); }); },
    /** 目前登入的代理 id；未登入或已不在白名單時回傳 null（並清除登入狀態） */
    agentId: function () {
      if (remote()) { var rid = remoteId(); return rid && session.allowed(rid) ? rid : null; }
      if (get(SIGN) !== '1') return null;
      var id = get(KEY);
      if (session.allowed(id)) return id;
      set(SIGN, null); return null;
    },
    signedIn: function () { return !!session.agentId(); },
    signIn: function (id) {
      if (remote() && id !== remoteId()) deny('請用自己的 Google 帳號登入叫貨專區');
      if (!session.allowed(id)) deny();
      if (!set(KEY, id) || !set(SIGN, '1')) deny('瀏覽器無法保存登入狀態，請關閉無痕模式後再試');
      return id;
    },
    signInWithGoogle: function (email) {
      var a = email && XC.store.findAgentByGoogle(String(email).trim());
      if (!a) deny('這個 Google 帳號尚未開通叫貨專區，請透過官方 LINE 與星慈聯繫');
      return session.signIn(a.id);
    },
    switchTo: function (id) { if (remote()) deny('正式版以 Google 帳號登入，無法切換身分'); if (!session.signedIn()) deny('請先登入'); return session.signIn(id); },
    signOut: function () { set(SIGN, null); if (remote()) XC.gas.signOut(); },
    /** 正式部署版：是否改用 Google 登入（登入頁顯示 Google 按鈕、隱藏切換身分） */
    remote: remote,
    /** 後台開啟某位代理的叫貨專區（同一瀏覽器）：一次性交接，不經網址參數 */
    handoff: function (id) {
      if (remote()) deny('正式版請代理用自己的 Google 帳號登入叫貨專區');
      if (!session.allowed(id)) deny('這位代理尚未開通叫貨專區登入帳號，請先新增 Google 帳號');
      set(HAND, JSON.stringify({ agentId: id, at: Date.now() }));
      return true;
    },
    consumeHandoff: function () {
      if (remote()) return null;
      var raw = get(HAND); if (!raw) return null;
      set(HAND, null);
      try { var h = JSON.parse(raw); if (h && Date.now() - h.at < 120000 && session.allowed(h.agentId)) return session.signIn(h.agentId); } catch (e) { /* */ }
      return null;
    },
    /* 相容舊呼叫：setAgent 只接受白名單內的代理 */
    setAgent: function (id) { if (session.allowed(id)) set(KEY, id); },
    clear: function () { set(SIGN, null); set(KEY, null); }
  };
})(typeof window !== 'undefined' ? window : globalThis);
