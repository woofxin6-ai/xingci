/*!
 * 星慈・關係經營管理中心 — 後台共用工具（desk/js/kit.js）
 *   XC.desk.page(path, fn)      註冊頁面
 *   XC.desk.on(name, fn)        註冊動作；元素加 data-do="name" 即可觸發（事件委派）
 *   XC.desk.drawer              右側抽屜（由網址查詢參數驅動，重新整理可還原）
 *   XC.desk.form(...)           表單視窗
 *   XC.desk.flow.*              各種作業流程（全部呼叫 XC.store，LINE 一律先開預覽）
 *   XC.desk.chart.*             SVG 圖表（每個圖形區塊都帶 data-nav）
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, nav = XC.nav;
  const e = ui.esc;
  const D = XC.desk = { pages: {}, actions: {}, changes: {} };

  /* ------------------------------------------------------------ 註冊 */
  D.page = (path, fn) => { D.pages[path] = fn; };
  D.on = (name, fn) => { D.actions[name] = fn; };
  D.onChange = (name, fn) => { D.changes[name] = fn; };
  document.addEventListener('click', (ev) => {
    const el = ev.target.closest('[data-do]');
    if (!el || el.disabled) return;
    const fn = D.actions[el.dataset.do];
    if (!fn) return;
    ev.preventDefault(); ev.stopPropagation();
    fn(el, ev);
  }, true);
  document.addEventListener('change', (ev) => {
    const el = ev.target.closest('[data-change]');
    if (!el) return;
    const fn = D.changes[el.dataset.change];
    if (fn) fn(el, ev);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const el = ev.target;
    if (el.matches && el.matches('[data-do]:not(button):not(a)')) { ev.preventDefault(); el.click(); }
  });

  /* ------------------------------------------------------------ 小工具 */
  D.e = e;
  D.money = (n) => fmt.money(n);
  D.num = (n) => fmt.num(n);
  D.date = (s) => fmt.date(s);
  D.tierName = (k) => k === 'global' ? '全球統一' : S.tierName(k);
  D.q = (obj) => nav.encodeQuery(obj);
  D.navAttr = (path, query) => nav.attr(path, query);
  D.today = () => S.today();
  D.ym = (iso) => String(iso || S.today()).slice(0, 7);
  D.addDays = (iso, n) => { const d = new Date(iso.slice(0, 10) + 'T00:00'); d.setDate(d.getDate() + n); return ymd(d); };
  function ymd(d) { const p = (n) => (n < 10 ? '0' : '') + n; return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()); }
  D.ymd = ymd;
  D.diffDays = (a, b) => Math.round((new Date(b.slice(0, 10) + 'T00:00') - new Date(a.slice(0, 10) + 'T00:00')) / 86400000);
  D.pct = (v, d) => (isFinite(v) ? (v * 100).toFixed(d === undefined ? 0 : d) : '0') + '%';
  D.weekday = (iso) => '日一二三四五六'[new Date(iso.slice(0, 10) + 'T00:00').getDay()];
  D.stageName = (key) => { const s = S.getSettings().customerStages.find((x) => x.key === key); return s ? s.name : '—'; };
  D.planName = (id) => { const p = S.getSettings().plans.find((x) => x.id === id); return p ? p.name : '—'; };
  D.productName = (id) => { const p = S.getProduct(id); return p ? p.name : id; };
  D.person = (type, id) => type === 'customer' ? S.getCustomer(id) : S.getAgent(id);
  D.personName = (type, id) => { const p = D.person(type, id); return p ? (p.nickname || p.name) : ''; };
  D.profileHref = (type, id) => '#/people/' + type + '/' + encodeURIComponent(id);
  D.tag = (t, v) => ui.tag(t, v);
  D.blank = (s) => (s === null || s === undefined || s === '') ? '<span class="dk-dim">—</span>' : e(s);
  D.lineTag = (p) => (p && p.line && p.line.bound) ? ui.tag('已綁定') : ui.tag('未綁定');

  /** 頁首 */
  D.head = (title, meta, actions) => `<header class="xc-page__head dk-head"><div><h1 class="xc-h1">${e(title)}</h1>${meta ? `<div class="xc-meta">${meta}</div>` : ''}</div>${actions ? `<div class="dk-head__actions">${actions}</div>` : ''}</header>`;
  /** 頁籤（深連結） */
  D.tabs = (items, cur, key) => `<nav class="xc-tabs dk-tabs" role="tablist">${items.map((it) => {
    const v = Array.isArray(it) ? it[0] : it, label = Array.isArray(it) ? it[1] : it, n = Array.isArray(it) ? it[2] : undefined;
    const q = {}; q[key] = v;
    return `<a class="xc-tabs__item${v === cur ? ' is-active' : ''}" role="tab" href="javascript:void 0" data-do="setq" data-k="${e(key)}" data-v="${e(v)}">${e(label)}${n !== undefined ? `<span class="xc-num">${n}</span>` : ''}</a>`;
  }).join('')}</nav>`;
  /** 篩選籤 */
  D.chips = (items, cur, key, opt) => `<div class="xc-chips dk-chips">${(opt && opt.label) ? `<span class="dk-chips__label">${e(opt.label)}</span>` : ''}${items.map((it) => {
    const v = Array.isArray(it) ? it[0] : it, label = Array.isArray(it) ? it[1] : it, n = Array.isArray(it) ? it[2] : undefined;
    const on = (cur || '') === (v || '');
    return `<button type="button" class="xc-chip${on ? ' is-active' : ''}" data-do="setq" data-k="${e(key)}" data-v="${e(v || '')}">${e(label)}${n !== undefined ? ` <span class="xc-num dk-chip-n">${n}</span>` : ''}</button>`;
  }).join('')}</div>`;
  D.on('setq', (el) => { const p = {}; p[el.dataset.k] = el.dataset.v || null; if (el.dataset.k2) p[el.dataset.k2] = el.dataset.v2 || null; nav.setQuery(p); });
  D.on('go', (el) => { location.hash = el.dataset.href; });

  /** 名單合計（口徑一致性測試讀取）：與頁首顯示的數字同一來源 */
  D.listSum = (o) => `<span class="dk-listsum" hidden${Object.keys(o).map((k) => ` data-list-${k}="${e(o[k])}"`).join('')}></span>`;
  D.empty = (title, text, action) => `<div class="dk-empty"><div class="dk-empty__mark">${ui.icon('star')}</div><div class="xc-empty__title">${e(title)}</div>${text ? `<div class="xc-meta">${e(text)}</div>` : ''}${action || ''}</div>`;
  D.avatarName = (name, sub, href) => `<div class="dk-who">${ui.avatar(name, 'xc-avatar--sm')}<div class="dk-who__t"><div class="dk-who__name">${href ? `<a href="${e(href)}">${e(name)}</a>` : e(name)}</div>${sub ? `<div class="dk-who__sub">${sub}</div>` : ''}</div></div>`;
  D.btn = (label, act, data, cls) => `<button type="button" class="xc-btn xc-btn--sm ${cls || ''}" data-do="${act}" ${Object.keys(data || {}).map((k) => `data-${k}="${e(data[k])}"`).join(' ')}>${e(label)}</button>`;

  /* ------------------------------------------------------------ 抽屜 */
  let drawerEl = null, drawerKey = null, drawerOnClose = null;
  D.drawer = {
    key: () => drawerKey,
    show(key, opt) {
      if (!drawerEl) {
        drawerEl = document.createElement('div');
        drawerEl.className = 'dk-drawer';
        drawerEl.innerHTML = '<div class="dk-drawer__scrim" data-do="drawer-close"></div><aside class="dk-drawer__panel" role="dialog" aria-modal="true"><header class="dk-drawer__head"><div class="dk-drawer__title"></div><button type="button" class="xc-modal__close" data-do="drawer-close" aria-label="關閉">×</button></header><div class="dk-drawer__body"></div><footer class="dk-drawer__foot"></footer></aside>';
        document.body.appendChild(drawerEl);
      }
      const isNew = drawerKey !== key;
      const body = drawerEl.querySelector('.dk-drawer__body');
      const st = isNew ? 0 : body.scrollTop;
      drawerKey = key; drawerOnClose = opt.onClose || null;
      drawerEl.querySelector('.dk-drawer__title').innerHTML = opt.title || '';
      body.innerHTML = opt.body || '';
      const foot = drawerEl.querySelector('.dk-drawer__foot');
      foot.innerHTML = opt.foot || ''; foot.style.display = opt.foot ? '' : 'none';
      body.scrollTop = st;
      ui.animateNumbers(body, !isNew);
      if (isNew) requestAnimationFrame(() => drawerEl.classList.add('is-open'));
      document.body.classList.add('dk-noscroll');
    },
    close(silent) {
      if (!drawerEl || !drawerKey) return;
      drawerEl.classList.remove('is-open');
      document.body.classList.remove('dk-noscroll');
      const cb = drawerOnClose; drawerKey = null; drawerOnClose = null;
      if (!silent && cb) cb();
    }
  };
  D.on('drawer-close', () => D.drawer.close());
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && drawerKey && !document.querySelector('.xc-overlay')) D.drawer.close(); });

  /* ------------------------------------------------------------ 選單（列內「更多」） */
  let menuEl = null, menuAnchor = null;
  D.menu = (anchor, items) => {
    D.menuClose();
    menuEl = document.createElement('div');
    menuEl.className = 'dk-menu';
    menuEl.innerHTML = items.filter(Boolean).map((it, i) => it === '-' ? '<hr>' : `<button type="button" data-i="${i}" class="${it.danger ? 'is-danger' : ''}"${it.disabled ? ' disabled' : ''}>${e(it.label)}</button>`).join('');
    document.body.appendChild(menuEl);
    menuAnchor = anchor; placeMenu();
    const list = items.filter(Boolean);
    menuEl.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-i]'); if (!b) return;
      const it = list[+b.dataset.i]; D.menuClose(); if (it && it.run) it.run();
    });
    requestAnimationFrame(() => menuEl && menuEl.classList.add('is-open'));
  };
  function placeMenu() {
    if (!menuEl || !menuAnchor) return;
    const r = menuAnchor.getBoundingClientRect();
    const w = menuEl.offsetWidth, h = menuEl.offsetHeight;
    let left = Math.min(window.innerWidth - w - 8, r.right - w); left = Math.max(8, left);
    let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    menuEl.style.left = left + 'px'; menuEl.style.top = top + 'px';
  }
  D.menuClose = () => { if (menuEl) { menuEl.remove(); menuEl = null; menuAnchor = null; } };
  document.addEventListener('mousedown', (ev) => { if (menuEl && !menuEl.contains(ev.target)) D.menuClose(); });
  window.addEventListener('scroll', (ev) => {
    if (!menuEl) return;
    /* 捲動時跟著按鈕重新定位；按鈕移出畫面或已不在頁面上才關閉 */
    if (!menuAnchor || !document.body.contains(menuAnchor)) return D.menuClose();
    const r = menuAnchor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return D.menuClose();
    placeMenu();
  }, true);

  /* ------------------------------------------------------------ 表單視窗 */
  /**
   * fields：[{name, label, type:'text'|'number'|'date'|'select'|'textarea'|'static'|'email'|'checkbox', value, options:[[v,label]], help, required, placeholder, min, wide}]
   * onSubmit(values, close, modal) → 回傳 false 不關閉
   */
  D.form = (opt) => {
    const fieldHtml = (f) => {
      if (f.html) return `<div class="dk-field-raw${f.wide ? ' is-wide' : ''}">${f.html}</div>`;
      const id = 'f-' + f.name + '-' + Math.random().toString(36).slice(2, 6);
      let input;
      const req = f.required ? ' required' : '';
      const val = f.value === null || f.value === undefined ? '' : f.value;
      if (f.type === 'select') {
        input = `<select class="xc-select" id="${id}" name="${e(f.name)}"${req}>${(f.options || []).map((o) => { const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return `<option value="${e(v)}"${String(v) === String(val) ? ' selected' : ''}>${e(l)}</option>`; }).join('')}</select>`;
      } else if (f.type === 'textarea') {
        input = `<textarea class="xc-textarea" id="${id}" name="${e(f.name)}" rows="${f.rows || 4}" placeholder="${e(f.placeholder || '')}"${req}>${e(val)}</textarea>`;
      } else if (f.type === 'static') {
        input = `<div class="dk-static" id="${id}">${f.valueHtml || e(val)}</div>`;
      } else if (f.type === 'checkbox') {
        input = `<label class="dk-check"><input type="checkbox" name="${e(f.name)}"${val ? ' checked' : ''}> <span>${e(f.checkLabel || '')}</span></label>`;
      } else {
        input = `<input class="xc-input${f.type === 'number' ? ' dk-num-input' : ''}" id="${id}" name="${e(f.name)}" type="${f.type || 'text'}" value="${e(val)}" placeholder="${e(f.placeholder || '')}"${f.min !== undefined ? ` min="${f.min}"` : ''}${f.step ? ` step="${f.step}"` : ''}${req}${f.inputmode ? ` inputmode="${f.inputmode}"` : ''}>`;
      }
      return `<div class="xc-field${f.wide ? ' is-wide' : ''}"><label class="xc-label" for="${id}">${e(f.label || '')}${f.required ? '<span class="dk-req">必填</span>' : ''}</label>${input}${f.help ? `<span class="xc-help" data-help="${e(f.name)}">${f.help}</span>` : ''}<span class="xc-error" data-err="${e(f.name)}"></span></div>`;
    };
    const body = `${opt.intro ? `<div class="dk-form-intro">${opt.intro}</div>` : ''}<form class="dk-form${opt.cols === 1 ? ' is-single' : ''}" novalidate>${opt.fields.map(fieldHtml).join('')}<button type="submit" hidden></button></form>${opt.after || ''}`;
    let m;
    const submit = (btn) => {
      const form = m.body.querySelector('form');
      const vals = {};
      opt.fields.forEach((f) => {
        if (!f.name || f.html || f.type === 'static') return;
        const el = form.elements[f.name]; if (!el) return;
        vals[f.name] = f.type === 'checkbox' ? el.checked : (f.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value.trim());
      });
      let bad = false;
      form.querySelectorAll('[data-err]').forEach((x) => { x.textContent = ''; });
      opt.fields.forEach((f) => {
        if (f.required && (vals[f.name] === '' || vals[f.name] === null || vals[f.name] === undefined)) {
          const x = form.querySelector(`[data-err="${f.name}"]`); if (x) x.textContent = '請填寫' + (f.label || '');
          bad = true;
        }
      });
      if (bad) { ui.shake(m.el.querySelector('.xc-modal')); return; }
      try {
        const r = opt.onSubmit(vals, m.close, m);
        if (r !== false && !(r && r.then)) m.close();
        if (r && r.then) r.then((x) => { if (x !== false) m.close(); });
      } catch (err) {
        ui.toast(err.message || '操作失敗', { type: 'error' });
        ui.shake(m.el.querySelector('.xc-modal'));
        if (!(err instanceof XC.StoreError)) console.error(err);
      }
    };
    m = ui.modal({
      title: opt.title, body, wide: opt.wide, className: 'dk-form-modal ' + (opt.className || ''),
      onClose: opt.onClose,
      foot: [{ label: opt.cancelLabel || '返回', variant: 'ghost', onClick: (c) => c() }, { label: opt.submitLabel || '儲存', variant: opt.danger ? 'danger' : 'primary', onClick: (c, btn) => submit(btn) }]
    });
    m.body.querySelector('form').addEventListener('submit', (ev) => { ev.preventDefault(); submit(); });
    if (opt.onInput) { const h = () => opt.onInput(m.body.querySelector('form'), m); m.body.addEventListener('input', h); m.body.addEventListener('change', h); h(); }
    return m;
  };

  /* ------------------------------------------------------------ 活躍狀態 */
  /** 依最近一次叫貨（已出貨或處理中）距今天數：活躍 ≤ 活躍天數、放緩 ≤ 放緩天數、沉睡；天數在「節點規律設定 → 代理叫貨規律」 */
  D.ACTIVITY = ['活躍', '放緩', '沉睡', '入代後未叫貨'];
  D.activity = (agentId) => {
    const shipped = S.listOrders({ agentId, status: '已出貨', includeRecordOnly: true });
    const pending = S.listOrders({ agentId, status: ['待確認', '待出貨'] });
    const lastAny = shipped.map((o) => o.shippedAt).concat(pending.map((o) => o.createdAt)).sort().pop() || null;
    if (!lastAny) return { key: '入代後未叫貨', days: null, last: null };
    const days = D.diffDays(lastAny, S.today());
    const rh = S.getSettings().rhythm;
    return { key: days <= rh.activeDays ? '活躍' : days <= rh.slowDays ? '放緩' : '沉睡', days, last: lastAny };
  };
  D.activityTag = (k) => ui.tag(k, k === '活躍' ? 'ok' : k === '放緩' ? 'warn' : k === '沉睡' ? 'danger' : 'muted');

  /** 剛更新的對象（登記購買等）：名單上醒目標示「剛更新」，3 分鐘後或換頁兩次後恢復 */
  let fresh = null;
  D.markFresh = (type, id) => { fresh = { key: type + ':' + id, at: Date.now() }; };
  D.isFresh = (type, id) => !!(fresh && fresh.key === type + ':' + id && Date.now() - fresh.at < 180000);
  /** 下一個節點（未完成、未暫停者優先） */
  D.nextNode = (type, id) => {
    const list = S.listNodes({ personType: type, personId: id });
    return list.find((n) => n.status !== '已完成' && n.status !== '已暫停') || list.find((n) => n.status === '已暫停') || null;
  };

  /* ------------------------------------------------------------ LINE 發送（一律先開預覽） */
  D.send = (targets, opt) => XC.line.open(Object.assign({ targets }, opt || {}));
  D.on('send', (el) => {
    const t = el.dataset;
    const opt = {};
    if (t.tpl) opt.templateId = t.tpl;
    if (t.scene) opt.scene = t.scene;
    if (t.node) opt.nodeKey = t.node;
    if (t.type) opt.type = t.type;
    D.send([{ type: t.pt, id: t.pid }], opt);
  });
  /** 看 IG：沒有帳號時直接請她補上 */
  D.on('ig', (el) => D.flow.ig(el.dataset.pt, el.dataset.pid));

  /* ------------------------------------------------------------ 圖片產出（canvas → PNG） */
  /**
   * spec：{ title, subtitle, kv:[[k,v]], table:{head:[], rows:[[]], align:[]}, foot, filename }
   */
  D.image = (spec) => {
    const W = 1080, P = 72, scale = 2;
    const rows = spec.table ? spec.table.rows : [];
    const H = 360 + (spec.kv ? spec.kv.length * 54 : 0) + (rows.length ? 90 + rows.length * 46 : 0) + 120;
    const c = document.createElement('canvas'); c.width = W * scale; c.height = H * scale;
    const g = c.getContext('2d'); g.scale(scale, scale);
    g.fillStyle = '#F7F5F0'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#FFFFFF'; roundRect(g, 32, 32, W - 64, H - 64, 28); g.fill();
    g.strokeStyle = 'rgba(184,151,90,.55)'; g.lineWidth = 1; roundRect(g, 44, 44, W - 88, H - 88, 22); g.stroke();
    const sans = '"Noto Sans CJK TC","Noto Sans TC","PingFang TC",sans-serif', serif = '"Noto Serif CJK TC","Noto Serif TC",serif';
    g.fillStyle = '#B8975A'; g.font = `600 18px ${serif}`; g.fillText('星慈・關係經營管理中心', P, 104);
    g.fillStyle = '#16181D'; g.font = `600 40px ${serif}`; g.fillText(spec.title, P, 164);
    g.fillStyle = '#6B6E76'; g.font = `400 20px ${sans}`; g.fillText(spec.subtitle || '', P, 202);
    let y = 250;
    g.fillStyle = 'rgba(184,151,90,.42)'; g.fillRect(P, y - 16, W - P * 2, 1);
    (spec.kv || []).forEach(([k, v, strong, kind]) => {
      y += 54;
      const part = kind === 'part';   /* 「其中運費」等說明列：縮排、淡色，不計入平衡式 */
      g.fillStyle = part ? '#9A9CA2' : '#6B6E76'; g.font = `400 ${part ? 19 : 21}px ${sans}`; g.fillText(k, P, y);
      g.fillStyle = strong ? '#002FA7' : part ? '#9A9CA2' : '#16181D'; g.font = `${strong ? 600 : part ? 400 : 500} ${strong ? 26 : part ? 19 : 22}px ${sans}`;
      const tw = g.measureText(v).width; g.fillText(v, W - P - tw, y);
    });
    if (rows.length) {
      y += 60; g.fillStyle = 'rgba(22,24,29,.08)'; g.fillRect(P, y - 30, W - P * 2, 1);
      const cols = spec.table.head.length, al = spec.table.align || [];
      const widths = spec.table.widths || spec.table.head.map(() => (W - P * 2) / cols);
      const xs = []; let acc = P; widths.forEach((w) => { xs.push(acc); acc += w; });
      g.font = `500 17px ${sans}`; g.fillStyle = '#9A9CA2';
      spec.table.head.forEach((h, i) => drawCell(g, h, xs[i], widths[i], y, al[i]));
      rows.forEach((r) => {
        y += 46; g.font = `400 19px ${sans}`; g.fillStyle = '#16181D';
        r.forEach((v, i) => drawCell(g, String(v), xs[i], widths[i], y, al[i]));
      });
    }
    g.fillStyle = '#9A9CA2'; g.font = `400 16px ${sans}`; g.fillText(spec.foot || ('產出日期 ' + fmt.date(S.today())), P, H - 72);
    return new Promise((resolve) => {
      const url = c.toDataURL('image/png');
      const m = ui.modal({
        title: spec.modalTitle || spec.title, wide: true, className: 'dk-image-modal',
        body: `<img src="${url}" alt="${e(spec.title)}" class="dk-image-preview">`,
        foot: [{ label: '關閉', variant: 'ghost', onClick: (cl) => cl() }, { label: '下載圖片', onClick: (cl) => { const a = document.createElement('a'); a.href = url; a.download = (spec.filename || spec.title) + '.png'; document.body.appendChild(a); a.click(); a.remove(); ui.toast('已下載圖片'); cl(); } }]
      });
      resolve(m);
    });
  };
  function drawCell(g, text, x, w, y, align) {
    let t = text; while (g.measureText(t).width > w - 12 && t.length > 1) t = t.slice(0, -1);
    if (t !== text) t = t.slice(0, -1) + '…';
    if (align === 'r') g.fillText(t, x + w - g.measureText(t).width - 4, y); else g.fillText(t, x, y);
  }
  function roundRect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }


  /* ================================================================
   * 篩選列（頁籤下方）：搜尋、代理（可搜尋的下拉選單）、期間；已套用的篩選以「代理：陳怡君 ×」顯示並可清除
   *   D.filterbar({ q, search:{key,placeholder}, people:{key,label,all,options:[[值, 名稱, 說明]]}, period:{from,to,label}, extra, applied:[{label, keys}] })
   *   people 的值寫入網址查詢參數（例：agent=陳怡君）；選單內可輸入文字即時過濾
   * ================================================================ */
  D.filterbar = (o) => {
    const q = o.q || {};
    const parts = [];
    if (o.search) parts.push(`<label class="dk-fsearch"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg><input type="search" class="xc-input" value="${e(q[o.search.key] || '')}" placeholder="${e(o.search.placeholder || '搜尋')}" data-change="fq" data-k="${e(o.search.key)}" aria-label="${e(o.search.placeholder || '搜尋')}"></label>`);
    (o.people ? [].concat(o.people) : []).forEach((pp) => {
      const cur = q[pp.key] || '';
      const hit = pp.options.find((x) => String(x[0]) === String(cur));
      const shown = cur ? (hit ? hit[1] : cur) : (pp.all || '全部');
      parts.push(`<button type="button" class="dk-pickbtn${cur ? ' is-set' : ''}" data-do="picker" data-k="${e(pp.key)}" data-all="${e(pp.all || '全部')}" data-ph="${e(pp.placeholder || '輸入名稱搜尋')}" data-opts="${e(JSON.stringify(pp.options))}" aria-haspopup="listbox"><span class="dk-pickbtn__k">${e(pp.label)}</span><span class="dk-pickbtn__v">${e(shown)}</span><i class="dk-pickbtn__caret" aria-hidden="true"></i></button>`);
    });
    if (o.period) {
      const pd = o.period;
      parts.push(`<span class="dk-fperiod"><span class="dk-fperiod__k">${e(pd.label || '期間')}</span><input type="date" class="xc-input" value="${e(q[pd.from || 'from'] || '')}" data-change="fq" data-k="${e(pd.from || 'from')}" aria-label="開始日期"><span class="dk-dim">至</span><input type="date" class="xc-input" value="${e(q[pd.to || 'to'] || '')}" data-change="fq" data-k="${e(pd.to || 'to')}" aria-label="結束日期"></span>`);
    }
    const applied = (o.applied || []).filter(Boolean);
    const keys = Array.from(new Set(applied.reduce((a, x) => a.concat(x.keys), [])));
    return `<div class="dk-fbar"><div class="dk-fbar__row">${parts.join('')}${o.extra ? `<span class="dk-fbar__extra">${o.extra}</span>` : ''}</div>` +
      (applied.length ? `<div class="dk-fbar__applied"><span class="dk-fbar__k">已套用</span>${applied.map((x) => `<button type="button" class="dk-ftag" data-do="fclear" data-keys="${e(x.keys.join(','))}" aria-label="移除篩選 ${e(x.label)}">${e(x.label)}<span aria-hidden="true">×</span></button>`).join('')}<button type="button" class="dk-fclear" data-do="fclear" data-keys="${e(keys.join(','))}">清除篩選</button></div>` : '') + '</div>';
  };
  D.on('fclear', (el) => { const p = {}; el.dataset.keys.split(',').filter(Boolean).forEach((k) => { p[k] = null; }); D._local = true; nav.setQuery(p); });
  D.onChange('fq', (el) => { const p = {}; p[el.dataset.k] = el.value || null; D._local = true; nav.setQuery(p); });

  /* 已篩選提示：從其他頁面帶著篩選進來（深連結）時顯示在頁首下方；在本頁自行調整篩選後收起 */
  let arrivedQ = null;
  D._prevPath = null;
  D.filtered = (ctx, parts, note) => {
    parts = parts.filter(Boolean);
    const sig = JSON.stringify(parts);
    if (ctx.path !== D._prevPath) arrivedQ = D._local ? null : sig;
    D._local = false;
    if (!parts.length || arrivedQ !== sig) return '';
    return `<div class="dk-filtered" role="status"><span class="dk-filtered__b">已篩選</span><span class="dk-filtered__t">${parts.map(e).join('、')}</span>${note ? `<span class="dk-filtered__n">${note}</span>` : ''}</div>`;
  };

  /* 可搜尋的下拉選單 */
  let pickEl = null;
  function pickClose() { if (pickEl) { pickEl.remove(); pickEl = null; } }
  D.on('picker', (btn) => {
    if (pickEl && pickEl._btn === btn) return pickClose();
    pickClose(); D.menuClose();
    const key = btn.dataset.k, opts = JSON.parse(btn.dataset.opts || '[]'), cur = nav.current().query[key] || '';
    const all = [['', btn.dataset.all, '']].concat(opts);
    pickEl = document.createElement('div'); pickEl._btn = btn;
    pickEl.className = 'dk-picker';
    pickEl.innerHTML = `<input type="search" class="xc-input" placeholder="${e(btn.dataset.ph)}" aria-label="${e(btn.dataset.ph)}"><div class="dk-picker__list" role="listbox"></div>`;
    document.body.appendChild(pickEl);
    const input = pickEl.querySelector('input'), list = pickEl.querySelector('.dk-picker__list');
    let act = 0, shown = all;
    const paint = () => {
      const kw = input.value.trim().toLowerCase();
      shown = all.filter((x, i) => !kw || (i > 0 && (String(x[1]).toLowerCase().indexOf(kw) >= 0 || String(x[2] || '').toLowerCase().indexOf(kw) >= 0)));
      act = Math.min(act, Math.max(0, shown.length - 1));
      list.innerHTML = shown.length ? shown.map((x, i) => `<button type="button" role="option" data-v="${e(x[0])}" class="${i === act ? 'is-act' : ''}${String(x[0]) === String(cur) ? ' is-cur' : ''}" aria-selected="${String(x[0]) === String(cur)}"><span>${e(x[1])}</span>${x[2] ? `<span class="xc-fine">${e(x[2])}</span>` : ''}</button>`).join('') : '<div class="dk-picker__none">找不到符合的名稱</div>';
    };
    const choose = (v) => { pickClose(); const p = {}; p[key] = v || null; D._local = true; nav.setQuery(p); };
    paint();
    const r = btn.getBoundingClientRect();
    pickEl.style.left = Math.max(8, Math.min(window.innerWidth - pickEl.offsetWidth - 8, r.left)) + 'px';
    pickEl.style.top = (r.bottom + 6) + 'px';
    requestAnimationFrame(() => { if (pickEl) { pickEl.classList.add('is-open'); input.focus(); } });
    input.addEventListener('input', () => { act = 0; paint(); });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowDown') { act = Math.min(shown.length - 1, act + 1); paint(); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp') { act = Math.max(0, act - 1); paint(); ev.preventDefault(); }
      else if (ev.key === 'Enter') { if (shown[act]) choose(shown[act][0]); ev.preventDefault(); }
      else if (ev.key === 'Escape') { pickClose(); btn.focus(); }
    });
    list.addEventListener('mousedown', (ev) => { const b = ev.target.closest('button[data-v]'); if (b) { ev.preventDefault(); choose(b.dataset.v); } });
  });
  document.addEventListener('mousedown', (ev) => { if (pickEl && !pickEl.contains(ev.target) && ev.target.closest('[data-do="picker"]') !== pickEl._btn) pickClose(); });
  window.addEventListener('hashchange', pickClose);
  window.addEventListener('resize', pickClose);

  /** 空狀態：說明原因與下一步。actions：[{label, href} | {label, keys:'agent,from'} | {label, q:{status:'待出貨'}}] */
  D.emptyState = (o) => `<div class="dk-empty dk-empty--ctx"><div class="dk-empty__mark">${ui.icon('star')}</div><div class="xc-empty__title">${e(o.title)}</div>${o.text ? `<div class="xc-meta">${o.text}</div>` : ''}${(o.actions || []).length ? `<div class="dk-empty__acts">${o.actions.map((a, i) => {
    const cls = 'xc-btn xc-btn--sm' + (i === 0 && o.actions.length > 1 ? ' xc-btn--line' : '');
    if (a.href) return `<a class="${cls}" href="${e(a.href)}">${e(a.label)}</a>`;
    if (a.keys) return `<button type="button" class="${cls}" data-do="fclear" data-keys="${e(a.keys)}">${e(a.label)}</button>`;
    const k = Object.keys(a.q)[0]; return `<button type="button" class="${cls}" data-do="setq" data-k="${e(k)}" data-v="${e(a.q[k])}">${e(a.label)}</button>`;
  }).join('')}</div>` : ''}</div>`;

  /* ================================================================
   * 寬表格：寬度不足時固定第一欄（名稱），其餘欄位橫向捲動；表格上方顯示「右側還有 N 欄」與左右捲動鈕，右緣淡出
   *   自動套用在 #view 內所有 .xc-table-wrap（頁面重繪後重新檢查）
   * ================================================================ */
  const keepX = {};
  const xKey = (w) => nav.current().path + '#' + Array.prototype.indexOf.call(document.querySelectorAll('#view .xc-table-wrap'), w);
  function tableBox(w) {
    let box = w.parentElement;
    if (!box.classList.contains('dk-tbox')) {
      box = document.createElement('div'); box.className = 'dk-tbox';
      box.innerHTML = '<div class="dk-tbox__hint" aria-live="polite"><span class="dk-tbox__t"></span><button type="button" class="dk-tbox__btn" data-dir="-1" aria-label="向左捲動">‹</button><button type="button" class="dk-tbox__btn" data-dir="1" aria-label="向右捲動">›</button></div>';
      w.parentElement.insertBefore(box, w); box.appendChild(w);
      box.querySelectorAll('.dk-tbox__btn').forEach((b) => b.addEventListener('click', () => w.scrollBy({ left: +b.dataset.dir * Math.max(160, w.clientWidth * 0.6), behavior: 'smooth' })));
      w.addEventListener('scroll', () => { tableState(box, w); keepX[xKey(w)] = w.scrollLeft; }, { passive: true });
      /* 重繪（例如改完價格）後回到原本的橫向位置 */
      const x0 = keepX[xKey(w)]; if (x0) w.scrollLeft = x0;
    }
    const t = w.querySelector('table');
    if (t && !t.dataset.sticky) {
      t.dataset.sticky = '1';
      const check = t.querySelector('thead th.dk-td-check');
      t.querySelectorAll('tr').forEach((tr) => {
        if (tr.classList.contains('dk-expand')) return;
        const c = tr.children[0]; if (!c || (+c.colSpan || 1) > 1) return;   /* 合併欄（合計列標題）不固定，避免蓋住右側數字 */
        c.classList.add('dk-sticky-c');
        if (check && tr.children[1] && (+c.colSpan || 1) === 1) tr.children[1].classList.add('dk-sticky-c', 'dk-sticky-c2', 'dk-sticky-last');
        else c.classList.add('dk-sticky-last');
      });
    }
    return box;
  }
  function tableState(box, w) {
    const over = w.scrollWidth > w.clientWidth + 2;
    box.classList.toggle('is-over', over);
    box.style.setProperty('--dk-vw', w.clientWidth + 'px');
    const c1 = w.querySelector('thead .dk-sticky-c:not(.dk-sticky-c2)');
    if (c1) box.style.setProperty('--dk-c1', c1.offsetWidth + 'px');
    if (!over) return;
    const left = w.scrollLeft, right = left + w.clientWidth;
    box.classList.toggle('is-start', left <= 1);
    box.classList.toggle('is-end', right >= w.scrollWidth - 2);
    const ths = Array.from(w.querySelectorAll('thead th'));
    const wr = w.getBoundingClientRect();
    const hidden = ths.filter((th) => th.getBoundingClientRect().right > wr.right + 2 && th.textContent.trim()).length;
    const hiddenL = ths.filter((th) => !th.classList.contains('dk-sticky-c') && th.getBoundingClientRect().left < wr.left + (c1 ? c1.offsetWidth : 0) - 2 && th.textContent.trim()).length;
    box.querySelector('.dk-tbox__t').textContent = hidden ? `右側還有 ${hidden} 欄，可左右捲動查看` : right < w.scrollWidth - 2 ? '右側還有操作按鈕，可左右捲動查看' : hiddenL ? `左側還有 ${hiddenL} 欄` : '已顯示到最右欄';
  }
  D.enhanceTables = (scope) => {
    (scope || document.getElementById('view') || document).querySelectorAll('.xc-table-wrap').forEach((w) => { if (w.closest('.dk-drawer, .xc-overlay')) return; tableState(tableBox(w), w); });
  };
  let tblRaf = 0;
  const tblLater = () => { cancelAnimationFrame(tblRaf); tblRaf = requestAnimationFrame(() => D.enhanceTables()); };
  window.addEventListener('resize', tblLater);
  function tblInit() {
    const view = document.getElementById('view');
    if (view && window.MutationObserver) new MutationObserver((list) => { if (list.some((m) => m.type === 'childList' && !(m.target.closest && m.target.closest('.dk-tbox__hint')))) tblLater(); }).observe(view, { childList: true, subtree: true });
    tblLater();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', tblInit); else tblInit();

  /* ------------------------------------------------------------ 圖表（SVG） */
  const C = D.chart = {};
  const INK = '#16181D', STONE = '#D9D4CA', BLUE = '#002FA7', GOLD = '#B8975A';
  C.colors = { INK, STONE, BLUE, GOLD };
  /** 直條圖：data [{label, value, nav, highlight, title}] */
  C.bars = (data, opt) => {
    opt = opt || {};
    const W = opt.width || 640, H = opt.height || 220, padL = 44, padB = 28, padT = 22;
    const max = Math.max(1, ...data.map((d) => d.value)) * 1.12;
    const step = (W - padL) / Math.max(1, data.length);
    const bw = Math.min(36, step * 0.52);
    const ticks = niceTicks(max, 3);
    const y = (v) => padT + (H - padT - padB) * (1 - v / ticks.top);
    let s = `<svg class="dk-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(opt.label || '')}">`;
    ticks.values.forEach((t) => { s += `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="dk-grid"/><text x="${padL - 8}" y="${y(t) + 4}" class="dk-axis" text-anchor="end">${e(shortNum(t))}</text>`; });
    data.forEach((d, i) => {
      const x = padL + step * i + (step - bw) / 2, top = y(d.value), h = Math.max(0, H - padB - top);
      const fill = d.highlight ? BLUE : (d.value ? (opt.ink ? INK : STONE) : STONE);
      s += `<g class="dk-bar"${d.nav ? ` data-nav="${e(d.nav)}"` : ''}${d.metric ? ` data-metric="${d.metric}" data-metric-value="${d.value}"` : ''}><rect x="${padL + step * i}" y="${padT}" width="${step}" height="${H - padT - padB}" fill="transparent"/>` +
        `<path d="${barPath(x, top, bw, h)}" fill="${fill}"/>` +
        `<title>${e(d.title || (d.label + '　' + fmt.money(d.value)))}</title>` +
        (d.highlight || opt.labelAll ? `<text x="${x + bw / 2}" y="${top - 7}" text-anchor="middle" class="dk-val">${e(shortNum(d.value))}</text>` : '') +
        `<text x="${x + bw / 2}" y="${H - 8}" text-anchor="middle" class="dk-axis${d.highlight ? ' is-strong' : ''}">${e(d.label)}</text></g>`;
    });
    s += `<line x1="${padL}" x2="${W}" y1="${H - padB}" y2="${H - padB}" class="dk-base"/></svg>`;
    return s;
  };
  /** 成組直條（兩個系列）：data [{label, a, b, nav}] */
  C.pairs = (data, opt) => {
    const W = opt.width || 560, H = opt.height || 200, padL = 44, padB = 28, padT = 16;
    const max = Math.max(1, ...data.map((d) => Math.max(d.a, d.b))) * 1.1;
    const ticks = niceTicks(max, 3);
    const step = (W - padL) / Math.max(1, data.length), bw = Math.min(22, step * 0.26);
    const y = (v) => padT + (H - padT - padB) * (1 - v / ticks.top);
    let s = `<svg class="dk-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${e(opt.label || '')}">`;
    ticks.values.forEach((t) => { s += `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="dk-grid"/><text x="${padL - 8}" y="${y(t) + 4}" class="dk-axis" text-anchor="end">${e(shortNum(t))}</text>`; });
    data.forEach((d, i) => {
      const cx = padL + step * i + step / 2;
      const xa = cx - bw - 1, xb = cx + 1;
      s += `<g class="dk-bar"${d.navA ? ` data-nav="${e(d.navA)}"` : ''}${d.metric ? ` data-metric="${d.metric}" data-metric-value="${d.a}"` : ''}><path d="${barPath(xa, y(d.a), bw, H - padB - y(d.a))}" fill="${INK}"/><title>${e(d.label + '　' + opt.aName + ' ' + fmt.money(d.a))}</title></g>`;
      s += `<g class="dk-bar"${d.navB ? ` data-nav="${e(d.navB)}"` : ''}${d.metric ? ` data-metric="${d.metric}" data-metric-value="${d.b}"` : ''}><path d="${barPath(xb, y(d.b), bw, H - padB - y(d.b))}" fill="${STONE}"/><title>${e(d.label + '　' + opt.bName + ' ' + fmt.money(d.b))}</title></g>`;
      s += `<text x="${cx}" y="${H - 8}" text-anchor="middle" class="dk-axis">${e(d.label)}</text>`;
    });
    s += `<line x1="${padL}" x2="${W}" y1="${H - padB}" y2="${H - padB}" class="dk-base"/></svg>`;
    return s;
  };
  /** 圓環：segs [{label, value, color, nav}] */
  C.donut = (segs, opt) => {
    const R = 74, r = 52, cx = 90, cy = 90, total = segs.reduce((s, x) => s + x.value, 0) || 1;
    let a0 = -Math.PI / 2, out = `<svg class="dk-chart dk-donut" viewBox="0 0 180 180" role="img" aria-label="${e(opt.label || '')}">`;
    if (!segs.some((s) => s.value > 0)) out += `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${STONE}" stroke-width="${R - r}"/>`;
    segs.forEach((sg) => {
      if (!sg.value) return;
      const a1 = a0 + (sg.value / total) * Math.PI * 2 - (segs.filter((x) => x.value).length > 1 ? 0.025 : 0);
      out += `<g class="dk-seg"${sg.nav ? ` data-nav="${e(sg.nav)}"` : ''}${sg.metric ? ` data-metric="${sg.metric}" data-metric-value="${sg.value}"` : ''}><path d="${arc(cx, cy, R, r, a0, Math.max(a0 + 0.001, a1))}" fill="${sg.color}"/><title>${e(sg.label + '　' + D.pct(sg.value / total, 1))}</title></g>`;
      a0 = a0 + (sg.value / total) * Math.PI * 2;
    });
    out += `<text x="${cx}" y="${cy + 2}" text-anchor="middle" class="dk-donut__v">${e(opt.center || '')}</text><text x="${cx}" y="${cy + 22}" text-anchor="middle" class="dk-donut__l">${e(opt.centerLabel || '')}</text></svg>`;
    return out;
  };
  /** 橫條（HTML）：rows [{label, value, max, text, nav, color}] */
  C.hbars = (rows, opt) => `<div class="dk-hbars">${rows.map((r) => {
    const p = r.max > 0 ? Math.max(0, Math.min(1, r.value / r.max)) : 0;
    return `<div class="dk-hbar"${r.nav ? ` data-nav="${e(r.nav)}"` : ''}${r.metric ? ` data-metric="${r.metric}" data-metric-value="${r.value}"` : ''}><span class="dk-hbar__l">${e(r.label)}</span><span class="dk-hbar__track"><span class="dk-hbar__fill" style="width:${(p * 100).toFixed(1)}%;${r.color ? `background:${r.color}` : ''}"></span></span><span class="dk-hbar__v xc-num">${r.text !== undefined ? r.text : fmt.num(r.value)}</span></div>`;
  }).join('')}</div>`;
  /** 堆疊條：segs [{label, value, cls, nav}] */
  C.stack = (segs) => {
    const total = segs.reduce((s, x) => s + x.value, 0);
    return `<div class="dk-stack">${segs.map((s) => s.value ? `<span class="dk-stack__seg ${s.cls || ''}" style="flex:${s.value}"${s.nav ? ` data-nav="${e(s.nav)}"` : ''}${s.metric ? ` data-metric="${s.metric}" data-metric-value="${s.value}"` : ''} title="${e(s.label + ' ' + s.value)}"></span>` : '').join('') || '<span class="dk-stack__seg" style="flex:1"></span>'}</div>`;
  };
  function barPath(x, y, w, h) {
    if (h <= 0) return '';
    const r = Math.min(4, w / 2, h);
    return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
  }
  function arc(cx, cy, R, r, a0, a1) {
    const p = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    const large = a1 - a0 > Math.PI ? 1 : 0;
    const [x0, y0] = p(R, a0), [x1, y1] = p(R, a1), [x2, y2] = p(r, a1), [x3, y3] = p(r, a0);
    return `M${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${r},${r} 0 ${large} 0 ${x3},${y3}Z`;
  }
  function niceTicks(max, n) {
    const raw = max / n, mag = Math.pow(10, Math.floor(Math.log10(raw || 1)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || mag * 10;
    const values = []; for (let v = 0; v <= max + step * 0.01; v += step) values.push(v);
    if (values[values.length - 1] < max) values.push(values[values.length - 1] + step);
    return { values, top: values[values.length - 1] };
  }
  function shortNum(v) {
    if (v >= 10000) { const w = v / 10000; return (w >= 100 ? Math.round(w) : Math.round(w * 10) / 10) + '萬'; }
    return fmt.num(v);
  }
  C.shortNum = shortNum;
})();
