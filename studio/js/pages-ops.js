/*!
 * 今日工作台／叫貨與貨款（desk/js/pages-ops.js）
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, nav = XC.nav, D = XC.desk, F = D.flow, e = D.e;
  const icon = ui.icon;

  /* 運費（叫貨單送出時鎖定）：說明文字與明細分列 */
  const shipOf = (o) => (o && o.shipping && o.shipping.enabled ? o.shipping : null);
  D.shipText = (sh) => sh.waived ? '免運' : fmt.money(sh.fee);
  D.shipNote = (sh) => sh.waived ? '已達 ' + fmt.money(sh.freeThreshold) + ' 免運' : !sh.fee ? '' : sh.fromBalance ? '從貨款扣除' : '不從貨款扣，只記錄';
  D.shipKv = (o) => { const sh = shipOf(o); return sh ? `<dt>運費</dt><dd class="xc-num">${D.shipText(sh)}<span class="dk-dim">　${e(D.shipNote(sh))}</span></dd>` : ''; };
  /* 貨款明細中屬於運費的部分：「貨品 NT$ 11,200＋運費 NT$ 150」；只有運費的明細標示「運費」 */
  D.ledgerShip = (x) => !x.shipping ? '' : x.shipping === x.amount ? '運費 ' + fmt.money(x.shipping) : '貨品 ' + fmt.money(x.amount - x.shipping) + '＋運費 ' + fmt.money(x.shipping);

  /* 共用動作 */
  D.on('order-open', (el) => nav.setQuery({ id: el.dataset.id }, { replace: false }));
  D.on('order-confirm', (el) => F.confirmOrder(el.dataset.id));
  D.on('order-ship', (el) => F.shipOrder(el.dataset.id));
  D.on('order-cancel', (el) => F.cancelOrder(el.dataset.id));
  D.on('order-qty', (el) => F.editQty(el.dataset.id));
  D.on('order-track', (el) => F.setTracking(el.dataset.id));
  D.on('order-reopen', (el) => F.reopenOrder(el.dataset.id));
  D.on('order-shipto', (el) => F.fillShipTo(el.dataset.id));
  D.on('pay-correct', (el) => F.correctCredit(el.dataset.id));
  D.on('pay-recredit', (el) => F.recredit(el.dataset.id));
  D.on('order-image', (el) => F.orderImage(el.dataset.id));
  D.on('order-return', (el) => F.returnOrder(el.dataset.id));
  D.on('order-profit', (el) => F.correctProfit(el.dataset.id));
  D.on('ship-export', () => F.exportShipList());
  D.on('pay-credit', (el) => F.creditPayment(el.dataset.id));
  D.on('pay-edit', (el) => F.editCredit(el.dataset.id));
  D.on('pay-return', (el) => F.returnPayment(el.dataset.id));
  D.on('pay-shot', (el) => F.screenshot(el.dataset.id));
  D.on('topup', (el) => F.topUp(el.dataset.id));
  D.on('statement', (el) => F.statementPick(el.dataset.id));
  D.on('acct-more', (el) => {
    const id = el.dataset.id, a = S.getAgent(id);
    D.menu(el, [
      { label: '查看帳務明細', run: () => nav.setQuery({ ledger: id }, { replace: false }) },
      { label: '登記補貨加值', run: () => F.topUp(id) },
      { label: '調整級別', run: () => F.changeTier(id) },
      { label: '手動調整', run: () => F.adjust(id) },
      { label: '退款結清', run: () => F.settle(id) },
      { label: '產出月結對帳圖', run: () => F.statementPick(id) },
      '-',
      { label: '查看個人檔案', run: () => { location.hash = D.profileHref('agent', id); } },
      a.status === 'active' ? { label: '封存代理', danger: true, run: () => F.archiveAgent(id) } : { label: '恢復代理', run: () => F.restoreAgent(id) }
    ]);
  });
  D.on('ledger-reverse', (el) => F.reverse(el.dataset.id));
  D.on('resend', (el) => {
    const m = S.listMessages().find((x) => x.id === el.dataset.id); if (!m || m.targetType === 'self') return;
    D.send([{ type: m.targetType, id: m.targetId }], { templateId: m.templateId || undefined, type: m.type, content: m.content, nodeKey: m.nodeKey || undefined });
  });

  /* ================================================================ 今日工作台 */
  const BLOCK_ICON = { payments: 'wallet', confirm: 'box', ship: 'truck', contact: 'message', important: 'calendar', low: 'ledger', overdue: 'bell',
    notices: 'message', tracking: 'truck', shipinfo: 'box', recredit: 'wallet' };
  const BLOCK_SUB = {
    notices: () => '設為手動的事件通知，發送或略過後消失',
    tracking: () => '補填後自動通知代理物流單號',
    shipinfo: () => '叫貨單與代理檔案都沒有，出貨前補齊',
    recredit: (b) => '已更正入帳，合計 ' + fmt.money(b.items.reduce((s, p) => s + (p.correctTo || 0), 0)) + ' 待重新入帳',
    payments: (b) => b.count ? '合計 ' + fmt.money(b.items.reduce((s, p) => s + p.amount, 0)) + '，入帳後代理才能叫貨' : '代理回報的加值款會出現在這裡',
    confirm: (b) => b.count ? '合計 ' + fmt.money(b.items.reduce((s, o) => s + o.total, 0)) + '，已預扣貨款' : '新叫貨單會出現在這裡',
    ship: () => '確認出貨後正式扣款，並通知代理',
    contact: () => '節點到期，建議今天發送',
    important: () => '生日、加入週年、紀念日',
    low: () => '可用貨款低於 ' + fmt.money(S.getSettings().balance.lowThreshold),
    overdue: () => '超過節點日仍未聯繫，未回覆 ' + S.getSettings().rhythm.maxUnanswered + ' 次自動暫停'
  };
  function blockCard(b, opt) {
    const r = b.route;
    const href = nav.href(r.path, r.query, r.app);
    const rows = renderRows(b);
    return `<section class="dk-block dk-block--${b.key}${opt.wide ? ' is-wide' : ''}">
      <header class="dk-block__head" data-nav="${e(href)}" data-metric="count" data-metric-value="${b.count}">
        <span class="dk-block__icon">${icon(BLOCK_ICON[b.key])}</span>
        <div class="dk-block__t"><h2 class="dk-block__title">${e(b.title)}</h2><div class="dk-block__sub">${e(BLOCK_SUB[b.key](b))}</div></div>
        <div class="dk-block__count${opt.blue ? ' xc-blue' : ''}${(b.key === 'overdue' || b.key === 'shipinfo') && b.count ? ' is-danger' : ''}"><span class="xc-num" data-count="${b.count}" data-count-key="wb-${b.key}">${b.count}</span><small>${b.key === 'low' ? '位' : b.key === 'notices' ? '則' : '筆'}</small></div>
      </header>
      <div class="dk-block__body">${rows}</div>
      <footer class="dk-block__foot"><span class="xc-fine">${b.count > 3 ? '另有 ' + (b.count - 3) + ' 筆' : b.count ? '共 ' + b.count + ' 筆' : ''}</span><a class="dk-more" data-nav="${e(href)}" href="${e(href)}">${e(PAGE_OF[b.key])}</a></footer>
    </section>`;
  }
  const PAGE_OF = { payments: '核對加值付款', confirm: '處理叫貨出貨', ship: '處理叫貨出貨', contact: '追蹤關係名單', important: '重要日子行事曆', low: '貨款帳戶總覽', overdue: '追蹤關係名單',
    notices: '待發送通知', tracking: '處理叫貨出貨', shipinfo: '處理叫貨出貨', recredit: '核對加值付款' };
  function renderRows(b) {
    if (!b.count) {
      if (b.key === 'important') {
        const next = S.listNodes({}).filter((n) => n.scene === '重要日子' && n.status !== '已完成' && n.daysLeft > 0)[0];
        return `<div class="dk-block__empty">今天沒有重要日子${next ? `<br><span class="xc-fine">下一個是 ${fmt.date(next.date)} ${e(next.name)} ${e(next.kind)}</span>` : ''}</div>`;
      }
      return `<div class="dk-block__empty">目前沒有待處理</div>`;
    }
    return '<ul class="dk-rows">' + b.top.map((it) => {
      if (b.key === 'payments') return `<li class="dk-row has-amt">${D.avatarName(it.agentId ? S.getAgent(it.agentId).name : '', (it.last5 ? '末五碼 ' + e(it.last5) + '　' : '') + fmt.date(it.paidAt) + ' 匯款')}<span class="dk-row__amt xc-num">${fmt.money(it.amount)}</span>
        <span class="dk-row__acts"><button class="xc-btn xc-btn--sm xc-btn--line" data-do="pay-shot" data-id="${e(it.id)}">查看截圖</button><button class="xc-btn xc-btn--sm" data-do="pay-credit" data-id="${e(it.id)}">${icon('check')}核對入帳</button></span></li>`;
      if (b.key === 'confirm' || b.key === 'ship') return `<li class="dk-row has-amt" data-nav="${e(nav.href('/orders', { status: it.status, id: it.id }))}">${D.avatarName(it.agentName, e(it.items.length + ' 項 ' + fmt.num(it.qtyTotal) + ' 件　' + it.no))}<span class="dk-row__amt xc-num">${fmt.money(it.total)}<small>${fmt.datetime(it.createdAt).slice(5)}</small></span>
        <span class="dk-row__acts">${b.key === 'confirm' ? `<button class="xc-btn xc-btn--sm" data-do="order-confirm" data-id="${e(it.id)}">${icon('check')}確認叫貨</button>` : `<button class="xc-btn xc-btn--sm" data-do="order-ship" data-id="${e(it.id)}">${icon('truck')}確認出貨並扣款</button>`}</span></li>`;
      if (b.key === 'notices') return `<li class="dk-row">${D.avatarName(it.targetName || D.personName('agent', it.targetId), e(it.type) + '　' + fmt.datetime(it.createdAt).slice(5))}
        <span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="pending-send" data-id="${e(it.id)}">${icon('message')}預覽並發送</button><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="pending-dismiss" data-id="${e(it.id)}">不需發送</button></span></li>`;
      if (b.key === 'tracking') return `<li class="dk-row has-amt">${D.avatarName(it.agentName, e(it.no) + '　' + fmt.date(it.shippedAt) + ' 出貨')}<span class="dk-row__amt xc-num">${fmt.money(it.total)}</span>
        <span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="order-track" data-id="${e(it.id)}">${icon('truck')}補填物流單號</button></span></li>`;
      if (b.key === 'shipinfo') return `<li class="dk-row">${D.avatarName(it.agentName, e(it.no) + '　缺' + e(it.recipient.missing.join('、')))}
        <span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="order-shipto" data-id="${e(it.id)}">補填收件資料</button></span></li>`;
      if (b.key === 'recredit') return `<li class="dk-row has-amt">${D.avatarName(it.agentId ? S.getAgent(it.agentId).name : '', '原入帳 ' + fmt.money(it.correctedFrom) + '　' + e(it.correctReason || ''))}<span class="dk-row__amt xc-num">${fmt.money(it.correctTo)}</span>
        <span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="pay-recredit" data-id="${e(it.id)}">以正確金額重新入帳</button></span></li>`;
      if (b.key === 'low') {
        const a = S.getAgent(it.agentId);
        return `<li class="dk-row has-amt is-compact">${D.avatarName(it.name, e(S.tierName(a.orderTier)), D.profileHref('agent', it.agentId))}<span class="dk-row__amt"><span class="xc-num dk-warn-num">${fmt.money(it.available)}</span>${ui.meter(it.available, S.getSettings().balance.lowThreshold, { status: it.status })}</span>
          <span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="send" data-pt="agent" data-pid="${e(it.agentId)}" data-tpl="t-balance-low" data-type="貨款即將用完">${icon('message')}發送訊息</button></span></li>`;
      }
      // 節點
      return `<li class="dk-row">${D.avatarName(it.name, e(it.kind) + '　' + e(fmt.days(it.daysLeft)) + (it.unanswered ? '　未回覆 ' + it.unanswered + ' 次' : ''), D.profileHref(it.personType, it.personId))}
        <span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="send" data-pt="${it.personType}" data-pid="${e(it.personId)}" ${it.templateId ? `data-tpl="${e(it.templateId)}"` : `data-scene="${e(it.scene)}"`} data-node="${e(it.key)}" data-type="${it.scene === '重要日子' ? e(it.kind) : '節點到期關心'}">${icon('message')}發送訊息</button><button class="xc-btn xc-btn--sm xc-btn--line dk-icon-btn" data-do="ig" data-pt="${it.personType}" data-pid="${e(it.personId)}" title="看 IG" aria-label="看 IG">IG</button></span></li>`;
    }).join('') + '</ul>';
  }
  function autoCard(wb) {
    const ar = wb.autoResults, t = S.today();
    const total = ar.sent.length + ar.failed.length + ar.unbound.length;
    const seg = (label, list, q, cls) => `<div class="dk-auto__n" data-nav="${e(nav.href('/messages', Object.assign({ date: t }, q)))}" data-metric="count" data-metric-value="${list.length}"><span class="dk-dot ${cls}"></span><span class="xc-label">${label}</span><span class="xc-num dk-auto__v" data-count="${list.length}" data-count-key="wb-auto-${cls}">${list.length}</span></div>`;
    const issues = ar.failed.concat(ar.unbound).slice(0, 3);
    return `<section class="dk-block dk-block--auto"><header class="dk-block__head" data-nav="${e(nav.href('/messages', { filter: '自動發送', result: '已送出,發送失敗,未綁定 LINE', date: t }))}" data-metric="count" data-metric-value="${total}"><span class="dk-block__icon">${icon('bell')}</span><div class="dk-block__t"><h2 class="dk-block__title">今日自動發送結果</h2><div class="dk-block__sub">今天共 ${total} 則</div></div></header>
      <div class="dk-block__body"><div class="dk-auto">${seg('已送出', ar.sent, { filter: '自動發送', result: '已送出' }, 'is-ok')}${seg('發送失敗', ar.failed, { filter: '自動發送', result: '發送失敗' }, 'is-danger')}${seg('未綁定 LINE', ar.unbound, { filter: '自動發送', result: '未綁定 LINE' }, 'is-muted')}</div>
      ${D.chart.stack([{ label: '已送出', value: ar.sent.length, cls: 'is-ok' }, { label: '發送失敗', value: ar.failed.length, cls: 'is-danger' }, { label: '未綁定 LINE', value: ar.unbound.length, cls: 'is-muted' }])}
      ${issues.length ? '<ul class="dk-rows">' + issues.map((m) => `<li class="dk-row">${D.avatarName(m.targetType === 'self' ? '星慈' : D.personName(m.targetType, m.targetId), e(m.type) + '　' + e(m.result))}<span class="dk-row__acts">${m.targetType === 'self' ? '' : `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="resend" data-id="${e(m.id)}">${m.result === '未綁定 LINE' ? '複製訊息並開啟聊天' : '重新發送'}</button>`}</span></li>`).join('') + '</ul>' : `<div class="dk-block__empty">${total ? '全部已送出' : '今天還沒有自動發送'}</div>`}</div>
      <footer class="dk-block__foot"><span class="xc-fine">未綁定者需複製訊息手動貼上</span><a class="dk-more" href="#/messages" data-nav="${e(nav.href('/messages', { filter: '自動發送', date: t }))}">訊息發送紀錄</a></footer></section>`;
  }
  D.page('/today', () => {
    const wb = S.workbench();
    const B = {}; wb.blocks.forEach((b) => { B[b.key] = b; });
    const total = wb.blocks.reduce((s, b) => s + b.count, 0);
    /* 後續待辦：事件產生、完成後自動消失；沒有筆數時不顯示 */
    const follow = (wb.followUps || []).map((k) => B[k]).filter((b) => b && b.count);
    const firstKey = ['payments', 'confirm', 'ship'].find((k) => B[k].count);
    const card = (k, o) => blockCard(B[k], Object.assign({ blue: k === firstKey }, o || {}));
    const self = S.getSelf();
    return `<div class="dk-today">
      <header class="dk-hero">
        <div><div class="dk-hero__date xc-num">${fmt.date(wb.date)}<span>（${D.weekday(wb.date)}）</span></div><h1 class="xc-display">今日工作台</h1></div>
        <div class="dk-hero__sum">${total ? `<span class="xc-meta">今日待辦</span><span class="xc-num dk-hero__n" data-count="${total}" data-count-key="wb-total">${total}</span><span class="xc-meta">筆，分布在 ${wb.blocks.filter((b) => b.count).length} 個區塊</span>` : `<span class="dk-hero__clear">${icon('check')}今日待辦已清空</span>`}</div>
        <div class="dk-head__actions"><button class="xc-btn xc-btn--line xc-btn--sm" data-do="ship-export">匯出今日出貨清單</button><button class="xc-btn xc-btn--sm" data-do="purchase">登記客人購買</button></div>
      </header>
      ${follow.length ? `<div class="dk-wb__follow" aria-label="後續待辦">${follow.map((b) => blockCard(b, {})).join('')}</div>` : ''}
      <div class="dk-wb">
        <div class="dk-wb__main">
          <div class="dk-wb__pair">${card('payments')}${card('confirm')}</div>
          ${card('ship', { wide: true })}
          <div class="dk-wb__pair">${card('contact')}${card('overdue')}</div>
        </div>
        <aside class="dk-wb__side">${card('important')}${card('low')}${autoCard(wb)}</aside>
      </div>
      <p class="dk-foot-note xc-fine">${e(self.displayName)}・${e(S.tierName(self.orderTier))}・領導人層級 ${e(self.leaderTier)}</p>
    </div>`;
  });
  D.on('purchase', () => F.recordPurchase());

  /* ================================================================ 處理叫貨出貨 */
  const ORDER_STATUS = ['待確認', '待出貨', '已出貨', '已取消'];
  function profitCell(o) {
    if (o.status === '已出貨') return `<span class="xc-num">${fmt.money(o.netProfit)}</span>`;
    if (o.status === '已取消') return '<span class="dk-dim">—</span>';
    return `<span class="xc-num dk-dim" title="出貨時依級別規則鎖定">${fmt.money(estProfit(o))}</span>`;
  }
  function estProfit(o) {
    const rule = S.getSettings().profitRules[o.tierAtOrder];
    return XC.pricing.profit(o, rule, { selfCost: (pid) => { const p = S.getProduct(pid); return p ? p.selfCost : null; } });
  }
  D.estProfit = estProfit;
  /* 叫貨單名單：from／to 依 by（shipped＝出貨日，業績口徑；省略＝訂貨日）；頁首合計扣除退貨，與業績、個人檔案的數字同一口徑 */
  D.page('/orders', (ctx) => {
    const q = ctx.query;
    const statuses = nav.list(q.status);
    const cur = statuses.length === 1 ? statuses[0] : (statuses.length ? '' : '待確認');
    const filterSt = statuses.length ? statuses : [cur];
    const dateF = { from: q.from || undefined, to: q.to || undefined, dateBy: q.by === 'shipped' ? 'shipped' : undefined };
    const all = S.listOrders(dateF);
    /* 篩選：代理（下拉選單）、叫貨單號或代理搜尋（kw）、期間（from／to）；頁籤數字依目前篩選計算 */
    const kw = (q.kw || '').trim().toLowerCase();
    /* track=none：經系統出貨、還沒填物流單號；ship=missing：缺收件資料（今日工作台後續待辦點進來的口徑） */
    const sysShipped = (o) => (o.log || []).some((l) => l.action === '確認出貨並扣款');
    const match = (o) => (!q.agent || o.agentName === q.agent) && (!kw || o.no.toLowerCase().indexOf(kw) >= 0 || o.agentName.toLowerCase().indexOf(kw) >= 0) &&
      (q.track !== 'none' || (!o.trackingNo && sysShipped(o))) && (q.ship !== 'missing' || !o.recipient.complete);
    const agentOpts = (() => { const seen = {}; S.listOrders({}).forEach((o) => { seen[o.agentName] = seen[o.agentName] || 0; if (o.status === '待確認' || o.status === '待出貨') seen[o.agentName] += 1; }); return Object.keys(seen).map((n) => [n, n, seen[n] ? '處理中 ' + seen[n] + ' 張' : '']); })();
    const list = S.listOrders(Object.assign({ status: filterSt, agent: q.agent || undefined }, dateF)).filter(match);
    const tabs = ORDER_STATUS.map((s) => [s, s, all.filter((o) => o.status === s && match(o)).length]);
    const filtering = !!(q.agent || kw || q.from || q.to || q.track || q.ship);
    const sum = list.reduce((s, o) => s + o.netAmount, 0);
    const holdSum = list.filter((o) => o.status === '待確認' || o.status === '待出貨').reduce((s, o) => s + o.holdAmount, 0);
    const profitSum = list.filter((o) => o.status === '已出貨').reduce((s, o) => s + o.netProfit, 0);
    const returned = list.reduce((s, o) => s + o.returnedAmount, 0);
    const pendingOnly = filterSt.every((x) => x === '待確認' || x === '待出貨'), shippedOnly = filterSt.length === 1 && filterSt[0] === '已出貨';
    const rows = list.map((o) => {
      const a = S.getAgent(o.agentId);
      const primary = (o.status === '待確認' || o.status === '待出貨') && !o.recipient.complete && q.ship === 'missing' ? `<button class="xc-btn xc-btn--sm" data-do="order-shipto" data-id="${e(o.id)}">補填收件資料</button>`
        : o.status === '待確認' ? `<button class="xc-btn xc-btn--sm" data-do="order-confirm" data-id="${e(o.id)}">確認叫貨</button>`
        : o.status === '待出貨' ? `<button class="xc-btn xc-btn--sm" data-do="order-ship" data-id="${e(o.id)}">確認出貨並扣款</button>`
          : o.status === '已出貨' && !o.trackingNo ? `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="order-track" data-id="${e(o.id)}">填物流單號</button>` : '';
      return `<tr data-do="order-open" data-id="${e(o.id)}" class="dk-tr-click${q.id === o.id ? ' is-selected' : ''}">
        <td><div class="xc-num dk-strong">${e(o.no)}</div><div class="xc-fine">${fmt.datetime(o.createdAt)}</div></td>
        <td>${D.avatarName(o.agentName, e(S.tierName(o.tierAtOrder)) + '　上家 ' + e(o.uplineAtOrder))}</td>
        <td class="is-num">${o.items.length} 項<div class="xc-fine">${fmt.num(o.qtyTotal)} 件</div></td>
        <td class="is-num dk-strong">${fmt.money(o.netAmount)}${o.returnedAmount ? `<div class="xc-fine">原 ${fmt.num(o.total)}，退 ${fmt.num(o.returnedAmount)}</div>` : ''}${shipOf(o) ? `<div class="xc-fine">運費 ${D.shipText(shipOf(o))}${shipOf(o).fee && !shipOf(o).fromBalance ? '（另付）' : ''}</div>` : ''}</td>
        <td>${ui.tag(o.pricing.label, o.pricing.protected ? 'gold' : o.pricing.protected === false ? 'warn' : 'plain')}</td>
        <td class="is-num">${profitCell(o)}</td>
        <td>${ui.tag(o.status)}${o.trackingNo ? `<div class="xc-fine xc-num">${e(o.trackingNo)}</div>` : ''}${(o.status === '待確認' || o.status === '待出貨') && !o.recipient.complete ? `<div>${ui.tag('缺收件資料', 'danger')}</div>` : ''}</td>
        <td class="dk-td-act">${primary}</td></tr>`;
    }).join('');
    const meta = `${list.length} 張，合計 ${fmt.money(sum)}${returned ? '（已扣退貨 ' + fmt.money(returned) + '）' : ''}${pendingOnly && holdSum ? '，預扣中 ' + fmt.money(holdSum) : ''}${shippedOnly ? '，利潤 ' + fmt.money(profitSum) : ''}${q.agent ? '，代理：' + e(q.agent) : ''}${q.from || q.to ? '，' + (q.by === 'shipped' ? '出貨日 ' : '訂貨日 ') + fmt.date(q.from) + ' – ' + fmt.date(q.to) : ''}`;
    const html = D.head('處理叫貨出貨', meta + D.listSum({ count: list.length, amount: sum, hold: holdSum, profit: profitSum }),
      `<button class="xc-btn xc-btn--line xc-btn--sm" data-do="ship-export">匯出今日出貨清單</button>`) +
      D.filtered(ctx, [q.agent && '代理 ' + q.agent, kw && '搜尋「' + q.kw + '」', (q.from || q.to) && (q.by === 'shipped' ? '出貨日 ' : '訂貨日 ') + fmt.date(q.from) + ' – ' + fmt.date(q.to), q.track === 'none' && '未填物流單號', q.ship === 'missing' && '缺收件資料'], pendingNote(all, match)) +
      D.tabs(tabs, cur, 'status') +
      D.filterbar({ q, search: { key: 'kw', placeholder: '搜尋叫貨單號或代理' }, people: { key: 'agent', label: '代理', all: '全部代理', options: agentOpts },
        period: { label: q.by === 'shipped' ? '出貨日' : '訂貨日' },
        applied: [q.agent && { label: '代理：' + q.agent, keys: ['agent'] }, kw && { label: '搜尋：' + q.kw, keys: ['kw'] }, (q.from || q.to) && { label: (q.by === 'shipped' ? '出貨日：' : '訂貨日：') + fmt.date(q.from) + ' – ' + fmt.date(q.to), keys: ['from', 'to', 'by'] },
          q.track === 'none' && { label: '未填物流單號', keys: ['track'] }, q.ship === 'missing' && { label: '缺收件資料', keys: ['ship'] }] }) +
      (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-orders"><thead><tr><th>叫貨單號</th><th>代理</th><th class="is-num">品項</th><th class="is-num">總金額</th><th>本單計價</th><th class="is-num">本單利潤</th><th>狀態</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>`
        : ordersEmpty(cur, filterSt, all, match, filtering, q, tabs));
    if (q.id) setTimeout(() => orderDrawer(q.id), 0); else if (D.drawer.key() && D.drawer.key().indexOf('order:') === 0) D.drawer.close(true);
    return html;
  });
  /* 頁籤數字（目前篩選）與側欄徽章（全部代理待確認＋待出貨）的關係說明 */
  function pendingNote(all, match) {
    const pend = all.filter((o) => o.status === '待確認' || o.status === '待出貨');
    const mine = pend.filter(match).length;
    return pend.length === mine ? '' : `頁籤數字依目前篩選計算；側欄徽章 ${pend.length} 為全部代理待確認＋待出貨，其中符合篩選 ${mine} 張`;
  }
  /* 空狀態：說明原因（篩選或真的沒有），並提供清除篩選、改看其他頁籤 */
  function ordersEmpty(cur, filterSt, all, match, filtering, q, tabs) {
    const label = cur || filterSt.join('、');
    const others = all.filter((o) => filterSt.indexOf(o.status) >= 0 && !match(o)).length;
    const alt = tabs.filter((t) => t[0] !== cur && t[2] > 0 && (t[0] === '待確認' || t[0] === '待出貨'))[0] || tabs.filter((t) => t[0] !== cur && t[2] > 0)[0];
    const acts = [];
    if (filtering) acts.push({ label: '清除篩選', keys: 'agent,kw,from,to,by,track,ship' });
    if (alt) acts.push({ label: '查看' + alt[0] + ' ' + alt[2] + ' 張', q: { status: alt[0] } });
    if (filtering) {
      const who = q.agent && !q.kw && !q.from && !q.to ? q.agent + '目前' : '符合篩選的叫貨單中';
      return D.emptyState({ title: who + '沒有' + label + '的叫貨單', text: others ? `其他代理${q.agent ? '' : '或條件'}共有 ${others} 張${e(label)}` : `全部代理目前也沒有${e(label)}的叫貨單`, actions: acts });
    }
    return D.emptyState({ title: '沒有' + label + '的叫貨單', text: label === '待確認' ? '代理在叫貨專區送出叫貨後會出現在這裡' : label === '待出貨' ? '確認叫貨後的單會移到這裡等待出貨' : '', actions: acts });
  }
  function orderDrawer(id) {
    const o = S.getOrder(id);
    if (!o) return D.drawer.close(true);
    const a = S.getAgent(o.agentId);
    const b = !o.recordOnly ? S.getBalance(o.agentId) : null;
    let afterBook = null;
    if (o.status === '已出貨' && !o.recordOnly) { const le = S.listLedger(o.agentId, { type: '叫貨扣款' }).find((x) => x.orderId === o.id); afterBook = le ? le.bookAfter : null; }
    else if (b && o.status !== '已取消') afterBook = b.book - o.holdAmount;
    const profit = o.status === '已出貨' ? o.netProfit : o.status === '已取消' ? null : estProfit(o);
    const steps = ['待確認', '待出貨', '已出貨'];
    const si = steps.indexOf(o.status);
    const main = o.items.filter((l) => l.category !== '體驗品'), trial = o.items.filter((l) => l.category === '體驗品');
    const itemRows = (list, cat) => list.map((l) => `<tr><td>${e(cat)}</td><td>${e(l.name)}${l.spec ? `<span class="dk-dim">　${e(l.spec)}</span>` : ''}</td><td class="is-num">${fmt.num(l.unitPrice)}</td><td class="is-num">${fmt.num(l.qty)}</td><td class="is-num">${fmt.num(l.subtotal)}</td></tr>`).join('');
    const foot = o.status === '待確認' ? `<button class="xc-btn xc-btn--danger xc-btn--sm" data-do="order-cancel" data-id="${o.id}">取消並釋回貨款</button><span class="dk-flex"></span><button class="xc-btn xc-btn--line xc-btn--sm" data-do="order-qty" data-id="${o.id}">修改數量</button><button class="xc-btn xc-btn--sm" data-do="order-confirm" data-id="${o.id}">確認叫貨</button>`
      : o.status === '待出貨' ? `<button class="xc-btn xc-btn--danger xc-btn--sm" data-do="order-cancel" data-id="${o.id}">取消並釋回貨款</button><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="order-reopen" data-id="${o.id}">退回修改</button><span class="dk-flex"></span><button class="xc-btn xc-btn--line xc-btn--sm" data-do="order-qty" data-id="${o.id}">調整數量</button><button class="xc-btn xc-btn--line xc-btn--sm" data-do="order-track" data-id="${o.id}">填物流單號</button><button class="xc-btn xc-btn--sm" data-do="order-ship" data-id="${o.id}">確認出貨並扣款</button>`
        : o.status === '已出貨' ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="order-return" data-id="${o.id}"${o.refundable > 0 && !o.recordOnly ? '' : ' disabled'}>退貨退回</button><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="order-profit" data-id="${o.id}">更正利潤</button><span class="dk-flex"></span><button class="xc-btn xc-btn--line xc-btn--sm" data-do="order-track" data-id="${o.id}">填物流單號</button><button class="xc-btn xc-btn--sm" data-do="order-image" data-id="${o.id}">產出叫貨明細圖</button>`
          : `<span class="dk-flex"></span><button class="xc-btn xc-btn--sm xc-btn--line" data-do="order-image" data-id="${o.id}">產出叫貨明細圖</button>`;
    D.drawer.show('order:' + id, {
      title: `<div class="xc-label">叫貨單</div><div class="dk-drawer__h xc-num">${e(o.no)}</div><div class="xc-row dk-gap-s">${ui.tag(o.status)}${o.recordOnly ? ui.tag('僅紀錄') : ''}</div>`,
      onClose: () => nav.setQuery({ id: null }),
      foot,
      body: `${o.status !== '已取消' ? `<div class="xc-steps dk-steps">${steps.map((s, i) => `<div class="xc-steps__item${i < si ? ' is-done' : i === si ? ' is-current' : ''}">${s === '待出貨' ? '待出貨（備貨中）' : s}</div>`).join('')}</div>` : `<div class="xc-hint xc-hint--danger">已取消：${e(o.cancelReason || '')}，預扣已釋回</div>`}
        <div class="dk-pricing"><span class="xc-label">本單計價</span><div class="dk-pricing__v">${e(o.pricing.label)}</div><span class="xc-fine">送出當下鎖定，之後改價${shipOf(o) ? '、改運費設定' : ''}或改規則不影響這張單</span></div>
        <dl class="dk-dl">
          <div><dt>訂貨日期</dt><dd class="xc-num">${fmt.datetime(o.createdAt)}</dd></div>
          <div><dt>代理</dt><dd><a href="${D.profileHref('agent', o.agentId)}">${e(o.agentName)}</a></dd></div>
          <div><dt>位階</dt><dd>${e(S.tierName(o.tierAtOrder))}</dd></div>
          <div><dt>上家</dt><dd>${e(o.uplineAtOrder)}</dd></div>
          <div><dt>正品小計</dt><dd class="xc-num">${fmt.money(o.mainSubtotal)}</dd></div>
          <div><dt>體驗品小計</dt><dd class="xc-num">${fmt.money(o.trialSubtotal)}</dd></div>
          <div><dt>${shipOf(o) ? '貨品小計' : '總金額'}</dt><dd class="xc-num dk-strong">${fmt.money(o.total)}</dd></div>
          ${shipOf(o) ? `<div><dt>運費</dt><dd class="xc-num">${D.shipText(shipOf(o))}<div class="xc-fine">${e(D.shipNote(shipOf(o)))}</div></dd></div>` : ''}
          <div><dt>${o.status === '已出貨' ? '本次扣款' : o.status === '已取消' ? '已釋回預扣' : '本次預扣'}</dt><dd class="xc-num">${o.recordOnly ? '—' : fmt.money(o.holdAmount)}${o.shippingCharged ? `<div class="xc-fine">貨品 ${fmt.num(o.holdAmount - o.shippingCharged)}＋運費 ${fmt.num(o.shippingCharged)}</div>` : ''}</dd></div>
          <div><dt>出貨後餘額</dt><dd class="xc-num">${afterBook === null ? '—' : fmt.money(afterBook)}</dd></div>
          <div><dt>本單利潤${o.status === '已出貨' ? '' : '（預估）'}</dt><dd class="xc-num xc-blue">${profit === null ? '—' : fmt.money(profit)}</dd></div>
        </dl>
        ${o.returns && o.returns.length ? `<div class="xc-hint">已退貨 ${fmt.money(o.returnedAmount)}，利潤沖減 ${fmt.money(-o.returns.filter((r) => !r.reversedAt).reduce((s, r) => s + r.profitDelta, 0))}${o.status === '已出貨' ? '，剩餘可退 ' + fmt.money(o.refundable) : ''}</div>
          <ul class="dk-list dk-returns">${o.returns.map((r) => `<li class="${r.reversedAt ? 'is-reversed' : ''}"><span class="xc-num">${fmt.datetime(r.at)}</span><span>${r.items ? e(Object.keys(r.items).map((k) => (o.items.find((l) => l.productId === k) || {}).name + ' ×' + r.items[k]).join('、')) : '金額退回'}<span class="dk-dim">　${e(r.reason || '')}</span></span><span class="xc-num">${fmt.money(r.amount)}</span><span>${r.reversedAt ? ui.tag('已沖正', 'muted') : ''}</span></li>`).join('')}</ul>` : ''}
        <h3 class="dk-sub">叫貨明細<span class="xc-fine">${o.items.length} 項 ${fmt.num(o.qtyTotal)} 件</span></h3>
        <div class="dk-mini-table"><table class="xc-table"><thead><tr><th>分類</th><th>商品／規格</th><th class="is-num">單價</th><th class="is-num">數量</th><th class="is-num">小計</th></tr></thead><tbody>${itemRows(main, '正品')}${itemRows(trial, '體驗品')}</tbody></table></div>
        <h3 class="dk-sub">收件與出貨</h3>
        <dl class="dk-dl"><div><dt>收件人</dt><dd>${D.blank(o.recipient.name)}</dd></div><div><dt>電話</dt><dd class="xc-num">${D.blank(o.recipient.phone)}</dd></div><div class="is-wide"><dt>地址</dt><dd>${D.blank(o.recipient.address)}${o.recipient.source ? `<div class="xc-fine">來源：${e(o.recipient.source)}</div>` : ''}</dd></div><div><dt>庫存回報</dt><dd>${D.blank(o.stockNote)}</dd></div><div><dt>物流單號</dt><dd class="xc-num">${D.blank(o.trackingNo)}</dd></div><div><dt>來源</dt><dd>${D.blank(o.source)}</dd></div></dl>
        ${o.status !== '已取消' && !o.recipient.complete ? `<div class="xc-hint xc-hint--danger dk-row-hint">缺收件資料：${e(o.recipient.missing.join('、'))}<button class="xc-btn xc-btn--sm" data-do="order-shipto" data-id="${o.id}">補填收件資料</button></div>` : ''}
        ${o.status === '已出貨' && !o.trackingNo && !o.recordOnly ? `<div class="xc-hint dk-row-hint">尚未填物流單號<button class="xc-btn xc-btn--sm" data-do="order-track" data-id="${o.id}">補填物流單號</button></div>` : ''}
        ${o.log && o.log.length ? `<h3 class="dk-sub">處理歷程</h3><ol class="dk-timeline">${o.log.map((l) => `<li><span class="xc-num">${fmt.datetime(l.at)}</span>${e(l.action)}${l.changes ? `<span class="dk-dim">　${e(l.changes)}</span>` : ''}${l.reason ? `<span class="dk-dim">　${e(l.reason)}</span>` : ''}${l.from !== undefined && l.to !== undefined ? `<span class="dk-dim xc-num">　${fmt.money(l.from)} → ${fmt.money(l.to)}</span>` : ''}</li>`).join('')}</ol>` : ''}
        ${orderNotices(o)}`
    });
  }

  /* 這張單通知過代理的訊息與尚未發送的通知（另一端看得到什麼） */
  function orderNotices(o) {
    const sent = S.listMessages({ targetId: o.agentId }).filter((m) => m.orderId === o.id);
    const pend = S.listPendingNotices({ status: '待發送', agentId: o.agentId }).filter((x) => x.orderId === o.id);
    if (!sent.length && !pend.length) return '';
    return `<h3 class="dk-sub">通知代理<span class="xc-fine">${sent.length} 則已處理${pend.length ? '、' + pend.length + ' 則待發送' : ''}</span></h3><ul class="dk-list dk-notice-list">
      ${pend.map((x) => `<li><span class="xc-num">${fmt.datetime(x.createdAt)}</span><span>${e(x.type)}</span>${ui.tag('待發送', 'warn')}<button class="xc-btn xc-btn--sm" data-do="pending-send" data-id="${e(x.id)}">預覽並發送</button></li>`).join('')}
      ${sent.map((m) => `<li><span class="xc-num">${fmt.datetime(m.at)}</span><button class="dk-clip-btn" data-do="msg-view" data-id="${e(m.id)}">${e(m.type)}｜${e(m.content)}</button>${ui.tag(m.result)}</li>`).join('')}</ul>`;
  }
  D.orderNotices = orderNotices;

  /* ================================================================ 核對加值付款 */
  D.page('/payments', (ctx) => {
    const q = ctx.query, cur = q.status || '待核對';
    const all = S.listPayments();
    const okAgent = (p) => !q.agent || p.agentName === q.agent;
    const list = all.filter((p) => p.status === cur && okAgent(p));
    const tabs = ['待核對', '已入帳', '已退回', '已補件', '已更正'].map((s) => [s, s, all.filter((p) => p.status === s && okAgent(p)).length]);
    const payOpts = S.listAgents({ relation: '直屬', includeArchived: true }).map((a) => [a.name, a.name, (() => { const n = all.filter((p) => p.agentId === a.id && p.status === '待核對').length; return n ? '待核對 ' + n + ' 筆' : ''; })()]);
    const othersPending = all.filter((p) => p.status === cur && !okAgent(p)).length;
    const dupCount = list.filter((p) => p.suspectedDuplicate).length;
    const rows = list.map((p) => `<article class="dk-pay${p.suspectedDuplicate ? ' is-dup' : ''}">
      <button class="dk-pay__shot" data-do="pay-shot" data-id="${e(p.id)}" aria-label="查看截圖">${icon('ledger')}<span>${p.screenshot ? '查看截圖' : '沒有截圖'}</span></button>
      <div class="dk-pay__main">
        <div class="xc-row dk-gap-s">${D.avatarName(p.agentName, '回報時間 ' + fmt.datetime(p.reportedAt), D.profileHref('agent', p.agentId))}${p.suspectedDuplicate ? ui.tag('疑似重複回報') : ''}</div>
        <dl class="dk-dl dk-dl--inline"><div><dt>回報金額</dt><dd class="xc-num dk-strong">${fmt.money(p.amount)}</dd></div><div><dt>匯款日期</dt><dd class="xc-num">${fmt.date(p.paidAt)}</dd></div><div><dt>帳號末五碼</dt><dd class="xc-num">${D.blank(p.last5)}</dd></div><div><dt>備註</dt><dd>${D.blank(p.note)}</dd></div>
        ${p.status === '已入帳' ? `<div><dt>入帳金額</dt><dd class="xc-num">${fmt.money(p.creditedAmount)}</dd></div><div><dt>入帳時間</dt><dd class="xc-num">${fmt.datetime(p.creditedAt)}</dd></div>` : ''}
        ${p.status === '已退回' ? `<div><dt>退回原因</dt><dd>${e(p.returnReason)}</dd></div>` : ''}
        ${p.status === '已更正' ? `<div><dt>原入帳金額</dt><dd class="xc-num">${fmt.money(p.correctedFrom !== undefined ? p.correctedFrom : p.creditedAmount)}</dd></div><div><dt>正確金額</dt><dd class="xc-num">${p.correctTo ? fmt.money(p.correctTo) : '—'}</dd></div><div><dt>更正原因</dt><dd>${e(p.correctReason)}（入帳已沖正）</dd></div>` : ''}
        ${p.status === '已補件' ? `<div><dt>退回原因</dt><dd>${e(p.returnReason)}</dd></div><div><dt>補件</dt><dd>${fmt.datetime(p.resubmittedAt)} 重新上傳${p.resubmittedStatus ? '，新回報' + e(p.resubmittedStatus) : ''}　<a class="dk-link" href="${e(nav.href('/payments', { status: p.resubmittedStatus || '待核對' }))}">查看新的回報</a></dd></div>` : ''}
        ${p.resubmitOf ? `<div><dt>補件</dt><dd>補件重新回報（原回報已退回補件）</dd></div>` : ''}</dl>
        ${(p.history || []).length > 1 ? `<ol class="dk-timeline dk-timeline--inline">${p.history.map((h) => `<li><span class="xc-num">${fmt.datetime(h.at)}</span>${e(h.action)}${h.amount ? `<span class="xc-num">　${/入帳|更正/.test(h.action) ? fmt.signed(h.amount) : '回報 ' + fmt.money(h.amount)}</span>` : ''}${h.reason ? `<span class="dk-dim">　${e(h.reason)}</span>` : ''}</li>`).join('')}</ol>` : ''}
      </div>
      <div class="dk-pay__acts">${p.status === '待核對' ? `<button class="xc-btn xc-btn--sm" data-do="pay-credit" data-id="${e(p.id)}">${icon('check')}核對入帳</button><button class="xc-btn xc-btn--sm xc-btn--line" data-do="pay-edit" data-id="${e(p.id)}">修改入帳金額</button><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="pay-return" data-id="${e(p.id)}">退回補件</button>`
        : p.status === '已入帳' ? `${ui.tag('已入帳')}<button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="pay-correct" data-id="${e(p.id)}">更正入帳金額</button>`
        : p.status === '已更正' ? `${ui.tag('已更正')}${p.correctTo ? `<button class="xc-btn xc-btn--sm" data-do="pay-recredit" data-id="${e(p.id)}">以正確金額重新入帳</button>` : '<span class="xc-fine">款項沒有到帳，不重新入帳</span>'}`
        : ui.tag(p.status === '已退回' ? '等代理補件' : p.status)}</div>
    </article>`).join('');
    return D.head('核對加值付款', (cur === '待核對' ? `入帳前可用貨款不變；入帳後回報不可刪除，更正以「金額更正」處理` : `${list.length} 筆`) + D.listSum({ count: list.length, amount: list.reduce((s, p) => s + (p.status === '已入帳' ? p.creditedAmount : p.amount), 0) })) +
      D.filtered(ctx, [q.agent && '代理 ' + q.agent], othersPending ? '頁籤數字依目前篩選計算；側欄徽章為全部代理待核對筆數' : '') +
      D.tabs(tabs, cur, 'status') +
      D.filterbar({ q, people: { key: 'agent', label: '代理', all: '全部代理', options: payOpts }, applied: [q.agent && { label: '代理：' + q.agent, keys: ['agent'] }] }) +
      (dupCount ? `<div class="xc-hint xc-hint--danger dk-mt">有 ${dupCount} 筆同金額、同日期、同末五碼的回報，標示為疑似重複回報</div>` : '') +
      (list.length ? `<div class="dk-pays">${rows}</div>` : q.agent
        ? D.emptyState({ title: q.agent + '目前沒有' + cur + '的付款回報', text: othersPending ? `其他代理共有 ${othersPending} 筆${e(cur)}` : `全部代理目前也沒有${e(cur)}的付款回報`, actions: [{ label: '清除篩選', keys: 'agent' }] })
        : D.emptyState({ title: cur === '待核對' ? '沒有待核對的付款回報' : '沒有' + cur + '的回報', text: cur === '待核對' ? '代理在「我的貨款」送出付款回報後會出現在這裡' : '' }));
  });

  /* ================================================================ 貨款帳戶總覽 */
  D.page('/accounts', (ctx) => {
    const q = ctx.query;
    const ov = S.accountsOverview();
    const showArch = q.archived === '1';
    const matchStatus = (r) => !q.status || (q.status === '偏低' ? (r.status === '偏低' || r.status === '用完') : r.status === q.status);
    const rows = ov.rows.filter((r) => (showArch || !r.archived) && matchStatus(r) && (!q.tier || S.getAgent(r.agentId).orderTier === q.tier) && (!q.agent || r.name === q.agent));
    const stat = (label, value, nav2, foot, opt) => `<div class="xc-stat dk-stat" data-nav="${e(nav2)}" data-metric="${opt && opt.metric || 'amount'}" data-metric-value="${value}"><span class="xc-label">${label}</span><span class="xc-stat__value${opt && opt.blue ? ' xc-blue' : ''}">${opt && opt.plain ? `<span data-count="${value}" data-count-key="acc-${label}">${value}</span><small class="dk-unit">位</small>` : ui.money(value, { count: true })}</span><span class="xc-stat__foot">${foot}</span></div>`;
    const low = S.getSettings().balance.lowThreshold;
    const body = rows.map((r) => {
      const a = S.getAgent(r.agentId);
      const cap = Math.max(r.entryAmount + r.totalTopUp, 1);
      return `<tr class="${r.archived ? 'is-archived' : ''}"><td>${D.avatarName(r.name, r.archived ? '已封存' : e('入代 ' + fmt.date(r.entryDate)), D.profileHref('agent', r.agentId))}</td>
        <td>${ui.tag(r.tierName, 'plain')}</td>
        <td class="is-num">${fmt.num(r.entryAmount)}</td><td class="is-num">${fmt.num(r.totalTopUp)}</td><td class="is-num">${fmt.num(r.totalDeducted)}</td>
        <td class="is-num">${r.hold ? `<a class="dk-link" href="${e(nav.href('/orders', { status: '待確認,待出貨', agent: r.name }))}">${fmt.num(r.hold)}</a>` : '0'}</td>
        <td class="is-num dk-avail"><span class="dk-strong">${fmt.num(r.available)}</span>${ui.meter(r.available, cap, { status: r.status })}</td>
        <td class="xc-num">${fmt.date(r.lastTopUpAt)}</td>
        <td>${ui.tag(r.status)}</td>
        <td class="dk-td-act"><button class="xc-btn xc-btn--sm xc-btn--line" data-do="topup" data-id="${e(r.agentId)}">登記補貨加值</button><button class="xc-btn xc-btn--sm xc-btn--ghost dk-icon-btn" data-do="acct-more" data-id="${e(r.agentId)}" aria-label="更多動作">⋯</button></td></tr>`;
    }).join('');
    const counts = (s) => ov.rows.filter((r) => !r.archived && (s === '偏低' ? (r.status === '偏低' || r.status === '用完') : r.status === s)).length;
    if (q.ledger) setTimeout(() => ledgerDrawer(q.ledger, q.lg), 0); else if (D.drawer.key() && D.drawer.key().indexOf('ledger:') === 0) D.drawer.close(true);
    return D.head('貨款帳戶總覽', `直屬代理 ${ov.rows.filter((r) => !r.archived).length} 位，偏低門檻 ${fmt.money(low)}` + D.listSum({ count: rows.length }),
      `<button class="xc-btn xc-btn--line xc-btn--sm" data-do="statement">產出月結對帳圖</button><button class="xc-btn xc-btn--sm" data-do="topup">登記補貨加值</button>`) +
      D.filtered(ctx, [q.agent && '代理 ' + q.agent, q.tier && '級別 ' + S.tierName(q.tier), q.status && '貨款狀態 ' + q.status], '上方數字卡為全部直屬代理的合計') +
      `<div class="xc-grid xc-grid--4 dk-stats">
        ${stat('全體帳面餘額', ov.totals.book, nav.href('/ledger', {}), '入代與加值扣除已出貨，點看全體帳務明細', { metric: 'book' })}
        ${stat('預扣中總額', ov.totals.hold, nav.href('/orders', { status: '待確認,待出貨' }), '待確認與待出貨的叫貨單', { metric: 'hold' })}
        ${stat('貨款偏低人數', ov.totals.lowCount, nav.href('/accounts', { status: '偏低' }), '含已用完', { plain: true, blue: ov.totals.lowCount > 0, metric: 'count' })}
        ${stat('本月加值總額', ov.totals.monthTopUp, nav.href('/ledger', { type: '補貨加值', from: S.periodRange('本月').from, to: S.today() }), fmt.date(S.periodRange('本月').from) + ' 起，含後台直接登記')}
      </div>` +
      D.filterbar({ q, people: { key: 'agent', label: '代理', all: '全部代理', options: ov.rows.filter((r) => showArch || !r.archived).map((r) => [r.name, r.name, r.tierName + (r.archived ? '・已封存' : '')]) },
        extra: D.chips([['', '全部'], ['充足', '充足', counts('充足')], ['偏低', '偏低', counts('偏低')], ['已結清', '已結清', counts('已結清')]], q.status || '', 'status', { label: '貨款狀態' }) +
          `<button class="xc-chip${showArch ? ' is-active' : ''}" data-do="setq" data-k="archived" data-v="${showArch ? '' : '1'}">含已封存</button>`,
        applied: [q.agent && { label: '代理：' + q.agent, keys: ['agent'] }, q.tier && { label: '級別：' + S.tierName(q.tier), keys: ['tier'] }, q.status && { label: '貨款狀態：' + q.status, keys: ['status'] }] }) +
      (rows.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table"><thead><tr><th>代理</th><th>叫貨級別</th><th class="is-num">入代金額</th><th class="is-num">累計加值</th><th class="is-num">累計扣款</th><th class="is-num">預扣中</th><th class="is-num">可用貨款</th><th>最近加值日</th><th>貨款狀態</th><th></th></tr></thead><tbody>${body}</tbody></table></div>`
        : D.emptyState({ title: '沒有符合篩選的代理', text: q.status === '偏低' ? '目前沒有可用貨款低於 ' + e(fmt.money(low)) + ' 的代理' : '', actions: [{ label: '清除篩選', keys: 'agent,tier,status' }] }));
  });
  /* ================================================================ 全體帳務明細（/ledger）
   * 貨款帳戶總覽、組織業績總覽的金額卡點進來的名單：type／group／from／to／agent 與卡片同一口徑；頁首列出筆數與合計 */
  D.page('/ledger', (ctx) => {
    const q = ctx.query;
    const types = nav.list(q.type);
    const f = { from: q.from || undefined, to: q.to || undefined };
    if (types.length) f.type = types;
    if (q.group) f.group = q.group;
    let list = S.listLedger(null, f);
    if (q.agent) list = list.filter((x) => (S.getAgent(x.agentId) || {}).name === q.agent);
    list = list.slice().reverse();
    const sum = list.reduce((a, x) => { a.book += x.book; a.hold += x.hold; a.amount += Math.abs(x.amount); return a; }, { book: 0, hold: 0, amount: 0 });
    const filtered = types.length || q.group;
    const agentNames = S.listAgents({ relation: '直屬', includeArchived: true }).map((a) => a.name);
    const meta = `${list.length} 筆，${filtered ? '金額合計 ' + fmt.money(sum.amount) : '帳面合計 ' + fmt.money(sum.book) + '、預扣中 ' + fmt.money(sum.hold) + '、可用 ' + fmt.money(sum.book - sum.hold)}${q.from || q.to ? '，' + fmt.date(q.from) + ' – ' + fmt.date(q.to) : ''}`;
    const rows = list.map((x) => { const a = S.getAgent(x.agentId); return `<tr><td class="xc-num">${fmt.datetime(x.date)}</td><td>${D.avatarName(a ? a.name : '', a && a.status !== 'active' ? '已封存' : '', D.profileHref('agent', x.agentId))}</td><td>${e(x.type)}${x.subtype && x.subtype !== x.type ? `<div class="xc-fine">${e(x.subtype)}</div>` : ''}</td><td>${D.blank([x.note, D.ledgerShip(x), x.reason].filter(Boolean).join('　'))}</td><td class="is-num">${x.book ? fmt.signed(x.book) : '—'}</td><td class="is-num">${x.hold ? fmt.signed(x.hold) : '—'}</td><td class="is-num xc-num">${fmt.num(x.availableAfter)}</td></tr>`; }).join('');
    return D.head('全體帳務明細', meta + D.listSum({ count: list.length, amount: sum.amount, book: sum.book, hold: sum.hold }), `<a class="xc-btn xc-btn--line xc-btn--sm" href="#/accounts">貨款帳戶總覽</a>`) +
      D.filtered(ctx, [q.agent && '代理 ' + q.agent, types.length && '類型 ' + types.join('、'), q.group && '類別 ' + q.group, (q.from || q.to) && '期間 ' + fmt.date(q.from) + ' – ' + fmt.date(q.to)]) +
      D.filterbar({ q, people: { key: 'agent', label: '代理', all: '全部代理', options: agentNames.map((n) => [n, n]) }, period: { label: '期間' },
        extra: D.chips([['', '全部'], ['加值', '加值'], ['扣款', '扣款'], ['調整', '調整']], q.group || '', 'group', { label: '類別' }),
        applied: [q.agent && { label: '代理：' + q.agent, keys: ['agent'] }, types.length && { label: '類型：' + types.join('、'), keys: ['type'] }, (q.from || q.to) && { label: '期間：' + fmt.date(q.from) + ' – ' + fmt.date(q.to), keys: ['from', 'to'] }] }) +
      (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense"><thead><tr><th>日期</th><th>代理</th><th>類型</th><th>說明</th><th class="is-num">帳面變動</th><th class="is-num">預扣變動</th><th class="is-num">可用（該代理）</th></tr></thead><tbody>${rows}</tbody></table></div>` : D.emptyState({ title: (q.agent ? q.agent + '在這個條件下' : '這個條件下') + '沒有帳務明細', text: '可清除篩選或調整期間', actions: [{ label: '清除篩選', keys: 'agent,type,group,from,to' }] }));
  });

  const GROUPS = ['', '加值', '扣款', '調整'];
  function ledgerDrawer(agentId, group) {
    const a = S.getAgent(agentId); if (!a || a.relation !== '直屬') return D.drawer.close(true);
    const b = S.getBalance(agentId);
    const list = S.listLedger(agentId, group ? { group } : {}).slice().reverse();
    const reversed = new Set(S.listLedger(agentId).filter((x) => x.refId).map((x) => x.refId));
    const canRev = (x) => ['入代', '補貨加值', '退貨退回', '金額更正', '退款結清'].indexOf(x.type) >= 0 && !reversed.has(x.id) && !x.refId;
    D.drawer.show('ledger:' + agentId + ':' + (group || ''), {
      title: `<div class="xc-label">帳務明細</div><div class="dk-drawer__h">${e(a.name)}</div><div class="xc-row dk-gap-s">${ui.tag(S.tierName(a.orderTier), 'plain')}${ui.tag(b.status)}</div>`,
      onClose: () => nav.setQuery({ ledger: null, lg: null }),
      foot: `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="acct-more" data-id="${e(agentId)}">更多動作</button><span class="dk-flex"></span><button class="xc-btn xc-btn--line xc-btn--sm" data-do="statement" data-id="${e(agentId)}">產出月結對帳圖</button><button class="xc-btn xc-btn--sm" data-do="topup" data-id="${e(agentId)}">登記補貨加值</button>`,
      body: `<div class="dk-bal3"><div><span class="xc-label">可用貨款</span><span class="xc-num dk-bal3__v xc-blue">${fmt.money(b.available)}</span></div><div><span class="xc-label">預扣中</span><span class="xc-num dk-bal3__v">${fmt.money(b.hold)}</span></div><div><span class="xc-label">帳面餘額</span><span class="xc-num dk-bal3__v">${fmt.money(b.book)}</span></div></div>
      <div class="xc-chips dk-mt">${GROUPS.map((g) => `<button class="xc-chip${(group || '') === g ? ' is-active' : ''}" data-do="setq" data-k="lg" data-v="${g}">${g || '全部'}</button>`).join('')}</div>
      <ol class="dk-ledger">${list.map((x) => {
        const delta = x.book !== 0 ? x.book : -x.hold;
        return `<li><div class="dk-ledger__l"><span class="dk-ledger__type">${e(x.type)}${x.subtype === '重新入帳' ? '<span class="xc-fine">　重新入帳</span>' : x.subtype === '沖正' ? '<span class="xc-fine">　沖正 ' + e(x.refId || '') + '</span>' : ''}</span><span class="xc-fine">${fmt.datetime(x.date)}${x.note ? '　' + e(x.note) : ''}${x.shipping ? '　' + e(D.ledgerShip(x)) : ''}${x.reason ? '　' + e(x.reason) : ''}</span></div>
        <div class="dk-ledger__r"><span class="xc-num ${delta >= 0 ? 'dk-pos' : ''}">${fmt.signed(delta)}</span><span class="xc-fine xc-num">可用 ${fmt.num(x.availableAfter)}</span>${canRev(x) ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="ledger-reverse" data-id="${e(x.id)}">${x.type === '補貨加值' && x.paymentId ? '更正入帳金額' : '沖正'}</button>` : ''}</div></li>`;
      }).join('') || '<li class="dk-dim">沒有明細</li>'}</ol>
      <p class="xc-fine">明細只能新增，不能修改或刪除；預扣類明細依可用貨款計算。</p>`
    });
  }
})();
