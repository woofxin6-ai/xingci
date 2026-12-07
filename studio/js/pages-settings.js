/*!
 * 規則與設定（desk/js/pages-settings.js）
 *   節點規律設定、產品與價格表、級別與利潤設定、貨款與收款設定、綁定帳號與 LINE
 *   所有修改都寫入 XC.store；前台（同一份資料）即時套用。
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, nav = XC.nav, D = XC.desk, F = D.flow, e = D.e, PR = XC.pricing;
  const saveBar = (act, label) => `<div class="dk-savebar"><button class="xc-btn xc-btn--sm" data-do="${act}">${e(label || '儲存設定')}</button></div>`;
  const num = (v) => (v === '' || v === null || v === undefined) ? null : Math.round(Number(v));
  const field = (label, input, help) => `<label class="xc-field"><span class="xc-label">${e(label)}</span>${input}${help ? `<span class="xc-help">${help}</span>` : ''}</label>`;

  /* ================================================================ 節點規律設定 */
  const RH_SUBS = ['代理叫貨規律', '產品使用規律', '療程與儲值方案', '重要日子提前天數'];
  D.page('/settings/rhythm', (ctx) => {
    const sub = RH_SUBS.indexOf(ctx.query.sub) >= 0 ? ctx.query.sub : RH_SUBS[0];
    const st = S.getSettings(), rh = st.rhythm;
    let body = '';
    if (sub === '代理叫貨規律') {
      body = `<form class="dk-setform xc-card" data-form="rh-agent"><div class="dk-setgrid">
        ${field('出貨後幾天列為下次叫貨日', `<input class="xc-input" type="number" min="1" name="agentOrderIntervalDays" value="${rh.agentOrderIntervalDays}">`, '確認出貨並扣款後自動計算')}
        ${field('提前幾天列入即將到期', `<input class="xc-input" type="number" min="0" name="agentRemindBeforeDays" value="${rh.agentRemindBeforeDays}">`)}
        ${field('未回覆追問次數上限', `<input class="xc-input" type="number" min="1" name="maxUnanswered" value="${rh.maxUnanswered}">`, '達上限後自動暫停追蹤，可由「恢復追蹤」重啟')}
        ${field('活躍天數', `<input class="xc-input" type="number" min="1" name="activeDays" value="${rh.activeDays}">`, '最近一次叫貨距今在這個天數內＝活躍')}
        ${field('放緩天數', `<input class="xc-input" type="number" min="1" name="slowDays" value="${rh.slowDays}">`, '超過活躍天數、在這個天數內＝放緩；再久＝沉睡')}
        ${field('即將賣完天數', `<input class="xc-input" type="number" min="1" name="stockSoonDays" value="${rh.stockSoonDays}">`, '代理銷售情況：預估可賣天數在這個天數內＝即將賣完')}
        ${field('需留意天數', `<input class="xc-input" type="number" min="1" name="stockWatchDays" value="${rh.stockWatchDays}">`, '預估可賣天數在這個天數內＝需留意')}
      </div>${saveBar('rh-agent-save')}</form>`;
    } else if (sub === '產品使用規律') {
      const prods = S.listProducts({ category: '正品' });
      body = `<div class="xc-table-wrap"><table class="xc-table dk-table dk-edit-table" data-form="rh-usage"><thead><tr><th>產品</th><th>規格</th><th>正常使用天數</th><th>回訪最短天數</th><th>回訪最長天數</th><th>預設互動情境</th><th></th></tr></thead><tbody>
        ${rh.productUsage.map((u, i) => `<tr data-i="${i}"><td><select class="xc-select dk-sel-sm" name="productId">${prods.map((p) => `<option value="${e(p.id)}"${p.id === u.productId ? ' selected' : ''}>${e(p.name)}</option>`).join('')}</select></td><td>${D.blank((S.getProduct(u.productId) || {}).spec)}</td>
        <td><input class="xc-input dk-num-input" type="number" min="1" name="normalDays" value="${u.normalDays}"></td><td><input class="xc-input dk-num-input" type="number" min="1" name="revisitMin" value="${u.revisitMin}"></td><td><input class="xc-input dk-num-input" type="number" min="1" name="revisitMax" value="${u.revisitMax}"></td>
        <td><select class="xc-select dk-sel-sm" name="scene">${st.templateScenes.filter((s) => s !== '常見問答' && s !== '限動素材').map((s) => `<option${s === u.scene ? ' selected' : ''}>${e(s)}</option>`).join('')}</select></td><td><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="rh-usage-del" data-i="${i}">移除</button></td></tr>`).join('')}
      </tbody></table></div><div class="dk-savebar"><button class="xc-btn xc-btn--line xc-btn--sm" data-do="rh-usage-add">新增產品規律</button><span class="dk-flex"></span><button class="xc-btn xc-btn--sm" data-do="rh-usage-save">儲存設定</button></div>
      <p class="xc-fine">修改規律只重算未完成的節點，已完成的節點不變。客人回訪日＝最近服務日＋回訪最短天數。</p>`;
    } else if (sub === '療程與儲值方案') {
      body = `<div class="xc-table-wrap"><table class="xc-table dk-table dk-edit-table" data-form="plans"><thead><tr><th>方案名稱</th><th>次數</th><th>金額</th><th>贈送儲值</th><th>剩餘幾次列入提醒</th><th></th></tr></thead><tbody>
        ${st.plans.map((p, i) => `<tr data-i="${i}" data-id="${e(p.id)}"><td><input class="xc-input" name="name" value="${e(p.name)}"></td><td><input class="xc-input dk-num-input" type="number" min="1" name="sessions" value="${p.sessions}"></td><td><input class="xc-input dk-num-input" type="number" min="0" name="amount" value="${p.amount === null ? '' : p.amount}" placeholder="未設定"></td><td><input class="xc-input dk-num-input" type="number" min="0" name="bonus" value="${p.bonus || ''}"></td><td><input class="xc-input dk-num-input" type="number" min="0" name="remindAt" value="${p.remindAt}"></td><td><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="plan-del" data-i="${i}">移除</button></td></tr>`).join('')}
      </tbody></table></div><div class="dk-savebar"><button class="xc-btn xc-btn--line xc-btn--sm" data-do="plan-add">新增方案</button><span class="dk-flex"></span><button class="xc-btn xc-btn--sm" data-do="plan-save">儲存設定</button></div>`;
    } else {
      body = `<form class="dk-setform xc-card" data-form="rh-days"><div class="dk-setgrid">
        ${field('生日提前天數', `<input class="xc-input" type="number" min="0" name="birthday" value="${rh.importantDayLeadDays.birthday}">`)}
        ${field('加入週年提前天數', `<input class="xc-input" type="number" min="0" name="anniversary" value="${rh.importantDayLeadDays.anniversary}">`)}
        ${field('客人回訪日提前天數', `<input class="xc-input" type="number" min="0" name="revisitLeadDays" value="${rh.revisitLeadDays}">`, '回訪日前幾天列入即將到期')}
      </div>${saveBar('rh-days-save')}</form>`;
    }
    return D.head('節點規律設定', '事件發生後依規律算出節點，到期進入今日工作台') + D.tabs(RH_SUBS.map((s) => [s, s]), sub, 'sub') + `<div class="dk-mt">${body}</div>`;
  });
  const formVals = (sel) => { const f = document.querySelector(sel); const o = {}; f.querySelectorAll('[name]').forEach((x) => { o[x.name] = x.type === 'checkbox' ? x.checked : x.value; }); return o; };
  const tableRows = (sel) => Array.from(document.querySelectorAll(sel + ' tbody tr')).map((tr) => { const o = { _i: +tr.dataset.i, _id: tr.dataset.id }; tr.querySelectorAll('[name]').forEach((x) => { o[x.name] = x.value; }); return o; });
  D.on('rh-agent-save', () => {
    const v = formVals('[data-form="rh-agent"]');
    if (num(v.slowDays) <= num(v.activeDays)) return ui.toast('放緩天數需大於活躍天數', { type: 'error' });
    if (num(v.stockWatchDays) < num(v.stockSoonDays)) return ui.toast('需留意天數不可小於即將賣完天數', { type: 'error' });
    ui.act(() => S.updateSettings('rhythm', { agentOrderIntervalDays: num(v.agentOrderIntervalDays), agentRemindBeforeDays: num(v.agentRemindBeforeDays), maxUnanswered: num(v.maxUnanswered),
      activeDays: num(v.activeDays), slowDays: num(v.slowDays), stockSoonDays: num(v.stockSoonDays), stockWatchDays: num(v.stockWatchDays) }), '已儲存設定，未完成的節點已重算');
  });
  D.on('rh-days-save', () => { const v = formVals('[data-form="rh-days"]'); ui.act(() => S.updateSettings('rhythm', { importantDayLeadDays: { birthday: num(v.birthday), anniversary: num(v.anniversary) }, revisitLeadDays: num(v.revisitLeadDays) }), '已儲存設定'); });
  function usageFromTable() { return tableRows('[data-form="rh-usage"]').map((r) => { const p = S.getProduct(r.productId); return { productId: r.productId, name: p ? p.name : r.productId, normalDays: num(r.normalDays), revisitMin: num(r.revisitMin), revisitMax: num(r.revisitMax), scene: r.scene }; }); }
  D.on('rh-usage-save', () => { const list = usageFromTable(); if (list.some((u) => u.revisitMin > u.revisitMax)) return ui.toast('回訪最短天數不可大於最長天數', { type: 'error' }); ui.act(() => S.updateSettings('rhythm', { productUsage: list }), '已儲存設定'); });
  D.on('rh-usage-add', () => { const list = usageFromTable(); const p = S.listProducts({ category: '正品' })[0]; list.push({ productId: p.id, name: p.name, normalDays: 30, revisitMin: 14, revisitMax: 28, scene: '回訪關心' }); S.updateSettings('rhythm', { productUsage: list }); });
  D.on('rh-usage-del', (el) => { const list = usageFromTable().filter((u, i) => i !== +el.dataset.i); if (!list.length) return ui.toast('至少保留一項產品規律', { type: 'error' }); S.updateSettings('rhythm', { productUsage: list }); ui.toast('已移除'); });
  function plansFromTable() { const old = S.getSettings().plans; return tableRows('[data-form="plans"]').map((r) => Object.assign({}, old.find((p) => p.id === r._id) || {}, { id: r._id || 'plan-' + Date.now().toString(36), name: r.name, sessions: num(r.sessions), amount: num(r.amount), bonus: num(r.bonus) || 0, remindAt: num(r.remindAt) })); }
  D.on('plan-save', () => { const list = plansFromTable(); if (list.some((p) => !p.name || !(p.sessions > 0))) return ui.toast('請填寫方案名稱與次數', { type: 'error' }); ui.act(() => S.updateSettings('plans', list), '已儲存設定'); });
  D.on('plan-add', () => { const list = plansFromTable(); list.push({ id: 'plan-' + Date.now().toString(36), name: '新方案', sessions: 10, amount: null, bonus: 0, remindAt: 2 }); S.updateSettings('plans', list); });
  D.on('plan-del', (el) => {
    const list = plansFromTable(); const p = list[+el.dataset.i];
    if (S.listCustomers().some((c) => c.plan === p.id)) return ui.toast('有客人正在使用「' + p.name + '」，不可移除', { type: 'error' });
    S.updateSettings('plans', list.filter((x, i) => i !== +el.dataset.i)); ui.toast('已移除方案');
  });


  /* ================================================================ 商品照片管理（抽屜：/settings/products?photos=品項 id）
   * 上傳（拖放、選檔、手機拍照）→ XC.photos.upload 壓縮（長邊 800px、JPEG 0.82）→ store.addPhoto
   * 替換、刪除、拖曳排序、設為主圖；照片修改不需請示對象（只有改價需要） */
  const dropzone = (key, compact) => `<div class="dk-drop${compact ? ' is-compact' : ''}" data-drop="${key}">
      <div class="dk-drop__icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="1.8"/><path d="M21 16l-5-5-8 8"/><path d="M17 2v5M14.5 4.5h5" stroke="#B8975A"/></svg></div>
      <div class="dk-drop__t">拖放照片到這裡</div>
      <div class="dk-drop__acts">
        <label class="xc-btn xc-btn--sm xc-btn--line">選擇照片<input type="file" accept="image/*" multiple hidden data-file="${key}"></label>
        <label class="xc-btn xc-btn--sm xc-btn--ghost dk-only-touch">拍照上傳<input type="file" accept="image/*" capture="environment" hidden data-file="${key}"></label>
      </div>
      <div class="xc-fine">JPG、PNG、HEIC；自動壓縮為長邊 800px</div>
    </div>`;
  const readFiles = (files) => {
    const list = Array.from(files || []).filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|gif)$/i.test(f.name));
    if (!list.length) { ui.toast('請選擇照片檔案', { type: 'error' }); return Promise.resolve([]); }
    return Promise.all(list.map((f) => XC.photos.upload(f).catch((err) => { ui.toast(err.message, { type: 'error' }); return null; }))).then((r) => r.filter(Boolean));
  };
  function bindDrop(root, key, onFiles) {
    const zone = root.querySelector(`[data-drop="${key}"]`); if (!zone || zone.dataset.bound) return;
    zone.dataset.bound = '1';
    zone.addEventListener('dragover', (ev) => { ev.preventDefault(); zone.classList.add('is-over'); });
    zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
    zone.addEventListener('drop', (ev) => { ev.preventDefault(); zone.classList.remove('is-over'); if (ev.dataTransfer.files.length) onFiles(ev.dataTransfer.files); });
    root.querySelectorAll(`[data-file="${key}"]`).forEach((inp) => inp.addEventListener('change', () => { onFiles(inp.files); inp.value = ''; }));
  }
  const busy = (on) => { const el = document.querySelector('.dk-ph-grid'); if (el) el.classList.toggle('is-busy', on); };
  const addFiles = (id, files) => {
    busy(true);
    return readFiles(files).then((list) => {
      let n = 0;
      list.forEach((ph) => { if (ui.act(() => S.addPhoto(id, ph))) n++; });
      busy(false);
      if (n) ui.toast(`已上傳 ${n} 張照片，前台叫貨頁已更新`);
    });
  };
  function previewCard(p) {
    const tier = S.getSelf().orderTier;
    const price = p.prices[tier] !== null && p.prices[tier] !== undefined ? p.prices[tier] : (PR.TIER_KEYS.map((k) => p.prices[k]).find((v) => v !== null) || null);
    return `<div class="dk-pv"><div class="dk-pv__card">${XC.photos.frame(p, { size: 'card', zoom: true, eager: true })}${p.isNew ? '<span class="dk-pv__flag">新品</span>' : ''}
      <div class="dk-pv__name">${e(p.name)}${p.spec ? `<span>${e(p.spec)}</span>` : ''}</div>
      <div class="dk-pv__price">${e(PR.priceName(tier))} <b>${price === null ? '價格未填' : fmt.money(price)}</b></div>
      <div class="dk-pv__row"><span>小計 —</span><span class="dk-pv__step"><i>−</i><b>0</b><i class="is-ink">+</i></span></div></div>
      <div class="dk-pv__note"><div class="xc-label">前台商品卡預覽</div><p class="xc-fine">叫貨頁顯示主圖；代理點圖可放大，左右切換全部照片。</p>
      <dl class="xc-kv dk-kv-tight"><dt>照片</dt><dd>${(p.photos || []).length ? (p.photos || []).length + ' 張' : '尚未上傳，顯示品牌佔位圖'}</dd><dt>來源</dt><dd>${p.photosEdited ? '後台上傳與編輯' : '預設照片'}</dd></dl></div></div>`;
  }
  function photoDrawer(id) {
    const p = S.getProduct(id);
    if (!p || p.retired) return D.drawer.close(true);
    const photos = p.photos || [];
    const tiles = photos.map((ph, i) => `<div class="dk-ph" data-ph="${e(ph.id)}" data-i="${i}">
        <div class="dk-ph__img" data-photo-zoom="${e(p.id)}" data-photo-index="${i}">${XC.photos.frame(p, { size: 'square', index: i, badge: false })}</div>
        ${i === 0 ? '<span class="dk-ph-main">主圖</span>' : ''}
        <span class="dk-ph__drag" data-drag aria-label="拖曳排序" title="拖曳排序">⋮⋮</span>
        <div class="dk-ph__acts">
          ${i ? `<button type="button" data-do="ph-main" data-id="${e(p.id)}" data-ph="${e(ph.id)}">設為主圖</button>` : ''}
          <label>替換<input type="file" accept="image/*" hidden data-replace="${e(ph.id)}"></label>
          <button type="button" class="is-danger" data-do="ph-del" data-id="${e(p.id)}" data-ph="${e(ph.id)}">刪除</button>
        </div>
      </div>`).join('');
    D.drawer.show('photos:' + id, {
      title: `<div class="xc-label">照片管理</div><div class="dk-drawer__h dk-drawer__h--name">${e(p.name)}</div><div class="xc-row dk-gap-s">${ui.tag(p.category, p.category === '正品' ? 'plain' : 'muted')}${p.parentId ? ui.tag('所屬正品　' + D.productName(p.parentId), 'muted') : ''}</div>`,
      body: previewCard(p) +
        `<section><div class="dk-sec-h"><h3 class="xc-h3">商品照片</h3><span class="xc-fine">第一張為主圖・拖曳調整順序</span></div>
          <div class="dk-ph-grid" data-ph-grid="${e(p.id)}">${tiles}</div>
          ${dropzone('ph', photos.length > 0)}</section>`,
      foot: `${p.photosEdited ? `<button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-do="ph-reset" data-id="${e(p.id)}">還原預設照片</button>` : ''}<span class="dk-flex"></span><button type="button" class="xc-btn xc-btn--sm" data-do="drawer-close">完成</button>`,
      onClose: () => nav.setQuery({ photos: '' })
    });
    const body = document.querySelector('.dk-drawer__body');
    bindDrop(body, 'ph', (files) => addFiles(id, files));
    body.querySelectorAll('[data-replace]').forEach((inp) => inp.addEventListener('change', () => {
      const f = inp.files[0]; if (!f) return;
      busy(true);
      XC.photos.upload(f).then((ph) => { busy(false); if (ui.act(() => S.replacePhoto(id, inp.dataset.replace, ph))) ui.toast('已替換照片'); })
        .catch((err) => { busy(false); ui.toast(err.message, { type: 'error' }); });
    }));
    bindSort(body.querySelector('[data-ph-grid]'), id);
  }
  /* 拖曳排序：滑鼠與手指都可用（pointer events）；放開後一次寫入順序 */
  function bindSort(grid, id) {
    if (!grid) return;
    let drag = null;
    grid.addEventListener('pointerdown', (ev) => {
      const h = ev.target.closest('[data-drag]'); if (!h) return;
      const tile = h.closest('.dk-ph'); ev.preventDefault();
      const r = tile.getBoundingClientRect();
      const ghost = tile.cloneNode(true); ghost.classList.add('dk-ph--ghost');
      Object.assign(ghost.style, { width: r.width + 'px', height: r.height + 'px', left: r.left + 'px', top: r.top + 'px' });
      document.body.appendChild(ghost);
      tile.classList.add('is-dragging');
      drag = { tile, ghost, dx: ev.clientX - r.left, dy: ev.clientY - r.top, moved: false };
      grid.setPointerCapture && grid.setPointerCapture(ev.pointerId);
    });
    grid.addEventListener('pointermove', (ev) => {
      if (!drag) return;
      drag.moved = true;
      drag.ghost.style.left = (ev.clientX - drag.dx) + 'px'; drag.ghost.style.top = (ev.clientY - drag.dy) + 'px';
      const over = Array.from(grid.querySelectorAll('.dk-ph:not(.is-dragging)')).find((t) => { const b = t.getBoundingClientRect(); return ev.clientX > b.left && ev.clientX < b.right && ev.clientY > b.top && ev.clientY < b.bottom; });
      if (over) { const b = over.getBoundingClientRect(); grid.insertBefore(drag.tile, ev.clientX < b.left + b.width / 2 ? over : over.nextSibling); }
    });
    const end = () => {
      if (!drag) return;
      const d = drag; drag = null; d.ghost.remove(); d.tile.classList.remove('is-dragging');
      if (!d.moved) return;
      const ids = Array.from(grid.querySelectorAll('.dk-ph')).map((t) => t.dataset.ph);
      const cur = (S.getProduct(id).photos || []).map((x) => x.id);
      if (ids.join() !== cur.join()) { S.reorderPhotos(id, ids); ui.toast(ids[0] !== cur[0] ? '已更新順序與主圖' : '已更新照片順序'); }
    };
    grid.addEventListener('pointerup', end); grid.addEventListener('pointercancel', end);
  }
  D.on('photos', (el) => nav.setQuery({ photos: el.dataset.id }));
  D.on('ph-main', (el) => ui.act(() => S.setMainPhoto(el.dataset.id, el.dataset.ph), '已設為主圖，前台叫貨頁已更新'));
  D.on('ph-del', (el) => ui.confirm({ title: '刪除照片', message: '刪除後前台不再顯示這張照片。', confirmLabel: '刪除', danger: true })
    .then((ok) => { if (ok) ui.act(() => S.removePhoto(el.dataset.id, el.dataset.ph), '已刪除照片'); }));
  D.on('ph-reset', (el) => ui.confirm({ title: '還原預設照片', message: '後台上傳的照片會移除，改回預設照片。', confirmLabel: '還原', danger: true })
    .then((ok) => { if (ok) ui.act(() => S.resetPhotos(el.dataset.id), '已還原預設照片'); }));

  /* ================================================================ 產品與價格表 */
  const COLS = PR.PRICE_COLUMNS;
  D.onChange('price', (el) => {
    const id = el.dataset.id, col = el.dataset.col, p = S.getProduct(id);
    const raw = el.value.trim();
    /* 價格需為大於 0 的整數；留空＝價格未填。不符時提示並還原儲存格 */
    if (raw !== '' && !(/^\d+$/.test(raw) && Number(raw) > 0)) {
      ui.toast('價格需為大於 0 的整數；留空代表價格未填', { type: 'error' });
      el.value = p.prices[col] === null || p.prices[col] === undefined ? '' : p.prices[col];
      ui.shake(el); return;
    }
    const val = raw === '' ? null : Number(raw);
    if (val === p.prices[col]) return;
    let done = false;
    D.form({ title: '調整價格', cols: 1, intro: `<dl class="xc-kv dk-kv-tight"><dt>商品</dt><dd>${e(p.name)}</dd><dt>價格欄</dt><dd>${e(PR.priceName(col))}</dd><dt>原價</dt><dd class="xc-num">${p.prices[col] === null ? '價格未填' : fmt.money(p.prices[col])}</dd><dt>新價</dt><dd class="xc-num xc-blue">${val === null ? '價格未填' : fmt.money(val)}</dd></dl><p class="xc-fine">只影響之後送出的叫貨單；待確認與待出貨的叫貨單維持原單價。</p>`,
      fields: [{ name: 'askedWho', label: '請示對象', required: true, placeholder: '例：毓婷' }, { name: 'note', label: '備註' }], submitLabel: '確認調整價格',
      onSubmit: (v) => { S.setPrice(id, col, val, { askedWho: v.askedWho, note: v.note }); done = true; ui.toast('已調整價格，前台叫貨頁即時套用'); },
      onClose: () => { if (!done) nav._dispatch(); }   // 取消時還原畫面上的價格
    });
  });
  D.onChange('selfcost', (el) => ui.act(() => S.updateProduct(el.dataset.id, { selfCost: el.value === '' ? null : Math.round(Number(el.value)) }), '已更新本人成本價'));
  D.on('product-add', () => {
    const st = S.getSettings();
    const pending = [];   // 已壓縮、尚未存入的照片
    const paint = (m) => {
      const box = m.body.querySelector('[data-newphotos]'); if (!box) return;
      box.innerHTML = pending.map((ph, i) => `<div class="dk-np__item"><img data-blob-src="${e(ph.src)}" src="${e(XC.photos.src(ph.src))}" alt="">${i === 0 ? '<span class="dk-ph-main">主圖</span>' : ''}<button type="button" class="dk-np__x" data-np-del="${i}" aria-label="移除這張照片">×</button></div>`).join('');
    };
    const m = D.form({ title: '新增產品', wide: true, fields: [
      { name: 'name', label: '商品名稱', required: true }, { name: 'spec', label: '規格', placeholder: '例：5ml' },
      { name: 'category', label: '分類', type: 'select', options: ['正品', '體驗品'] },
      { name: 'basePrice', label: PR.priceName(st.newProductPriceTier), type: 'number', min: 0, required: true, help: '各級價格預設帶入' + PR.priceName(st.newProductPriceTier) + '並標示新品，之後可逐格調整' },
      { html: `<div class="xc-field"><span class="xc-label">商品照片</span>${dropzone('np')}<div class="dk-np" data-newphotos></div><span class="xc-help">第一張為主圖；沒有照片時前台顯示品牌佔位圖</span></div>`, wide: true }
    ], submitLabel: '新增產品', onSubmit: (v) => { S.addProduct({ name: v.name, spec: v.spec || null, category: v.category, basePrice: v.basePrice, photos: pending }); ui.toast('已新增產品，前台叫貨頁已上架'); } });
    bindDrop(m.body, 'np', (files) => readFiles(files).then((list) => { pending.push(...list); paint(m); }));
    m.body.addEventListener('click', (ev) => { const b = ev.target.closest('[data-np-del]'); if (b) { pending.splice(+b.dataset.npDel, 1); paint(m); } });
  });
  D.on('product-more', (el) => {
    const id = el.dataset.id, p = S.getProduct(id);
    D.menu(el, [
      { label: '修改名稱與規格', run: () => D.form({ title: '修改產品', fields: [{ name: 'name', label: '商品名稱', value: p.name, required: true }, { name: 'spec', label: '規格', value: p.spec || '' }, { name: 'category', label: '分類', type: 'select', value: p.category, options: ['正品', '體驗品'] }, { name: 'isNew', label: '標示', type: 'checkbox', checkLabel: '新品', value: p.isNew }], submitLabel: '儲存', onSubmit: (v) => { S.updateProduct(id, { name: v.name, spec: v.spec || null, category: v.category, isNew: v.isNew }); ui.toast('已儲存，歷史叫貨單保留當時品名'); } }) },
      { label: '管理照片', run: () => nav.setQuery({ photos: id }) },
      { label: '查看價格修改紀錄', run: () => nav.go('/settings/products', { tab: 'log', product: id }) },
      p.status === '上架' ? { label: '下架產品', run: () => ui.act(() => S.delistProduct(id), '已下架，前台不再顯示') } : { label: '重新上架', run: () => ui.act(() => S.relistProduct(id), '已重新上架') },
      { label: '刪除產品', danger: true, run: () => ui.confirm({ title: '刪除產品', message: '只有沒有叫貨紀錄的產品可以刪除。', confirmLabel: '刪除', danger: true }).then((ok) => { if (ok) ui.act(() => S.deleteProduct(id), '已刪除產品'); }) }
    ]);
  });
  D.page('/settings/products', (ctx) => {
    const q = ctx.query, tab = q.tab || 'list';
    const all = S.listProducts({});
    const missing = all.filter((p) => S.missingPrices(p.id).length);
    const tabs = D.tabs([['list', '產品價格', all.length], ['log', '價格修改紀錄', S.listPriceLog().length]], tab, 'tab');
    if (tab === 'log') {
      const log = S.listPriceLog(q.product ? { productId: q.product } : {}).slice().reverse();
      return D.head('產品與價格表', '價格只影響之後送出的叫貨單') + tabs +
        (q.product ? `<div class="dk-filterbar"><span class="xc-chip is-active">${e(D.productName(q.product))}</span><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="setq" data-k="product" data-v="">全部商品</button></div>` : '') +
        (log.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table"><thead><tr><th>日期</th><th>商品</th><th>價格欄</th><th class="is-num">原價</th><th class="is-num">新價</th><th>請示對象</th><th>備註</th></tr></thead><tbody>${log.map((l) => `<tr><td class="xc-num">${fmt.datetime(l.date)}</td><td>${e(l.productName)}</td><td>${e(PR.priceName(l.column))}</td><td class="is-num">${l.oldPrice === null ? '價格未填' : fmt.num(l.oldPrice)}</td><td class="is-num dk-strong">${l.newPrice === null ? '價格未填' : fmt.num(l.newPrice)}</td><td>${e(l.askedWho)}</td><td>${D.blank(l.note)}</td></tr>`).join('')}</tbody></table></div>` : D.empty('還沒有價格修改紀錄', '在產品價格表逐格修改價格後，會記錄在這裡'));
    }
    if (q.photos) setTimeout(() => photoDrawer(q.photos), 0); else if (D.drawer.key() && D.drawer.key().indexOf('photos:') === 0) D.drawer.close(true);
    const list = all.filter((p) => (!q.cat || p.category === q.cat) && (!q.missing || S.missingPrices(p.id).length) && (!q.status || p.status === q.status));
    const rows = list.map((p) => {
      const miss = S.missingPrices(p.id);
      return `<tr class="${p.status !== '上架' ? 'is-archived' : ''}">
        <td><div class="dk-prod"><button type="button" class="dk-prod__thumb" data-do="photos" data-id="${e(p.id)}" aria-label="管理 ${e(p.name)} 的照片">${XC.photos.frame(p, { size: 'thumb', badge: false })}</button><div><div class="dk-strong">${e(p.name)}${p.isNew ? ' ' + ui.tag('新品') : ''}</div><div class="xc-fine">${e(p.spec || '')}${p.parentId ? `<span class="dk-parent">所屬正品　${e(D.productName(p.parentId))}</span>` : ''}${miss.length ? `<span class="dk-miss">價格未填 ${miss.length} 欄</span>` : ''}</div><button type="button" class="dk-link-sm" data-do="photos" data-id="${e(p.id)}">管理照片</button>${(p.photos || []).length > 1 ? `<span class="dk-prod__count">${p.photos.length} 張</span>` : ''}</div></div></td>
        <td>${ui.tag(p.category, p.category === '正品' ? 'plain' : 'muted')}</td><td>${ui.tag(p.status)}</td>
        ${COLS.map((c) => (p.closedTiers || []).indexOf(c) >= 0 ? `<td class="is-num"><span class="dk-closed">未開放</span></td>` : `<td class="is-num"><input class="dk-cell${p.prices[c] === null ? ' is-missing' : ''}${c === 'global' ? ' is-ref' : ''}" type="number" min="1" step="1" value="${p.prices[c] === null ? '' : p.prices[c]}" placeholder="${c === 'global' ? '未填' : '價格未填'}" data-change="price" data-id="${e(p.id)}" data-col="${c}" aria-label="${e(p.name)} ${e(PR.priceName(c))}"></td>`).join('')}
        <td class="is-num"><input class="dk-cell" type="number" min="0" value="${p.selfCost === null || p.selfCost === undefined ? '' : p.selfCost}" placeholder="未填" data-change="selfcost" data-id="${e(p.id)}" aria-label="${e(p.name)} 本人成本價"></td>
        <td class="dk-td-act"><button class="xc-btn xc-btn--sm xc-btn--ghost dk-icon-btn" data-do="product-more" data-id="${e(p.id)}" aria-label="更多動作">⋯</button></td></tr>`;
    }).join('');
    return D.head('產品與價格表', `正品 ${all.filter((p) => p.category === '正品').length} 項、體驗品 ${all.filter((p) => p.category === '體驗品').length} 項；各級價格逐品項填寫，不以比例推算`, `<button class="xc-btn xc-btn--sm" data-do="product-add">新增產品</button>`) + tabs +
      `<div class="dk-filterbar">${D.chips([['', '全部'], ['正品', '正品'], ['體驗品', '體驗品']], q.cat || '', 'cat')}${D.chips([['', '全部'], ['上架', '上架'], ['下架', '下架']], q.status || '', 'status')}<button class="xc-chip${q.missing ? ' is-active' : ''}" data-do="setq" data-k="missing" data-v="${q.missing ? '' : '1'}">價格未填 <span class="xc-num dk-chip-n">${missing.length}</span></button></div>` +
      `<p class="xc-fine dk-mt">直接點價格格修改，需填寫請示對象；缺任一級別價格時，該級別代理的前台不顯示此商品。</p>` +
      `<p class="xc-fine">點縮圖或「管理照片」上傳、排序與設定主圖；照片修改即時同步到前台叫貨頁。</p>` +
      (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-price-table"><thead><tr><th>商品名稱</th><th>分類</th><th>上架狀態</th>${COLS.map((c) => `<th class="is-num">${e(PR.priceName(c))}</th>`).join('')}<th class="is-num">本人成本價</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : D.emptyState({ title: '沒有符合篩選的產品', text: [q.cat && '分類「' + e(q.cat) + '」', q.status && '上架狀態「' + e(q.status) + '」', q.missing && '價格未填'].filter(Boolean).join('＋') + '目前沒有產品', actions: [{ label: '清除篩選', keys: 'cat,status,missing' }] }));
  });

  /* ================================================================ 級別與利潤設定 */
  const SAMPLE = [{ productId: 'p-exosome', qty: 10 }];
  function sampleQuote(tierKey, rules) {
    return PR.quote({ tierKey, items: SAMPLE, products: S.listProducts({}), rules, trialDeducted: S.getSettings().balance.trialDeducted });
  }
  D.onChange('rr', (el) => {
    const patch = {}; const k = el.dataset.f;
    patch[k] = k === 'threshold' || k === 'minOrder' ? (el.value === '' ? (k === 'minOrder' ? null : 0) : Math.round(Number(el.value))) : el.value;
    ui.act(() => S.updateReplenishRule(el.dataset.tier, patch), '已更新補貨計價規則，前台叫貨頁即時套用');
  });
  D.onChange('pr', (el) => {
    const patch = {}; const k = el.dataset.f;
    patch[k] = k === 'rate' ? Math.max(0, Number(el.value) || 0) / 100 : el.value;
    ui.act(() => S.updateProfitRule(el.dataset.tier, patch), '已更新利潤規則，之後出貨的叫貨單套用');
  });
  D.onChange('tier-entry', (el) => { const tiers = S.getSettings().tiers.map((t) => t.key === el.dataset.tier ? Object.assign({}, t, { entryThreshold: Math.round(Number(el.value) || 0) }) : t); ui.act(() => S.updateSettings('tiers', tiers), '已更新入代金額預設值'); });
  D.onChange('self', (el) => { const p = {}; p[el.dataset.f] = el.value; ui.act(() => S.updateSelf(p), '已更新本人設定'); });
  D.onChange('bonus', (el) => ui.act(() => S.updateSettings('partnerBonusPerReferral', Math.round(Number(el.value) || 0)), '已更新合作夥伴分潤'));
  D.onChange('newtier', (el) => ui.act(() => S.updateSettings('newProductPriceTier', el.value), '已更新新品價格級別'));
  D.page('/settings/tiers', () => {
    const st = S.getSettings(), self = S.getSelf(), agents = S.listAgents({ relation: '直屬' });
    const rr = st.replenishRules;
    const sampleP = S.getProduct('p-exosome');
    const replRows = st.tiers.map((t) => {
      const r = rr[t.key], qt = sampleQuote(t.key, rr);
      return `<tr><td class="dk-strong">${e(t.name)}</td>
        <td><input class="xc-input dk-num-input" type="number" min="0" step="1000" value="${r.threshold}" data-change="rr" data-tier="${t.key}" data-f="threshold" aria-label="${e(t.name)} 保級門檻"></td>
        <td><select class="xc-select dk-sel-sm" data-change="rr" data-tier="${t.key}" data-f="below">${Object.keys(PR.BELOW_MODES).map((k) => `<option value="${k}"${k === r.below ? ' selected' : ''}>${e(PR.BELOW_MODES[k])}</option>`).join('')}</select></td>
        <td><select class="xc-select dk-sel-sm" data-change="rr" data-tier="${t.key}" data-f="fallbackTier"${r.below !== 'fallback' ? ' disabled' : ''}>${PR.PRICE_COLUMNS.map((c) => `<option value="${c}"${c === r.fallbackTier ? ' selected' : ''}>${e(PR.priceName(c))}</option>`).join('')}</select></td>
        <td><input class="xc-input dk-num-input" type="number" min="0" value="${r.minOrder === null ? '' : r.minOrder}" placeholder="不限制" data-change="rr" data-tier="${t.key}" data-f="minOrder" aria-label="${e(t.name)} 最低叫貨金額"></td>
        <td class="dk-quote">${qt.canSubmit || qt.blockers.every((b) => b.code !== 'unavailable') ? `<span class="xc-tag xc-tag--${qt.protected ? 'gold' : qt.mode === 'block' ? 'danger' : 'warn'}">${e(qt.mode === 'block' ? '不可送出' : qt.label)}</span><span class="xc-num">${fmt.money(qt.total)}</span>` : '<span class="dk-closed">未開放</span>'}</td></tr>`;
    }).join('');
    const profRows = st.tiers.map((t) => {
      const r = st.profitRules[t.key];
      return `<tr><td class="dk-strong">${e(t.name)}</td><td>${ui.tag(t.key === self.orderTier ? '同級' : '跨級', 'plain')}</td>
        <td><select class="xc-select dk-sel-sm" data-change="pr" data-tier="${t.key}" data-f="method"><option value="ratio"${r.method === 'ratio' ? ' selected' : ''}>依比例</option><option value="spread"${r.method === 'spread' ? ' selected' : ''}>依價差</option><option value="both"${r.method === 'both' ? ' selected' : ''}>比例加價差</option></select></td>
        <td><span class="dk-pct"><input class="xc-input dk-num-input" type="number" min="0" step="0.5" value="${+(r.rate * 100).toFixed(2)}" data-change="pr" data-tier="${t.key}" data-f="rate" aria-label="${e(t.name)} 利潤率"><span>%</span></span></td>
        <td><select class="xc-select dk-sel-sm" data-change="pr" data-tier="${t.key}" data-f="base"><option value="all"${r.base === 'all' ? ' selected' : ''}>含體驗品</option><option value="main"${r.base === 'main' ? ' selected' : ''}>僅正品</option></select></td>
        <td><select class="xc-select dk-sel-sm" data-change="pr" data-tier="${t.key}" data-f="rounding"><option value="none"${r.rounding === 'none' ? ' selected' : ''}>不取整</option><option value="ten"${r.rounding === 'ten' ? ' selected' : ''}>取至十位</option><option value="hundred"${r.rounding === 'hundred' ? ' selected' : ''}>取至百位</option></select></td></tr>`;
    }).join('');
    return D.head('級別與利潤設定', '修改後立即影響前台計價；已送出的叫貨單維持送出當時的計價') +
      `<section class="xc-section"><div class="xc-section__head"><h2 class="xc-h2">補貨計價規則</h2><span class="xc-meta">整張叫貨單混搭合計（以本身級別價計、含體驗品）達門檻即保級</span></div>
        <div class="xc-table-wrap"><table class="xc-table dk-table dk-edit-table"><thead><tr><th>叫貨級別</th><th>保級門檻</th><th>未滿時處理</th><th>指定級別</th><th>最低叫貨金額</th><th>計價試算：${e(sampleP ? sampleP.name : '')} 10 瓶</th></tr></thead><tbody>${replRows}</tbody></table></div>
        <p class="xc-fine dk-mt">未滿改用指定級別價時，逐品項取本身級別價與指定級別價較高者；指定級別沒有價格的品項沿用本身級別價。</p></section>` +
      `<section class="xc-section"><div class="xc-section__head"><h2 class="xc-h2">叫貨級別</h2><span class="xc-meta">級別決定單價與利潤規則</span></div>
        <div class="xc-table-wrap"><table class="xc-table dk-table dk-edit-table"><thead><tr><th>級別名稱</th><th>入代金額預設值</th><th>對應價格欄</th><th class="is-num">目前人數</th></tr></thead><tbody>${st.tiers.map((t) => `<tr data-nav="${e(nav.href('/agents', { relation: '直屬', tier: t.key }))}"><td class="dk-strong">${e(t.name)}</td><td><input class="xc-input dk-num-input" type="number" min="0" value="${t.entryThreshold}" data-change="tier-entry" data-tier="${t.key}"></td><td>${e(PR.priceName(t.key))}</td><td class="is-num">${agents.filter((a) => a.orderTier === t.key).length}</td></tr>`).join('')}</tbody></table></div></section>` +
      `<section class="xc-section"><div class="xc-section__head"><h2 class="xc-h2">利潤規則</h2><span class="xc-meta">確認出貨並扣款時計算並鎖定，之後不隨規則變動</span></div>
        <div class="xc-table-wrap"><table class="xc-table dk-table dk-edit-table"><thead><tr><th>代理叫貨級別</th><th>與本人關係</th><th>計算方式</th><th>利潤率</th><th>計算基數</th><th>取整方式</th></tr></thead><tbody>${profRows}</tbody></table></div>
        <p class="xc-fine dk-mt">依比例：計算基數 × 利潤率；依價差：Σ（代理單價 − 本人成本價）× 數量，本人成本價在產品與價格表填寫。</p></section>` +
      `<div class="dk-two xc-section">
        <section class="xc-card"><h2 class="xc-h2">本人設定</h2><div class="dk-setgrid dk-mt">
          ${field('本人叫貨級別', `<select class="xc-select" data-change="self" data-f="orderTier">${st.tiers.map((t) => `<option value="${t.key}"${t.key === self.orderTier ? ' selected' : ''}>${e(t.name)}</option>`).join('')}</select>`, '決定利潤規則的同級或跨級')}
          ${field('本人領導人層級', `<select class="xc-select" data-change="self" data-f="leaderTier">${st.leaderTiers.map((t) => `<option${t.name === self.leaderTier ? ' selected' : ''}>${e(t.name)}</option>`).join('')}</select>`, '僅作標示，不參與計算')}
          ${field('上線', `<div class="dk-static">${e(self.upline)}（${e(self.uplineLeaderTier)}）</div>`)}
          ${field('新品價格級別', `<select class="xc-select" data-change="newtier">${PR.PRICE_COLUMNS.map((c) => `<option value="${c}"${c === st.newProductPriceTier ? ' selected' : ''}>${e(PR.priceName(c))}</option>`).join('')}</select>`, '新增產品時各級價格預設帶入此價')}
        </div></section>
        <section class="xc-card"><h2 class="xc-h2">領導人層級與分潤</h2>
          <ul class="dk-list dk-mt">${st.leaderTiers.map((t) => `<li><span class="dk-strong">${e(t.name)}</span><span class="xc-fine">${e(t.condition)}</span><span></span><span></span></li>`).join('')}</ul>
          <div class="dk-mt">${field('合作夥伴分潤（每介紹 1 位）', `<input class="xc-input" type="number" min="0" value="${st.partnerBonusPerReferral}" data-change="bonus">`)}</div>
        </section></div>`;
  });

  /* ================================================================ 貨款與收款設定 */
  D.on('pay-save', () => {
    const v = formVals('[data-form="balance"]');
    ui.act(() => S.updateSettings('balance', { insufficient: v.insufficient, lowThreshold: num(v.lowThreshold), trialDeducted: v.trialDeducted }), '已儲存貨款規則');
  });
  /* 運費設定：只影響之後送出的叫貨單（叫貨單送出時鎖定運費） */
  const shipRuleText = (sh) => !sh.enabled ? '目前不收運費，叫貨單不列運費' :
    '每張叫貨單運費 ' + fmt.money(sh.fee) + (sh.freeThreshold ? '，貨品小計滿 ' + fmt.money(sh.freeThreshold) + ' 免運' : '，不設滿額免運') + '；' + (sh.fromBalance ? '運費與貨品一起從貨款預扣、出貨扣款' : '運費只記錄在叫貨單，不從貨款扣');
  D.on('ship-save', () => {
    const v = formVals('[data-form="ship"]');
    ui.act(() => S.updateShipping({ enabled: v.enabled, fee: v.fee === '' ? 0 : Number(v.fee), freeThreshold: v.freeThreshold === '' ? null : Number(v.freeThreshold), fromBalance: v.fromBalance }), '已儲存運費設定，之後送出的叫貨單依新設定計算');
  });
  D.onChange('ship-preview', () => {
    const v = formVals('[data-form="ship"]'), el = document.querySelector('[data-ship-rule]');
    const f = document.querySelector('[data-form="ship"]'); if (f) f.classList.toggle('is-off', !v.enabled);
    if (el) el.textContent = shipRuleText({ enabled: v.enabled, fee: Math.max(0, Math.round(Number(v.fee) || 0)), freeThreshold: Number(v.freeThreshold) > 0 ? Math.round(Number(v.freeThreshold)) : null, fromBalance: v.fromBalance });
  });
  D.on('recv-save', () => {
    const v = formVals('[data-form="recv"]');
    const opts = String(v.topUpOptions).split(/[,，\s]+/).map((x) => Math.round(Number(x))).filter((x) => x > 0);
    ui.act(() => S.updateSettings('receiving', { bankName: v.bankName, accountName: v.accountName, accountNo: v.accountNo, topUpOptions: opts }), '已儲存收款設定，前台回報加值頁即時更新');
  });
  D.page('/settings/payment', () => {
    const st = S.getSettings(), b = st.balance, r = st.receiving, sh = st.shipping;
    const tog = (name, on, label) => `<label class="dk-switch"><input type="checkbox" name="${name}"${on ? ' checked' : ''}><span></span>${e(label)}</label>`;
    return D.head('貨款與收款設定', '貨款規則影響前台叫貨的送出判斷；收款帳戶顯示在前台回報加值頁') +
      `<div class="dk-two"><form class="xc-card dk-setform" data-form="balance"><h2 class="xc-h2">貨款規則</h2><div class="dk-setgrid dk-mt">
        ${field('餘額不足處理', `<select class="xc-select" name="insufficient"><option value="block"${b.insufficient === 'block' ? ' selected' : ''}>不可送出，提示前往加值</option></select>`)}
        ${field('貨款偏低門檻', `<input class="xc-input" type="number" min="0" name="lowThreshold" value="${b.lowThreshold}">`, '可用貨款低於此金額列入「貨款偏低」')}
        ${field('體驗品是否扣款', tog('trialDeducted', b.trialDeducted, '體驗品從貨款扣款'))}
      </div>${saveBar('pay-save')}</form>
      <form class="xc-card dk-setform" data-form="recv"><h2 class="xc-h2">收款設定</h2><div class="dk-setgrid dk-mt">
        ${field('收款銀行', `<input class="xc-input" name="bankName" value="${e(r.bankName)}" placeholder="例：中國信託 822">`)}
        ${field('戶名', `<input class="xc-input" name="accountName" value="${e(r.accountName)}">`)}
        ${field('帳號', `<input class="xc-input xc-num" name="accountNo" value="${e(r.accountNo)}" inputmode="numeric">`, r.accountNo ? '' : '尚未填寫，前台回報加值頁會提示代理向星慈索取')}
        ${field('前台加值金額選項', `<input class="xc-input" name="topUpOptions" value="${e(r.topUpOptions.join(', '))}">`, '以逗號分隔，前台另有自訂金額')}
      </div>${saveBar('recv-save')}</form></div>
      <form class="xc-card dk-setform dk-shipform${sh.enabled ? '' : ' is-off'}" data-form="ship"><div class="xc-section__head"><h2 class="xc-h2">運費設定</h2><span class="xc-meta">運費不計入保級門檻、業績與利潤；叫貨單送出時鎖定，之後改設定不影響已送出的單</span></div>
        <div class="dk-setgrid dk-mt">
        ${field('收取運費', `<label class="dk-switch"><input type="checkbox" name="enabled" data-change="ship-preview"${sh.enabled ? ' checked' : ''}><span></span>叫貨單加收運費</label>`)}
        ${field('運費金額', `<input class="xc-input xc-num" type="number" min="0" step="1" name="fee" value="${sh.fee}" data-change="ship-preview" inputmode="numeric">`, '每張叫貨單的運費，0 以上的整數')}
        ${field('滿額免運門檻', `<input class="xc-input xc-num" type="number" min="1" step="1" name="freeThreshold" value="${sh.freeThreshold === null || sh.freeThreshold === undefined ? '' : sh.freeThreshold}" placeholder="空白代表不免運" data-change="ship-preview" inputmode="numeric">`, '選填；貨品小計達此金額免運，例如 30000')}
        ${field('運費從貨款扣除', `<label class="dk-switch"><input type="checkbox" name="fromBalance" data-change="ship-preview"${sh.fromBalance !== false ? ' checked' : ''}><span></span>運費從貨款預扣與扣款</label>`, '關閉時叫貨單只記錄運費，不從貨款扣')}
        </div>
        <div class="dk-shiprule"><span class="xc-label">目前規則</span><span data-ship-rule>${e(shipRuleText(sh))}</span></div>
        ${saveBar('ship-save', '儲存運費設定')}</form>`;
  });

  /* ================================================================ 綁定帳號與 LINE */
  const ACC_SUBS = ['前台登入帳號', '待配對 LINE 好友', '官方 LINE 方案', '來源管道選項', '串接狀態'];
  /* 官方 LINE 方案：變更即儲存 */
  D.onChange('lineplan', (el) => { const p = {}; p[el.dataset.f] = el.type === 'checkbox' ? el.checked : el.value; ui.act(() => S.updateLinePlan(p), '已儲存官方 LINE 方案'); });
  D.on('line-refresh', (el) => { el.disabled = true; S.refreshLineQuota().then((q) => { ui.toast(q.source === 'api' ? '已取得官方 LINE 本月額度' : '尚未串接官方 LINE，維持依系統紀錄計算'); nav._dispatch(); }); });
  D.on('ga-edit', (el) => {
    const a = S.getAgent(el.dataset.id);
    D.form({ title: a.googleAccount ? '修改 Google 帳號' : '新增 Google 帳號', cols: 1, intro: `<p class="dk-p">${e(a.name)} 用這個 Google 帳號登入叫貨專區；修改後立即改變登入權限。</p>`,
      fields: [{ name: 'g', label: 'Google 帳號', type: 'email', value: a.googleAccount || '', required: true, placeholder: 'name@gmail.com' }], submitLabel: '儲存',
      onSubmit: (v) => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.g)) throw new XC.StoreError('invalid', 'Google 帳號格式不正確'); S.updateAgent(a.id, { googleAccount: v.g }); ui.toast('已儲存，' + a.name + ' 可登入叫貨專區'); } });
  });
  /* 新增前台登入帳號：選擇尚未設定的直屬代理並填入 Google 帳號（叫貨專區確認版登入視窗「前往後台開通帳號」也開這個視窗） */
  const gaAdd = () => {
    const cands = S.listAgents({ relation: '直屬' }).filter((a) => a.status === 'active' && !(a.googleAccount && String(a.googleAccount).trim()));
    if (!cands.length) return ui.toast('所有直屬代理都已設定登入帳號；要更換請按該代理的「修改」');
    D.form({ title: '新增前台登入帳號', cols: 1, intro: '<p class="dk-p">選擇直屬代理並填入對方的 Google 帳號，儲存後即可用這個帳號登入叫貨專區。</p>',
      fields: [{ name: 'id', label: '直屬代理', type: 'select', required: true, options: cands.map((a) => [a.id, a.name + '（' + S.tierName(a.orderTier) + '）']) },
        { name: 'g', label: 'Google 帳號', type: 'email', required: true, placeholder: 'name@gmail.com' }], submitLabel: '開通登入帳號',
      onSubmit: (v) => { if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.g)) throw new XC.StoreError('invalid', 'Google 帳號格式不正確'); const a = S.getAgent(v.id); S.updateAgent(v.id, { googleAccount: v.g }); ui.toast('已開通，' + a.name + ' 可登入叫貨專區'); } });
  };
  D.on('ga-add', () => gaAdd());
  D.on('ga-remove', (el) => { const a = S.getAgent(el.dataset.id); ui.confirm({ title: '移除登入帳號', message: '移除後 ' + a.name + ' 無法再登入叫貨專區，資料保留。', confirmLabel: '移除登入帳號', danger: true }).then((ok) => { if (ok) ui.act(() => S.updateAgent(a.id, { googleAccount: null }), '已移除登入帳號'); }); });
  D.on('src-add', () => { const inp = document.querySelector('[data-src-new]'); const v = inp && inp.value.trim(); if (!v) { ui.toast('請輸入來源管道名稱', { type: 'error' }); if (inp) { inp.focus(); ui.shake(inp); } return; } const list = S.getSettings().sourceChannels; if (list.indexOf(v) >= 0) return ui.toast('已有這個來源管道', { type: 'error' }); ui.act(() => S.updateSettings('sourceChannels', list.concat([v])), '已新增來源管道'); });
  D.on('src-del', (el) => { const v = el.dataset.v; const used = S.listAgents({ includeArchived: true }).some((a) => a.source === v) || S.listCustomers().some((c) => c.source === v); if (used) return ui.toast('「' + v + '」有名單正在使用，不可移除', { type: 'error' }); ui.act(() => S.updateSettings('sourceChannels', S.getSettings().sourceChannels.filter((x) => x !== v)), '已移除'); });
  /* 串接狀態：照片空間用量（非同步讀取，原地填入） */
  function paintUsage() {
    if (!XC.blobs || !document.querySelector('[data-usage]')) return;
    XC.blobs.usage().then((u) => {
      const set = (k, v) => { const el = document.querySelector('[data-usage-' + k + ']'); if (el) el.textContent = v; };
      set('backend', u.label);
      set('blobs', u.count + ' 張，' + fmt.num(Math.round(u.bytes / 1024)) + ' KB');
      set('quota', u.quota ? fmt.num(Math.round((u.quota - (u.used || 0)) / 1048576)) + ' MB' : '瀏覽器未提供');
    }).catch(() => { /* */ });
  }
  /* 從後台開啟某位代理的叫貨專區（校長確認用）：只限前台登入帳號名單內的代理，不經網址參數 */
  D.on('friend-pair', (el) => {
    const row = el.closest('[data-friend]'), v = row && row.querySelector('[data-friend-target]').value;
    if (!v) return ui.toast('請先選擇配對對象', { type: 'error' });
    const [type, id] = v.split(':'), who = type === 'self' ? '星慈本人' : (D.person(type, id) || {}).nickname || (D.person(type, id) || {}).name;
    ui.act(() => S.pairLineFriend(el.dataset.uid, { type, id }), '已配對到 ' + who);
  });
  D.on('open-front', (el) => {
    const r = ui.act(() => XC.session.handoff(el.dataset.id));
    if (r !== null) window.open('../order/index.html#/shop', '_blank', 'noopener');
  });
  D.page('/settings/accounts', (ctx) => {
    const sub = ACC_SUBS.indexOf(ctx.query.sub) >= 0 ? ctx.query.sub : ACC_SUBS[0];
    let body;
    if (sub === '前台登入帳號') {
      const ag = S.listAgents({ relation: '直屬' });
      const isConf = (g) => !!(g && S.isConfirmAccount && S.isConfirmAccount(g));
      const fromOrder = ctx.query.from === 'order' && !(XC.gas && XC.gas.active);
      /* 叫貨專區確認版登入視窗「前往後台開通帳號」：帶 add=1 進來直接開啟新增視窗（只開一次） */
      if (ctx.query.add === '1') setTimeout(() => { nav.setQuery({ add: null }); setTimeout(gaAdd, 0); }, 0);
      body = `<div class="xc-table-wrap"><table class="xc-table dk-table"><thead><tr><th>代理</th><th>Google 帳號</th><th>登入狀態</th><th>官方 LINE</th><th></th></tr></thead><tbody>${ag.map((a) => `<tr><td>${D.avatarName(a.name, e(S.tierName(a.orderTier)), D.profileHref('agent', a.id))}</td><td>${D.blank(a.googleAccount)}${isConf(a.googleAccount) ? ' ' + ui.tag('確認版帳號', 'gold') : ''}</td><td>${a.googleAccount && a.status === 'active' ? ui.tag('可登入', 'ok') : a.googleAccount ? ui.tag('已封存', 'muted') : ui.tag('未設定', 'muted')}</td><td>${D.lineTag(a)}</td>
        <td class="dk-td-act"><button class="xc-btn xc-btn--sm ${a.googleAccount ? 'xc-btn--ghost' : ''}" data-do="ga-edit" data-id="${e(a.id)}">${a.googleAccount ? '修改' : '新增 Google 帳號'}</button>${a.googleAccount ? `<button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="ga-remove" data-id="${e(a.id)}">移除登入帳號</button>` : ''}${a.googleAccount && a.status === 'active' && !(XC.gas && XC.gas.active) ? `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="open-front" data-id="${e(a.id)}">開啟叫貨專區</button>` : ''}</td></tr>`).join('')}</tbody></table></div>
        <p class="xc-fine dk-mt">只有這裡已填 Google 帳號、未封存的直屬代理可以登入叫貨專區；同一個 Google 帳號不可重複；下層代理僅紀錄，沒有前台登入。</p>${ag.some((a) => isConf(a.googleAccount)) ? '<p class="xc-fine">「確認版帳號」（代理代號@confirm.local）是確認版叫貨專區快速開通建立的帳號，只存在這台裝置，正式部署不會帶入。</p>' : ''}`;
      body = `<div class="xc-row xc-row--between" style="margin-bottom:12px;gap:12px">${fromOrder ? `<span class="xc-fine">開通後回到叫貨專區，按「以 Google 帳號登入」選擇帳號即可登入。</span><a class="xc-btn xc-btn--sm xc-btn--line" href="${e(nav.href('/login', null, 'order'))}" data-back-order>回叫貨專區登入</a>` : '<span></span>'}<button class="xc-btn xc-btn--sm" data-do="ga-add">新增登入帳號</button></div>` + body;
    } else if (sub === '待配對 LINE 好友') {
      const people = S.listAgents({ relation: '直屬' }).map((a) => ['agent', a]).concat(S.listCustomers().map((c) => ['customer', c]));
      const unbound = people.filter(([, p]) => !(p.line && p.line.bound)), bound = people.filter(([, p]) => p.line && p.line.bound);
      const friends = S.listLineFriends ? S.listLineFriends({ status: '待配對' }) : [];
      const remote = !!(XC.gas && XC.gas.active), selfLine = S.getSelf().line || {};
      /* 待配對好友：官方 LINE 的 webhook 收到加好友或訊息時寫入；選擇對象後配對 */
      const opts = `<option value="">選擇配對對象</option><option value="self:self">星慈本人（接收新叫貨、付款回報通知）</option>` +
        unbound.map(([t, p]) => `<option value="${t}:${e(p.id)}">${e(p.nickname || p.name)}（${t === 'agent' ? '直屬代理' : '客人'}）</option>`).join('');
      const pendingHtml = friends.length
        ? `<section class="dk-sec"><header class="dk-sec__head"><h2 class="xc-h2">新加入的 LINE 好友</h2><span class="xc-meta">${friends.length} 位待配對</span></header>
          <div class="xc-table-wrap"><table class="xc-table dk-table"><thead><tr><th>LINE 名稱</th><th>加入時間</th><th>最近訊息</th><th>配對對象</th><th></th></tr></thead><tbody>${friends.map((f) => `<tr data-friend="${e(f.userId)}">
            <td>${D.avatarName(f.displayName || 'LINE 好友', '', null)}</td><td class="xc-num">${f.followedAt ? fmt.datetime(f.followedAt) : '—'}</td>
            <td><span class="xc-fine">${e(f.lastMessage || '—')}</span></td><td><select class="xc-select" data-friend-target aria-label="配對對象">${opts}</select></td>
            <td class="dk-td-act"><button class="xc-btn xc-btn--sm xc-btn--line" data-do="friend-pair" data-uid="${e(f.userId)}">配對到此人</button></td></tr>`).join('')}</tbody></table></div></section>`
        : `<section class="xc-card dk-empty-card">${D.empty('目前沒有待配對的 LINE 好友', remote ? '請對方用手機加入官方 LINE 好友，或傳一則訊息給官方帳號，名單就會出現在這裡；按「配對到此人」即可綁定。' : '官方 LINE 串接後，新加入的好友會出現在這裡，按「配對到此人」即可綁定。也可以直接在下方名單手動配對。')}</section>`;
      const selfHtml = remote ? `<section class="xc-card dk-mt"><div class="xc-row xc-row--between"><div><div class="xc-h3">星慈本人的 LINE</div><div class="xc-fine">新叫貨、新付款回報、補貨加值需求與測試訊息會傳到這裡</div></div>${selfLine.bound ? ui.tag('已配對 ' + (selfLine.displayName || ''), 'ok') + `<button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="unpair" data-pt="self" data-pid="self">解除綁定</button>` : ui.tag('尚未配對', 'warn')}</div></section>` : '';
      body = pendingHtml + selfHtml + `
        <div class="dk-two xc-section"><section class="dk-sec"><header class="dk-sec__head"><h2 class="xc-h2">尚未綁定</h2><span class="xc-meta">${unbound.length} 位</span></header><ul class="dk-list">${unbound.map(([t, p]) => `<li><span>${D.avatarName(p.nickname || p.name, t === 'agent' ? '代理' : '客人', D.profileHref(t, p.id))}</span><span></span><span></span><button class="xc-btn xc-btn--sm xc-btn--line" data-do="pair" data-pt="${t}" data-pid="${e(p.id)}">配對到此人</button></li>`).join('')}</ul></section>
        <section class="dk-sec"><header class="dk-sec__head"><h2 class="xc-h2">已綁定</h2><span class="xc-meta">${bound.length} 位</span></header><ul class="dk-list">${bound.map(([t, p]) => `<li><span>${D.avatarName(p.nickname || p.name, e((p.line && p.line.displayName) || ''), D.profileHref(t, p.id))}</span><span></span><span></span><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="unpair" data-pt="${t}" data-pid="${e(p.id)}">解除綁定</button></li>`).join('')}</ul></section></div>`;
    } else if (sub === '官方 LINE 方案') {
      const lp = S.getSettings().linePlan || {}, q = S.lineQuota();
      const lvName = { ok: '充足', low: '偏低', critical: '即將用完', out: '已用完', unset: '未設定上限' }[q.level];
      body = `<section class="xc-card dk-lineplan"><div class="xc-section__head"><h2 class="xc-h2">方案設定</h2><span class="xc-meta">依官方 LINE 的實際方案填寫；變更即儲存，頂端額度與發送前提醒立即套用</span></div>
          <div class="dk-setgrid dk-mt">
            <div class="xc-field"><label class="xc-label" for="lp-name">方案名稱</label><input id="lp-name" class="xc-input" value="${e(lp.name || '')}" placeholder="例：輕用量" data-change="lineplan" data-f="name"></div>
            <div class="xc-field"><label class="xc-label" for="lp-limit">每月免費則數上限</label><input id="lp-limit" class="xc-input dk-num-input" type="number" min="0" step="1" value="${lp.monthlyLimit === null || lp.monthlyLimit === undefined ? '' : lp.monthlyLimit}" placeholder="未設定" data-change="lineplan" data-f="monthlyLimit"><span class="xc-help">空白＝未設定上限，只統計已發送則數</span></div>
            <div class="xc-field"><span class="xc-label">超量加購</span><label class="dk-switch"><input type="checkbox" data-change="lineplan" data-f="allowOverage"${lp.allowOverage ? ' checked' : ''}><span></span>允許超過上限後繼續發送</label><span class="xc-help">關閉時，額度用完會擋下官方 LINE 發送，改用「複製訊息並開啟聊天」</span></div>
          </div></section>
        <section class="xc-card dk-mt"><div class="xc-row xc-row--between"><h2 class="xc-h2">本月用量</h2>${ui.tag(lvName, q.level === 'ok' ? 'ok' : q.level === 'low' ? 'warn' : q.level === 'unset' ? 'muted' : 'danger')}</div>
          <dl class="dk-dl dk-dl--4 dk-mt"><div><dt>計算期間</dt><dd class="xc-num">${fmt.date(q.month.from)} – ${fmt.date(q.month.to)}</dd></div><div><dt>已發送</dt><dd class="xc-num">${fmt.num(q.used)} 則</dd></div><div><dt>每月上限</dt><dd class="xc-num">${q.limit === null ? '未設定' : fmt.num(q.limit) + ' 則'}${q.limitFrom === 'api' ? '<span class="dk-dim">　官方 LINE 設定</span>' : ''}</dd></div><div><dt>剩餘</dt><dd class="xc-num">${q.limit === null ? '—' : fmt.num(q.remaining) + ' 則'}${q.over ? `<span class="dk-dim">　超量 ${q.over} 則</span>` : ''}</dd></div></dl>
          ${q.limit === null ? '' : ui.meter(q.remaining, q.limit, { status: q.level === 'ok' ? '' : q.level === 'low' ? '偏低' : '用完' })}
          <div class="xc-row xc-row--between dk-mt"><span class="xc-fine">${q.source === 'api' ? '數字來源：官方 LINE，更新於 ' + fmt.datetime(q.updatedAt) + '；之後由本系統送出的推播即時累加' : '數字來源：依系統紀錄（官方 LINE 自動通知、一鍵發送、批次發送中已送出者；不含複製訊息、發送失敗、未綁定）'}</span>
          <span class="xc-row"><a class="xc-btn xc-btn--sm xc-btn--ghost" href="${e(nav.href('/messages', { push: '1', from: q.month.from, to: q.month.to }))}">查看本月推播紀錄</a><button class="xc-btn xc-btn--sm xc-btn--line" data-do="line-refresh">重新取得官方額度</button></span></div></section>`;
    } else if (sub === '來源管道選項') {
      const list = S.getSettings().sourceChannels;
      body = `<section class="xc-card"><div class="xc-chips">${list.map((s) => `<span class="xc-chip">${e(s)}<button class="dk-chip-x" data-do="src-del" data-v="${e(s)}" aria-label="移除 ${e(s)}">×</button></span>`).join('')}</div>
        <div class="xc-row dk-mt"><input class="xc-input dk-w-240" data-src-new placeholder="新的來源管道"><button class="xc-btn xc-btn--sm" data-do="src-add">新增</button></div></section>`;
    } else {
      const ss = S.storageStatus();
      if (XC.gas && XC.gas.active) {
        /* 正式部署版：資料中心回報的串接狀態 */
        const m = XC.gas.meta() || {}, me = XC.gas.identity() || {};
        const st = (ok, on, off) => ok ? [on, 'ok'] : [off, 'warn'];
        const rows = [
          ['資料儲存', ...st(true, 'Google 試算表', ''), '營運資料存在星慈的 Google 試算表「' + (m.spreadsheetName || '') + '」，前台、後台與手機以資料中心為準，約每 ' + (XC.gas.config.pollSeconds || 30) + ' 秒同步'],
          ['Google 登入', ...st(true, '已串接', ''), '後台只允許 ' + (m.admins || [me.email]).join('、') + '；前台只允許「前台登入帳號」名單內的直屬代理'],
          ['官方 LINE', ...st(m.lineToken, '已串接', '尚未設定權杖'), m.lineToken ? '自動通知、一鍵發送與排程訊息經官方 LINE 送出；本月額度每 10 分鐘更新' : '請在 Apps Script 的「指令碼屬性」加入 LINE_CHANNEL_ACCESS_TOKEN'],
          ['Google 行事曆', ...st(m.calendar, '已串接', '尚未建立'), m.calendar ? '生日、加入週年與重要日子單向寫入「' + m.calendar + '」' + (m.calendarSyncedAt ? '，最近同步 ' + fmt.datetime(m.calendarSyncedAt) : '') : '執行一次「同步到 Google 行事曆」即會建立專用日曆'],
          ['Google 雲端硬碟', ...st(m.driveFolder, '已串接', '尚未建立'), m.driveFolder ? '商品照片與匯款截圖存在「' + m.driveFolder + '」，只有星慈看得到' : '執行 Apps Script 的 setup 後建立'],
          ['每日排程', ...st(m.triggers, '已啟用', '尚未啟用'), m.triggers ? '每小時檢查：重算節點、依自動發送設定送出生日等訊息、更新 LINE 額度' + (m.lastJobAt ? '；最近執行 ' + fmt.datetime(m.lastJobAt) : '') : '執行 Apps Script 的 setup 後啟用']
        ];
        body = `<section class="xc-card"><div class="xc-row xc-row--between"><h2 class="xc-h2">資料中心</h2>${ui.tag('連線正常', 'ok')}</div>
          <dl class="dk-dl dk-dl--2 dk-mt"><div><dt>登入帳號</dt><dd>${e(me.email || '')}</dd></div><div><dt>資料版本</dt><dd class="xc-num">${e(ss.version)}</dd></div>
          <div><dt>營運資料大小</dt><dd class="xc-num">${fmt.num(Math.round(ss.stateChars / 1024))} KB</dd></div><div><dt>試算表</dt><dd>${m.spreadsheetUrl ? `<a href="${e(m.spreadsheetUrl)}" target="_blank" rel="noopener">開啟試算表</a>` : '—'}</dd></div></dl></section>
          <ul class="dk-status dk-mt">${rows.map((x) => `<li class="xc-card"><div><div class="xc-h3">${e(x[0])}</div><div class="xc-fine">${e(x[3])}</div></div>${ui.tag(x[1], x[2])}</li>`).join('')}</ul>`;
        return D.head('綁定帳號與 LINE', '前台登入權限與官方 LINE 好友配對') + D.tabs(ACC_SUBS.map((s) => [s, s]), sub, 'sub') + `<div class="dk-mt">${body}</div>`;
      }
      const items = [['資料儲存', '本機（此裝置）', '改接 Google 試算表與 Apps Script 後，前後台多裝置同步', 'ok'], ['官方 LINE', '尚未串接', '串接後「透過官方 LINE 發送」才會真正送出，目前為預覽與紀錄', 'muted'],
        ['Google 登入', '尚未串接', '前台只允許「前台登入帳號」已填 Google 帳號的直屬代理登入；串接後改以登入信箱比對', 'muted'], ['Google 行事曆', '尚未串接', '重要日子目前記錄在系統內，串接後單向寫入行事曆', 'muted'], ['Google 雲端硬碟', '尚未串接', '商品照片與匯款截圖目前存在瀏覽器照片空間，已預留改存雲端硬碟的介面', 'muted']];
      body = `<section class="xc-card dk-usage" data-usage><div class="xc-row xc-row--between"><h2 class="xc-h2">儲存用量</h2>${ss.lastSaveOk ? ui.tag('寫入正常', 'ok') : ui.tag('最近一次寫入失敗', 'danger')}</div>
          <dl class="dk-dl dk-dl--2 dk-mt"><div><dt>營運資料（瀏覽器本機儲存）</dt><dd class="xc-num">${fmt.num(Math.round(ss.stateChars / 1024))} KB<span class="dk-dim">　上限約 5,000 KB</span></dd></div>
          <div><dt>照片與截圖存放位置</dt><dd data-usage-backend>讀取中</dd></div><div><dt>照片與截圖</dt><dd class="xc-num" data-usage-blobs>讀取中</dd></div><div><dt>瀏覽器可用空間</dt><dd class="xc-num" data-usage-quota>讀取中</dd></div>
          <div><dt>資料版本</dt><dd class="xc-num">${e(ss.version)}${ss.migrations.length ? `<span class="dk-dim">　已由 ${e(ss.migrations[ss.migrations.length - 1].from || '舊版')} 遷移，營運資料保留</span>` : ''}</dd></div></dl>
          ${ui.meter(ss.stateChars, 5000 * 1024, { status: ss.stateChars > 4000 * 1024 ? '偏低' : '' })}</section>
        <ul class="dk-status dk-mt">${items.map((x) => `<li class="xc-card"><div><div class="xc-h3">${e(x[0])}</div><div class="xc-fine">${e(x[2])}</div></div>${ui.tag(x[1], x[3])}</li>`).join('')}</ul>`;
      setTimeout(paintUsage, 0);
    }
    return D.head('綁定帳號與 LINE', '前台登入權限與官方 LINE 好友配對') + D.tabs(ACC_SUBS.map((s) => [s, s]), sub, 'sub') + `<div class="dk-mt">${body}</div>`;
  });
})();
