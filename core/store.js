/*!
 * 星慈・關係經營管理中心 — 資料存取與連動規則（core/store.js）
 *
 * 前台（/order）與後台（/desk）共用同一個 store：所有數字由這裡計算，頁面不可寫死。
 *
 * 結構
 *   XC.store            單例；XC.createStore(opt) 可另建（測試用）
 *   資料層 adapter       LocalAdapter（localStorage）｜MemoryAdapter（測試）｜GasAdapter（預留 Google Apps Script）
 *   事件                 store.subscribe(fn) → 每次資料變動後呼叫 fn(event, store)
 *   錯誤                 違反連動規則時丟出 XC.StoreError {code, message}
 *
 * 連動規則（實作位置）
 *   產品下架不影響已送出的單      → 叫貨單存品名與單價副本（submitOrder）
 *   叫貨單鎖定送出當時的單價      → order.items[].unitPrice、order.pricing（submitOrder）
 *   調級只影響之後的叫貨          → order.tierAtOrder；changeTier 只改 agent.orderTier
 *   有預扣中的單或餘額不可封存    → archiveAgent
 *   貨款明細只能新增              → _appendLedger；更正用 reverseEntry／adjustBalance
 *   代理只能封存，沒有停用        → archiveAgent／deleteAgent（無紀錄才可刪）
 */
(function (root, factory) {
  var isNode = typeof module === 'object' && module.exports;
  var deps = {
    data: isNode ? require('./data.js') : (root.XC && root.XC.data),
    pricing: isNode ? require('./pricing.js') : (root.XC && root.XC.pricing)
  };
  var mod = factory(deps, root);
  if (isNode) module.exports = mod;
  root.XC = root.XC || {};
  root.XC.createStore = mod.createStore;
  root.XC.StoreError = mod.StoreError;
  root.XC.adapters = mod.adapters;
  /* 正式部署版：config.js 設定 mode 'gas' 時，core/gas.js 先建立遠端資料層（XC.gas.adapter），store 改走 Apps Script */
  var remote = root.XC.gas && root.XC.gas.adapter;
  root.XC.store = mod.createStore({ adapter: remote || (isNode ? new mod.adapters.MemoryAdapter() : new mod.adapters.LocalAdapter()) });
})(typeof window !== 'undefined' ? window : globalThis, function (deps, root) {
  'use strict';
  var SEED = deps.data;
  var PR = deps.pricing;

  /* ================================================================
   * 工具
   * ================================================================ */
  function clone(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function isoDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function isoStamp(d) { return isoDate(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function parseDate(s) {
    if (!s) return null;
    var m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/);
    if (!m) return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
  }
  function addDays(iso, n) { var d = parseDate(iso); d.setDate(d.getDate() + n); return isoDate(d); }
  function diffDays(a, b) { // b - a，以日計
    var da = parseDate(String(a).slice(0, 10)), db = parseDate(String(b).slice(0, 10));
    return Math.round((db - da) / 86400000);
  }
  function int(n) { return Math.round(Number(n) || 0); }
  function money(n) { return PR.money(n); }
  /* 確認版帳號（代理代號@confirm.local）：確認版前台「以期初代理快速開通並登入」建立，只存在該裝置的瀏覽器。
   * 正式部署版（網站 XC_DEPLOY、Apps Script 資料中心）一律不接受、不比對，也不會出現在期初資料（core/data.js 無此類帳號） */
  var CONFIRM_ACCOUNT = /@confirm\.local$/i;
  function isConfirmAccount(email) { return !!email && CONFIRM_ACCOUNT.test(String(email).trim()); }
  function deployed() { return typeof ScriptApp !== 'undefined' || !!(root && (root.XC_DEPLOY || (root.XC && root.XC.gas && root.XC.gas.active))); }
  function guardAccount(email) { if (email && deployed() && isConfirmAccount(email)) fail('invalid', '「@confirm.local」是確認版帳號，正式版請填代理本人的 Google 帳號'); }

  function StoreError(code, message, detail) {
    this.name = 'StoreError'; this.code = code; this.message = message; this.detail = detail || null;
  }
  StoreError.prototype = Object.create(Error.prototype);
  StoreError.prototype.constructor = StoreError;
  function fail(code, message, detail) { throw new StoreError(code, message, detail); }

  /* ================================================================
   * 資料層 adapter
   *   介面：load() → state|null　save(state)　commit(op)
   *   目前同步執行；改接 GAS 時 load/commit 可回傳 Promise，store 會等待 ready。
   * ================================================================ */
  function LocalAdapter(key) { this.key = key || 'xc.state.v1'; }
  LocalAdapter.prototype.load = function () {
    var raw = null;
    this.lastLoadError = null;
    try { raw = root.localStorage && root.localStorage.getItem(this.key); } catch (e) { return null; }   // 儲存空間被封鎖：視同沒有資料
    if (!raw) return null;
    try { return JSON.parse(raw); }
    catch (e) { this.lastLoadError = { code: 'unreadable', raw: raw }; return null; }   // 資料損毀：保留原文，交由 store 備份與提示，不直接覆蓋
  };
  /* save：寫入後讀回比對，確認真的存進去才回傳 true（空間不足、無痕模式寫入失敗都回傳 false） */
  LocalAdapter.prototype.save = function (state) {
    try {
      if (!root.localStorage) return false;
      var json = JSON.stringify(state);
      root.localStorage.setItem(this.key, json);
      return root.localStorage.getItem(this.key) === json;
    } catch (e) { return false; }
  };
  LocalAdapter.prototype.clear = function () {
    try { root.localStorage && root.localStorage.removeItem(this.key); } catch (e) { /* 無痕模式等情況略過 */ }
  };
  LocalAdapter.prototype.commit = function () { /* 本機模式：save 已涵蓋 */ };
  /* 版本遷移前備份舊資料（只保留最近一份）；空間不足時改存照片空間（XC.blobs） */
  LocalAdapter.prototype.backup = function (state, tag) {
    var json = JSON.stringify({ at: new Date().toISOString(), tag: tag || null, state: state });
    try { root.localStorage.setItem(this.key + '.backup', json); return true; } catch (e) { /* 改存照片空間 */ }
    try { if (root.XC && root.XC.blobs) root.XC.blobs.put(new Blob([json], { type: 'application/json' }), { kind: 'state-backup', name: 'state-backup-' + (tag || '') }); } catch (e) { /* */ }
    return false;
  };
  LocalAdapter.prototype.loadBackup = function () { try { var r = root.localStorage.getItem(this.key + '.backup'); return r ? JSON.parse(r) : null; } catch (e) { return null; } };

  function MemoryAdapter() { this.state = null; this.ops = []; this.backups = []; }
  MemoryAdapter.prototype.load = function () { return this.state ? clone(this.state) : null; };
  MemoryAdapter.prototype.save = function (s) { this.state = clone(s); return true; };
  MemoryAdapter.prototype.clear = function () { this.state = null; };
  MemoryAdapter.prototype.commit = function (op) { this.ops.push(op); };
  MemoryAdapter.prototype.backup = function (s, tag) { this.backups.push({ tag: tag || null, state: clone(s) }); return true; };
  MemoryAdapter.prototype.loadBackup = function () { return this.backups.length ? this.backups[this.backups.length - 1] : null; };

  /* 舊版預留介面（保留相容）。正式部署版的遠端資料層在 core/gas.js（XC.gas.adapter，remote: true）：
   *   load() → Promise<state>　call({method, args, opId}) → Promise<{ok, rev, prevRev, result, state|changed}>
   *   store 的寫入 API 先在本機試算（規則檢查、立即回傳），再把同一個呼叫交給 Apps Script 以後端資料重跑；
   *   後端成立才算存入（whenSaved()），失敗時還原為後端資料並發出 save.error 事件。 */
  function GasAdapter(opt) { this.url = opt && opt.url; this.cache = new LocalAdapter('xc.state.cache'); }
  GasAdapter.prototype.load = function () {
    var self = this;
    return fetch(this.url + '?action=load', { method: 'GET' })
      .then(function (r) { return r.json(); })
      .catch(function () { return self.cache.load(); });
  };
  GasAdapter.prototype.save = function (state) { return this.cache.save(state); };
  GasAdapter.prototype.backup = function (state, tag) { return this.cache.backup(state, tag); };
  GasAdapter.prototype.commit = function (op) {
    return fetch(this.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'commit', op: op }) }).then(function (r) { return r.json(); });
  };
  /* 官方 LINE 額度：Apps Script 以 channel access token 呼叫
   *   GET https://api.line.me/v2/bot/message/quota              → { type:'none'|'limited', value }
   *   GET https://api.line.me/v2/bot/message/quota/consumption  → { totalUsage }
   * 並回傳 { limitType, limit, totalUsage, fetchedAt }。失敗時回傳 null，store 退回系統紀錄計算。 */
  GasAdapter.prototype.fetchLineQuota = function () {
    if (!this.url || typeof fetch !== 'function') return Promise.resolve(null);
    return fetch(this.url + '?action=lineQuota', { method: 'GET' })
      .then(function (r) { return r.json(); })
      .then(function (j) { return j && j.ok !== false && j.totalUsage !== undefined ? j : null; })
      .catch(function () { return null; });
  };
  /* 本機版沒有串接官方 LINE：不提供真實額度 */
  LocalAdapter.prototype.fetchLineQuota = function () { return Promise.resolve(null); };
  /* 測試用：指定 this.lineQuota = { limitType, limit, totalUsage, fetchedAt } 模擬 API 回應 */
  MemoryAdapter.prototype.fetchLineQuota = function () { return Promise.resolve(this.lineQuota ? clone(this.lineQuota) : null); };

  /* ================================================================
   * 期初資料 → state
   * ================================================================ */
  function buildSeed() {
    var d = clone(SEED);
    var st = {
      version: d.version, settings: d.settings, self: d.self, products: d.products, agents: d.agents,
      retiredProducts: d.retiredProducts || [], productIdAliases: d.productIdAliases || {},
      customers: d.customers, orders: [], ledger: [], payments: d.payments, templates: d.templates,
      autoSend: d.autoSend, messages: d.messages, contacts: d.contacts, importantDates: d.importantDates,
      priceLog: d.priceLog, nodeState: d.nodeState, pendingNotices: [], seq: { ledger: 0, order: 0, msg: d.messages.length, misc: 0 }
    };
    var agentById = {}; st.agents.forEach(function (a) { agentById[a.id] = a; });
    var entries = [];
    d.ledgerOpening.forEach(function (e) { entries.push(e); });
    d.orders.forEach(function (o) {
      var a = agentById[o.agentId];
      var total = o.items.reduce(function (s, l) { return s + l.subtotal; }, 0);
      if (o.expectTotal && total !== o.expectTotal) throw new Error('期初叫貨單金額不符：' + o.no + ' ' + total + '≠' + o.expectTotal);
      var main = o.items.filter(function (l) { return l.category !== '體驗品'; }).reduce(function (s, l) { return s + l.subtotal; }, 0);
      var order = {
        id: o.id, no: o.no, agentId: o.agentId, agentName: a.name, uplineAtOrder: a.uplineId ? agentById[a.uplineId].name : st.self.displayName,
        tierAtOrder: o.pricing.tier, pricing: o.pricing, source: o.source, recordOnly: !!o.recordOnly, profitOwner: o.profitOwner || null,
        status: o.status, createdAt: o.createdAt, confirmedAt: o.confirmedAt, shippedAt: o.shippedAt, cancelledAt: null,
        items: o.items, mainSubtotal: main, trialSubtotal: total - main, total: total, qtyTotal: o.items.reduce(function (s, l) { return s + l.qty; }, 0),
        holdAmount: o.recordOnly ? 0 : total, trackingNo: null, shipTo: null, stockNote: null,
        profit: o.profit, profitLog: [], returns: [], log: []
      };
      if (order.status === '已出貨' && order.profit === null) {
        order.profit = PR.profit(order, st.settings.profitRules[order.tierAtOrder]);
      }
      st.orders.push(order);
      if (!order.recordOnly) {
        entries.push({ agentId: o.agentId, type: '叫貨預扣', amount: total, date: o.createdAt, orderId: o.id, note: o.no });
        if (o.status === '已出貨') entries.push({ agentId: o.agentId, type: '叫貨扣款', amount: total, date: o.shippedAt, orderId: o.id, note: o.no });
      }
    });
    entries.sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
    entries.forEach(function (e) { appendLedgerTo(st, e); });
    st.seq.order = st.orders.length;
    return st;
  }

  function appendLedgerTo(st, e) {
    var f = PR.entryEffect(e);
    var prev = PR.balances(st.ledger.filter(function (x) { return x.agentId === e.agentId; }));
    st.seq.ledger += 1;
    var entry = {
      id: 'L' + String(st.seq.ledger).padStart(5, '0'), agentId: e.agentId, type: e.type, amount: int(e.amount),
      book: f.book, hold: f.hold, date: e.date, orderId: e.orderId || null, paymentId: e.paymentId || null,
      refId: e.refId || null, relatedId: e.relatedId || null, subtype: e.subtype || null, reason: e.reason || null, note: e.note || null,
      method: e.method || null,
      /* shipping：這筆金額中屬於運費的部分（叫貨預扣、叫貨扣款、取消釋回；貨品＝amount－shipping） */
      shipping: e.shipping ? int(e.shipping) : 0,
      bookAfter: prev.book + f.book, availableAfter: prev.available + f.book - f.hold
    };
    st.ledger.push(entry);
    return entry;
  }

  /* ================================================================
   * Store
   * ================================================================ */
  function createStore(opt) {
    opt = opt || {};
    var adapter = opt.adapter || new MemoryAdapter();
    var state = null;
    var listeners = [];
    var todayOverride = opt.today || null;

    function load() {
      var s = null;
      /* 遠端資料層：先放空白結構（期初資料不隨網站公開），登入後由 replaceState() 換成後端資料 */
      if (adapter.remote) { state = buildSeed(); normalize(state); return; }
      try { s = adapter.load(); } catch (e) { s = null; }
      if (s && typeof s.then === 'function') { // 非同步 adapter（GAS）：先用期初資料，載入後替換
        state = buildSeed();
        s.then(function (remote) { if (remote && remote.version) { state = remote.version === SEED.version ? remote : migrate(remote); emit({ type: 'loaded' }); } });
        return;
      }
      /* 本機資料無法讀取或轉換時：先備份原資料、以期初資料開啟但不寫回（原資料不被覆蓋），由畫面提示「重置為初始資料」 */
      if (adapter.lastLoadError) return loadFailed('unreadable', '本機資料無法讀取（格式損毀）', adapter.lastLoadError.raw);
      if (s && (typeof s !== 'object' || !s.version || !Array.isArray(s.orders) || !Array.isArray(s.ledger))) return loadFailed('unknown-format', '本機資料是無法辨識的舊版格式', s);
      try {
        if (s && s.version === SEED.version) { state = s; normalize(state); }
        else if (s) state = migrate(s);
        else state = buildSeed();
        syncDefaultPhotos(state);
      } catch (e) {
        return loadFailed('migrate-failed', '舊版資料（' + ((s && s.version) || '未標版本') + '）無法自動轉換：' + ((e && e.message) || e), s);
      }
      persist();
    }
    var loadIssue = null;
    function loadFailed(code, message, raw) {
      loadIssue = { code: code, message: message, from: (raw && typeof raw === 'object' && raw.version) || null, backedUp: false };
      try { loadIssue.backedUp = adapter.backup ? adapter.backup(raw, 'load-' + code) !== false : false; } catch (e) { /* 備份失敗：畫面另提供下載 */ }
      state = buildSeed(); normalize(state); syncDefaultPhotos(state);
    }

    /* ================================================================
     * 資料版本遷移（data.js 的 version 變更時）
     *   營運資料一律保留：叫貨單、貨款明細、付款回報、客人、代理、訊息與聯繫紀錄、節點狀態、設定與價格。
     *   只補上期初資料新增的部分：新產品、新範本、新的自動發送類型、新的設定欄位、新的級別規則、已移除品項與 id 對照。
     *   遷移前把舊資料整份備份（adapter.backup）；逐版步驟寫在 MIGRATIONS（目前沒有需要轉換結構的版本）。
     * ================================================================ */
    var MIGRATIONS = [
      /* { to: '2026.12.01-1', run: function (st) { … } }  依版本號由小到大執行 */
    ];
    function verKey(v) { return String(v || '').replace(/\d+/g, function (n) { return ('0000' + n).slice(-4); }); }
    function fillDefaults(target, def) {
      if (!def || typeof def !== 'object' || Array.isArray(def)) return target;
      Object.keys(def).forEach(function (k) {
        if (!(k in target) || target[k] === undefined) target[k] = clone(def[k]);
        else if (target[k] && typeof target[k] === 'object' && !Array.isArray(target[k]) && def[k] && typeof def[k] === 'object' && !Array.isArray(def[k])) fillDefaults(target[k], def[k]);
      });
      return target;
    }
    function mergeById(list, seedList, skipIds) {
      var have = {}; list.forEach(function (x) { have[x.id] = x; });
      (seedList || []).forEach(function (x) {
        if (have[x.id]) fillDefaults(have[x.id], x);
        else if (!skipIds || skipIds.indexOf(x.id) < 0) list.push(clone(x));
      });
    }
    function migrate(old) {
      var st = clone(old), seed = buildSeed();
      try { if (adapter.backup) adapter.backup(old, old.version); } catch (e) { /* 備份失敗不影響遷移 */ }
      MIGRATIONS.filter(function (m) { return verKey(m.to) > verKey(old.version) && verKey(m.to) <= verKey(SEED.version); })
        .sort(function (a, b) { return verKey(a.to) < verKey(b.to) ? -1 : 1; })
        .forEach(function (m) { m.run(st, seed); });
      ['agents', 'customers', 'orders', 'ledger', 'payments', 'templates', 'autoSend', 'messages', 'contacts', 'importantDates', 'priceLog', 'products', 'retiredProducts']
        .forEach(function (k) { if (!Array.isArray(st[k])) st[k] = []; });
      st.settings = fillDefaults(st.settings || {}, seed.settings);
      st.self = fillDefaults(st.self || {}, seed.self);
      st.nodeState = st.nodeState || {};
      st.productIdAliases = Object.assign({}, seed.productIdAliases, st.productIdAliases || {});
      var removed = st.deletedProductIds || [];
      var aliasOld = Object.keys(st.productIdAliases);
      /* 新產品：期初資料有、目前沒有，且不是被刪除或已併入的舊 id */
      mergeById(st.products, seed.products.filter(function (p) { return aliasOld.indexOf(p.id) < 0 && !st.retiredProducts.some(function (r) { return r.id === p.id; }); }), removed);
      mergeById(st.retiredProducts, seed.retiredProducts, []);
      var tplSync = syncDefaultTemplates(st.templates, seed.templates);
      mergeById(st.templates, seed.templates, st.deletedTemplateIds || []);
      var types = {}; st.autoSend.forEach(function (a) { types[a.type] = a; });
      seed.autoSend.forEach(function (a) { if (types[a.type]) fillDefaults(types[a.type], a); else st.autoSend.push(clone(a)); });
      st.seq = fillDefaults(st.seq || {}, { ledger: st.ledger.length, order: st.orders.length, msg: st.messages.length, misc: 0 });
      st.migrations = (st.migrations || []).concat([{ from: old.version || null, to: SEED.version, at: isoStamp(new Date()), templates: tplSync }]);
      st.version = SEED.version;
      normalize(st);
      return st;
    }
    /* 預設範本更新（遷移時執行）：
     *   data.js 的 templateDefaultHistory 記錄每則預設範本各舊版的簽章。目前內容的簽章在清單內＝星慈沒有改過 → 換成新版文字；
     *   不在清單內＝改過 → 保留不動。星慈自己新增的範本（id 不在期初資料）不處理。啟用狀態、封存狀態一律保留。
     *   回傳 { updated:[id], kept:[id] } 寫入遷移紀錄。 */
    var TPL_TEXT_FIELDS = ['scene', 'audience', 'title', 'usage', 'principle', 'timing', 'content'];
    function templateSig(t) {
      var s = JSON.stringify([t.scene, t.audience, t.title, t.usage, t.principle || null, t.timing || null, t.content]);
      var h = 0x811c9dc5;
      for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
      return ('0000000' + h.toString(16)).slice(-8);
    }
    function syncDefaultTemplates(list, seedList) {
      var hist = SEED.templateDefaultHistory || {}, out = { updated: [], kept: [] };
      var have = {}; (list || []).forEach(function (t) { have[t.id] = t; });
      (seedList || []).forEach(function (sd) {
        var t = have[sd.id]; if (!t) return;
        var sig = templateSig(t);
        if (sig === templateSig(sd)) return;                                   // 已是最新版
        if ((hist[sd.id] || []).indexOf(sig) < 0) { out.kept.push(sd.id); return; }   // 星慈改過
        TPL_TEXT_FIELDS.forEach(function (k) { t[k] = sd[k] === undefined ? null : sd[k]; });
        if (sd.autoType && !t.autoType) t.autoType = sd.autoType;
        out.updated.push(sd.id);
      });
      return out;
    }
    /* 結構補齊（每次載入都執行，可重複執行）：舊資料缺少的欄位補上預設值 */
    function normalize(st) {
      st.settings = st.settings || {};
      if (!st.settings.shipping) st.settings.shipping = clone(SEED.settings.shipping || { enabled: false, fee: 0, freeThreshold: null, fromBalance: true });
      /* 官方 LINE 方案：上限由星慈依實際方案填寫，期初不預設數字 */
      if (!st.settings.linePlan) st.settings.linePlan = clone(SEED.settings.linePlan || { name: '', monthlyLimit: null, allowOverage: false });
      (st.orders || []).forEach(function (o) {
        o.returns = o.returns || []; o.log = o.log || []; o.profitLog = o.profitLog || [];
        o.returns.forEach(function (r, i) { if (!r.id) r.id = o.id + '-r' + (i + 1); });
      });
      (st.customers || []).forEach(function (c) { if (!c.status) c.status = 'active'; });
      (st.agents || []).forEach(function (a) { if (!a.status) a.status = 'active'; if (!a.tierHistory) a.tierHistory = []; });
      (st.templates || []).forEach(function (t) { if (!t.status) t.status = 'active'; });
      if (!Array.isArray(st.lineFriends)) st.lineFriends = [];
      if (!Array.isArray(st.pendingNotices)) st.pendingNotices = [];
      /* 舊資料：已有補件重新回報的「已退回」回報改為「已補件」並連到新的那筆 */
      (st.payments || []).forEach(function (p) {
        if (!p.resubmitOf) return;
        var o = (st.payments || []).filter(function (x) { return x.id === p.resubmitOf; })[0];
        if (o && o.status === '已退回') { o.status = '已補件'; o.resubmittedBy = p.id; o.resubmittedAt = p.reportedAt || null; }
      });
      /* 新增的規則欄位（舊資料補上期初預設值） */
      fillDefaults(st.settings, SEED.settings);
      return st;
    }
    /* 預設照片同步：未在後台編輯過照片的品項，套用期初資料（build/product_photos.py 產生）的最新預設照片 */
    function syncDefaultPhotos(st) {
      var seedById = {};
      (SEED.products || []).forEach(function (p) { seedById[p.id] = p; });
      (st.products || []).forEach(function (p) {
        if (!p.photos) p.photos = p.photo ? [{ id: p.id + '-u1', src: p.photo, w: null, h: null, kind: 'upload', name: null, addedAt: null, drive: null }] : [];
        if (p.photosEdited) return;
        var sp = seedById[p.id];
        if (sp) { p.photos = clone(sp.photos || []); p.photo = p.photos.length ? p.photos[0].src : null; }
      });
    }
    /* 同一瀏覽器多分頁同步：另一分頁（例如後台確認出貨）寫入 localStorage 時重新載入並發出 sync 事件 */
    function reload() {
      if (tx) return false;
      var s = null;
      try { s = adapter.load(); } catch (e) { s = null; }
      if (!s || typeof s.then === 'function' || s.version !== SEED.version) return false;
      state = normalize(s); emit({ type: 'sync' }); return true;
    }
    if (adapter instanceof LocalAdapter && root.addEventListener) {
      root.addEventListener('storage', function (e) { if (e.key === adapter.key && e.newValue) reload(); });
    }
    /* 載入時的寫入：失敗只標記（畫面以 storageStatus() 提示），不中斷載入 */
    var lastSaveOk = true;
    function persist() { if (loadIssue) return false; var ok = false; try { ok = adapter.save(state) !== false; } catch (e) { ok = false; } lastSaveOk = ok; return ok; }
    function emit(ev) {
      listeners.slice().forEach(function (fn) { try { fn(ev, api); } catch (e) { if (root.console) console.error(e); } });
    }
    /* ---------------- 寫入交易 ----------------
     * 每個寫入 API 都包在交易裡：開始前保留快照；結束時寫入資料層並讀回確認。
     * 寫入失敗（例如儲存空間不足）→ 狀態還原到快照、丟出 storage-full，畫面不會顯示成功，也不發出事件。
     * 規則檢查失敗（StoreError）同樣還原，避免寫到一半的資料留在畫面上。 */
    var tx = null;
    var STORAGE_FULL = '瀏覽器儲存空間不足，這次的變更沒有存入，畫面已還原。請到「綁定帳號與 LINE → 串接狀態」查看用量，或刪除部分照片後再試';
    /* 寫入識別碼（opId）：同一個寫入在前端與 Apps Script 產生相同的新 id（nextId），後端也用它避免重複執行 */
    var pendingOpId = null;
    function newOpId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
    function transact(fn, name) {
      return function () {
        if (tx) return fn.apply(api, arguments);
        var args = Array.prototype.slice.call(arguments);
        var opId = pendingOpId || (adapter.remote ? newOpId() : null); pendingOpId = null;
        tx = { snap: JSON.stringify(state), ops: [], events: [], opId: opId, idn: 0 };
        var cur = tx;
        try {
          var r = fn.apply(api, arguments);
          if (cur.ops.length) {
            if (!persist()) fail('storage-full', STORAGE_FULL);
            if (adapter.remote) sendRemote(name, args, opId, r);
            else { cur.ops.forEach(function (op) { try { adapter.commit(op); } catch (e) { /* 同步失敗留在本機 */ } }); lastResult = Promise.resolve(r); }
          } else lastResult = Promise.resolve(r);
          tx = null;
          cur.events.forEach(emit);
          return r;
        } catch (e) {
          state = JSON.parse(cur.snap); tx = null;
          throw e;
        }
      };
    }
    /* ---------------- 遠端寫入（Apps Script） ----------------
     * 本機試算成功後，把同一個呼叫 {method, args, opId} 依序送到後端；後端以最新資料重跑同一段規則並寫入試算表。
     *   成功：以後端回傳的資料為準（與本機相同就不重繪），whenSaved() 取得後端的回傳值。
     *   失敗：狀態換回後端資料，發出 {type:'save.error', error}，whenSaved() 失敗；畫面不顯示成功提示。 */
    var remoteChain = Promise.resolve(), pending = 0, rev = null, lastResult = Promise.resolve(null);
    function sendRemote(name, args, opId, localResult) {
      pending += 1;
      if (pending === 1) emit({ type: 'saving' });
      var p = remoteChain.then(function () {
        return adapter.call({ method: name, args: JSON.parse(JSON.stringify(args === undefined ? [] : args)), opId: opId, rev: rev });
      }).then(function (res) {
        pending -= 1;
        var changed = applyRemote(res);
        emit({ type: changed ? 'sync' : 'saved', remote: true, method: name, pending: pending });
        return res && res.result !== undefined ? res.result : localResult;
      }, function (err) {
        pending -= 1;
        var error = err instanceof StoreError ? err : new StoreError((err && err.code) || 'save-failed', (err && err.message) || '這次的變更沒有存入，請稍後再試');
        return Promise.resolve(adapter.load ? adapter.load() : null).then(function (remote) {
          if (remote && remote.state) applyRemote(remote); else if (remote && remote.version) applyRemote({ state: remote });
        }, function () { /* 取不到後端資料：保留本機畫面，下次同步更新 */ }).then(function () {
          emit({ type: 'save.error', error: error, method: name, pending: pending });
          throw error;
        });
      });
      remoteChain = p.catch(function () { /* 下一個寫入照常送出 */ });
      lastResult = p;
      return p;
    }
    /* 套用後端資料：state（整份，代理只會拿到自己的部分）或 changed（有變動的集合）；回傳畫面資料是否與本機不同 */
    function applyRemote(res) {
      if (!res) return false;
      var before = JSON.stringify(state), next;
      if (res.state) next = res.state;
      else if (res.changed && res.prevRev !== undefined && res.prevRev === rev) { next = clone(state); Object.keys(res.changed).forEach(function (k) { next[k] = res.changed[k]; }); }
      else if (res.changed) { next = clone(state); Object.keys(res.changed).forEach(function (k) { next[k] = res.changed[k]; }); if (adapter.requestFull) adapter.requestFull(); }
      if (res.rev !== undefined) rev = res.rev;
      if (!next) return false;
      state = normalize(next);
      return JSON.stringify(state) !== before;
    }
    function commit(type, payload, ev) {
      var op = { type: type, payload: payload, at: nowStamp() };
      var event = Object.assign({ type: type }, ev || {});
      if (tx) { tx.ops.push(op); tx.events.push(event); return; }
      if (!persist()) fail('storage-full', STORAGE_FULL);
      try { adapter.commit(op); } catch (e) { /* 同步失敗留在本機 */ }
      emit(event);
    }
    function nowStamp() {
      if (todayOverride) return todayOverride + 'T' + isoStamp(new Date()).slice(11);
      return isoStamp(new Date());
    }
    function today() { return todayOverride || isoDate(new Date()); }
    function nextId(prefix) {
      state.seq.misc += 1;
      if (tx && tx.opId) { tx.idn += 1; return prefix + '-' + tx.opId + (tx.idn > 1 ? '-' + tx.idn : ''); }   // 前端與後端相同
      return prefix + '-' + Date.now().toString(36) + state.seq.misc;
    }

    /* ---------------- 查找 ---------------- */
    function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
    function agent(id) { return byId(state.agents, id); }
    /* 品項查找：先解析併入的舊 id（productIdAliases）；anyProduct 另含已移除品項（歷史叫貨單用） */
    function canonicalId(id) { var m = state.productIdAliases || {}; return m[id] || id; }
    function product(id) { return byId(state.products, canonicalId(id)); }
    function anyProduct(id) { return product(id) || byId(state.retiredProducts || [], canonicalId(id)); }
    /* 叫貨品項正規化：舊 id 轉現行 id，同品項數量合併 */
    function normalizeItems(items) {
      var out = [], at = {};
      (items || []).forEach(function (it) {
        var pid = canonicalId(it.productId);
        if (at[pid] !== undefined) { out[at[pid]].qty = int(out[at[pid]].qty) + int(it.qty); return; }
        at[pid] = out.length; out.push(Object.assign({}, it, { productId: pid }));
      });
      return out;
    }
    function order(id) { return byId(state.orders, id); }
    function needAgent(id) { var a = agent(id); if (!a) fail('not-found', '查無代理'); return a; }
    function needDirect(id) { var a = needAgent(id); if (a.relation !== '直屬') fail('record-only', a.name + ' 是下層代理，僅作紀錄，沒有貨款帳戶'); return a; }
    function needOrder(id) { var o = order(id); if (!o) fail('not-found', '查無叫貨單'); return o; }
    function tierName(key) { var t = state.settings.tiers.filter(function (x) { return x.key === key; })[0]; return t ? t.name : key; }
    function personOf(type, id) { return type === 'customer' ? byId(state.customers, id) : agent(id); }

    /* ---------------- 貨款 ---------------- */
    function ledgerOf(agentId) { return state.ledger.filter(function (e) { return e.agentId === agentId; }); }
    function balanceOf(agentId) {
      var a = agent(agentId);
      var entries = ledgerOf(agentId);
      var b = PR.balances(entries);
      var sum = function (type) { return entries.filter(function (e) { return e.type === type; }).reduce(function (s, e) { return s + e.amount; }, 0); };
      var topUps = entries.filter(function (e) { return e.type === '補貨加值'; });
      var settled = entries.some(function (e) { return e.type === '退款結清'; }) && b.book === 0;
      var low = state.settings.balance.lowThreshold;
      var status = settled ? '已結清' : b.available <= 0 ? '用完' : b.available < low ? '偏低' : '充足';
      return {
        agentId: agentId, book: b.book, hold: b.hold, available: b.available,
        entryAmount: sum('入代'), totalTopUp: sum('補貨加值'), totalDeducted: sum('叫貨扣款'),
        lastTopUpAt: topUps.length ? topUps[topUps.length - 1].date : null,
        status: status, tier: a ? a.orderTier : null
      };
    }
    function _appendLedger(e) {
      var entry = appendLedgerTo(state, e);
      return entry;
    }

    /* ---------------- 叫貨試算 ---------------- */
    /* 價格欄顯示名稱：一律取自設定（級別名稱在「級別與利潤設定」可改），計價標籤與提示跟著設定走 */
    function priceNames() {
      var names = {};
      (state.settings.tiers || []).forEach(function (t) { names[t.key] = t.name; });
      (state.settings.priceColumns || []).forEach(function (c) { if (!names[c.key]) names[c.key] = String(c.name || c.key).replace(/\s*價$/, ''); });
      return names;
    }
    function quoteFor(agentId, items, o2) {
      var a = needDirect(agentId);
      var bal = balanceOf(agentId);
      return PR.quote({
        tierKey: a.orderTier, items: normalizeItems(items), products: product, rules: state.settings.replenishRules, names: priceNames(),
        available: (o2 && o2.ignoreBalance) ? undefined : bal.available + ((o2 && o2.extraAvailable) || 0),
        trialDeducted: state.settings.balance.trialDeducted, shipping: state.settings.shipping
      });
    }
    /* 叫貨單鎖定的補貨計價規則（送出當下的保級門檻、未滿處理、指定級別、最低叫貨金額）；舊單沒有鎖定時沿用目前規則 */
    function ruleOf(o) {
      var r = o.pricing && o.pricing.rule;
      return r ? clone(r) : clone(state.settings.replenishRules[o.tierAtOrder] || null);
    }
    /* 收件資料：{name, phone, address}；舊資料為一段文字時拆出電話、收件人與地址 */
    var PHONE_RE = /(\+?886[-\s]?9\d{2}[-\s]?\d{3}[-\s]?\d{3}|09\d{2}[-\s]?\d{3}[-\s]?\d{3}|0\d{1,2}[-\s]?\d{6,8})/;
    function parseShipTo(v) {
      if (!v) return null;
      if (typeof v === 'object') {
        var o1 = { name: String(v.name || '').trim(), phone: String(v.phone || '').trim(), address: String(v.address || '').trim() };
        return o1.name || o1.phone || o1.address ? o1 : null;
      }
      var s = String(v).trim(); if (!s) return null;
      var out = { name: '', phone: '', address: '' };
      var m = s.match(PHONE_RE); if (m) { out.phone = m[1].replace(/\s/g, ''); s = s.replace(m[1], ' '); }
      var parts = s.split(/[\n,，、;；\/｜|]+|\s{2,}/).map(function (x) { return x.replace(/^(收件人|姓名|電話|地址)[:：]?/, '').trim(); }).filter(Boolean);
      parts.forEach(function (x) {
        if (!out.address && /(市|縣|區|鄉|鎮|路|街|號|段|巷)/.test(x) && x.length >= 6) out.address = x;
        else if (!out.name && x.length <= 12) out.name = x;
        else out.address = out.address ? out.address + ' ' + x : x;
      });
      return out.name || out.phone || out.address ? out : null;
    }
    var SHIP_FIELDS = [['name', '收件人'], ['phone', '電話'], ['address', '地址']];
    /** 叫貨單收件資料：叫貨單（代理送出時填寫）優先，缺的欄位從代理檔案補；仍缺 → missing 列出欄位名稱 */
    function recipientOf(o) {
      var fromOrder = parseShipTo(o.shipTo), a = agent(o.agentId), fromAgent = parseShipTo(a && a.shipTo);
      var r = { name: '', phone: '', address: '', source: null, missing: [] };
      var used = {};
      SHIP_FIELDS.forEach(function (f) {
        var k = f[0];
        if (fromOrder && fromOrder[k]) { r[k] = fromOrder[k]; used['叫貨單'] = 1; }
        else if (fromAgent && fromAgent[k]) { r[k] = fromAgent[k]; used['代理檔案'] = 1; }
        else r.missing.push(f[1]);
      });
      r.source = Object.keys(used).join('＋') || null;
      r.complete = !r.missing.length;
      return r;
    }
    function orderableProducts(tierKey) {
      return state.products.filter(function (p) { return PR.availability(p, tierKey).ok; });
    }

    /* ---------------- 通知代理（事件與通知對照表，見 CORE_GUIDE「事件與通知對照表」） ----------------
     * 每一類通知在「自動發送管理」設定 auto／manual 與範本：
     *   auto   ：寫入發送紀錄（已綁定＝官方 LINE 推播；未綁定＝「未綁定 LINE」，今日工作台提供複製訊息）
     *   manual ：不送出，建立一筆「待發送通知」（state.pendingNotices），列在今日工作台，星慈發送或略過後消失
     * override.content：後台在 LINE 預覽視窗修改過的通知內容（可省略，省略時用範本）
     * override.refs：{orderId, paymentId} 關聯的叫貨單與付款回報（前台在該筆紀錄下顯示收到的通知） */
    function autoNotify(type, agentId, vars, override) {
      var cfg = state.autoSend.filter(function (x) { return x.type === type; })[0];
      if (!cfg || !cfg.templateId) return null;
      var a = agent(agentId); if (!a || a.relation !== '直屬') return null;
      var refs = (override && override.refs) || {};
      var rendered = (override && override.content) ? { text: String(override.content) }
        : renderTemplate(cfg.templateId, { targetType: 'agent', targetId: agentId, vars: vars });
      if (cfg.mode !== 'auto') {
        state.pendingNotices = state.pendingNotices || [];
        var pn = { id: nextId('pn'), type: type, targetType: 'agent', targetId: agentId, templateId: cfg.templateId, vars: clone(vars || {}),
          content: rendered.text, createdAt: nowStamp(), orderId: refs.orderId || null, paymentId: refs.paymentId || null, status: '待發送', doneAt: null, messageId: null };
        state.pendingNotices.push(pn);
        return null;
      }
      var ar = autoResult(!!(a.line && a.line.bound)), result = ar.result;
      var msg = pushMessage({ targetType: 'agent', targetId: agentId, type: type, method: '官方 LINE（自動）',
        result: result, failReason: ar.failReason, templateId: cfg.templateId, content: rendered.text, auto: true,
        orderId: refs.orderId || null, paymentId: refs.paymentId || null });
      cfg.lastResult = { at: msg.at, result: result };
      return msg;
    }
    function pendingOf(id) { return byId(state.pendingNotices || [], id); }
    /* 同一筆紀錄有新的通知時，先前尚未發送的同類待發送通知改為「已取代」（例如同一張單改了兩次數量，只需發最新的一則） */
    function supersedePending(type, refs) {
      (state.pendingNotices || []).forEach(function (pn) {
        if (pn.status !== '待發送' || pn.type !== type) return;
        if ((refs.orderId && pn.orderId === refs.orderId) || (refs.paymentId && pn.paymentId === refs.paymentId)) { pn.status = '已取代'; pn.doneAt = nowStamp(); }
      });
    }
    function notifyOnce(type, agentId, vars, override) {
      supersedePending(type, (override && override.refs) || {});
      return autoNotify(type, agentId, vars, override);
    }
    function signedText(v) { v = int(v); return (v > 0 ? '多 NT$ ' : v < 0 ? '少 NT$ ' : '') + (v ? Math.abs(v).toLocaleString('en-US') : '金額不變'); }
    /* ---------------- 前台觸發的通知（星慈＋代理本人） ----------------
     * noticesFor(kind, agentId, data) 產生「將送出的通知」：前台 LINE 預覽與實際寫入用同一份文字。
     *   kind：'order.submit'（data.items）｜'payment.report'（data.amount, paidAt, last5）｜'topup.request'（data.amount, shortfall）
     *   回傳 [{audience:'星慈'|'代理', targetType:'self'|'agent', targetId, type, text, timing:'now'|'after', timingLabel}]
     */
    var SELF_AUTO = '新叫貨與付款回報通知（星慈）';
    function autoOn(type) { var c = state.autoSend.filter(function (x) { return x.type === type; })[0]; return !!(c && c.mode === 'auto'); }
    function nextOrderIds(now) {
      var n = state.seq.order + 1;
      return { id: 'o-' + now.slice(0, 4) + '-' + String(n).padStart(4, '0'),
        no: 'XC' + now.slice(2, 4) + now.slice(5, 7) + now.slice(8, 10) + '-' + String(n).padStart(2, '0') };
    }
    function n0(v) { return int(v).toLocaleString('en-US'); }
    function noticesFor(kind, agentId, data) {
      var a = needDirect(agentId); data = data || {};
      var who = a.nickname || a.name;
      var bal = balanceOf(agentId);
      var out = [];
      function selfN(type, text) { out.push({ audience: '星慈', targetType: 'self', targetId: 'self', type: type, text: text, timing: 'now', timingLabel: '送出後立即' }); }
      function agentN(type, tplId, vars, timing, label) {
        var r = renderTemplate(tplId, { targetType: 'agent', targetId: agentId, vars: vars });
        out.push({ audience: '代理', targetType: 'agent', targetId: agentId, type: type, text: r.text, timing: timing || 'now', timingLabel: label || '送出後立即', bound: !!(a.line && a.line.bound) });
      }
      if (kind === 'order.submit') {
        var q = quoteFor(agentId, data.items || []);
        var ids = nextOrderIds(nowStamp());
        if (autoOn(SELF_AUTO)) selfN('新叫貨通知', '📦 新叫貨通知\n' + who + ' 剛送出叫貨單 ' + ids.no + '\n共 ' + q.itemCount + ' 項 ' + q.qtyTotal + ' 件，總金額 NT$ ' + n0(q.total) +
          (q.shipping.enabled ? '\n運費：' + (q.shipping.waived ? '免運' : 'NT$ ' + n0(q.shipping.fee) + (q.shipping.fromBalance ? '（從貨款扣除）' : '（不從貨款扣）')) : '') +
          '\n本單計價：' + q.label + '\n有空到經營後台確認這張叫貨單就搞定，衝啦 💪');
        if (autoOn('叫貨收到通知')) agentN('叫貨收到通知', 't-order-received', { '叫貨單號': ids.no, '金額': n0(q.total) });
      } else if (kind === 'payment.report') {
        var orig = data.resubmitOf ? byId(state.payments, data.resubmitOf) : null;
        if (autoOn(SELF_AUTO)) selfN(orig ? '補件重新回報通知' : '新付款回報通知', (orig ? '📝 補件重新回報\n' + who + ' 補好資料重新上傳囉！原本退回原因：' + (orig.returnReason || '資料不完整') + '\n' : '💰 新付款回報\n') +
          who + ' 回報補貨加值 NT$ ' + n0(data.amount) +
          '\n匯款日期 ' + fmtDate(data.paidAt) + (data.last5 ? '，帳號末五碼 ' + data.last5 : '') + '\n到經營後台「待核對付款」看一下截圖，核對完入帳就搞定 ✨');
        if (autoOn('加值入帳通知')) agentN('加值入帳通知', 't-topup-credited', { '加值金額': n0(data.amount), '可用貨款': n0(bal.available + int(data.amount)) }, 'after', '星慈核對入帳後');
      } else if (kind === 'topup.request') {
        selfN('補貨加值需求', '💳 補貨加值需求\n' + who + ' 想補貨加值\n目前可用貨款 NT$ ' + n0(bal.available) +
          (int(data.shortfall) > 0 ? '，這次叫貨還差 NT$ ' + n0(data.shortfall) : '') + (int(data.amount) > 0 ? '，預計加值 NT$ ' + n0(data.amount) : '') +
          '\n收款帳戶傳給她就好，她匯款後會在叫貨專區回報，彈藥馬上補起來 🙌');
        out.push({ audience: '代理', targetType: 'agent', targetId: agentId, type: '補貨加值需求回覆', timing: 'now', timingLabel: '送出後立即', bound: !!(a.line && a.line.bound),
          text: who + '，收到妳要補貨加值囉 🙌\n匯款完成後到「我的貨款」按「我要加值」回報，我核對完入帳馬上通知妳，交給我就對了 💪' });
      } else fail('invalid', '通知類型不正確');
      return out;
    }
    /* 寫入「送出後立即」的通知（星慈：targetType 'self'；代理：依綁定狀態記錄結果） */
    function deliverNotices(list, skipAgentTypes) {
      list.forEach(function (n) {
        if (n.timing !== 'now') return;
        if (n.targetType === 'agent' && (skipAgentTypes || []).indexOf(n.type) >= 0) return;
        var bound = n.targetType === 'self' ? true : n.bound;
        var ar = autoResult(bound);
        pushMessage({ targetType: n.targetType, targetId: n.targetId, type: n.type, method: '官方 LINE（自動）',
          result: ar.result, failReason: ar.failReason, content: n.text, auto: true, system: n.targetType === 'self', replied: n.targetType === 'self' });
      });
    }

    /* ---------------- 代理個人彙總（前台叫貨總覽、銷售情況） ---------------- */
    function orderSummary(agentId, opt) {
      needDirect(agentId); opt = opt || {};
      var r = (opt.from || opt.to) ? { from: opt.from || null, to: opt.to || null } : periodRange(opt.period || '今年');
      var list = state.orders.filter(function (o) { return o.agentId === agentId && o.status !== '已取消' && inRange(o.createdAt, r.from, r.to); })
        .sort(function (x, y) { return x.createdAt < y.createdAt ? -1 : 1; });
      var amount = 0, qty = 0, months = {}, prod = {};
      list.forEach(function (o) {
        var net = netAmount(o); amount += net; qty += o.qtyTotal;
        var ym = o.createdAt.slice(0, 7);
        months[ym] = months[ym] || { ym: ym, amount: 0, count: 0, qty: 0 };
        months[ym].amount += net; months[ym].count += 1; months[ym].qty += o.qtyTotal;
        o.items.forEach(function (l) {
          var k = canonicalId(l.productId), cur = anyProduct(k);
          prod[k] = prod[k] || { productId: k, name: cur ? cur.name : l.name, category: l.category, amount: 0, qty: 0, orders: 0 };
          var rq = returnedQty(o, l.productId);
          prod[k].amount += l.subtotal - rq * l.unitPrice; prod[k].qty += l.qty; prod[k].orders += 1;
        });
      });
      var gaps = [];
      for (var i = 1; i < list.length; i++) gaps.push(diffDays(list[i - 1].createdAt, list[i].createdAt));
      /* 月份軸：期間內每個月（自訂區間最多 24 個月） */
      var from = r.from || (list[0] ? list[0].createdAt.slice(0, 10) : today());
      var to = r.to || today();
      var axis = [], y = +from.slice(0, 4), m = +from.slice(5, 7);
      while ((y + '-' + pad(m)) <= to.slice(0, 7) && axis.length < 24) {
        var key = y + '-' + pad(m);
        axis.push(months[key] || { ym: key, amount: 0, count: 0, qty: 0 });
        m += 1; if (m > 12) { m = 1; y += 1; }
      }
      var byProduct = Object.keys(prod).map(function (k) { var p = prod[k]; p.share = amount ? p.amount / amount : 0; return p; })
        .sort(function (a2, b2) { return b2.amount - a2.amount; });
      return { range: { from: from, to: to }, amount: amount, count: list.length, qty: qty,
        avgInterval: gaps.length ? Math.round(gaps.reduce(function (s, g) { return s + g; }, 0) / gaps.length) : null,
        lastOrderAt: list.length ? list[list.length - 1].createdAt : null, monthly: axis, byProduct: byProduct,
        orderIds: list.map(function (o) { return o.id; }) };
    }
    /**
     * 銷售情況（推估）
     *   消化速度：期間內已出貨數量 ÷ 期間天數（opt.days 指定近 N 天；period 自期間內第一次出貨起算，至少 30 天）
     *   手上數量：以代理「盤點庫存」為準：盤點數量＋盤點後到貨數量－消化速度 × 盤點至今天數；未盤點為 null
     *   預估可賣天數＝手上數量 ÷ 每日消化量；下次建議叫貨日＝主要品項最早賣完日提前 agentRemindBeforeDays 天，
     *   與「最近出貨後 agentOrderIntervalDays 天」取較早者（不早於今天）
     */
    function salesPace(agentId, opt) {
      needDirect(agentId); opt = opt || {};
      var t = today();
      var r = opt.days ? { from: addDays(t, -opt.days + 1), to: t } : periodRange(opt.period || '今年');
      var to = r.to && r.to < t ? r.to : t;
      var shipped = state.orders.filter(function (o) { return o.agentId === agentId && o.status === '已出貨'; })
        .sort(function (x, y) { return x.shippedAt < y.shippedAt ? -1 : 1; });
      var inPeriod = shipped.filter(function (o) { return inRange(o.shippedAt, r.from, to); });
      var span;
      if (opt.days) span = opt.days;
      else span = inPeriod.length ? Math.max(30, diffDays(inPeriod[0].shippedAt, to) + 1) : 0;
      var counts = (state.stockCounts && state.stockCounts[agentId]) || null;
      /* 庫存提醒天數（後台「節點規律」可改）：剩餘可賣天數 ≤ stockSoonDays＝即將賣完；≤ stockWatchDays＝需留意 */
      var soonDays = int(state.settings.rhythm.stockSoonDays), watchDays = int(state.settings.rhythm.stockWatchDays);
      var rows = {};
      function row(l) {
        var k = canonicalId(l.productId), cur = anyProduct(k);
        return rows[k] = rows[k] || { productId: k, name: cur ? cur.name : l.name, category: l.category, qty: 0, lastQty: 0, lastAt: null };
      }
      inPeriod.forEach(function (o) { o.items.forEach(function (l) { row(l).qty += l.qty; }); });
      shipped.forEach(function (o) { o.items.forEach(function (l) { var x = row(l); x.lastAt = o.shippedAt.slice(0, 10); }); });
      if (counts) Object.keys(counts.items).forEach(function (pid) {
        if (!rows[pid]) { var p = product(pid); if (p) rows[pid] = { productId: pid, name: p.name, category: p.category, qty: 0, lastQty: 0, lastAt: null }; }
      });
      Object.keys(rows).forEach(function (k) {
        var x = rows[k];
        x.perDay = span ? x.qty / span : 0;
        x.perMonth = Math.round(x.perDay * 30 * 10) / 10;
        x.countedAt = null; x.counted = null; x.onHand = null; x.daysLeft = null; x.soldOutAt = null;
        if (counts && counts.items[k] !== undefined) {
          x.countedAt = counts.at; x.counted = counts.items[k];
          var after = shipped.filter(function (o) { return o.shippedAt.slice(0, 10) > counts.at; })
            .reduce(function (s, o) { return s + o.items.filter(function (l) { return canonicalId(l.productId) === k; }).reduce(function (s2, l) { return s2 + l.qty; }, 0); }, 0);
          x.onHand = Math.max(0, Math.round(x.counted + after - x.perDay * Math.max(0, diffDays(counts.at, t))));
          if (x.perDay > 0) { x.daysLeft = Math.floor(x.onHand / x.perDay); x.soldOutAt = addDays(t, x.daysLeft); }
        }
        x.status = x.onHand === null ? '未盤點' : x.daysLeft === null ? '暫無消化' : x.daysLeft <= soonDays ? '即將賣完' : x.daysLeft <= watchDays ? '需留意' : '充足';
      });
      var list = Object.keys(rows).map(function (k) { return rows[k]; })
        .sort(function (a2, b2) { return b2.perDay - a2.perDay || (a2.name < b2.name ? -1 : 1); });
      var rh = state.settings.rhythm;
      var sold = list.filter(function (x) { return x.category !== '體驗品' && x.soldOutAt; }).map(function (x) { return x.soldOutAt; }).sort();
      var byStock = sold.length ? addDays(sold[0], -rh.agentRemindBeforeDays) : null;
      var lastShip = shipped.length ? shipped[shipped.length - 1].shippedAt.slice(0, 10) : null;
      var byRhythm = lastShip ? addDays(lastShip, rh.agentOrderIntervalDays) : null;
      var cand = [byStock, byRhythm].filter(Boolean).sort();
      var suggest = cand.length ? (cand[0] < t ? t : cand[0]) : null;
      return { range: { from: opt.days ? r.from : (inPeriod.length ? inPeriod[0].shippedAt.slice(0, 10) : r.from), to: to }, span: span, rows: list,
        lastShippedAt: lastShip, countedAt: counts ? counts.at : null, suggestedDate: suggest,
        suggestedReason: !suggest ? null : (byStock && byStock === cand[0] ? 'stock' : 'rhythm'),
        intervalDays: rh.agentOrderIntervalDays, remindBeforeDays: rh.agentRemindBeforeDays };
    }

    function pushMessage(m) {
      state.seq.msg += 1;
      var msg = Object.assign({ id: 'm-' + String(state.seq.msg).padStart(4, '0'), at: nowStamp(), replied: false, scheduledAt: null }, m);
      state.messages.push(msg);
      return msg;
    }

    /* ================================================================
     * 官方 LINE 額度（每月 1 日重新計算）
     *   計入：經官方 LINE 主動推播且已送出的訊息（method 含「官方 LINE」、result 已送出）：自動通知、一鍵發送、批次發送、給星慈的系統通知。
     *   不計入：複製訊息並開啟聊天、發送失敗、未綁定 LINE、尚未送出的排程。
     *   來源：資料層 adapter.fetchLineQuota()（正式部署由 Apps Script 呼叫 LINE Messaging API）回傳的真實數字優先；
     *         取不到時退回系統發送紀錄計算（source 'system'，畫面標示「依系統紀錄」）。
     * ================================================================ */
    var apiQuota = null;   // { limitType:'none'|'limited', limit, totalUsage, fetchedAt }（不存入主狀態）
    function isLinePush(m) { return String(m.method || '').indexOf('官方 LINE') === 0 && m.result === '已送出'; }
    function monthRange() { var t = today(); return { from: t.slice(0, 8) + '01', to: t }; }
    function linePlan() { return state.settings.linePlan || { name: '', monthlyLimit: null, allowOverage: false }; }
    function systemUsage(since) {
      var r = monthRange();
      return state.messages.filter(function (m) { return isLinePush(m) && inRange(m.at, r.from, r.to) && (!since || m.at > since); }).length;
    }
    function lineQuota() {
      var plan = linePlan(), r = monthRange();
      var api0 = apiQuota && apiQuota.fetchedAt && apiQuota.fetchedAt.slice(0, 7) === r.from.slice(0, 7) ? apiQuota : null;
      /* API 的已用量為取得當下的數字；之後由本系統送出的推播再加上去，畫面不必等下一次查詢 */
      var used = api0 ? int(api0.totalUsage) + systemUsage(api0.fetchedAt) : systemUsage();
      var limit = api0 && api0.limitType === 'limited' && api0.limit !== null && api0.limit !== undefined ? int(api0.limit)
        : (plan.monthlyLimit === null || plan.monthlyLimit === undefined || plan.monthlyLimit === '' ? null : int(plan.monthlyLimit));
      var remaining = limit === null ? null : Math.max(0, limit - used);
      var ratio = limit ? remaining / limit : null;
      var level = limit === null ? 'unset' : remaining <= 0 ? 'out' : ratio < 0.05 ? 'critical' : ratio < 0.2 ? 'low' : 'ok';
      return { month: r, used: used, limit: limit, remaining: remaining, ratio: ratio, level: level,
        source: api0 ? 'api' : 'system', updatedAt: api0 ? api0.fetchedAt : nowStamp(), limitFrom: api0 && api0.limitType === 'limited' ? 'api' : 'plan',
        planName: plan.name || '', allowOverage: !!plan.allowOverage, over: limit === null ? 0 : Math.max(0, used - limit) };
    }
    /** 發送前檢查：n＝本次將經官方 LINE 推播的則數 */
    function lineQuotaCheck(n) {
      var q = lineQuota(); n = Math.max(0, int(n));
      var exceed = q.limit !== null && q.used + n > q.limit;
      var blocked = exceed && !q.allowOverage;
      var warn = q.limit !== null && (exceed || q.level !== 'ok');
      var message = q.limit === null ? '' : blocked
        ? '本次將發送 ' + n + ' 則，本月剩餘 ' + q.remaining + ' 則，已超過每月上限。請改用「複製訊息並開啟聊天」，或到「綁定帳號與 LINE」調整方案'
        : exceed ? '本次將發送 ' + n + ' 則，本月剩餘 ' + q.remaining + ' 則，超出的 ' + (q.used + n - q.limit) + ' 則以超量加購計費'
          : warn ? '本次將發送 ' + n + ' 則，本月剩餘 ' + q.remaining + ' 則' : '';
      return { needed: n, remaining: q.remaining, limit: q.limit, exceed: exceed, blocked: blocked, warn: warn, message: message, quota: q };
    }
    /* 自動推播（叫貨、付款、出貨通知等）：額度用完且不允許超量時，改記「發送失敗」並註明原因，列入今日自動發送結果，由星慈手動補發 */
    function autoResult(bound) {
      if (!bound) return { result: '未綁定 LINE' };
      return lineQuotaCheck(1).blocked ? { result: '發送失敗', failReason: '本月官方 LINE 額度已用完' } : { result: '已送出' };
    }

    /* ================================================================
     * 範本變數
     * ================================================================ */
    var VAR_RE = /\{([^{}\s]+)\}/g;
    function templateVars(content) {
      var out = [], m; VAR_RE.lastIndex = 0;
      while ((m = VAR_RE.exec(content))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
      return out;
    }
    var KNOWN_VARS = ['稱呼', '星慈', '產品', '日期', '金額', '可用貨款', '叫貨單號', '物流單號', '加值金額', '補件原因', '剩餘次數', '入代日期', '門檻差額',
      '原因', '原金額', '差額', '調整內容', '退回金額', '更正前金額', '更正後金額'];
    function renderTemplate(tplOrId, ctx) {
      ctx = ctx || {};
      var tpl = typeof tplOrId === 'string' ? byId(state.templates, tplOrId) : tplOrId;
      var content = ctx.content !== undefined ? ctx.content : (tpl ? tpl.content : '');
      var p = ctx.targetType ? personOf(ctx.targetType, ctx.targetId) : null;
      var v = { '星慈': state.self.displayName };
      if (p) {
        v['稱呼'] = p.nickname || p.name;
        if (ctx.targetType === 'agent' && p.relation === '直屬') {
          var b = balanceOf(p.id);
          v['可用貨款'] = b.available.toLocaleString('en-US');
          v['入代日期'] = fmtDate(p.entryDate);
          var rule = state.settings.replenishRules[p.orderTier];
          v['門檻差額'] = rule ? rule.threshold.toLocaleString('en-US') : '';
        }
        if (ctx.targetType === 'customer') {
          v['剩餘次數'] = String(Math.max(0, (p.sessionsTotal || 0) - (p.sessionsUsed || 0)));
        }
      }
      var extra = ctx.vars || {};
      Object.keys(extra).forEach(function (k) { v[k] = extra[k] === null || extra[k] === undefined ? '' : String(extra[k]); });
      var missing = [];
      var text = content.replace(VAR_RE, function (_, k) {
        if (v[k] === undefined || v[k] === '') { missing.push(k); return ''; }
        return v[k];
      });
      return { text: text, missing: missing, vars: v };
    }
    function fmtDate(iso) { return iso ? String(iso).slice(0, 10).replace(/-/g, '.') : ''; }

    /* ================================================================
     * 節點（衍生資料＋nodeState 覆寫）
     * ================================================================ */
    function nodeStatus(date, lead) {
      var t = today();
      var dd = diffDays(t, date);
      if (dd < 0) return '已逾期';
      if (dd === 0) return '今日節點';
      if (dd <= lead) return '即將到期';
      return '未到期';
    }
    function nextOccurrence(mmdd) {
      var t = today(); var y = +t.slice(0, 4);
      var cand = y + '-' + mmdd;
      if (cand < t) cand = (y + 1) + '-' + mmdd;
      return cand;
    }
    function listNodes(filter) {
      filter = filter || {};
      var rh = state.settings.rhythm;
      var out = [];
      function add(n) {
        var s = state.nodeState[n.key] || {};
        if (s.postponedTo) n.date = s.postponedTo;
        n.unanswered = s.unanswered || 0;
        n.lastContactAt = s.lastContactAt || null;
        n.status = s.completedAt ? '已完成' : s.paused ? '已暫停' : nodeStatus(n.date, n.lead === undefined || n.lead === null ? 0 : n.lead);
        n.daysLeft = diffDays(today(), n.date);
        out.push(n);
      }
      state.agents.forEach(function (a) {
        if (a.status !== 'active' || a.relation !== '直屬') return;
        var shipped = state.orders.filter(function (o) { return o.agentId === a.id && o.status === '已出貨'; })
          .sort(function (x, y) { return x.shippedAt < y.shippedAt ? 1 : -1; });
        var pending = state.orders.some(function (o) { return o.agentId === a.id && (o.status === '待確認' || o.status === '待出貨'); });
        if (shipped.length && !pending) {
          var base = shipped[0].shippedAt.slice(0, 10);
          add({ key: 'agent:' + a.id + ':order:' + base, personType: 'agent', personId: a.id, name: a.name,
            kind: '下次叫貨日', date: addDays(base, rh.agentOrderIntervalDays), lead: rh.agentRemindBeforeDays, scene: '叫貨歷程', templateId: 't-order-node' });
        }
        if (a.birthday) add({ key: 'agent:' + a.id + ':birthday:' + nextOccurrence(a.birthday), personType: 'agent', personId: a.id, name: a.name,
          kind: '生日', date: nextOccurrence(a.birthday), lead: rh.importantDayLeadDays.birthday, scene: '重要日子', templateId: 't-birthday-1' });
        if (a.joinedAt) {
          var ann = nextOccurrence(a.joinedAt.slice(5, 10));
          if (ann.slice(0, 4) > a.joinedAt.slice(0, 4)) add({ key: 'agent:' + a.id + ':anniv:' + ann, personType: 'agent', personId: a.id, name: a.name,
            kind: '加入週年', date: ann, lead: rh.importantDayLeadDays.anniversary, scene: '重要日子', templateId: 't-anniv-1' });
        }
      });
      state.customers.forEach(function (c) {
        if (c.status !== 'active') return;
        if (c.lastServiceAt) {
          var usage = rh.productUsage[0];
          add({ key: 'customer:' + c.id + ':revisit:' + c.lastServiceAt, personType: 'customer', personId: c.id, name: c.name,
            kind: '回訪日', date: addDays(c.lastServiceAt, usage.revisitMin), lead: int(rh.revisitLeadDays), scene: '回訪關心', templateId: 't-revisit-1' });
        }
        var left = (c.sessionsTotal || 0) - (c.sessionsUsed || 0);
        var plan = c.plan && state.settings.plans.filter(function (p) { return p.id === c.plan; })[0];
        if (plan && left <= plan.remindAt && left >= 0) {
          add({ key: 'customer:' + c.id + ':plan:' + c.plan + ':' + c.sessionsUsed, personType: 'customer', personId: c.id, name: c.name,
            kind: '療程即將用完', date: today(), lead: 0, scene: '回訪關心', templateId: 't-revisit-2', remaining: left });
        }
        if (c.birthday) add({ key: 'customer:' + c.id + ':birthday:' + nextOccurrence(c.birthday), personType: 'customer', personId: c.id, name: c.name,
          kind: '生日', date: nextOccurrence(c.birthday), lead: rh.importantDayLeadDays.birthday, scene: '重要日子', templateId: 't-birthday-1' });
      });
      state.importantDates.forEach(function (d) {
        var p = personOf(d.personType, d.personId); if (!inScope(d.personType, p)) return;
        var date = d.repeat ? nextOccurrence(d.date.slice(5, 10)) : d.date;
        add({ key: 'date:' + d.id + ':' + date, personType: d.personType, personId: d.personId, name: p.name, kind: d.title,
          date: date, lead: d.leadDays === undefined || d.leadDays === null ? int(rh.importantDayLeadDays.birthday) : int(d.leadDays), scene: '重要日子', templateId: null });
      });
      return out.filter(function (n) {
        if (filter.personType && n.personType !== filter.personType) return false;
        if (filter.personId && n.personId !== filter.personId) return false;
        if (filter.status && [].concat(filter.status).indexOf(n.status) < 0) return false;
        if (filter.kind && n.kind !== filter.kind) return false;
        if (filter.scene && n.scene !== filter.scene) return false;
        if (filter.excludeScene && n.scene === filter.excludeScene) return false;
        if (filter.date && n.date !== filter.date) return false;
        return true;
      }).sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
    }
    /* 節點與重要日子的對象範圍（工作台、追蹤名單、行事曆共用）：直屬且未封存的代理、未封存的客人；下層代理僅紀錄，不列入 */
    function inScope(type, p) {
      if (!p || p.status !== 'active') return false;
      return type === 'customer' ? true : p.relation === '直屬';
    }
    function nodeSet(key, patch) { state.nodeState[key] = Object.assign({}, state.nodeState[key] || {}, patch); }

    /* ================================================================
     * 業績
     * ================================================================ */
    function inRange(iso, from, to) {
      if (!iso) return false; var d = iso.slice(0, 10);
      return (!from || d >= from) && (!to || d <= to);
    }
    function periodRange(period) {
      var t = today(); var y = +t.slice(0, 4), m = +t.slice(5, 7);
      if (!period || period === '本月') return { from: y + '-' + pad(m) + '-01', to: t };
      if (period === '上月') { var pm = m === 1 ? 12 : m - 1, py = m === 1 ? y - 1 : y; return { from: py + '-' + pad(pm) + '-01', to: py + '-' + pad(pm) + '-31' }; }
      if (period === '本季') { var qm = Math.floor((m - 1) / 3) * 3 + 1; return { from: y + '-' + pad(qm) + '-01', to: t }; }
      if (period === '年度' || period === '今年') return { from: y + '-01-01', to: t };
      if (period === '去年') return { from: (y - 1) + '-01-01', to: (y - 1) + '-12-31' };
      if (typeof period === 'object') return period;
      return { from: null, to: null };
    }
    /* 退貨：已沖正（reversedAt）的退貨紀錄不計入 */
    function activeReturns(o) { return (o.returns || []).filter(function (r) { return !r.reversedAt; }); }
    function returnedAmount(o) { return activeReturns(o).reduce(function (s, r) { return s + r.amount; }, 0); }
    function netProfit(o) {
      var adj = activeReturns(o).reduce(function (s, r) { return s + (r.profitDelta || 0); }, 0);
      return (o.profit || 0) + adj;
    }
    function netAmount(o) { return o.total - returnedAmount(o); }
    /* 實際扣款（退貨上限的基準）：體驗品不扣款時只含正品 */
    /* 運費：叫貨單送出時鎖定（o.shipping）；shipHeldOf＝從貨款扣的運費，貨品扣款＝holdAmount－shipHeldOf */
    function shipHeldOf(o) { return o.recordOnly || !o.shipping ? 0 : int(o.shipping.charged); }
    function shipFeeOf(o) { return o.shipping ? int(o.shipping.fee) : 0; }
    function chargedOf(o) { return o.recordOnly ? 0 : int(o.holdAmount) - shipHeldOf(o); }
    function checkShipping(v) {
      var fee = v.fee === '' || v.fee === null || v.fee === undefined ? 0 : Number(v.fee);
      if (!(fee >= 0) || Math.round(fee) !== fee) fail('invalid', '運費金額需為 0 以上的整數');
      var th = v.freeThreshold === '' || v.freeThreshold === undefined ? null : v.freeThreshold;
      if (th !== null) { th = Number(th); if (!(th > 0) || Math.round(th) !== th) fail('invalid', '滿額免運門檻需為大於 0 的整數，空白代表不免運'); }
      return { enabled: !!v.enabled, fee: fee, freeThreshold: th, fromBalance: v.fromBalance !== false };
    }
    /* 送出時寫入叫貨單的運費鎖定資料：之後改運費設定不影響這張單；修改數量時依這份規則重算 */
    function shipLock(sh) {
      sh = sh || {};
      return { enabled: !!sh.enabled, base: int(sh.base), fee: int(sh.fee), waived: !!sh.waived, freeThreshold: sh.freeThreshold === undefined ? null : sh.freeThreshold,
        fromBalance: !!sh.fromBalance, charged: int(sh.charged), lockedAt: nowStamp() };
    }
    function refundableOf(o) { return o.status === '已出貨' ? Math.max(0, chargedOf(o) - returnedAmount(o)) : 0; }
    function trialChargedOf(o) { return o.trialCharged !== undefined ? !!o.trialCharged : chargedOf(o) === o.total; }
    function returnedQty(o, pid) {
      var k = canonicalId(pid);
      return activeReturns(o).reduce(function (s, r) {
        return s + Object.keys(r.items || {}).reduce(function (s2, x) { return s2 + (canonicalId(x) === k ? int(r.items[x]) : 0); }, 0);
      }, 0);
    }
    /* 利潤沖減依「累計退貨 ÷ 實際扣款」重算，最後一次退完時淨利潤剛好歸零（避免逐筆四捨五入的累積誤差） */
    function rebalanceReturns(o) {
      var P = o.profit || 0, charged = chargedOf(o), cum = 0, prev = P;
      activeReturns(o).forEach(function (r) {
        cum += r.amount;
        var target = charged > 0 ? P - Math.round(P * Math.min(cum, charged) / charged) : P;
        r.profitDelta = target - prev; prev = target;
      });
      (o.returns || []).forEach(function (r) { if (r.reversedAt) r.profitDelta = 0; });
    }
    /* 退貨退回（叫貨單抽屜與手動調整共用）：綁定叫貨單與品項數量，金額上限為本單剩餘可退金額 */
    function doReturn(o, input, agentId) {
      if (agentId && o.agentId !== agentId) fail('invalid', '這張叫貨單不是這位代理的');
      if (o.status !== '已出貨') fail('state', '只有已出貨的叫貨單可以退貨');
      if (o.recordOnly) fail('record-only', '僅紀錄的叫貨單沒有貨款帳戶，無法退貨');
      if (!input || !input.reason) fail('required', '退貨必填原因');
      var remaining = refundableOf(o);
      var items = null, itemsAmount = null;
      if (input.items && Object.keys(input.items).length) {
        items = {}; itemsAmount = 0;
        var trial = trialChargedOf(o);
        Object.keys(input.items).forEach(function (pid) {
          var n = Number(input.items[pid]);
          if (!n) return;
          if (!(n > 0) || Math.round(n) !== n) fail('invalid', '退貨數量需為正整數');
          var l = o.items.filter(function (x) { return canonicalId(x.productId) === canonicalId(pid); })[0];
          if (!l) fail('invalid', '這張叫貨單沒有這個品項');
          var left = l.qty - returnedQty(o, l.productId);
          if (n > left) fail('invalid', l.name + ' 最多可退 ' + left + ' 件');
          items[l.productId] = n;
          if (l.category !== '體驗品' || trial) itemsAmount += n * l.unitPrice;
        });
        if (!Object.keys(items).length) fail('invalid', '請填寫退貨數量');
      }
      var amt = (input.amount === undefined || input.amount === null || input.amount === '') ? itemsAmount : Number(input.amount);
      if (amt === null || !(amt > 0) || Math.round(amt) !== amt) fail('invalid', itemsAmount === 0 ? '這些品項沒有扣款，無須退回貨款' : '退貨金額需為大於 0 的整數');
      if (itemsAmount !== null && amt > itemsAmount) fail('invalid', '退貨金額不可超過退貨品項金額 ' + money(itemsAmount));
      if (amt > remaining) fail('over', '退貨金額不可超過本單剩餘可退金額 ' + money(remaining));
      var now = nowStamp();
      var e = _appendLedger({ agentId: o.agentId, type: '退貨退回', amount: amt, date: input.date ? input.date + 'T' + now.slice(11) : now, orderId: o.id, reason: input.reason, note: o.no });
      var r = { id: o.id + '-r' + ((o.returns || []).length + 1), at: now, amount: amt, items: items, profitDelta: 0, reason: input.reason, ledgerId: e.id };
      o.returns.push(r);
      rebalanceReturns(o);
      o.log.push({ at: now, action: '退貨退回', reason: input.reason, amount: amt });
      return { entry: e, ret: r };
    }
    /* 修改數量的重新計價：依送出時鎖定的各級價格（priceSnapshot）與目前的補貨計價規則（滿額保級、未滿處理、最低金額）重跑 PR.quote */
    function lineLookup(o) {
      var t = o.tierAtOrder, applied = o.pricing && o.pricing.appliedTier, map = {};
      o.items.forEach(function (l) {
        var prices = l.priceSnapshot ? clone(l.priceSnapshot) : null;
        if (!prices) { /* 舊資料沒有價格快照：送出時套用的價格視為該欄價格，其餘欄位取目前價格表 */
          var cur = anyProduct(l.productId); prices = cur ? clone(cur.prices) : {};
          if (!applied || applied === t) prices[t] = l.unitPrice;
          else { prices[applied] = l.unitPrice; if (prices[t] === null || prices[t] === undefined || prices[t] > l.unitPrice) prices[t] = l.unitPrice; }
        }
        map[canonicalId(l.productId)] = { id: l.productId, name: l.name, spec: l.spec || null, category: l.category, status: '上架', closedTiers: [], prices: prices };
      });
      var fn = function (id) { return map[canonicalId(id)] || null; };
      fn.map = map;
      return fn;
    }
    function requote(o, qtyMap) {
      var items = o.items.map(function (l) {
        var v = qtyMap && qtyMap[l.productId] !== undefined ? qtyMap[l.productId] : l.qty;
        var n = Number(v);
        if (v === '' || v === null || !(n >= 0) || Math.round(n) !== n) fail('invalid', l.name + ' 的數量需為 0 以上的整數');
        return { productId: l.productId, qty: n };
      }).filter(function (x) { return x.qty > 0; });
      if (!items.length) fail('all-zero', '所有品項都改成 0 了：整張不要的話，請改用「取消並釋回貨款」');
      var look = lineLookup(o);
      var rules = {}; rules[o.tierAtOrder] = ruleOf(o);
      /* 依送出時鎖定的規則重算：補貨計價規則（o.pricing.rule）、運費（o.shipping）、體驗品是否扣款（o.trialCharged） */
      var q = PR.quote({ tierKey: o.tierAtOrder, items: items, products: look, rules: rules, names: priceNames(),
        available: balanceOf(o.agentId).available + o.holdAmount,
        trialDeducted: o.trialCharged !== undefined ? o.trialCharged !== false : state.settings.balance.trialDeducted,
        shipping: PR.shippingRule(o.shipping) });   /* 運費依送出時鎖定的規則（金額、滿額免運門檻、是否從貨款扣）重算 */
      q.lookup = look;
      return q;
    }
    /* 調整內容：[{productId, name, from, to, text}]（數量 0＝移除） */
    function qtyChanges(o, lines) {
      var next = {}; (lines || []).forEach(function (l) { next[canonicalId(l.productId)] = l.qty; });
      var out = [];
      o.items.forEach(function (l) {
        var k = canonicalId(l.productId), to = next[k] || 0;
        if (to === l.qty) return;
        out.push({ productId: l.productId, name: l.name, from: l.qty, to: to, text: to ? l.name + ' ' + l.qty + ' → ' + to + ' 件' : '移除 ' + l.name + '（原 ' + l.qty + ' 件）' });
      });
      return out;
    }
    function returnText(o, ret) {
      if (!ret || !ret.items) return '金額退回 NT$ ' + n0(ret ? ret.amount : 0);
      return Object.keys(ret.items).map(function (k) { var l = o.items.filter(function (x) { return x.productId === k; })[0]; return (l ? l.name : k) + ' ×' + ret.items[k]; }).join('、');
    }
    /* 叫貨單對外資料：附淨額、淨利潤、已退金額、剩餘可退金額（已沖正的退貨不計） */
    function decorateOrder(o) {
      var x = clone(o);
      x.netProfit = netProfit(o); x.netAmount = netAmount(o); x.returnedAmount = returnedAmount(o);
      x.refundable = refundableOf(o); x.charged = chargedOf(o);
      x.shippingFee = shipFeeOf(o); x.shippingCharged = shipHeldOf(o); x.payable = o.total + shipFeeOf(o);
      x.items.forEach(function (l) { l.returnedQty = returnedQty(o, l.productId); l.netSubtotal = l.subtotal - l.returnedQty * l.unitPrice; });
      x.recipient = recipientOf(o);
      return x;
    }
    function estProfitOf(o, lines) {
      return PR.profit({ items: lines }, state.settings.profitRules[o.tierAtOrder], { selfCost: function (pid) { var p = product(pid); return p ? p.selfCost : null; } });
    }
    function performance(opt2) {
      opt2 = opt2 || {};
      var r = periodRange(opt2.period);
      var includeRecordOnly = !!opt2.includeRecordOnly;
      var shipped = state.orders.filter(function (o) {
        return o.status === '已出貨' && inRange(o.shippedAt, r.from, r.to) && (includeRecordOnly || !o.recordOnly);
      });
      var rows = {};
      state.agents.forEach(function (a) {
        if (!includeRecordOnly && a.relation !== '直屬') return;
        rows[a.id] = { agentId: a.id, name: a.name, tier: a.orderTier, tierName: tierName(a.orderTier), relation: a.relation,
          upline: a.uplineId ? agent(a.uplineId).name : state.self.displayName,
          amount: 0, orderCount: 0, qty: 0, profit: 0, topUp: 0, byProduct: {}, archived: a.status !== 'active' };
      });
      shipped.forEach(function (o) {
        var row = rows[o.agentId]; if (!row) return;
        row.amount += netAmount(o); row.orderCount += 1; row.qty += o.qtyTotal;
        if (!o.recordOnly) row.profit += netProfit(o);
        /* 各品項數量：以現行品項（canonicalId）合併，顯示現行品名；改名或併入的舊品項不再拆成兩列 */
        o.items.forEach(function (l) {
          var cur = anyProduct(canonicalId(l.productId)); var nm = cur ? cur.name : l.name;
          row.byProduct[nm] = (row.byProduct[nm] || 0) + l.qty;
        });
      });
      state.ledger.forEach(function (e) {
        if (e.type === '補貨加值' && inRange(e.date, r.from, r.to) && rows[e.agentId]) rows[e.agentId].topUp += e.amount;
      });
      var list = Object.keys(rows).map(function (k) {
        var row = rows[k]; if (agent(k).relation === '直屬') row.available = balanceOf(k).available; return row;
      });
      var totals = list.reduce(function (s, x) {
        s.amount += x.amount; s.profit += x.profit; s.topUp += x.topUp; s.orderCount += x.orderCount; s.qty += x.qty; return s;
      }, { amount: 0, profit: 0, topUp: 0, orderCount: 0, qty: 0 });
      totals.activeAgents = list.filter(function (x) { return x.orderCount > 0; }).length;
      /* 合計含已封存代理（保留歷史業績）；畫面另列「已封存代理」小計，使各列加總＝合計 */
      totals.archived = list.filter(function (x) { return x.archived; }).reduce(function (s, x) {
        s.count += 1; s.amount += x.amount; s.profit += x.profit; s.topUp += x.topUp; s.orderCount += x.orderCount; s.qty += x.qty; return s;
      }, { count: 0, amount: 0, profit: 0, topUp: 0, orderCount: 0, qty: 0 });
      return { range: r, rows: list.sort(function (a, b) { return b.amount - a.amount; }), totals: totals };
    }

    /* ---------------- 客人聯絡方式 ----------------
     * IG 或 LINE（綁定或填 LINE 名稱）至少一項：沒有聯絡方式就無法回訪，也無法分辨同名的客人 */
    var CONTACT_REQUIRED = 'IG 或 LINE 至少填一項：沒有聯絡方式就無法回訪，也無法分辨同名的客人';
    function hasContact(c) {
      var ig = c && c.ig && String(c.ig).trim(), line = c && c.line && (c.line.bound || (c.line.displayName && String(c.line.displayName).trim()));
      return !!(ig || line);
    }
    function decorateCustomer(c) {
      var x = clone(c);
      x.referrals = state.customers.filter(function (o) { return o.introducerType === 'customer' && o.introducerId === c.id; }).length;
      x.sessionsLeft = Math.max(0, (c.sessionsTotal || 0) - (c.sessionsUsed || 0));
      x.contactMissing = !hasContact(c);
      x.lineBound = !!(c.line && c.line.bound);
      var ps = (c.purchases || []).slice().sort(function (a, b) { var p1 = a.at + (a.recordedAt || ''), p2 = b.at + (b.recordedAt || ''); return p1 < p2 ? 1 : -1; });
      var lp = ps[0];
      if (lp) { var pr = lp.productId ? anyProduct(lp.productId) : null, pl = lp.planId ? state.settings.plans.filter(function (q) { return q.id === lp.planId; })[0] : null; x.lastPurchase = { at: lp.at, name: pr ? pr.name : pl ? pl.name : '購買', amount: lp.amount, qty: lp.qty }; }
      else x.lastPurchase = null;
      var intro = c.introducerId ? (c.introducerType === 'agent' ? agent(c.introducerId) : byId(state.customers, c.introducerId)) : null;
      x.introducerName = intro ? (intro.nickname || intro.name) : null;
      return x;
    }

    /* ================================================================
     * 今日工作台
     * ================================================================ */
    function workbench() {
      var t = today();
      function block(key, title, list, route) {
        return { key: key, title: title, count: list.length, top: list.slice(0, 3), items: list, route: route };
      }
      var payments = state.payments.filter(function (p) { return p.status === '待核對'; });
      var toConfirm = state.orders.filter(function (o) { return o.status === '待確認'; });
      var toShip = state.orders.filter(function (o) { return o.status === '待出貨'; });
      var nodes = listNodes();
      /* 今日該聯繫：今日到期的節點，重要日子另列（連結帶 exscene=重要日子，追蹤名單同一條件）
       * 今日重要日子：日期為今天的重要日子（含已完成），與行事曆當日清單同一範圍 */
      var dueToday = nodes.filter(function (n) { return n.status === '今日節點' && n.scene !== '重要日子'; });
      var important = nodes.filter(function (n) { return n.scene === '重要日子' && n.date === t; });
      var overdue = nodes.filter(function (n) { return n.status === '已逾期'; });
      var low = state.agents.filter(function (a) { return a.relation === '直屬' && a.status === 'active'; })
        .map(function (a) { return Object.assign({ name: a.name }, balanceOf(a.id)); })
        .filter(function (b) { return b.status === '偏低' || b.status === '用完'; });
      var autoToday = state.messages.filter(function (m) { return m.auto && m.at.slice(0, 10) === t; });
      /* 後續待辦（事件產生、完成後自動消失；沒有筆數時畫面不顯示）：
       *   notices   手動類型的通知尚未發送（自動發送管理設為手動）
       *   tracking  經系統確認出貨、還沒填物流單號（期初匯入的歷史單不列入）
       *   shipinfo  待確認／待出貨的叫貨單缺收件人、電話或地址（叫貨單與代理檔案都沒有）
       *   recredit  入帳已更正、還沒以正確金額重新入帳 */
      var pend = (state.pendingNotices || []).filter(function (x) { return x.status === '待發送'; })
        .sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; });
      var noTrack = state.orders.filter(function (o) { return o.status === '已出貨' && !o.recordOnly && !o.trackingNo && (o.log || []).some(function (l) { return l.action === '確認出貨並扣款'; }); })
        .sort(function (a, b) { return a.shippedAt < b.shippedAt ? -1 : 1; });
      var noShip = state.orders.filter(function (o) { return (o.status === '待確認' || o.status === '待出貨') && !o.recordOnly && !recipientOf(o).complete; })
        .map(function (o) { var x = clone(o); x.recipient = recipientOf(o); return x; });
      var recredit = state.payments.filter(function (p) { return p.status === '已更正' && int(p.correctTo) > 0; });
      return {
        date: t,
        followUps: ['notices', 'tracking', 'shipinfo', 'recredit'],
        blocks: [
          block('notices', '待發送通知', pend, { app: 'desk', path: '/messages', query: { view: 'pending' } }),
          block('tracking', '已出貨・未填物流單號', noTrack, { app: 'desk', path: '/orders', query: { status: '已出貨', track: 'none' } }),
          block('shipinfo', '缺收件資料', noShip, { app: 'desk', path: '/orders', query: { status: '待確認,待出貨', ship: 'missing' } }),
          block('recredit', '待重新入帳', recredit, { app: 'desk', path: '/payments', query: { status: '已更正' } }),
          block('payments', '待核對付款', payments, { app: 'desk', path: '/payments', query: { status: '待核對' } }),
          block('confirm', '待確認叫貨', toConfirm, { app: 'desk', path: '/orders', query: { status: '待確認' } }),
          block('ship', '待出貨', toShip, { app: 'desk', path: '/orders', query: { status: '待出貨' } }),
          block('contact', '今日該聯繫', dueToday, { app: 'desk', path: '/relations', query: { status: '今日節點', exscene: '重要日子' } }),
          block('important', '今日重要日子', important, { app: 'desk', path: '/calendar', query: { date: t } }),
          block('low', '貨款偏低', low, { app: 'desk', path: '/accounts', query: { status: '偏低' } }),
          block('overdue', '已逾期未聯繫', overdue, { app: 'desk', path: '/relations', query: { status: '已逾期' } })
        ],
        autoResults: {
          sent: autoToday.filter(function (m) { return m.result === '已送出'; }),
          failed: autoToday.filter(function (m) { return m.result === '發送失敗'; }),
          unbound: autoToday.filter(function (m) { return m.result === '未綁定 LINE'; })
        }
      };
    }

    /* ---------------- 商品照片 ---------------- */
    function makePhoto(p, ph) {
      if (typeof ph === 'string') ph = { src: ph };
      assertRef(ph.src, '照片');
      return { id: ph.id || nextId('ph'), src: ph.src, w: ph.w || null, h: ph.h || null, fit: ph.fit || null, kind: ph.kind || 'upload',
        name: ph.name || null, bytes: ph.bytes || null, addedAt: ph.addedAt || nowStamp(), drive: ph.drive || null };
    }
    function syncMain(p) { p.photo = p.photos && p.photos.length ? p.photos[0].src : null; }
    function photoIndex(p, photoId) {
      var i = -1; (p.photos || []).forEach(function (x, k) { if (x.id === photoId) i = k; });
      if (i < 0) fail('not-found', '查無這張照片');
      return i;
    }
    function restoreProduct(p, before) { Object.keys(p).forEach(function (k) { delete p[k]; }); Object.assign(p, before); }
    /* 寫入確認與還原已由交易（transact）統一處理；保留這個名稱只為相容舊呼叫 */
    /* ---------------- 官方 LINE 好友與自動發送 ---------------- */
    function friendOf(userId) { var l = state.lineFriends || []; for (var i = 0; i < l.length; i++) if (l[i].userId === userId) return l[i]; return null; }
    function lineOwner(t) { if (!t || !t.type) return null; return t.type === 'self' ? state.self : personOf(t.type, t.id); }
    function unlinkPerson(p, userId) { if (p && p.line && p.line.userId === userId) p.line = { bound: false, displayName: null, userId: null }; }
    function mmdd(iso) { return String(iso || '').slice(5, 10); }
    function dueAuto(opt) {
      var date = opt.date || today(), hour = opt.hour === undefined ? 24 : Number(opt.hour), out = [];
      var sentKeys = {}; state.messages.forEach(function (m) { if (m.autoKey) sentKeys[m.autoKey] = true; });
      var directs = state.agents.filter(function (a) { return a.relation === '直屬' && a.status === 'active'; });
      var custs = state.customers.filter(function (c) { return c.status === 'active'; });
      function add(cfg, type, p, extra) {
        var key = cfg.type + '|' + type + '|' + p.id + '|' + date;
        if (sentKeys[key]) return;
        out.push(Object.assign({ key: key, type: cfg.type, targetType: type, targetId: p.id, name: p.nickname || p.name, templateId: cfg.templateId, bound: !!(p.line && p.line.bound), nodeKey: null }, extra || {}));
      }
      state.autoSend.forEach(function (cfg) {
        if (cfg.mode !== 'auto' || !cfg.templateId || cfg.time === '即時') return;
        var hh = /^(\d{1,2}):\d{2}$/.test(cfg.time || '') ? Number(cfg.time.split(':')[0]) : 9;
        if (hh > hour) return;
        if (cfg.type === '生日祝福') {
          directs.forEach(function (a) { if (a.birthday && a.birthday.slice(-5) === date.slice(5)) add(cfg, 'agent', a); });
          custs.forEach(function (c) { if (c.birthday && c.birthday.slice(-5) === date.slice(5)) add(cfg, 'customer', c); });
        } else if (cfg.type === '加入週年') {
          directs.forEach(function (a) { var d0 = a.entryDate || a.joinedAt; if (d0 && mmdd(d0) === date.slice(5) && d0.slice(0, 4) < date.slice(0, 4)) add(cfg, 'agent', a); });
        } else if (cfg.type === '貨款即將用完') {
          var since = addDays(date, -6);
          directs.forEach(function (a) {
            var b = balanceOf(a.id); if (b.status !== '偏低' && b.status !== '用完') return;
            var recent = state.messages.some(function (m) { return m.type === cfg.type && m.targetType === 'agent' && m.targetId === a.id && String(m.at).slice(0, 10) >= since; });
            if (!recent) add(cfg, 'agent', a);
          });
        } else if (cfg.type === '節點到期關心') {
          listNodes({ date: date }).forEach(function (n) {
            if (n.status !== '今日節點' || n.scene === '重要日子' || (n.personType !== 'agent' && n.personType !== 'customer')) return;
            var p = personOf(n.personType, n.personId); if (!p) return;
            var key = cfg.type + '|' + n.personType + '|' + p.id + '|' + date;
            if (sentKeys[key] || out.some(function (x) { return x.key === key; })) return;
            out.push({ key: key, type: cfg.type, targetType: n.personType, targetId: p.id, name: p.nickname || p.name, templateId: n.templateId || cfg.templateId, bound: !!(p.line && p.line.bound), nodeKey: n.key });
          });
        }
      });
      return out;
    }
    function persistOrFail() { /* 交易結束時一併寫入並確認 */ }
    /* 主狀態只存照片與截圖的參照（xcblob:… 或網址）；瀏覽器環境擋下直接塞進來的 dataURL，避免 localStorage 被撐滿 */
    var binaryGuard = opt.binaryGuard !== undefined ? !!opt.binaryGuard : (adapter instanceof LocalAdapter || !!adapter.remote);
    function assertRef(src, what) {
      if (binaryGuard && /^data:/.test(String(src || ''))) fail('inline-binary', (what || '照片') + '需先存入照片空間再儲存，請重新上傳');
    }

    /* ================================================================
     * 對外 API
     * ================================================================ */
    var api = {
      /* --- 生命週期與事件 --- */
      init: function () { if (!state) load(); return api; },
      reset: function () {
        if (adapter.remote) fail('forbidden', '正式版資料存在 Google 試算表，不可從畫面重設');
        loadIssue = null;
        try { adapter.clear && adapter.clear(); } catch (e) { /* */ } state = buildSeed(); persist(); emit({ type: 'reset' }); return api;
      },
      /** 載入時的資料問題（無法讀取、無法辨識、無法轉換）：{code, message, from, backedUp}；沒有問題時為 null。有問題時不寫回本機，原資料保留 */
      loadIssue: function () { return loadIssue ? clone(loadIssue) : null; },
      subscribe: function (fn) { listeners.push(fn); return function () { listeners = listeners.filter(function (f) { return f !== fn; }); }; },
      /* --- 遠端資料層（正式部署版） --- */
      /** 換成後端資料（登入、定時同步時由 core/gas.js 呼叫）；ev 預設 {type:'loaded'} */
      replaceState: function (next, r, ev) { if (!next || !next.version) return false; state = normalize(next); if (r !== undefined) rev = r; emit(ev || { type: 'loaded' }); return true; },
      revision: function () { return rev; },
      /** 尚未得到後端確認的寫入筆數（本機版一律 0） */
      pendingWrites: function () { return pending; },
      /** 最近一次寫入的確認：本機版立即完成；正式版等後端寫入試算表後才完成（失敗時 reject StoreError） */
      whenSaved: function () { return lastResult; },
      /** 後端以同一個 opId 重跑前端的寫入（Apps Script 呼叫）；只接受寫入 API */
      runOp: function (method, args, opId) {
        if (method === 'runOp' || typeof api[method] !== 'function' || !WRITER.test(method)) fail('forbidden', '不支援的操作：' + method);
        pendingOpId = opId || null;
        try { return api[method].apply(api, args || []); } finally { pendingOpId = null; }
      },
      snapshot: function () { return clone(state); },
      today: today,
      setToday: function (iso) { todayOverride = iso; emit({ type: 'today' }); },

      /* --- 設定 --- */
      getSettings: function () { return clone(state.settings); },
      getSelf: function () { return clone(state.self); },
      tierName: tierName,
      priceColumnName: function (key) { return PR.priceName(key); },
      updateReplenishRule: function (tierKey, patch) {
        var r = state.settings.replenishRules[tierKey]; if (!r) fail('not-found', '查無級別');
        var next = Object.assign({}, r, patch);
        if (!(int(next.threshold) >= 0)) fail('invalid', '保級門檻金額需為 0 以上');
        if (['fallback', 'block', 'keep'].indexOf(next.below) < 0) fail('invalid', '未滿時處理選項不正確');
        if (next.below === 'fallback' && PR.PRICE_COLUMNS.indexOf(next.fallbackTier) < 0) fail('invalid', '請選擇指定級別');
        if (next.minOrder === '' || next.minOrder === undefined) next.minOrder = null;
        if (next.minOrder !== null) next.minOrder = int(next.minOrder);
        next.threshold = int(next.threshold);
        state.settings.replenishRules[tierKey] = next;
        commit('settings.replenish', { tierKey: tierKey, rule: next });
        return clone(next);
      },
      updateProfitRule: function (tierKey, patch) {
        var r = state.settings.profitRules[tierKey]; if (!r) fail('not-found', '查無級別');
        state.settings.profitRules[tierKey] = Object.assign({}, r, patch);
        commit('settings.profit', { tierKey: tierKey, rule: state.settings.profitRules[tierKey] });
      },
      /** section：'balance'｜'receiving'｜'rhythm'｜'newProductPriceTier'｜'partnerBonusPerReferral'｜'customerStages'｜'sourceChannels' */
      updateSettings: function (section, patch) {
        if (!(section in state.settings)) fail('not-found', '查無設定區塊');
        if (section === 'shipping') patch = checkShipping(Object.assign({}, state.settings.shipping, patch));
        var cur = state.settings[section];
        state.settings[section] = (cur && typeof cur === 'object' && !Array.isArray(cur)) ? Object.assign({}, cur, patch) : patch;
        commit('settings.update', { section: section, value: state.settings[section] });
      },
      /** 運費設定（後台「貨款與收款設定 → 運費設定」）：{enabled, fee, freeThreshold, fromBalance}；只影響之後送出的叫貨單 */
      updateShipping: function (patch) { return api.updateSettings('shipping', patch); },
      updateSelf: function (patch) { Object.assign(state.self, patch); commit('self.update', patch); },

      /* --- 產品 --- */
      listProducts: function (f) {
        f = f || {};
        return clone(state.products.filter(function (p) {
          if (f.status && p.status !== f.status) return false;
          if (f.category && p.category !== f.category) return false;
          if (f.tier && !PR.availability(p, f.tier).ok) return false;
          if (f.isNew !== undefined && !!p.isNew !== f.isNew) return false;
          return true;
        }));
      },
      /** 依 id 取得品項；併入的舊 id 會解析成現行品項，已移除品項（歷史叫貨單）回傳 retired: true */
      getProduct: function (id) { return clone(anyProduct(id)); },
      /** 以品名或別名找現行品項（叫貨表舊品名對照用） */
      findProductByName: function (name) {
        var n = String(name || '').trim();
        return clone(state.products.filter(function (p) { return p.name === n || p.tableName === n || (p.sourceNames || []).indexOf(n) >= 0; })[0] || null);
      },
      /** 從正品目錄移除的品項（僅供歷史叫貨單對照） */
      listRetiredProducts: function () { return clone(state.retiredProducts || []); },
      canonicalProductId: function (id) { return canonicalId(id); },
      orderableProducts: function (tierKey) { return clone(orderableProducts(tierKey)); },
      /** 後台標示「價格未填」用：回傳缺價的價格欄 */
      missingPrices: function (id) {
        var p = product(id); if (!p) return [];
        return PR.TIER_KEYS.filter(function (k) { return p.prices[k] === null && (p.closedTiers || []).indexOf(k) < 0; });
      },
      addProduct: function (input) {
        if (!input || !input.name) fail('invalid', '請填寫商品名稱');
        var tierKey = state.settings.newProductPriceTier;
        var base = input.basePrice !== undefined ? input.basePrice : null;
        var prices = input.prices ? Object.assign({ ceo: null, director: null, manager: null, vip: null, global: null }, input.prices)
          : (base !== null ? PR.newProductPrices(base) : { ceo: null, director: null, manager: null, vip: null, global: null });
        var p = {
          id: input.id || nextId('p'), name: input.name, spec: input.spec || null, category: input.category || '正品',
          prices: prices, selfCost: input.selfCost || null, retail: input.retail || null, status: '上架',
          isNew: input.isNew !== false, newPriceTier: tierKey, tableName: null, sourceNames: [], closedTiers: [], note: input.note || null,
          photo: null, photos: [], short: input.short || null, shape: input.shape || 'bottle', parentId: input.parentId || null
        };
        var initial = input.photos ? input.photos : (input.photo ? [input.photo] : []);
        initial.forEach(function (ph) { p.photos.push(makePhoto(p, ph)); });
        if (p.photos.length) p.photosEdited = true;
        syncMain(p);
        state.products.push(p);
        persistOrFail(function () { state.products = state.products.filter(function (x) { return x !== p; }); });
        commit('product.add', p, { productId: p.id });
        return clone(p);
      },
      updateProduct: function (id, patch) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        var before = clone(p);
        ['name', 'spec', 'category', 'note', 'retail', 'selfCost', 'isNew', 'closedTiers', 'short', 'shape', 'parentId'].forEach(function (k) { if (k in patch) p[k] = patch[k]; });
        /* 相容：photo（單張字串）＝只保留這一張；photos＝整組替換 */
        if ('photos' in patch) { p.photos = (patch.photos || []).map(function (ph) { return makePhoto(p, ph); }); p.photosEdited = true; syncMain(p); }
        else if ('photo' in patch) { p.photos = patch.photo ? [makePhoto(p, patch.photo)] : []; p.photosEdited = true; syncMain(p); }
        if ('photos' in patch || 'photo' in patch) persistOrFail(function () { restoreProduct(p, before); });
        commit('product.update', { id: id, patch: patch }, { productId: id });
        return clone(p);
      },
      /** 調整價格：必填 askedWho（請示對象），寫入價格修改紀錄；只影響之後送出的叫貨單 */
      setPrice: function (id, col, value, meta) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        if (PR.PRICE_COLUMNS.indexOf(col) < 0) fail('invalid', '價格欄不正確');
        if (!meta || !meta.askedWho) fail('required', '修改價格需填寫請示對象');
        var old = p.prices[col];
        /* 空白＝價格未填；其餘必須是大於 0 的整數（負數、0、非數字一律擋下） */
        var raw = typeof value === 'string' ? value.trim().replace(/,/g, '') : value;
        var next;
        if (raw === null || raw === undefined || raw === '') next = null;
        else {
          var nv = Number(raw);
          if (!isFinite(nv) || Math.round(nv) !== nv || nv <= 0) fail('invalid', '價格需為大於 0 的整數；留空代表價格未填');
          next = nv;
        }
        if (next === old) return;
        p.prices[col] = next;
        state.priceLog.push({ id: nextId('pl'), date: nowStamp(), productId: id, productName: p.name, column: col,
          oldPrice: old, newPrice: next, askedWho: meta.askedWho, note: meta.note || '' });
        commit('product.price', { id: id, col: col, value: next, meta: meta }, { productId: id });
      },
      delistProduct: function (id) { var p = product(id); if (!p) fail('not-found', '查無產品'); p.status = '下架'; commit('product.delist', { id: id }, { productId: id }); },
      relistProduct: function (id) { var p = product(id); if (!p) fail('not-found', '查無產品'); p.status = '上架'; commit('product.relist', { id: id }, { productId: id }); },
      /* ---- 商品照片（不需請示對象；只有改價需要） ----
       * photo：{src, w, h, name, kind, drive}；src 為 dataURL（XC.photos.compress 產生）或圖片網址
       * 第一張為主圖；寫入失敗（瀏覽器儲存空間不足）會還原並丟出 storage-full */
      listPhotos: function (id) { var p = anyProduct(id); return p ? clone(p.photos || []) : []; },
      addPhoto: function (id, photo, opt) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        if (!photo || !photo.src) fail('invalid', '請選擇照片');
        var before = clone(p);
        var ph = makePhoto(p, photo);
        p.photos = p.photos || [];
        if (opt && opt.main) p.photos.unshift(ph); else p.photos.push(ph);
        p.photosEdited = true; syncMain(p);
        persistOrFail(function () { restoreProduct(p, before); });
        commit('product.photo.add', { id: id, photo: ph }, { productId: id });
        return clone(ph);
      },
      replacePhoto: function (id, photoId, photo) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        var i = photoIndex(p, photoId);
        if (!photo || !photo.src) fail('invalid', '請選擇照片');
        var before = clone(p);
        var ph = makePhoto(p, photo); ph.id = p.photos[i].id;
        p.photos[i] = ph; p.photosEdited = true; syncMain(p);
        persistOrFail(function () { restoreProduct(p, before); });
        commit('product.photo.replace', { id: id, photo: ph }, { productId: id });
        return clone(ph);
      },
      removePhoto: function (id, photoId) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        var i = photoIndex(p, photoId);
        p.photos.splice(i, 1); p.photosEdited = true; syncMain(p);
        commit('product.photo.remove', { id: id, photoId: photoId }, { productId: id });
      },
      /** ids：新的順序（第一個為主圖）；未列出的照片依原順序接在後面 */
      reorderPhotos: function (id, ids) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        var list = p.photos || [], out = [];
        (ids || []).forEach(function (pid) { var x = list.filter(function (ph) { return ph.id === pid; })[0]; if (x && out.indexOf(x) < 0) out.push(x); });
        list.forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
        p.photos = out; p.photosEdited = true; syncMain(p);
        commit('product.photo.order', { id: id, ids: out.map(function (x) { return x.id; }) }, { productId: id });
        return clone(p.photos);
      },
      setMainPhoto: function (id, photoId) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        var i = photoIndex(p, photoId);
        var x = p.photos.splice(i, 1)[0]; p.photos.unshift(x); p.photosEdited = true; syncMain(p);
        commit('product.photo.main', { id: id, photoId: photoId }, { productId: id });
      },
      /** 還原為預設照片（build/product_photos.py 產生的照片；沒有則顯示佔位圖） */
      resetPhotos: function (id) {
        var p = product(id); if (!p) fail('not-found', '查無產品');
        var sp = (SEED.products || []).filter(function (x) { return x.id === p.id; })[0];
        p.photos = sp ? clone(sp.photos || []) : []; p.photosEdited = false; syncMain(p);
        commit('product.photo.reset', { id: id }, { productId: id });
      },
      deleteProduct: function (id) {
        id = canonicalId(id);
        if (state.orders.some(function (o) { return o.items.some(function (l) { return canonicalId(l.productId) === id; }); })) fail('has-records', '此產品已有叫貨紀錄，只能下架');
        state.products = state.products.filter(function (p) { return p.id !== id; });
        state.deletedProductIds = (state.deletedProductIds || []).concat([id]);   // 版本遷移時不再補回
        commit('product.delete', { id: id }, { productId: id });
      },
      listPriceLog: function (f) { f = f || {}; return clone(state.priceLog.filter(function (x) { return !f.productId || x.productId === f.productId; })); },

      /* --- 代理 --- */
      listAgents: function (f) {
        f = f || {};
        return clone(state.agents.filter(function (a) {
          if (!f.includeArchived && a.status !== 'active') return false;
          if (f.status && a.status !== f.status) return false;
          if (f.relation && a.relation !== f.relation) return false;
          if (f.tier && a.orderTier !== f.tier) return false;
          if (f.uplineId && a.uplineId !== f.uplineId) return false;
          if (f.lineBound !== undefined && !!(a.line && a.line.bound) !== f.lineBound) return false;
          return true;
        }));
      },
      getAgent: function (id) { return clone(agent(id)); },
      findAgentByName: function (name) { return clone(state.agents.filter(function (a) { return a.name === name || a.nickname === name || a.fullName === name; })[0] || null); },
      findAgentByGoogle: function (email) { if (deployed() && isConfirmAccount(email)) return null; return clone(state.agents.filter(function (a) { return a.googleAccount && a.googleAccount.toLowerCase() === String(email).toLowerCase(); })[0] || null); },
      /** 是否為確認版帳號（代理代號@confirm.local）；後台名單標示「確認版帳號」用 */
      isConfirmAccount: isConfirmAccount,
      addAgent: function (input) {
        if (!input || !input.name) fail('invalid', '請填寫姓名');
        var relation = input.relation || '直屬';
        guardAccount(input.googleAccount);
        if (input.googleAccount && state.agents.some(function (a) { return a.googleAccount && a.googleAccount.toLowerCase() === input.googleAccount.toLowerCase(); })) {
          fail('duplicate', '這個 Google 帳號已被其他代理使用');
        }
        var a = Object.assign({
          id: nextId('a'), fullName: null, nickname: input.name, uplineId: null, introducerId: null, source: null,
          joinedAt: today(), orderTier: 'ceo', leaderTier: null, entryAmount: null, entryDate: null, birthday: null,
          importantDays: [], ig: null, notes: '', googleAccount: null, line: { bound: false, displayName: null, userId: null },
          shipTo: null, status: 'active', tierHistory: []
        }, input, { relation: relation });
        state.agents.push(a);
        if (relation === '直屬' && a.entryAmount) {
          _appendLedger({ agentId: a.id, type: '入代', amount: a.entryAmount, date: (a.entryDate || today()) + 'T10:00', note: '入代' });
        }
        commit('agent.add', a, { agentId: a.id });
        return clone(a);
      },
      updateAgent: function (id, patch) {
        var a = needAgent(id);
        if ('orderTier' in patch) fail('use-changeTier', '調整級別請使用 changeTier');
        guardAccount(patch.googleAccount);
        if (patch.googleAccount && state.agents.some(function (x) { return x.id !== id && x.googleAccount && x.googleAccount.toLowerCase() === patch.googleAccount.toLowerCase(); })) {
          fail('duplicate', '這個 Google 帳號已被其他代理使用');
        }
        Object.keys(patch).forEach(function (k) { if (['id', 'relation', 'status', 'tierHistory'].indexOf(k) < 0) a[k] = patch[k]; });
        commit('agent.update', { id: id, patch: patch }, { agentId: id });
        return clone(a);
      },
      /** 變更上家：只改組織圖，歷史叫貨單的上家不變 */
      changeUpline: function (id, uplineId) {
        var a = needAgent(id);
        if (uplineId === id) fail('invalid', '上家不可是自己');
        if (uplineId) {
          var up = needAgent(uplineId);
          if (up.relation !== '直屬') fail('invalid', '上家需為直屬代理');
          /* 直屬改為下層後沒有貨款帳戶：與封存同一套規則（無預扣中叫貨單、帳面餘額為零） */
          if (a.relation === '直屬') {
            var b = balanceOf(id);
            if (b.hold > 0) fail('has-hold', a.name + ' 還有預扣中的叫貨單（' + money(b.hold) + '），改為下層前請先出貨或取消');
            if (b.book !== 0) fail('has-balance', a.name + ' 還有貨款帳戶餘額 ' + money(b.book) + '，改為下層前請先退款結清');
          }
        }
        a.uplineId = uplineId || null;
        a.relation = uplineId ? '下層' : '直屬';
        commit('agent.upline', { id: id, uplineId: uplineId }, { agentId: id });
      },
      /** 調整級別：寫入級別紀錄；新單價只套用之後的叫貨，既有餘額與已送出的單不變 */
      changeTier: function (id, newTier, meta) {
        var a = needAgent(id);
        if (PR.TIER_KEYS.indexOf(newTier) < 0) fail('invalid', '級別不正確');
        if (newTier === a.orderTier) fail('invalid', '新級別與原級別相同');
        var fromTier = a.orderTier;
        a.tierHistory.push({ date: (meta && meta.effectiveDate) || today(), from: fromTier, to: newTier, reason: (meta && meta.reason) || '' });
        a.orderTier = newTier;
        if (a.relation === '直屬' && a.status === 'active') {
          var nr = state.settings.replenishRules[newTier];
          autoNotify('級別調整通知', id, { '調整內容': tierName(fromTier) + ' → ' + tierName(newTier), '日期': fmtDate((meta && meta.effectiveDate) || today()),
            '門檻差額': nr ? int(nr.threshold).toLocaleString('en-US') : '', '原因': (meta && meta.reason) || '' }, { content: meta && meta.noticeContent });
        }
        commit('agent.tier', { id: id, tier: newTier, meta: meta }, { agentId: id });
      },
      /** 封存代理：有預扣中的叫貨單或餘額不為零時不可封存 */
      canArchiveAgent: function (id) {
        var a = needAgent(id);
        if (a.relation !== '直屬') return { ok: true };
        var b = balanceOf(id);
        if (b.hold > 0) return { ok: false, code: 'has-hold', message: '還有預扣中的叫貨單（' + money(b.hold) + '），請先出貨或取消' };
        if (b.book !== 0) return { ok: false, code: 'has-balance', message: '貨款餘額不為零（' + money(b.book) + '），請先「退款結清」' };
        return { ok: true };
      },
      archiveAgent: function (id) {
        var c = api.canArchiveAgent(id); if (!c.ok) fail(c.code, c.message);
        var a = needAgent(id); a.status = 'archived'; a.archivedAt = nowStamp();
        commit('agent.archive', { id: id }, { agentId: id });
      },
      restoreAgent: function (id) { var a = needAgent(id); a.status = 'active'; a.archivedAt = null; commit('agent.restore', { id: id }, { agentId: id }); },
      /** 刪除代理：僅限沒有任何紀錄者；有紀錄只能封存 */
      deleteAgent: function (id) {
        needAgent(id);
        var has = state.orders.some(function (o) { return o.agentId === id; }) || state.ledger.some(function (e) { return e.agentId === id; }) ||
          state.messages.some(function (m) { return m.targetType === 'agent' && m.targetId === id; });
        if (has) fail('has-records', '此代理已有叫貨、貨款或發送紀錄，只能封存');
        if (state.agents.some(function (a) { return a.uplineId === id; })) fail('has-records', '此代理下面還有下層代理，請先變更下層代理的上家');
        state.agents = state.agents.filter(function (a) { return a.id !== id; });
        state.importantDates = state.importantDates.filter(function (d) { return !(d.personType === 'agent' && d.personId === id); });
        commit('agent.delete', { id: id }, { agentId: id });
      },

      /* --- 貨款 --- */
      getBalance: function (agentId) { needDirect(agentId); return balanceOf(agentId); },
      listLedger: function (agentId, f) {
        f = f || {};
        var groups = { '加值': ['入代', '補貨加值'], '扣款': ['叫貨預扣', '叫貨扣款', '取消釋回'], '調整': ['退貨退回', '金額更正', '退款結清'] };
        return clone(state.ledger.filter(function (e) {
          if (agentId && e.agentId !== agentId) return false;
          if (f.type && [].concat(f.type).indexOf(e.type) < 0) return false;
          if (f.group && groups[f.group] && groups[f.group].indexOf(e.type) < 0) return false;
          if (!inRange(e.date, f.from, f.to) && (f.from || f.to)) return false;
          return true;
        }).map(function (e) { var x = clone(e); x.frontLabel = PR.LEDGER_TYPES[e.type].front; x.shipping = int(e.shipping); x.goods = e.amount - int(e.shipping); return x; }));
      },
      /** 登記補貨加值（後台直接登記，不經付款回報） */
      addTopUp: function (agentId, input) {
        needDirect(agentId);
        if (!(int(input && input.amount) > 0)) fail('invalid', '加值金額需大於 0');
        var e = _appendLedger({ agentId: agentId, type: '補貨加值', amount: input.amount, date: (input.date || today()) + 'T' + nowStamp().slice(11),
          method: input.method || null, note: input.note || '' });
        autoNotify('加值入帳通知', agentId, { '加值金額': int(input.amount).toLocaleString('en-US') }, { content: input.noticeContent });
        commit('ledger.topup', e, { agentId: agentId });
        return clone(e);
      },
      /**
       * 手動調整
       * kind：'退貨退回'｜'金額更正'｜'其他增加'｜'其他減少'；amount 為正數；reason 必填；調整後可用貨款不可為負
       */
      adjustBalance: function (agentId, input) {
        needDirect(agentId);
        if (!input || !input.reason) fail('required', '手動調整必填原因');
        /* 退貨退回一律綁定已出貨的叫貨單，走 returnOrder 同一套規則（品項數量、剩餘可退金額、業績與利潤沖減） */
        if (input.kind === '退貨退回') {
          if (!input.orderId) fail('required', '退貨退回需選擇對應的已出貨叫貨單');
          var ro = needOrder(input.orderId);
          var rr = doReturn(ro, { items: input.items, amount: input.amount, reason: input.reason, date: input.date }, agentId);
          autoNotify('退貨退回通知', agentId, { '叫貨單號': ro.no, '退回金額': n0(rr.ret.amount), '原因': input.reason, '調整內容': returnText(ro, rr.ret) }, { content: input.noticeContent, refs: { orderId: ro.id } });
          commit('order.return', { id: ro.id, amount: rr.ret.amount, items: rr.ret.items, via: 'adjust' }, { orderId: ro.id, agentId: agentId });
          return clone(rr.entry);
        }
        var amt = int(input.amount); if (!(amt > 0) && input.kind !== '金額更正') fail('invalid', '金額需大於 0');
        if (input.kind === '金額更正' && !int(input.amount)) fail('invalid', '更正金額不可為 0');
        var type, signed;
        if (input.kind === '其他增加') { type = '金額更正'; signed = amt; }
        else if (input.kind === '其他減少') { type = '金額更正'; signed = -amt; }
        else if (input.kind === '金額更正') { type = '金額更正'; signed = int(input.amount); }
        else fail('invalid', '調整類型不正確');
        var b = balanceOf(agentId);
        if (b.available + signed < 0) fail('negative', '調整後可用貨款不可為負');
        var e = _appendLedger({ agentId: agentId, type: type, amount: signed, subtype: input.kind, date: (input.date || today()) + 'T' + nowStamp().slice(11),
          orderId: input.orderId || null, reason: input.reason, note: input.note || '' });
        autoNotify('帳務調整通知', agentId, { '調整內容': (signed > 0 ? '貨款增加 NT$ ' : '貨款減少 NT$ ') + n0(Math.abs(signed)), '原因': input.reason }, { content: input.noticeContent });
        commit('ledger.adjust', e, { agentId: agentId });
        return clone(e);
      },
      /** 沖正：新增一筆與原明細效果相反的「金額更正」，原明細保持不變 */
      /** 沖正；opt＝{correctAmount（付款回報入帳：正確金額，之後以「以正確金額重新入帳」補入）, noticeContent} */
      reverseEntry: function (entryId, reason, opt) {
        opt = opt || {};
        if (!reason) fail('required', '沖正必填原因');
        var src = byId(state.ledger, entryId); if (!src) fail('not-found', '查無明細');
        if (state.ledger.some(function (e) { return e.refId === entryId; })) fail('duplicate', '這筆明細已沖正過');
        if (src.type === '叫貨預扣' || src.type === '叫貨扣款' || src.type === '取消釋回') fail('use-order', '叫貨相關明細請從叫貨單取消或退貨處理');
        if (src.refId || src.subtype === '沖正') fail('invalid', '沖正明細不可再沖正，請改用手動調整');
        var b = balanceOf(src.agentId);
        if (b.available - src.book + src.hold < 0) fail('negative', '沖正後可用貨款不可為負');
        var e = appendLedgerTo(state, { agentId: src.agentId, type: '金額更正', amount: -src.book, subtype: '沖正',
          date: nowStamp(), refId: src.id, orderId: src.orderId || null, paymentId: src.paymentId || null, reason: reason, note: '沖正 ' + src.id });
        /* 連動：退貨退回 → 叫貨單上的退貨紀錄標示已沖正，業績與利潤加回；付款回報入帳 → 付款回報標示已更正 */
        if (src.type === '退貨退回' && src.orderId) {
          var o = order(src.orderId);
          var ret = o && (o.returns || []).filter(function (r) { return r.ledgerId === src.id && !r.reversedAt; })[0];
          if (ret) { ret.reversedAt = e.date; ret.reversedBy = e.id; ret.reverseReason = reason; rebalanceReturns(o); o.log.push({ at: e.date, action: '沖正退貨', reason: reason, amount: ret.amount }); }
        }
        var pay = src.type === '補貨加值' && src.paymentId ? byId(state.payments, src.paymentId) : null;
        if (pay) {
          /* 正確金額：省略＝0（款項沒有到帳，不重新入帳）；大於 0 時今日工作台列入「待重新入帳」 */
          var ct = opt.correctAmount === undefined || opt.correctAmount === null || opt.correctAmount === '' ? 0 : Number(opt.correctAmount);
          if (!(ct >= 0) || Math.round(ct) !== ct) fail('invalid', '正確金額需為 0 以上的整數');
          pay.status = '已更正'; pay.correctedAt = e.date; pay.correctReason = reason; pay.correctEntryId = e.id;
          pay.correctedFrom = src.amount; pay.correctTo = ct;
          pay.history = (pay.history || []).concat([{ at: e.date, action: '更正入帳金額', amount: -src.amount, entryId: e.id, reason: reason, correctTo: ct }]);
          autoNotify('入帳更正通知', src.agentId, { '更正前金額': n0(src.amount), '更正後金額': n0(ct), '原因': reason },
            { content: opt.noticeContent, refs: { paymentId: pay.id } });
        } else {
          autoNotify('帳務調整通知', src.agentId, { '調整內容': src.type + '沖正，' + (e.amount >= 0 ? '貨款增加 NT$ ' : '貨款減少 NT$ ') + n0(Math.abs(e.amount)), '原因': reason },
            { content: opt.noticeContent, refs: { orderId: src.orderId || null } });
        }
        commit('ledger.reverse', e, { agentId: src.agentId, orderId: src.orderId || undefined, paymentId: src.paymentId || undefined });
        return clone(e);
      },
      /** 退款結清：有預扣中叫貨單時不可執行；結清後帳面餘額歸零 */
      settleRefund: function (agentId, input) {
        needDirect(agentId);
        var b = balanceOf(agentId);
        if (b.hold > 0) fail('has-hold', '還有預扣中的叫貨單，請先出貨或取消');
        if (b.book <= 0) fail('invalid', '沒有可結清的貨款');
        var amt = input && input.amount !== undefined ? int(input.amount) : b.book;
        if (amt !== b.book) fail('invalid', '退款金額需等於可用貨款 ' + money(b.book));
        var e = _appendLedger({ agentId: agentId, type: '退款結清', amount: amt, date: ((input && input.date) || today()) + 'T' + nowStamp().slice(11),
          method: input && input.method, note: input && input.note });
        autoNotify('退款結清通知', agentId, { '金額': n0(amt), '日期': fmtDate((input && input.date) || today()) }, { content: input && input.noticeContent });
        commit('ledger.settle', e, { agentId: agentId });
        return clone(e);
      },

      /* --- 叫貨單 --- */
      quoteOrder: function (agentId, items) { return quoteFor(agentId, items); },
      listOrders: function (f) {
        f = f || {};
        var agentName = f.agent;
        return clone(state.orders.filter(function (o) {
          if (!f.includeRecordOnly && o.recordOnly) return false;
          if (f.status && [].concat(f.status).indexOf(o.status) < 0) return false;
          if (f.agentId && o.agentId !== f.agentId) return false;
          if (agentName && o.agentName !== agentName) return false;
          /* dateBy：'shipped' 依出貨日（業績口徑）；省略依訂貨日 */
          if ((f.from || f.to) && !inRange(f.dateBy === 'shipped' ? o.shippedAt : o.createdAt, f.from, f.to)) return false;
          if (f.productId && !o.items.some(function (l) { return canonicalId(l.productId) === canonicalId(f.productId); })) return false;
          return true;
        }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; }).map(decorateOrder));
      },
      getOrder: function (id) { var o = order(id); return o ? decorateOrder(o) : null; },
      /** 送出叫貨：鎖定品名、單價與計價規則，新增「叫貨預扣」 */
      submitOrder: function (agentId, items, meta) {
        var a = needDirect(agentId);
        if (a.status !== 'active') fail('archived', '此代理已封存');
        var q = quoteFor(agentId, items);
        if (!q.canSubmit) fail(q.blockers[0].code, q.blockers[0].message, q);
        var selfNotices = noticesFor('order.submit', agentId, { items: items }).filter(function (n) { return n.targetType === 'self'; });
        state.seq.order += 1;
        var now = nowStamp();
        var o = {
          id: 'o-' + now.slice(0, 4) + '-' + String(state.seq.order).padStart(4, '0'),
          no: 'XC' + now.slice(2, 4) + now.slice(5, 7) + now.slice(8, 10) + '-' + String(state.seq.order).padStart(2, '0'),
          agentId: agentId, agentName: a.name, uplineAtOrder: a.uplineId ? agent(a.uplineId).name : state.self.displayName,
          tierAtOrder: a.orderTier, pricing: Object.assign({}, q.lock, { rule: clone(state.settings.replenishRules[a.orderTier] || null) }), source: '前台叫貨', recordOnly: false, profitOwner: null,
          status: '待確認', createdAt: now, confirmedAt: null, shippedAt: null, cancelledAt: null,
          items: q.lines.map(function (l) {
            var p = product(l.productId);
            /* priceSnapshot：送出當下各級價格，修改數量時依此重新判斷保級（之後改價不影響這張單） */
            return { productId: l.productId, name: l.name, spec: l.spec, category: l.category, unitPrice: l.unitPrice, tierUnitPrice: l.tierUnitPrice, qty: l.qty, subtotal: l.subtotal,
              priceSnapshot: p ? clone(p.prices) : null };
          }),
          mainSubtotal: q.mainSubtotal, trialSubtotal: q.trialSubtotal, total: q.total, qtyTotal: q.qtyTotal,
          trialCharged: state.settings.balance.trialDeducted !== false,
          holdAmount: q.charge, shipping: shipLock(q.shipping),
          trackingNo: null, shipTo: parseShipTo(meta && meta.shipTo) || parseShipTo(a.shipTo) || null, stockNote: (meta && meta.stockNote) || null,
          profit: null, profitLog: [], returns: [], log: [{ at: now, action: '送出叫貨' }]
        };
        state.orders.push(o);
        _appendLedger({ agentId: agentId, type: '叫貨預扣', amount: q.charge, date: now, orderId: o.id, note: o.no, shipping: q.shipping.charged });
        autoNotify('叫貨收到通知', agentId, { '叫貨單號': o.no, '金額': o.total.toLocaleString('en-US') }, { refs: { orderId: o.id } });
        deliverNotices(selfNotices);
        commit('order.submit', o, { orderId: o.id, agentId: agentId });
        return clone(o);
      },
      /**
       * 修改數量試算（後台抽屜即時顯示）：依送出時各級價格與目前規則重新判斷保級、未滿處理、最低金額
       * 回傳 {before:{total, charge, label, profit}, after:{total, charge, label, profit, lines, hint}, diffTotal, diffHold, canSave, blockers}
       */
      quoteOrderQty: function (orderId, qtyMap) {
        var o = needOrder(orderId);
        if (o.status !== '待確認' && o.status !== '待出貨') fail('locked', '只有待確認、待出貨的叫貨單可以調整數量；已出貨請改用退貨退回');
        var q = requote(o, qtyMap);
        return clone({ orderId: orderId,
          before: { total: o.total, charge: o.holdAmount, label: o.pricing.label, profit: estProfitOf(o, o.items), qtyTotal: o.qtyTotal, shippingFee: shipFeeOf(o), shippingCharged: shipHeldOf(o) },
          after: { total: q.total, charge: q.charge, label: q.label, profit: estProfitOf(o, q.lines), lines: q.lines, hint: q.hint, qtyTotal: q.qtyTotal, protected: q.protected,
            shippingFee: o.shipping ? q.shipping.fee : 0, shippingCharged: o.shipping ? q.shipping.charged : 0, shipping: o.shipping ? q.shipping : null },
          diffTotal: q.total - o.total, diffHold: q.charge - o.holdAmount, canSave: q.canSubmit, blockers: q.blockers,
          changes: qtyChanges(o, q.lines), rule: ruleOf(o) });
      },
      /** 修改數量：僅「待確認」；依 pricing.js 重新計價（保級門檻、未滿處理、最低金額），更新本單計價標籤，預扣差額以明細補扣或釋回 */
      /** 調整數量（待確認、待出貨）：opt＝{noticeContent}；數量 0＝移除該品項，全部歸零請改用取消 */
      updateOrderQty: function (orderId, qtyMap, reason, opt) {
        var o = needOrder(orderId);
        if (o.status !== '待確認' && o.status !== '待出貨') fail('locked', '只有待確認、待出貨的叫貨單可以調整數量；已出貨請改用退貨退回');
        if (!reason || !String(reason).trim()) fail('required', '請填寫調整原因');
        var q = requote(o, qtyMap);
        var changes = qtyChanges(o, q.lines);
        if (!changes.length) fail('invalid', '數量沒有變動');
        if (!q.canSubmit) fail(q.blockers[0].code, q.blockers[0].message, q);
        var before = { total: o.total, hold: o.holdAmount, label: o.pricing.label, shippingFee: shipFeeOf(o) };
        /* 預扣差額：貨品與運費分開記（運費因滿額免運而免除或恢復時，明細可辨識） */
        var shipNew = o.shipping ? q.shipping.charged : 0;
        var dShip = shipNew - shipHeldOf(o);
        var dGoods = (q.charge - shipNew) - chargedOf(o);
        var at = nowStamp();
        if (dGoods > 0) _appendLedger({ agentId: o.agentId, type: '叫貨預扣', amount: dGoods, date: at, orderId: o.id, note: o.no + ' 修改數量' });
        if (dGoods < 0) _appendLedger({ agentId: o.agentId, type: '取消釋回', amount: -dGoods, date: at, orderId: o.id, note: o.no + ' 修改數量' });
        if (dShip > 0) _appendLedger({ agentId: o.agentId, type: '叫貨預扣', amount: dShip, shipping: dShip, date: at, orderId: o.id, note: o.no + ' 修改數量・運費' });
        if (dShip < 0) _appendLedger({ agentId: o.agentId, type: '取消釋回', amount: -dShip, shipping: -dShip, date: at, orderId: o.id, note: o.no + ' 修改數量・免運' });
        var old = {}; o.items.forEach(function (l) { old[canonicalId(l.productId)] = l; });
        o.items = q.lines.map(function (l) {
          var k = canonicalId(l.productId), was = old[k];
          return { productId: was.productId, name: was.name, spec: was.spec || null, category: was.category, unitPrice: l.unitPrice, tierUnitPrice: l.tierUnitPrice,
            qty: l.qty, subtotal: l.subtotal, priceSnapshot: was.priceSnapshot || clone(q.lookup.map[k].prices) };
        });
        o.total = q.total; o.mainSubtotal = q.mainSubtotal; o.trialSubtotal = q.trialSubtotal; o.holdAmount = q.charge; o.qtyTotal = q.qtyTotal;
        if (o.shipping) o.shipping = Object.assign(shipLock(q.shipping), { lockedAt: o.shipping.lockedAt || null, requotedAt: at });
        if (o.trialCharged === undefined) o.trialCharged = state.settings.balance.trialDeducted !== false;
        o.pricing = Object.assign({}, q.lock, { rule: ruleOf(o), requotedAt: nowStamp() });
        var changeText = changes.map(function (c) { return c.text; }).join('；');
        o.log.push({ at: nowStamp(), action: o.status === '待出貨' ? '調整待出貨數量' : '修改數量', reason: reason || '', from: before.total, to: q.total, label: q.label,
          holdFrom: before.hold, holdTo: q.charge, changes: changeText });
        notifyOnce('叫貨調整通知', o.agentId, { '叫貨單號': o.no, '原金額': n0(before.total), '金額': n0(q.total), '差額': signedText(q.total - before.total),
          '調整內容': changeText, '原因': reason }, { content: opt && opt.noticeContent, refs: { orderId: o.id } });
        commit('order.qty', { id: orderId, qty: qtyMap, before: before, after: { total: q.total, hold: q.charge, label: q.label, shippingFee: shipFeeOf(o) } }, { orderId: orderId, agentId: o.agentId });
        var out = clone(o); out.netProfit = netProfit(o); out.netAmount = netAmount(o); out.before = before; out.shippingFee = shipFeeOf(o); out.shippingCharged = shipHeldOf(o);
        return out;
      },
      confirmOrder: function (orderId, opt) {
        var o = needOrder(orderId);
        if (o.status !== '待確認') fail('state', '此叫貨單不是待確認狀態');
        o.status = '待出貨'; o.confirmedAt = nowStamp(); o.log.push({ at: o.confirmedAt, action: '確認叫貨' });
        if (!o.recordOnly) notifyOnce('叫貨確認通知', o.agentId, { '叫貨單號': o.no, '金額': n0(o.total) }, { content: opt && opt.noticeContent, refs: { orderId: o.id } });
        commit('order.confirm', { id: orderId }, { orderId: orderId, agentId: o.agentId });
      },
      /** 確認出貨並扣款：預扣轉扣款、利潤計算並鎖定；不可重複執行 */
      shipOrder: function (orderId, meta) {
        var o = needOrder(orderId);
        if (o.status === '已出貨') fail('duplicate', '這張叫貨單已經出貨');
        if (o.status !== '待出貨' && o.status !== '待確認') fail('state', '此叫貨單無法出貨');
        var now = nowStamp();
        if (!o.confirmedAt) o.confirmedAt = now;
        o.status = '已出貨'; o.shippedAt = now;
        if (meta && meta.trackingNo) o.trackingNo = meta.trackingNo;
        _appendLedger({ agentId: o.agentId, type: '叫貨扣款', amount: o.holdAmount, date: now, orderId: o.id, note: o.no, shipping: shipHeldOf(o) });
        o.profit = PR.profit(o, state.settings.profitRules[o.tierAtOrder], { selfCost: function (pid) { var p = product(pid); return p ? p.selfCost : null; } });
        o.profitRule = clone(state.settings.profitRules[o.tierAtOrder]);
        o.log.push({ at: now, action: '確認出貨並扣款' });
        autoNotify('出貨通知', o.agentId, { '叫貨單號': o.no, '物流單號': o.trackingNo || '' }, { content: meta && meta.noticeContent, refs: { orderId: o.id } });
        commit('order.ship', { id: orderId, meta: meta }, { orderId: orderId, agentId: o.agentId });
        return clone(o);
      },
      /** 填物流單號：已出貨的單補填或更改時通知代理（物流單號通知）；出貨前先填的會帶入出貨通知 */
      setTracking: function (orderId, trackingNo, opt) {
        var o = needOrder(orderId);
        var no = String(trackingNo === null || trackingNo === undefined ? '' : trackingNo).trim();
        if (!no) fail('required', '請填寫物流單號');
        if (o.status === '已取消') fail('state', '已取消的叫貨單不需要物流單號');
        if (no === o.trackingNo) return;
        var prev = o.trackingNo || null;
        o.trackingNo = no; o.log.push({ at: nowStamp(), action: prev ? '更改物流單號' : '填物流單號', reason: prev ? '原單號 ' + prev : '' });
        if (o.status === '已出貨' && !o.recordOnly) notifyOnce('物流單號通知', o.agentId, { '叫貨單號': o.no, '物流單號': no }, { content: opt && opt.noticeContent, refs: { orderId: o.id } });
        commit('order.tracking', { id: orderId, trackingNo: no }, { orderId: orderId, agentId: o.agentId });
      },
      /** 收件資料（缺收件資料時由後台補填）：shipTo＝{name, phone, address}；saveToAgent＝一併存到代理檔案 */
      setOrderShipTo: function (orderId, shipTo, opt) {
        var o = needOrder(orderId);
        if (o.status === '已取消') fail('state', '已取消的叫貨單不需要收件資料');
        var v = parseShipTo(shipTo);
        if (!v || !v.name || !v.phone || !v.address) fail('required', '收件人、電話、地址都要填寫');
        o.shipTo = v; o.log.push({ at: nowStamp(), action: '補填收件資料' });
        if (opt && opt.saveToAgent) { var a = agent(o.agentId); if (a) a.shipTo = clone(v); }
        commit('order.shipto', { id: orderId, shipTo: v }, { orderId: orderId, agentId: o.agentId });
      },
      /** 收件資料（叫貨單優先，缺的從代理檔案補）：{name, phone, address, source, missing, complete} */
      recipientOf: function (orderId) { return recipientOf(needOrder(orderId)); },
      /** 收件資料正規化：物件或一段文字 → {name, phone, address}（沒有內容回傳 null） */
      parseShipTo: function (v) { return clone(parseShipTo(v)); },
      /** 退回修改：待出貨（已確認）改回待確認，代理收到通知；之後可再調整數量或確認 */
      reopenOrder: function (orderId, reason, opt) {
        var o = needOrder(orderId);
        if (o.status !== '待出貨') fail('state', '只有待出貨（已確認）的叫貨單可以退回修改');
        if (!reason || !String(reason).trim()) fail('required', '請填寫退回修改的原因');
        o.status = '待確認'; o.confirmedAt = null; o.reopenedAt = nowStamp();
        o.log.push({ at: o.reopenedAt, action: '退回修改', reason: reason });
        supersedePending('叫貨確認通知', { orderId: o.id });
        if (!o.recordOnly) notifyOnce('叫貨退回修改通知', o.agentId, { '叫貨單號': o.no, '原因': reason }, { content: opt && opt.noticeContent, refs: { orderId: o.id } });
        commit('order.reopen', { id: orderId, reason: reason }, { orderId: orderId, agentId: o.agentId });
      },
      /** 今日出貨清單：待出貨的叫貨單 → 備貨總表（各品項合計，正品與體驗品分開）＋寄送明細（每位代理一張） */
      listShipPlan: function (f) {
        f = f || {};
        var list = state.orders.filter(function (o) { return o.status === (f.status || '待出貨') && !o.recordOnly; })
          .sort(function (a, b) { return a.createdAt < b.createdAt ? -1 : 1; });
        var pick = {}, byAgent = {};
        list.forEach(function (o) {
          o.items.forEach(function (l) {
            var k = canonicalId(l.productId), cur = anyProduct(k);
            pick[k] = pick[k] || { productId: k, name: cur ? cur.name : l.name, spec: l.spec || (cur && cur.spec) || null, category: l.category, qty: 0, orders: [] };
            pick[k].qty += l.qty; if (pick[k].orders.indexOf(o.no) < 0) pick[k].orders.push(o.no);
          });
          var g = byAgent[o.agentId] = byAgent[o.agentId] || { agentId: o.agentId, name: o.agentName, orders: [], items: {}, shippingFee: 0, qty: 0, recipient: null, missing: [] };
          var r = recipientOf(o);
          g.orders.push({ id: o.id, no: o.no, createdAt: o.createdAt, total: o.total, shippingFee: shipFeeOf(o), recipient: r });
          g.shippingFee += shipFeeOf(o); g.qty += o.qtyTotal;
          if (!g.recipient || (!g.recipient.complete && r.complete)) g.recipient = r;
          o.items.forEach(function (l) {
            var k = canonicalId(l.productId), cur = anyProduct(k);
            g.items[k] = g.items[k] || { productId: k, name: cur ? cur.name : l.name, category: l.category, qty: 0 };
            g.items[k].qty += l.qty;
          });
        });
        var sortItems = function (a, b) { return a.category === b.category ? (a.name < b.name ? -1 : 1) : a.category === '體驗品' ? 1 : -1; };
        var picking = Object.keys(pick).map(function (k) { return pick[k]; });
        var agents = Object.keys(byAgent).map(function (k) {
          var g = byAgent[k];
          g.items = Object.keys(g.items).map(function (x) { return g.items[x]; }).sort(sortItems);
          g.missing = g.recipient ? g.recipient.missing : ['收件人', '電話', '地址'];
          g.complete = !g.missing.length && g.orders.every(function (x) { return x.recipient.complete; });
          return g;
        });
        return { date: today(), orderCount: list.length,
          picking: { main: picking.filter(function (x) { return x.category !== '體驗品'; }).sort(sortItems), trial: picking.filter(function (x) { return x.category === '體驗品'; }).sort(sortItems) },
          agents: agents, missingCount: agents.filter(function (g) { return !g.complete; }).length };
      },
      /** 待發送通知（自動發送管理設為手動的類型）：status＝待發送｜已發送｜已略過｜已取代 */
      listPendingNotices: function (f) {
        f = f || {};
        return clone((state.pendingNotices || []).filter(function (x) {
          if (f.status && [].concat(f.status).indexOf(x.status) < 0) return false;
          if (f.agentId && x.targetId !== f.agentId) return false;
          return true;
        }).sort(function (a, b) { return a.createdAt < b.createdAt ? 1 : -1; }).map(function (x) { var y = clone(x); var a = agent(x.targetId); y.targetName = a ? a.name : ''; return y; }));
      },
      /** 略過待發送通知（例如已當面說過）：不發送，從今日工作台移除 */
      dismissNotice: function (id, reason) {
        var pn = pendingOf(id); if (!pn) fail('not-found', '查無這則待發送通知');
        if (pn.status !== '待發送') fail('state', '這則通知已處理');
        pn.status = '已略過'; pn.doneAt = nowStamp(); pn.reason = reason || '';
        commit('notice.dismiss', { id: id }, { agentId: pn.targetId });
      },
      /** 取消並釋回貨款：僅待確認／待出貨；出貨後改走退貨 */
      /** 取消並釋回貨款：原因必填（代理會收到叫貨取消通知，含原因與退回的貨款金額）；opt＝{noticeContent} */
      cancelOrder: function (orderId, reason, opt) {
        var o = needOrder(orderId);
        if (o.status === '已出貨') fail('shipped', '已出貨的叫貨單不可取消，請改用退貨退回');
        if (o.status === '已取消') fail('duplicate', '這張叫貨單已經取消');
        if (!reason || !String(reason).trim()) fail('required', '請選擇或填寫取消原因，代理會收到這個原因');
        _appendLedger({ agentId: o.agentId, type: '取消釋回', amount: o.holdAmount, date: nowStamp(), orderId: o.id, note: o.no, reason: reason || '', shipping: shipHeldOf(o) });
        o.status = '已取消'; o.cancelledAt = nowStamp(); o.cancelReason = reason || '';
        o.log.push({ at: o.cancelledAt, action: '取消並釋回貨款', reason: reason || '' });
        ['叫貨確認通知', '叫貨調整通知', '叫貨退回修改通知'].forEach(function (t) { supersedePending(t, { orderId: o.id }); });
        if (!o.recordOnly) autoNotify('叫貨取消通知', o.agentId, { '叫貨單號': o.no, '原因': reason, '退回金額': n0(o.holdAmount) }, { content: opt && opt.noticeContent, refs: { orderId: o.id } });
        commit('order.cancel', { id: orderId, reason: reason }, { orderId: orderId, agentId: o.agentId });
      },
      /**
       * 退貨退回：已出貨；input＝{items:{productId: 數量}, amount, reason, date}
       *   items 綁定品項數量（每項不可超過已出貨減已退數量），amount 省略時＝退貨品項金額
       *   金額上限＝本單實際扣款－已退金額；餘額增加，業績與利潤依實扣金額等比例沖減
       */
      returnOrder: function (orderId, input) {
        var o = needOrder(orderId);
        var r = doReturn(o, input);
        autoNotify('退貨退回通知', o.agentId, { '叫貨單號': o.no, '退回金額': n0(r.ret.amount), '原因': input.reason, '調整內容': returnText(o, r.ret) }, { content: input.noticeContent, refs: { orderId: o.id } });
        commit('order.return', { id: orderId, amount: r.ret.amount, items: r.ret.items }, { orderId: orderId, agentId: o.agentId });
        return clone(r.ret);
      },
      /** 退貨試算：本單每個品項可退數量與剩餘可退金額 */
      returnable: function (orderId) {
        var o = needOrder(orderId), trial = trialChargedOf(o);
        return { orderId: o.id, no: o.no, charged: chargedOf(o), returned: returnedAmount(o), remaining: refundableOf(o), shippingCharged: shipHeldOf(o),
          items: o.items.map(function (l) { return { productId: l.productId, name: l.name, category: l.category, unitPrice: l.unitPrice, qty: l.qty,
            returned: returnedQty(o, l.productId), left: l.qty - returnedQty(o, l.productId), charged: l.category !== '體驗品' || trial }; }) };
      },
      /** 更正利潤：需填原因並留紀錄；已有退貨時依新利潤重算沖減 */
      correctProfit: function (orderId, value, reason) {
        var o = needOrder(orderId); if (!reason) fail('required', '更正利潤必填原因');
        if (value === '' || value === null || !isFinite(Number(value))) fail('invalid', '請填寫更正後的利潤');
        o.profitLog.push({ at: nowStamp(), from: o.profit, to: int(value), reason: reason }); o.profit = int(value);
        rebalanceReturns(o);
        commit('order.profit', { id: orderId, value: value, reason: reason }, { orderId: orderId, agentId: o.agentId });
      },

      /* --- 付款回報 --- */
      listPayments: function (f) {
        f = f || {};
        return clone(state.payments.filter(function (p) {
          if (f.status && [].concat(f.status).indexOf(p.status) < 0) return false;
          if (f.agentId && p.agentId !== f.agentId) return false;
          if ((f.from || f.to) && !inRange(p.creditedAt || p.reportedAt, f.from, f.to)) return false;
          return true;
        }).sort(function (a, b) { return a.reportedAt < b.reportedAt ? 1 : -1; }).map(function (p) {
          var x = clone(p); x.agentName = agent(p.agentId) ? agent(p.agentId).name : '';
          /* 疑似重複：同代理、同金額、同匯款日、同末五碼；補件前後的兩筆（resubmitOf 相連）與已退回、已補件的不算 */
          x.suspectedDuplicate = p.status !== '已補件' && p.status !== '已退回' && state.payments.some(function (q) {
            return q.id !== p.id && q.agentId === p.agentId && q.amount === p.amount && q.paidAt === p.paidAt && q.last5 === p.last5 &&
              q.status !== '已退回' && q.status !== '已補件' && q.id !== p.resubmitOf && q.resubmitOf !== p.id;
          });
          if (p.resubmittedBy) { var nx = byId(state.payments, p.resubmittedBy); x.resubmittedStatus = nx ? nx.status : null; }
          return x;
        }));
      },
      reportPayment: function (agentId, input) {
        needDirect(agentId);
        if (!(int(input && input.amount) > 0)) fail('invalid', '請填寫匯款金額');
        if (!input.paidAt) fail('required', '請填寫匯款日期');
        assertRef(input.screenshot, '匯款截圖');
        /* 補件重新回報：原回報需為「已退回」且是同一位代理；原回報改為「已補件」並連到新的這筆（不再顯示需補資料、不算重複回報） */
        var orig = input.resubmitOf ? byId(state.payments, input.resubmitOf) : null;
        if (input.resubmitOf) {
          if (!orig || orig.agentId !== agentId) fail('not-found', '查無原本的付款回報');
          if (orig.status !== '已退回') fail('state', orig.status === '已補件' ? '這筆回報已經補件過了，不需要再上傳' : '這筆回報不是退回補件的狀態，不需要重新上傳');
        }
        var p = { id: nextId('pay'), agentId: agentId, amount: int(input.amount), paidAt: input.paidAt, last5: input.last5 || null,
          screenshot: input.screenshot || null, note: input.note || '', reportedAt: nowStamp(), status: '待核對',
          creditedAmount: null, creditedAt: null, returnReason: null, resubmitOf: input.resubmitOf || null,
          history: [{ at: nowStamp(), action: orig ? '補件重新回報' : '付款回報', amount: int(input.amount) }] };
        state.payments.push(p);
        if (orig) {
          orig.status = '已補件'; orig.resubmittedBy = p.id; orig.resubmittedAt = p.reportedAt;
          orig.history = (orig.history || []).concat([{ at: p.reportedAt, action: '已補件', ref: p.id }]);
        }
        deliverNotices(noticesFor('payment.report', agentId, p));
        commit('payment.report', p, { paymentId: p.id, agentId: agentId });
        return clone(p);
      },
      /** 前台「通知星慈我要補貨加值」：寫入給星慈與代理本人的通知（內容同 previewNotices('topup.request')） */
      requestTopUp: function (agentId, input) {
        var list = noticesFor('topup.request', agentId, input || {});
        deliverNotices(list);
        commit('topup.request', { agentId: agentId, input: input || {} }, { agentId: agentId });
        return list;
      },
      /** 前台送出前的 LINE 通知預覽：kind＝'order.submit'｜'payment.report'｜'topup.request'；內容與實際寫入一致 */
      previewNotices: function (kind, agentId, data) { return clone(noticesFor(kind, agentId, data)); },
      /** 代理個人叫貨彙總（前台叫貨總覽）：opt＝{period:'今年'|'去年'|…} 或 {from, to} */
      orderSummary: function (agentId, opt) { return orderSummary(agentId, opt); },
      /** 代理銷售情況推估（前台銷售情況）：opt＝{days:30|90} 或 {period:'今年'} */
      salesPace: function (agentId, opt) { return salesPace(agentId, opt); },
      /** 代理盤點庫存（前台銷售情況）：counts＝{productId: 數量}；整批覆寫並記錄盤點日 */
      setStockCount: function (agentId, counts) {
        needDirect(agentId);
        var items = {};
        Object.keys(counts || {}).forEach(function (k) { var v = int(counts[k]); if (v < 0) fail('invalid', '庫存數量不可小於 0'); if (product(k)) items[k] = v; });
        state.stockCounts = state.stockCounts || {};
        state.stockCounts[agentId] = { at: today(), items: items };
        commit('stock.count', { agentId: agentId, items: items }, { agentId: agentId });
        return clone(state.stockCounts[agentId]);
      },
      /** 重新從資料層載入（多分頁同步用；storage 事件已自動處理） */
      reload: function () { return reload(); },
      /** 核對入帳：可改入帳金額；同一回報不可入帳兩次 */
      creditPayment: function (paymentId, input) {
        var p = byId(state.payments, paymentId); if (!p) fail('not-found', '查無付款回報');
        if (p.status === '已入帳') fail('duplicate', '這筆回報已入帳');
        if (p.status === '已退回') fail('state', '這筆回報已退回補件');
        var amt = input && input.amount !== undefined ? int(input.amount) : p.amount;
        if (!(amt > 0)) fail('invalid', '入帳金額需大於 0');
        var e = _appendLedger({ agentId: p.agentId, type: '補貨加值', amount: amt, date: nowStamp(), paymentId: p.id, note: '付款回報入帳' });
        p.status = '已入帳'; p.creditedAmount = amt; p.creditedAt = nowStamp(); p.ledgerId = e.id;
        p.history = (p.history || []).concat([{ at: p.creditedAt, action: '核對入帳', amount: amt, entryId: e.id }]);
        autoNotify('加值入帳通知', p.agentId, { '加值金額': amt.toLocaleString('en-US') }, { content: input && input.noticeContent, refs: { paymentId: p.id } });
        commit('payment.credit', { id: paymentId, amount: amt }, { paymentId: paymentId, agentId: p.agentId });
        return clone(p);
      },
      returnPayment: function (paymentId, reason, opt3) {
        var p = byId(state.payments, paymentId); if (!p) fail('not-found', '查無付款回報');
        if (p.status !== '待核對') fail('state', '只有待核對的回報可以退回');
        if (!reason) fail('required', '請填寫退回原因');
        p.status = '已退回'; p.returnReason = reason; p.returnedAt = nowStamp();
        p.history = (p.history || []).concat([{ at: p.returnedAt, action: '退回補件', reason: reason }]);
        autoNotify('付款補件通知', p.agentId, { '補件原因': reason }, { content: opt3 && opt3.noticeContent, refs: { paymentId: p.id } });
        commit('payment.return', { id: paymentId, reason: reason }, { paymentId: paymentId, agentId: p.agentId });
      },
      /**
       * 以正確金額重新入帳（入帳已更正的付款回報）：新增一筆「補貨加值」，relatedId 連到更正（沖正）明細、paymentId 連回原回報，
       * 付款回報改回「已入帳」並記在 history；代理收到重新入帳通知。input＝{amount, reason, noticeContent}
       */
      recreditPayment: function (paymentId, input) {
        var p = byId(state.payments, paymentId); if (!p) fail('not-found', '查無付款回報');
        if (p.status !== '已更正') fail('state', '只有入帳已更正的回報可以重新入帳');
        input = input || {};
        var amt = Number(input.amount);
        if (!(amt > 0) || Math.round(amt) !== amt) fail('invalid', '重新入帳金額需為大於 0 的整數');
        var from = p.correctedFrom !== undefined ? p.correctedFrom : p.creditedAmount;
        var e = _appendLedger({ agentId: p.agentId, type: '補貨加值', amount: amt, date: nowStamp(), paymentId: p.id, relatedId: p.correctEntryId || null,
          subtype: '重新入帳', reason: input.reason || p.correctReason || '', note: '重新入帳（更正 ' + (p.correctEntryId || '') + '）' });
        p.status = '已入帳'; p.creditedAmount = amt; p.creditedAt = e.date; p.ledgerId = e.id; p.recreditedAt = e.date; p.correctTo = null;
        p.history = (p.history || []).concat([{ at: e.date, action: '以正確金額重新入帳', amount: amt, entryId: e.id, from: from, reason: input.reason || '' }]);
        autoNotify('重新入帳通知', p.agentId, { '加值金額': n0(amt), '更正前金額': n0(from), '原因': input.reason || p.correctReason || '' }, { content: input.noticeContent, refs: { paymentId: p.id } });
        commit('payment.recredit', { id: paymentId, amount: amt }, { paymentId: paymentId, agentId: p.agentId });
        return clone(p);
      },

      /* --- 客人 --- */
      listCustomers: function (f) {
        f = f || {};
        return clone(state.customers.filter(function (c) {
          if (!f.includeArchived && c.status !== 'active') return false;
          if (f.stage && c.stage !== f.stage) return false;
          if (f.tag && c.tags.indexOf(f.tag) < 0) return false;
          if (f.source && c.source !== f.source) return false;
          if (f.noContact && hasContact(c)) return false;
          return true;
        }).map(decorateCustomer));
      },
      /**
       * 搜尋客人（登記客人購買的選客人）：稱呼、IG、LINE 名稱、電話末碼（輸入 3 碼以上數字）
       * 回傳每筆附 lastPurchase {at, name}、introducerName、lineBound、contactMissing；kw 空白時回傳最近登記購買的客人
       */
      findCustomers: function (kw, opt) {
        opt = opt || {};
        var k = String(kw || '').trim().toLowerCase().replace(/^@/, '');
        var digits = k.replace(/\D/g, '');
        var list = state.customers.filter(function (c) { return c.status === 'active'; });
        if (!k) return api.recentCustomers(opt.limit || 5);
        var hit = list.filter(function (c) {
          var fields = [c.name, c.nickname, c.ig && String(c.ig).replace(/^@/, ''), c.line && c.line.displayName].filter(Boolean).map(function (x) { return String(x).toLowerCase(); });
          if (fields.some(function (x) { return x.indexOf(k) >= 0; })) return true;
          var ph = String(c.phone || '').replace(/\D/g, '');
          return digits.length >= 3 && digits === k.replace(/\s/g, '') && ph && ph.slice(-digits.length) === digits;
        });
        return hit.slice(0, opt.limit || 20).map(decorateCustomer);
      },
      /** 最近登記購買的客人（依登記時間，新到舊，不重複） */
      recentCustomers: function (n) {
        var seen = {}, out = [];
        var rows = [];
        state.customers.forEach(function (c) { if (c.status !== 'active') return; (c.purchases || []).forEach(function (pu) { rows.push({ c: c, at: pu.recordedAt || pu.at }); }); });
        rows.sort(function (a, b) { return a.at < b.at ? 1 : -1; }).forEach(function (r) { if (!seen[r.c.id] && out.length < (n || 5)) { seen[r.c.id] = 1; out.push(decorateCustomer(r.c)); } });
        return out;
      },
      getCustomer: function (id) { var c = byId(state.customers, id); return c ? api.listCustomers({ includeArchived: true }).filter(function (x) { return x.id === id; })[0] : null; },
      addCustomer: function (input) {
        if (!input || !input.name) fail('invalid', '請填寫稱呼');
        if (!hasContact(input)) fail('required', CONTACT_REQUIRED);
        var c = Object.assign({ id: nextId('c'), nickname: input.name, stage: null, tags: [], introducerId: null, introducerType: null, source: null,
          joinedAt: today(), inUse: [], storedValue: 0, plan: null, sessionsTotal: 0, sessionsUsed: 0, lastServiceAt: null, totalSpent: 0,
          birthday: null, ig: null, line: { bound: false, displayName: null, userId: null }, status: 'active', notes: '', partner: null, purchases: [], services: [] }, input);
        state.customers.push(c);
        commit('customer.add', c, { customerId: c.id });
        return clone(c);
      },
      updateCustomer: function (id, patch) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        if (('ig' in patch || 'line' in patch) && !hasContact(Object.assign({}, c, patch))) fail('required', CONTACT_REQUIRED);
        Object.keys(patch).forEach(function (k) { if (k !== 'id') c[k] = patch[k]; });
        commit('customer.update', { id: id, patch: patch }, { customerId: id });
      },
      archiveCustomer: function (id) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        if (c.status !== 'active') fail('duplicate', '這位客人已封存');
        c.status = 'archived'; c.archivedAt = nowStamp(); commit('customer.archive', { id: id }, { customerId: id });
      },
      restoreCustomer: function (id) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        c.status = 'active'; c.archivedAt = null; commit('customer.restore', { id: id }, { customerId: id });
      },
      /** 客人有沒有紀錄（購買、服務、發送、聯繫、介紹他人、已轉代理、重要日子）：有紀錄只能封存 */
      customerHasRecords: function (id) {
        var c = byId(state.customers, id); if (!c) return false;
        return !!((c.purchases && c.purchases.length) || (c.services && c.services.length) || c.convertedAgentId || c.totalSpent ||
          state.messages.some(function (m) { return m.targetType === 'customer' && m.targetId === id; }) ||
          state.contacts.some(function (x) { return x.personType === 'customer' && x.personId === id; }) ||
          state.customers.some(function (x) { return x.introducerType === 'customer' && x.introducerId === id; }) ||
          (c.partner && c.partner.paidOut));
      },
      /** 刪除客人：僅限沒有任何紀錄者（建錯的名單）；有紀錄只能封存 */
      deleteCustomer: function (id) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        if (api.customerHasRecords(id)) fail('has-records', '這位客人已有購買或發送紀錄，只能封存');
        state.customers = state.customers.filter(function (x) { return x.id !== id; });
        state.importantDates = state.importantDates.filter(function (d) { return !(d.personType === 'customer' && d.personId === id); });
        commit('customer.delete', { id: id }, { customerId: id });
      },
      /** 登記客人購買：累計消費、方案次數與儲值，回傳後由節點自動計算 */
      recordPurchase: function (id, input) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        var amt = int(input.amount);
        c.purchases = c.purchases || [];
        var pu = { at: input.date || today(), productId: input.productId || null, planId: input.planId || null, qty: int(input.qty || 1), amount: amt, startDate: input.startDate || input.date || today(), recordedAt: nowStamp() };
        c.purchases.push(pu);
        c.totalSpent += amt;
        if (input.planId) {
          var plan = state.settings.plans.filter(function (p) { return p.id === input.planId; })[0];
          if (plan) { c.plan = plan.id; c.sessionsTotal = (c.sessionsTotal || 0) + plan.sessions; if (plan.amount) c.storedValue += plan.amount + (plan.bonus || 0); }
        }
        if (input.productId && c.inUse.indexOf(input.productId) < 0) c.inUse.push(input.productId);
        c.lastServiceAt = input.startDate || input.date || today();
        commit('customer.purchase', { id: id, input: input }, { customerId: id });
        /* 結果卡：新的購買紀錄、更新後的節點與下次回訪日 */
        var nodes = listNodes({ personType: 'customer', personId: id });
        var revisit = nodes.filter(function (n) { return n.kind === '回訪日'; })[0] || null;
        return { customer: decorateCustomer(c), purchase: clone(pu), nodes: clone(nodes), nextRevisit: revisit ? revisit.date : null,
          nextNode: clone(nodes.filter(function (n) { return n.status !== '已完成' && n.status !== '已暫停'; })[0] || null) };
      },
      /** 登記服務使用：扣次數、扣儲值、更新最近服務日（回訪日自動重算） */
      recordService: function (id, input) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        var n = int(input.sessions === undefined ? 1 : input.sessions);
        if (c.sessionsTotal && c.sessionsUsed + n > c.sessionsTotal) fail('invalid', '剩餘次數不足');
        var deduct = int(input.storedDeduct || 0);
        if (deduct > c.storedValue) fail('invalid', '儲值餘額不足');
        c.sessionsUsed += n; c.storedValue -= deduct; c.lastServiceAt = input.date || today();
        c.services = c.services || [];
        c.services.push({ at: c.lastServiceAt, sessions: n, storedDeduct: deduct, note: input.note || '' });
        commit('customer.service', { id: id, input: input }, { customerId: id });
      },
      /** 轉為代理：保留原客人紀錄，不重複建檔 */
      convertToAgent: function (id, input) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        if (c.convertedAgentId) fail('duplicate', '這位客人已轉為代理');
        var a = api.addAgent(Object.assign({ name: c.name, nickname: c.nickname, birthday: c.birthday, ig: c.ig, line: clone(c.line),
          source: c.source, fromCustomerId: c.id }, input || {}));
        c.convertedAgentId = a.id; if (c.tags.indexOf('已轉代理') < 0) c.tags.push('已轉代理');
        commit('customer.convert', { id: id, agentId: a.id }, { customerId: id, agentId: a.id });
        return a;
      },
      recordPartnerPayout: function (id, amount) {
        var c = byId(state.customers, id); if (!c) fail('not-found', '查無客人');
        c.partner = c.partner || { paidOut: 0 }; c.partner.paidOut += int(amount);
        commit('customer.payout', { id: id, amount: amount }, { customerId: id });
      },
      partnerSummary: function (id) {
        var refs = state.customers.filter(function (o) { return o.introducerType === 'customer' && o.introducerId === id; }).length;
        var c = byId(state.customers, id);
        var earned = refs * state.settings.partnerBonusPerReferral;
        var paid = c && c.partner ? c.partner.paidOut : 0;
        return { referrals: refs, earned: earned, paidOut: paid, unpaid: earned - paid };
      },

      /* --- 聯繫與節點 --- */
      listNodes: function (f) { return listNodes(f); },
      logContact: function (input) {
        if (!input || !input.personId) fail('invalid', '請選擇對象');
        var ct = { id: nextId('ct'), personType: input.personType, personId: input.personId, date: input.date || today(),
          method: input.method || 'LINE', summary: input.summary || '', nextDate: input.nextDate || null };
        state.contacts.push(ct);
        if (input.nodeKey) nodeSet(input.nodeKey, { lastContactAt: ct.date });
        commit('contact.add', ct, { personId: ct.personId });
        return clone(ct);
      },
      listContacts: function (f) { f = f || {}; return clone(state.contacts.filter(function (c) { return !f.personId || c.personId === f.personId; })); },
      postponeNode: function (key, date, reason) { nodeSet(key, { postponedTo: date, postponeReason: reason || '' }); commit('node.postpone', { key: key, date: date }); },
      pauseNode: function (key) { nodeSet(key, { paused: true }); commit('node.pause', { key: key }); },
      resumeNode: function (key) { nodeSet(key, { paused: false, unanswered: 0 }); commit('node.resume', { key: key }); },
      completeNode: function (key) { nodeSet(key, { completedAt: nowStamp() }); commit('node.complete', { key: key }); },
      /** 未回覆：次數加 1；達上限自動暫停追蹤 */
      markNoReply: function (key) {
        var s = state.nodeState[key] || {}; var n = (s.unanswered || 0) + 1;
        var max = state.settings.rhythm.maxUnanswered;
        nodeSet(key, { unanswered: n, paused: n >= max ? true : !!s.paused });
        commit('node.noreply', { key: key, unanswered: n });
        return n;
      },

      /* --- 範本與訊息 --- */
      listTemplates: function (f) {
        f = f || {};
        return clone(state.templates.filter(function (t) {
          if (!f.includeArchived && t.status !== 'active') return false;
          if (f.activeOnly && t.active === false) return false;          // 發送預覽、自動發送選單只列啟用中的範本
          if (f.scene && t.scene !== f.scene) return false;
          if (f.usage && t.usage !== f.usage) return false;
          if (f.audience && t.audience !== f.audience && t.audience !== '共用') return false;
          return true;
        }));
      },
      getTemplate: function (id) { return clone(byId(state.templates, id)); },
      templateVars: templateVars,
      knownVars: KNOWN_VARS.slice(),
      renderTemplate: function (tpl, ctx) { return renderTemplate(tpl, ctx); },
      addTemplate: function (input) {
        var bad = templateVars(input.content || '').filter(function (v) { return KNOWN_VARS.indexOf(v) < 0; });
        if (bad.length) fail('bad-var', '變數名稱不正確：' + bad.join('、'));
        var t = Object.assign({ id: nextId('t'), principle: null, timing: null, usage: 'LINE 發送', active: true, autoType: null, status: 'active' }, input);
        state.templates.push(t); commit('template.add', t, { templateId: t.id }); return clone(t);
      },
      updateTemplate: function (id, patch) {
        var t = byId(state.templates, id); if (!t) fail('not-found', '查無範本');
        if (patch.content) {
          var bad = templateVars(patch.content).filter(function (v) { return KNOWN_VARS.indexOf(v) < 0; });
          if (bad.length) fail('bad-var', '變數名稱不正確：' + bad.join('、'));
        }
        if (patch.active === false && t.active !== false) {
          var used = state.autoSend.filter(function (a) { return a.templateId === id; }).map(function (a) { return a.type; });
          if (used.length) fail('in-use', '此範本正被自動發送使用（' + used.join('、') + '），請先更換後再設為未啟用');
        }
        Object.assign(t, patch); commit('template.update', { id: id, patch: patch }, { templateId: id });
      },
      archiveTemplate: function (id) {
        if (state.autoSend.some(function (a) { return a.templateId === id; })) fail('in-use', '此範本正被自動發送使用，請先更換');
        var t = byId(state.templates, id); if (!t) fail('not-found', '查無範本');
        t.status = 'archived'; commit('template.archive', { id: id }, { templateId: id });
      },
      listAutoSend: function () { return clone(state.autoSend); },
      /** 某類通知是否會自動送出（自動且已指定範本）→ 後台據此決定先開「通知預覽」或改開一般發送 */
      isAutoNotice: function (type) { var a = state.autoSend.filter(function (x) { return x.type === type; })[0]; return !!(a && a.mode === 'auto' && a.templateId); },
      updateAutoSend: function (type, patch) {
        var a = state.autoSend.filter(function (x) { return x.type === type; })[0]; if (!a) fail('not-found', '查無類型');
        var next = Object.assign({}, a, patch);
        if (next.mode === 'auto' && !next.templateId && a.audience !== '星慈') fail('required', '自動類型必須指定範本');
        if (patch.templateId) { var tp = byId(state.templates, patch.templateId); if (!tp || tp.status !== 'active' || tp.active === false) fail('invalid', '只能指定啟用中的範本'); }
        Object.assign(a, next); commit('autosend.update', { type: type, patch: patch });
      },
      listMessages: function (f) {
        f = f || {};
        return clone(state.messages.filter(function (m) {
          if (f.targetId && m.targetId !== f.targetId) return false;
          if (f.filter === '自動發送' && !m.auto) return false;
          if (f.filter === '手動發送' && m.auto) return false;
          if (f.filter === '發送失敗' && m.result !== '發送失敗') return false;
          if (f.filter === '未綁定 LINE' && m.result !== '未綁定 LINE') return false;
          if (f.filter === '未回覆' && m.replied) return false;
          if (f.result && [].concat(f.result).indexOf(m.result) < 0) return false;
          if (f.auto !== undefined && !!m.auto !== !!f.auto) return false;
          if (f.date && m.at.slice(0, 10) !== f.date) return false;
          if ((f.from || f.to) && !inRange(m.at, f.from, f.to)) return false;
          if (f.linePush && !isLinePush(m)) return false;
          return true;
        }).sort(function (a, b) { return a.at < b.at ? 1 : -1; }).map(function (m) {
          var x = clone(m); var p = m.targetType === 'self' ? null : personOf(m.targetType, m.targetId);
          x.targetName = p ? p.name : (m.targetType === 'self' ? state.self.displayName : '');
          x.isSelf = m.targetType === 'self';
          return x;
        }));
      },
      /**
       * 發送訊息（由 LINE 預覽視窗呼叫）
       * input：{targetType, targetId, type, templateId, content, method:'官方 LINE'|'複製訊息並開啟聊天', scheduledAt, nodeKey}
       */
      sendMessage: function (input) {
        var p = personOf(input.targetType, input.targetId); if (!p) fail('not-found', '查無對象');
        if (!input.content || !String(input.content).trim()) fail('invalid', '訊息內容是空的');
        var method = input.method || ((p.line && p.line.bound) ? '官方 LINE' : '複製訊息並開啟聊天');
        if (method === '官方 LINE' && !(p.line && p.line.bound)) fail('unbound', p.name + ' 尚未綁定官方 LINE');
        var scheduled = input.scheduledAt && input.scheduledAt > nowStamp();
        if (method === '官方 LINE' && !scheduled && lineQuotaCheck(1).blocked) fail('line-quota', '本月官方 LINE 額度已用完，請改用「複製訊息並開啟聊天」，或到「綁定帳號與 LINE」調整方案');
        var msg = pushMessage({ targetType: input.targetType, targetId: input.targetId, type: input.type || '手動訊息', method: method,
          result: scheduled ? '已排程' : '已送出', templateId: input.templateId || null, content: input.content,
          scheduledAt: scheduled ? input.scheduledAt : null, nodeKey: input.nodeKey || null,
          orderId: input.orderId || null, paymentId: input.paymentId || null });
        if (input.nodeKey) nodeSet(input.nodeKey, { lastContactAt: msg.at.slice(0, 10) });
        /* 由「待發送通知」送出：該則通知完成，今日工作台移除 */
        var pn = input.pendingId ? pendingOf(input.pendingId) : null;
        if (pn && pn.status === '待發送') {
          pn.status = '已發送'; pn.doneAt = msg.at; pn.messageId = msg.id;
          if (!msg.orderId && pn.orderId) msg.orderId = pn.orderId;
          if (!msg.paymentId && pn.paymentId) msg.paymentId = pn.paymentId;
        }
        commit('message.send', msg, { messageId: msg.id, personId: input.targetId });
        return clone(msg);
      },
      markReplied: function (messageId) {
        var m = byId(state.messages, messageId); if (!m) fail('not-found', '查無訊息');
        m.replied = true; if (m.nodeKey) nodeSet(m.nodeKey, { completedAt: nowStamp(), unanswered: 0 });
        commit('message.replied', { id: messageId });
      },

      /* --- 官方 LINE 好友（正式部署由 Apps Script 的 webhook 寫入；後台「待配對 LINE 好友」配對） ---
       * lineFriends：{userId, displayName, pictureUrl, status:'待配對'|'已配對'|'已封鎖', followedAt, lastMessage, lastMessageAt, pairedTo:{type,id}, pairedAt, blockedAt} */
      listLineFriends: function (f) {
        f = f || {};
        return clone((state.lineFriends || []).filter(function (x) { return !f.status || x.status === f.status; })
          .sort(function (a, b) { var x = a.lastMessageAt || a.followedAt || '', y = b.lastMessageAt || b.followedAt || ''; return x < y ? 1 : x > y ? -1 : 0; }));
      },
      /** webhook 事件：input＝{userId, event:'follow'|'unfollow'|'message', displayName, pictureUrl, text, at} */
      recordLineFriend: function (input) {
        if (!input || !input.userId) fail('invalid', '缺少 LINE 使用者 ID');
        state.lineFriends = state.lineFriends || [];
        var at = input.at || nowStamp(), fr = friendOf(input.userId);
        if (!fr) {
          fr = { userId: input.userId, displayName: null, pictureUrl: null, status: '待配對', followedAt: null, lastMessage: null, lastMessageAt: null, pairedTo: null, pairedAt: null, blockedAt: null };
          state.lineFriends.push(fr);
        }
        if (input.displayName) fr.displayName = String(input.displayName);
        if (input.pictureUrl) fr.pictureUrl = String(input.pictureUrl);
        if (input.event === 'follow') { fr.followedAt = at; fr.blockedAt = null; fr.status = fr.pairedTo ? '已配對' : '待配對'; }
        else if (input.event === 'unfollow') { fr.status = '已封鎖'; fr.blockedAt = at; }
        else if (input.event === 'message') {
          fr.lastMessage = String(input.text || '').slice(0, 200); fr.lastMessageAt = at;
          if (fr.status === '已封鎖') { fr.status = fr.pairedTo ? '已配對' : '待配對'; fr.blockedAt = null; }
          /* 已配對的人回訊：最近一則尚未回覆的官方 LINE 訊息標為已回覆（節點視為完成） */
          if (fr.pairedTo && fr.pairedTo.type !== 'self') {
            var last = state.messages.filter(function (m) {
              return m.targetType === fr.pairedTo.type && m.targetId === fr.pairedTo.id && !m.replied && !m.system && String(m.method || '').indexOf('官方 LINE') === 0 && m.result === '已送出';
            }).sort(function (a, b) { return a.at < b.at ? 1 : -1; })[0];
            if (last) { last.replied = true; last.repliedAt = at; if (last.nodeKey) nodeSet(last.nodeKey, { completedAt: at, unanswered: 0 }); }
          }
        }
        if (fr.pairedTo) {
          var p = lineOwner(fr.pairedTo);
          if (p && p.line && p.line.userId === fr.userId) {
            if (fr.displayName) p.line.displayName = fr.displayName;
            if (fr.pictureUrl) p.line.pictureUrl = fr.pictureUrl;
            p.line.blocked = fr.status === '已封鎖';
          }
        }
        commit('line.friend', { userId: input.userId, event: input.event || null }, { userId: input.userId });
        return clone(fr);
      },
      /** 配對：target＝{type:'agent'|'customer'|'self', id}；self＝星慈本人（接收新叫貨、付款回報等系統通知） */
      pairLineFriend: function (userId, target) {
        var fr = friendOf(userId); if (!fr) fail('not-found', '查無這位 LINE 好友');
        if (fr.status === '已封鎖') fail('state', '這位好友已封鎖官方帳號，無法配對');
        target = target || {};
        var p = lineOwner(target); if (!p) fail('not-found', '查無配對對象');
        if (target.type === 'agent' && p.relation !== '直屬') fail('record-only', p.name + ' 是下層代理，僅作紀錄，不配對官方 LINE');
        if (fr.pairedTo) unlinkPerson(lineOwner(fr.pairedTo), fr.userId);
        if (p.line && p.line.userId && p.line.userId !== fr.userId) { var old = friendOf(p.line.userId); if (old) { old.status = old.status === '已封鎖' ? '已封鎖' : '待配對'; old.pairedTo = null; old.pairedAt = null; } }
        var now = nowStamp();
        p.line = { bound: true, displayName: fr.displayName || null, userId: fr.userId, pictureUrl: fr.pictureUrl || null, pairedAt: now, blocked: false };
        fr.status = '已配對'; fr.pairedTo = { type: target.type === 'self' ? 'self' : target.type, id: target.type === 'self' ? 'self' : target.id }; fr.pairedAt = now;
        commit('line.pair', { userId: userId, target: fr.pairedTo }, { userId: userId, personId: fr.pairedTo.id });
        return clone(fr);
      },
      /** 解除綁定：之後訊息改為複製後手動貼到聊天室；對應的 LINE 好友回到待配對 */
      unpairLine: function (type, id) {
        var p = lineOwner({ type: type, id: id }); if (!p) fail('not-found', '查無對象');
        var uid = p.line && p.line.userId;
        p.line = { bound: false, displayName: null, userId: null };
        if (uid) { var fr = friendOf(uid); if (fr) { fr.status = fr.status === '已封鎖' ? '已封鎖' : '待配對'; fr.pairedTo = null; fr.pairedAt = null; } }
        commit('line.unpair', { type: type, id: id }, { personId: id });
      },

      /* --- 自動發送（正式部署由 Apps Script 每小時排程呼叫；依「自動發送管理」的設定） ---
       * dueAutoMessages({date, hour}) → 今天該送、尚未送過的自動訊息 [{key, type, targetType, targetId, name, templateId, bound, nodeKey}]
       *   生日祝福：直屬代理與客人生日（MM-DD）＝當天；加入週年：直屬代理入代日＝當天（滿一年起）；
       *   貨款即將用完：可用貨款偏低或用完（同一人 7 天內不重複）；節點到期關心：今日節點（重要日子以外）。
       *   設定時間（HH:MM）到了才列入；「即時」類型由叫貨、出貨等動作當下送出，不在這裡。 */
      dueAutoMessages: function (opt) { return clone(dueAuto(opt || {})); },
      sendAutoMessages: function (opt) {
        opt = opt || {};
        var date = opt.date || today(), out = [];
        dueAuto(opt).forEach(function (d) {
          var r = renderTemplate(d.templateId, { targetType: d.targetType, targetId: d.targetId });
          var ar = autoResult(d.bound);
          var msg = pushMessage({ targetType: d.targetType, targetId: d.targetId, type: d.type, method: '官方 LINE（自動）', result: ar.result, failReason: ar.failReason,
            templateId: d.templateId, content: r.text, auto: true, autoKey: d.key, nodeKey: d.nodeKey || null });
          var cfg = state.autoSend.filter(function (x) { return x.type === d.type; })[0];
          if (cfg) cfg.lastResult = { at: msg.at, result: msg.result };
          if (d.nodeKey && msg.result === '已送出') nodeSet(d.nodeKey, { lastContactAt: msg.at.slice(0, 10) });
          out.push(clone(msg));
        });
        if (out.length) commit('autosend.run', { date: date, count: out.length }, { count: out.length });
        return out;
      },
      /** 排程訊息：時間已到的「已排程」改為送出（未綁定或額度用完記為發送失敗）；回傳處理的訊息 id */
      sendScheduled: function (at) {
        var now = at || nowStamp(), out = [];
        state.messages.forEach(function (m) {
          if (m.result !== '已排程' || !m.scheduledAt || m.scheduledAt > now) return;
          var p = personOf(m.targetType, m.targetId);
          if (!(p && p.line && p.line.bound)) { m.result = '發送失敗'; m.failReason = '對象已解除 LINE 綁定'; }
          else if (lineQuotaCheck(1).blocked) { m.result = '發送失敗'; m.failReason = '本月官方 LINE 額度已用完'; }
          else { m.result = '已送出'; m.sentAt = now; }
          out.push(m.id);
        });
        if (out.length) commit('message.dispatch', { ids: out });
        return out;
      },
      /** 官方 LINE 推播失敗時回寫（Apps Script 呼叫）：改記「發送失敗」與原因，不計入本月額度 */
      markSendFailed: function (ids, reason) {
        var list = Array.isArray(ids) ? ids : [ids];
        list.forEach(function (id) { var m = byId(state.messages, id); if (m) { m.result = '發送失敗'; m.failReason = reason || '官方 LINE 發送失敗'; } });
        commit('message.failed', { ids: list, reason: reason || null });
      },

      /* --- 重要日子 --- */
      listImportantDates: function () { return clone(state.importantDates); },
      addImportantDate: function (input) {
        var d = Object.assign({ id: nextId('d'), repeat: true, leadDays: int(state.settings.rhythm.importantDayLeadDays.birthday) }, input);
        state.importantDates.push(d); commit('date.add', d); return clone(d);
      },
      removeImportantDate: function (id) { state.importantDates = state.importantDates.filter(function (d) { return d.id !== id; }); commit('date.remove', { id: id }); },

      /* --- 彙總 --- */
      workbench: workbench,
      performance: performance,
      periodRange: periodRange,
      accountsOverview: function () {
        var rows = state.agents.filter(function (a) { return a.relation === '直屬'; }).map(function (a) {
          var b = balanceOf(a.id); b.name = a.name; b.tierName = tierName(a.orderTier); b.entryDate = a.entryDate; b.archived = a.status !== 'active'; return b;
        });
        var t = periodRange('本月');
        return {
          rows: rows,
          totals: {
            book: rows.reduce(function (s, r) { return s + r.book; }, 0),
            hold: rows.reduce(function (s, r) { return s + r.hold; }, 0),
            lowCount: rows.filter(function (r) { return !r.archived && (r.status === '偏低' || r.status === '用完'); }).length,
            monthTopUp: state.ledger.filter(function (e) { return e.type === '補貨加值' && inRange(e.date, t.from, t.to); }).reduce(function (s, e) { return s + e.amount; }, 0)
          }
        };
      },
      /** 月結對帳（單一代理、單月），不含利潤與其他代理資料 */
      /**
       * 月結對帳（單一代理、單月），不含利潤與其他代理資料
       *   列出全部明細類型：入代、補貨加值、叫貨扣款、退貨退回、金額更正、退款結清（帳面）；叫貨預扣、取消釋回、扣款轉出（預扣）
       *   平衡：期初帳面＋本月帳面變動＝期末帳面；期初預扣＋本月預扣變動＝期末預扣；可用＝帳面－預扣
       *   rows：前台與後台的對帳圖都直接照這份列出，兩邊數字一致
       */
      monthlyStatement: function (agentId, ym) {
        needDirect(agentId);
        var from = ym + '-01', to = ym + '-31';
        var all = ledgerOf(agentId);
        var before = PR.balances(all.filter(function (e) { return e.date.slice(0, 10) < from; }));
        var inMonth = all.filter(function (e) { return inRange(e.date, from, to); });
        var sumBook = function (t) { return inMonth.filter(function (e) { return e.type === t; }).reduce(function (s, e) { return s + e.book; }, 0); };
        var sumHold = function (t) { return inMonth.filter(function (e) { return e.type === t; }).reduce(function (s, e) { return s + e.hold; }, 0); };
        var after = PR.balances(all.filter(function (e) { return e.date.slice(0, 10) <= to; }));
        var neg = function (v) { return v ? -v : 0; };
        var b = { entry: sumBook('入代'), topUp: sumBook('補貨加值'), deducted: neg(sumBook('叫貨扣款')), returned: sumBook('退貨退回'), corrected: sumBook('金額更正'), settled: neg(sumBook('退款結清')) };
        var h = { held: sumHold('叫貨預扣'), released: neg(sumHold('取消釋回')), converted: neg(sumHold('叫貨扣款')) };
        var bookChange = b.entry + b.topUp - b.deducted + b.returned + b.corrected - b.settled;
        var holdChange = h.held - h.released - h.converted;
        /* 運費（從貨款扣的部分）：只列「其中運費」說明，不另計入平衡式 */
        var sumShip = function (t) { return inMonth.filter(function (e) { return e.type === t; }).reduce(function (s, e) { return s + int(e.shipping); }, 0); };
        var sh = { deducted: sumShip('叫貨扣款'), held: sumShip('叫貨預扣'), released: sumShip('取消釋回') };
        var part = function (key, label, v) { return v ? [{ key: key, label: label, value: v, kind: 'part' }] : []; };
        /* 另付運費：運費不從貨款扣的叫貨單（只記錄，不影響帳面與預扣） */
        sh.recorded = state.orders.filter(function (o) { return o.agentId === agentId && o.status !== '已取消' && inRange(o.createdAt, from, to); })
          .reduce(function (s, o) { return s + shipFeeOf(o) - shipHeldOf(o); }, 0);
        var rows = [
          { key: 'opening', label: '期初帳面餘額', value: before.book, kind: 'total' },
          { key: 'entry', label: '入代貨款', value: b.entry, kind: 'add' },
          { key: 'topUp', label: '補貨加值', value: b.topUp, kind: 'add' },
          { key: 'deducted', label: '叫貨扣款', value: b.deducted, kind: 'sub' }
        ].concat(part('deductedShipping', '其中運費', sh.deducted), part('recordedShipping', '另付運費（不從貨款扣）', sh.recorded), [
          { key: 'returned', label: '退貨退回', value: b.returned, kind: 'add' },
          { key: 'corrected', label: '金額更正', value: b.corrected, kind: 'signed' },
          { key: 'settled', label: '退款結清', value: b.settled, kind: 'sub' },
          { key: 'closing', label: '期末帳面餘額', value: after.book, kind: 'total', strong: true },
          { key: 'holdOpening', label: '期初預扣中', value: before.hold, kind: 'total', section: '預扣' },
          { key: 'held', label: '叫貨預扣', value: h.held, kind: 'add' }
        ], part('heldShipping', '其中運費', sh.held), [
          { key: 'released', label: '取消釋回', value: h.released, kind: 'sub' }
        ], part('releasedShipping', '其中運費', sh.released), [
          { key: 'converted', label: '出貨轉為扣款', value: h.converted, kind: 'sub' },
          { key: 'holdClosing', label: '期末預扣中', value: after.hold, kind: 'total' },
          { key: 'available', label: '期末可用貨款', value: after.available, kind: 'total', strong: true }
        ]);
        return { agentId: agentId, name: agent(agentId).name, month: ym,
          opening: before.book, closing: after.book, openingHold: before.hold, closingHold: after.hold, openingAvailable: before.available, closingAvailable: after.available,
          entry: b.entry, topUp: b.topUp, deducted: b.deducted, returned: b.returned, corrected: b.corrected, settled: b.settled,
          held: h.held, released: h.released, converted: h.converted,
          shipping: sh, bookChange: bookChange, holdChange: holdChange,
          balanced: before.book + bookChange === after.book && before.hold + holdChange === after.hold,
          entryCount: inMonth.length, rows: rows,
          orders: state.orders.filter(function (o) { return o.agentId === agentId && inRange(o.createdAt, from, to); })
            .map(function (o) { return { no: o.no, createdAt: o.createdAt, status: o.status, total: o.total, netAmount: netAmount(o), shippingFee: shipFeeOf(o), shippingCharged: shipHeldOf(o) }; }) };
      },
      /* --- 官方 LINE 額度（前台、後台、LINE 預覽一律經由這幾個函式取得，部署後路徑相同） --- */
      /** 本月額度：{month, used, limit, remaining, ratio, level:'ok'|'low'|'critical'|'out'|'unset', source:'api'|'system', updatedAt, limitFrom, planName, allowOverage, over} */
      lineQuota: lineQuota,
      /** 發送前檢查：n 則 → {needed, remaining, limit, exceed, blocked, warn, message, quota} */
      lineQuotaCheck: lineQuotaCheck,
      /**
       * 向資料層取得官方 LINE 的真實額度（adapter.fetchLineQuota，正式部署由 Apps Script 呼叫 LINE Messaging API）。
       * 回傳 Promise<lineQuota()>；資料層沒有實作或取得失敗時維持「依系統紀錄」。
       * 不發出 store 事件（避免定時更新時重繪正在編輯的頁面）；畫面在 Promise 完成後自行更新額度顯示。
       */
      refreshLineQuota: function () {
        var fn = adapter && adapter.fetchLineQuota;
        if (!fn) return Promise.resolve(lineQuota());
        var p; try { p = Promise.resolve(fn.call(adapter)); } catch (e) { p = Promise.resolve(null); }
        return p.then(function (r) {
          if (r && r.totalUsage !== undefined && r.totalUsage !== null) {
            apiQuota = { limitType: r.limitType || (r.limit !== null && r.limit !== undefined ? 'limited' : 'none'), limit: r.limit === undefined ? null : r.limit,
              totalUsage: int(r.totalUsage), fetchedAt: r.fetchedAt || nowStamp() };
          }
          return lineQuota();
        }, function () { return lineQuota(); });
      },
      /** 官方 LINE 方案（「綁定帳號與 LINE → 官方 LINE 方案」）：{name, monthlyLimit（空白＝未設定）, allowOverage} */
      updateLinePlan: function (patch) {
        var next = Object.assign({}, linePlan(), patch || {});
        if (next.monthlyLimit === '' || next.monthlyLimit === undefined) next.monthlyLimit = null;
        if (next.monthlyLimit !== null) {
          var v = Number(next.monthlyLimit);
          if (!isFinite(v) || v < 0 || Math.round(v) !== v) fail('invalid', '每月則數上限請填 0 以上的整數');
          next.monthlyLimit = v;
        }
        next.name = String(next.name || '').trim(); next.allowOverage = !!next.allowOverage;
        state.settings.linePlan = next;
        commit('settings.update', { section: 'linePlan', value: next }, { type: 'line.plan' });
      },
      /**
       * 依目前自動發送設定預估每月用量（自動發送管理頁）：近 90 天的叫貨、出貨、付款回報筆數 × 已綁定比例，
       * 生日祝福以已綁定且有生日者 ÷ 12，手動類型以近 90 天實際推播則數換算。
       */
      lineUsageForecast: function () {
        var t = today(), from = addDays(t, -89), k = 30 / 90;
        var directs = state.agents.filter(function (a) { return a.relation === '直屬' && a.status === 'active'; });
        var bound = directs.filter(function (a) { return a.line && a.line.bound; }).length;
        var ratio = directs.length ? bound / directs.length : 0;
        var orders = state.orders.filter(function (o) { return !o.recordOnly && inRange(o.createdAt, from, t); }).length;
        var shipped = state.orders.filter(function (o) { return !o.recordOnly && inRange(o.shippedAt, from, t); }).length;
        var pays = (state.payments || []).filter(function (p) { return inRange(p.reportedAt || p.paidAt, from, t); });
        var returned = pays.filter(function (p) { return p.status === '已退回'; }).length;
        var bday = directs.concat(state.customers.filter(function (c) { return c.status === 'active'; }))
          .filter(function (p) { return p.birthday && p.line && p.line.bound; }).length;
        var histAll = function (type) { return state.messages.filter(function (m) { return m.type === type && isLinePush(m) && inRange(m.at, from, t); }).length; };
        var hist = function (type) { return state.messages.filter(function (m) { return !m.auto && m.type === type && isLinePush(m) && inRange(m.at, from, t); }).length; };
        var BASE = {
          '叫貨收到通知': [orders * ratio, '近 90 天叫貨 ' + orders + ' 張'],
          '出貨通知': [shipped * ratio, '近 90 天出貨 ' + shipped + ' 張'],
          '加值入帳通知': [pays.length * ratio, '近 90 天付款回報 ' + pays.length + ' 筆'],
          '付款補件通知': [returned * ratio, '近 90 天退回補件 ' + returned + ' 筆'],
          '新叫貨與付款回報通知（星慈）': [orders + pays.length, '叫貨與付款回報各一則給星慈']
        };
        var rows = state.autoSend.map(function (a) {
          var per, basis;
          if (a.mode !== 'auto') { per = hist(a.type) * k; basis = '手動發送，依近 90 天實際推播'; }
          else if (a.type === '生日祝福') { per = bday / 12; basis = '已綁定且有生日 ' + bday + ' 位 ÷ 12'; }
          else if (BASE[a.type]) { per = BASE[a.type][0] * k; basis = BASE[a.type][1] + (a.type.indexOf('星慈') >= 0 ? '' : '，已綁定 ' + bound + '／' + directs.length + ' 位'); }
          else { per = histAll(a.type) * k; basis = '依近 90 天實際發送'; }
          return { type: a.type, mode: a.mode, perMonth: Math.round(per), basis: basis };
        });
        var total = rows.reduce(function (s, r) { return s + r.perMonth; }, 0);
        var q = lineQuota();
        return { rows: rows, total: total, limit: q.limit, share: q.limit ? total / q.limit : null };
      },
      /** 儲存狀態（後台串接狀態頁）：主狀態大小、最近一次寫入是否成功、遷移紀錄 */
      storageStatus: function () {
        var chars = 0; try { chars = JSON.stringify(state).length; } catch (e) { /* */ }
        return { stateChars: chars, lastSaveOk: lastSaveOk, version: state.version, migrations: clone(state.migrations || []) };
      },
      /** 舊資料搬移：把主狀態裡的 dataURL 換成照片空間的參照（XC.blobs.migrateStore 呼叫） */
      relinkBinary: function (map) {
        var n = 0;
        (state.products || []).concat(state.retiredProducts || []).forEach(function (p) {
          (p.photos || []).forEach(function (ph) { if (map[ph.src]) { ph.src = map[ph.src]; n++; } });
          if (p.photo && map[p.photo]) p.photo = map[p.photo];
        });
        (state.payments || []).forEach(function (p) { if (p.screenshot && map[p.screenshot]) { p.screenshot = map[p.screenshot]; n++; } });
        if (n) commit('binary.relink', { count: n });
        return n;
      }
    };

    /* 所有寫入 API 都包進交易（見 transact）：失敗時整筆還原，寫入成功才通知畫面 */
    var WRITER = /^(update|add|set(?!Today)|remove|reorder|reset[A-Z]|delist|relist|delete|change|archive|restore|adjust|reverse|settle|submit|confirm|ship|cancel|return(?!able)|correct|report|request|credit|record|convert|log|postpone|pause|resume|complete|mark|send|relink|pair|unpair|reopen|recredit|dismiss)/;
    Object.keys(api).forEach(function (k) { if (typeof api[k] === 'function' && WRITER.test(k)) api[k] = transact(api[k], k); });
    api.inNodeScope = function (type, id) { return inScope(type, personOf(type, id)); };

    load();
    return api;
  }

  return {
    createStore: createStore,
    StoreError: StoreError,
    adapters: { LocalAdapter: LocalAdapter, MemoryAdapter: MemoryAdapter, GasAdapter: GasAdapter },
    _util: { addDays: addDays, diffDays: diffDays, isoDate: isoDate }
  };
});
