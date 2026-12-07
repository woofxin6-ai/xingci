/*!
 * 後台外框：側欄、頂部列、手機底部導覽、搜尋、路由啟動（desk/js/app.js）
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, nav = XC.nav, D = XC.desk, e = D.e, fmt = XC.fmt;
  const GROUPS = [
    { name: '今日工作台', icon: 'home', pages: [['/today', '今日工作台']] },
    { name: '叫貨與貨款', icon: 'box', pages: [['/orders', '處理叫貨出貨'], ['/payments', '核對加值付款'], ['/accounts', '貨款帳戶總覽']] },
    { name: '名單與關係', icon: 'users', pages: [['/relations', '追蹤關係名單'], ['/agents', '代理組織名單'], ['/customers', '客人資料名單'], ['/people', '個人關係檔案'], ['/calendar', '重要日子行事曆']] },
    { name: '業績與利潤', icon: 'chart', pages: [['/performance', '組織業績總覽'], ['/performance/agents', '直屬代理業績表'], ['/ranking', '經營排行榜']] },
    { name: '訊息與範本', icon: 'message', pages: [['/templates', '互動範本庫'], ['/autosend', '自動發送管理'], ['/messages', '訊息發送紀錄']] },
    { name: '規則與設定', icon: 'settings', pages: [['/settings/rhythm', '節點規律設定'], ['/settings/products', '產品與價格表'], ['/settings/tiers', '級別與利潤設定'], ['/settings/payment', '貨款與收款設定'], ['/settings/accounts', '綁定帳號與 LINE']] }
  ];
  const TABS = [['/today', '今日工作台', 'home'], ['/orders', '叫貨與貨款', 'box'], ['/relations', '名單與關係', 'users'], ['/performance', '業績與利潤', 'chart']];
  function where(path) {
    if (path === '/ledger') return { g: GROUPS[1], p: ['/ledger', '全體帳務明細'] };
    let best = null;
    GROUPS.forEach((g) => g.pages.forEach((p) => { if (path === p[0] || path.indexOf(p[0] + '/') === 0) { if (!best || p[0].length > best.p[0].length) best = { g, p }; } }));
    return best;
  }
  function counts() { const wb = S.workbench(), c = {}; wb.blocks.forEach((b) => { c[b.key] = b.count; }); return c; }
  function paintNav() {
    const c = counts();
    const badge = { '/payments': c.payments, '/orders': c.confirm + c.ship, '/relations': c.contact + c.overdue };
    document.getElementById('nav').innerHTML = GROUPS.map((g) => `<div class="xc-nav__group${g.pages.length === 1 ? ' is-single' : ''}"><div class="xc-nav__title">${e(g.name)}</div>${g.pages.map((p) => `<a class="xc-nav__item" data-route="${p[0]}" href="#${p[0]}"><span>${e(p[1])}</span>${badge[p[0]] ? `<span class="xc-badge">${badge[p[0]]}</span>` : ''}</a>`).join('')}</div>`).join('');
    document.getElementById('tabbar').innerHTML = TABS.map((t) => {
      const n = t[0] === '/today' ? 0 : t[0] === '/orders' ? c.payments + c.confirm + c.ship : t[0] === '/relations' ? c.contact + c.overdue : 0;
      return `<a class="xc-tabbar__item" data-route="${t[0]}" href="#${t[0]}" data-group="${e(t[1])}">${ui.icon(t[2])}<span>${e(t[1])}</span>${n ? `<i class="dk-tab-badge">${n}</i>` : ''}</a>`;
    }).join('') + `<button type="button" class="xc-tabbar__item dk-more-tab" data-do="more">${ui.icon('settings')}<span>更多功能</span></button>`;
    const self = S.getSelf();
    document.getElementById('me').innerHTML = `${ui.avatar(self.displayName)}<div><div class="dk-me__name">${e(self.displayName)}</div><div class="dk-me__sub">${e(S.tierName(self.orderTier))}・領導人層級 ${e(self.leaderTier)}</div></div>`;
    paintQuota();
    highlight();
  }
  /* 官方 LINE 本月額度（頂端列常駐；手機版在頂端與「更多功能」）：點擊開啟訊息發送紀錄，篩選本月已送出的官方 LINE 推播，與數字同一口徑 */
  function quotaHref(q) { return nav.href('/messages', { push: '1', from: q.month.from, to: q.month.to }); }
  function quotaSrc(q) { return q.source === 'api' ? '官方 LINE 更新 ' + fmt.datetime(q.updatedAt).slice(5) : '依系統紀錄'; }
  D.quotaHtml = (q, compact) => {
    const lv = q.level, pct = q.limit ? Math.max(0, Math.min(100, Math.round(q.remaining / q.limit * 100))) : 0;
    const main = q.limit === null ? `已發送 <b class="xc-num">${fmt.num(q.used)}</b> 則` : `剩 <b class="xc-num">${fmt.num(q.remaining)}</b><span class="dk-quota__of xc-num">／${fmt.num(q.limit)}</span> 則`;
    return `<span class="dk-quota__k">LINE 本月可發送${compact ? '' : `<span class="dk-quota__src">・${e(quotaSrc(q))}</span>`}</span><span class="dk-quota__v">${main}</span>` +
      (q.limit === null ? `<span class="dk-quota__unset">未設定每月上限</span>` : `<span class="dk-quota__bar" aria-hidden="true"><i style="width:${pct}%"></i></span>`);
  };
  function paintQuota() {
    const q = S.lineQuota(), href = quotaHref(q);
    const title = q.limit === null ? `官方 LINE 本月已發送 ${q.used} 則（尚未設定每月上限，${quotaSrc(q)}）` : `官方 LINE 本月剩 ${q.remaining}／${q.limit} 則，已用 ${q.used} 則（${quotaSrc(q)}）${q.over ? '，超量 ' + q.over + ' 則' : ''}`;
    [['quota', false], ['mquota', true]].forEach(([id, compact]) => {
      const el = document.getElementById(id); if (!el) return;
      el.className = 'dk-quota' + (compact ? ' dk-quota--m' : '') + ' is-' + q.level;
      el.setAttribute('href', href); el.title = title; el.setAttribute('aria-label', title);
      el.dataset.metric = 'count'; el.dataset.metricValue = q.used; el.dataset.nav = '#/messages?push=1&from=' + q.month.from + '&to=' + q.month.to; /* 口徑：點進後的發送紀錄筆數＝已用則數 */
      el.innerHTML = D.quotaHtml(q, compact);
    });
  }
  function highlight() {
    const path = nav.current().path;
    nav._highlight(path);
    const w = where(path);
    document.querySelectorAll('.dk-tabbar .xc-tabbar__item[data-group]').forEach((el) => el.classList.toggle('is-active', !!w && el.dataset.group === w.g.name));
    const more = document.querySelector('.dk-more-tab'); if (more) more.classList.toggle('is-active', !!w && ['訊息與範本', '規則與設定'].indexOf(w.g.name) >= 0);
  }

  /* 更多功能（手機） */
  D.on('more', () => {
    const path = nav.current().path;
    const lq = S.lineQuota();
    const m = ui.modal({ title: '更多功能', className: 'dk-more-sheet', body: `<a class="dk-quota dk-quota--sheet is-${lq.level}" href="${e(quotaHref(lq))}">${D.quotaHtml(lq)}</a>` + GROUPS.map((g) => `<section class="dk-more-g"><div class="xc-label">${e(g.name)}</div><div class="dk-more-grid">${g.pages.map((p) => `<a href="#${p[0]}" class="${path === p[0] ? 'is-active' : ''}">${e(p[1])}</a>`).join('')}</div></section>`).join('') + `<a class="dk-more-home" href="../index.html">回到入口頁</a>` });
    m.body.addEventListener('click', (ev) => { if (ev.target.closest('a')) m.close(); });
  });

  /* 搜尋 */
  function searchResults(qs) {
    qs = qs.trim().toLowerCase(); if (!qs) return [];
    const out = [];
    S.listAgents({ includeArchived: true }).forEach((a) => { if ([a.name, a.nickname, a.fullName, a.googleAccount].some((x) => x && String(x).toLowerCase().indexOf(qs) >= 0)) out.push({ href: D.profileHref('agent', a.id), t: a.name, s: a.relation === '直屬' ? '直屬代理' : '下層代理' }); });
    S.listCustomers().forEach((c) => { if (c.name.toLowerCase().indexOf(qs) >= 0) out.push({ href: D.profileHref('customer', c.id), t: c.name, s: '客人' }); });
    S.listOrders({ includeRecordOnly: false }).forEach((o) => { if (o.no.toLowerCase().indexOf(qs) >= 0) out.push({ href: nav.href('/orders', { status: o.status, id: o.id }), t: o.no, s: o.agentName + '　' + o.status }); });
    S.listProducts({}).forEach((p) => { if (p.name.toLowerCase().indexOf(qs) >= 0) out.push({ href: nav.href('/settings/products', {}), t: p.name, s: '產品' }); });
    return out.slice(0, 8);
  }
  function bindSearch(input) {
    const box = input.parentElement.querySelector('.dk-search__pop');
    const paint = () => {
      const r = searchResults(input.value);
      box.innerHTML = input.value.trim() ? (r.length ? r.map((x, i) => `<a href="${e(x.href)}" class="${i === 0 ? 'is-first' : ''}"><span>${e(x.t)}</span><span class="xc-fine">${e(x.s)}</span></a>`).join('') : '<div class="dk-search__none">找不到符合的代理、客人或叫貨單</div>') : '';
      box.classList.toggle('is-open', !!input.value.trim());
    };
    input.addEventListener('input', paint);
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { const a = box.querySelector('a'); if (a) { location.hash = a.getAttribute('href'); input.value = ''; paint(); input.blur(); } } if (ev.key === 'Escape') { input.value = ''; paint(); } });
    box.addEventListener('mousedown', (ev) => { const a = ev.target.closest('a'); if (a) { ev.preventDefault(); location.hash = a.getAttribute('href'); input.value = ''; paint(); } });
    input.addEventListener('blur', () => setTimeout(() => box.classList.remove('is-open'), 150));
  }

  function notFound(ctx) { return D.head('找不到這一頁') + D.empty('這個網址沒有對應的頁面', ctx.path, '<a class="xc-btn xc-btn--sm" href="#/today">回到今日工作台</a>'); }
  function onChange(ctx) {
    const w = where(ctx.path);
    document.getElementById('crumb').innerHTML = w ? (w.g.pages.length > 1 ? `<span>${e(w.g.name)}</span><span class="dk-crumb__sep"></span>` : '') + `<b>${e(ctx.path.indexOf('/people/') === 0 ? '個人關係檔案' : w.p[1])}</b>` : '';
    document.getElementById('mtitle').textContent = ctx.path.indexOf('/people/') === 0 ? '個人關係檔案' : (w ? w.p[1] : '');
    document.title = (w ? (ctx.path.indexOf('/people/') === 0 ? '個人關係檔案' : w.p[1]) + '｜' : '') + '星慈・關係經營管理中心';
    D.menuClose();
    const q = ctx.query;
    if (D.drawer.key() && !(ctx.path === '/orders' && q.id) && !(ctx.path === '/accounts' && q.ledger) && !(ctx.path === '/settings/products' && q.photos)) D.drawer.close(true);
    highlight();
    D._prevPath = ctx.path;
  }

  /* 啟動 */
  document.getElementById('today').textContent = fmt.date(S.today()) + '（' + D.weekday(S.today()) + '）';
  document.querySelectorAll('[data-search]').forEach(bindSearch);
  const table = Object.assign({}, D.pages, { '*': notFound });
  // 具體路徑優先：把參數路由排在後面
  const ordered = {}; Object.keys(table).sort((a, b) => (a.indexOf(':') >= 0) - (b.indexOf(':') >= 0)).forEach((k) => { ordered[k] = table[k]; });
  nav.router(ordered, { outlet: document.getElementById('view'), default: '/today', onChange });
  paintNav(); S.subscribe(paintNav);
  /* 正式部署（Apps Script 資料層）時取得官方 LINE 的真實額度；本機版維持依系統紀錄。每 10 分鐘更新一次 */
  if (S.refreshLineQuota) { const rq = () => S.refreshLineQuota().then(paintQuota, () => {}); rq(); setInterval(rq, 600000); }
  /* 其他分頁（例如前台）修改資料時：store 自動重新載入並發出 sync，路由原地重繪；正在編輯時改顯示「資料已更新」（core/ui.js），不整頁重新載入 */
})();
