/*!
 * 名單與關係（desk/js/pages-people.js）
 *   追蹤關係名單、代理組織名單、客人資料名單、個人關係檔案、重要日子行事曆
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, nav = XC.nav, D = XC.desk, F = D.flow, e = D.e;
  const icon = ui.icon;
  const NODE_STATUS = ['今日節點', '已逾期', '即將到期', '未到期', '已暫停', '已完成'];

  /* 共用動作 */
  D.on('node-more', (el) => {
    const d = el.dataset;
    const paused = d.status === '已暫停';
    D.menu(el, [
      { label: '看 IG', run: () => F.ig(d.pt, d.pid) },
      { label: '記錄聯繫', run: () => F.logContact(d.pt, d.pid, d.node || undefined) },
      d.node ? { label: '延後節點', run: () => F.postpone(d.node) } : null,
      d.node ? { label: '記為未回覆', run: () => F.noReply(d.node) } : null,
      d.node ? (paused ? { label: '恢復追蹤', run: () => F.resume(d.node) } : { label: '暫停追蹤', run: () => F.pause(d.node) }) : null,
      '-',
      { label: '查看個人檔案', run: () => { location.hash = D.profileHref(d.pt, d.pid); } }
    ]);
  });
  D.on('node-postpone', (el) => F.postpone(el.dataset.node));
  D.on('node-pause', (el) => F.pause(el.dataset.node));
  D.on('node-resume', (el) => F.resume(el.dataset.node));
  D.on('node-complete', (el) => F.complete(el.dataset.node));
  D.on('contact', (el) => F.logContact(el.dataset.pt, el.dataset.pid, el.dataset.node || undefined));
  D.on('agent-add', () => F.addAgent());
  D.on('import', (el) => F.importList(el.dataset.kind));
  D.on('customer-add', () => F.addCustomer());
  D.on('service', (el) => F.recordService(el.dataset.id));
  D.on('purchase-of', (el) => F.recordPurchase(el.dataset.id));
  D.on('date-add', (el) => F.addDate(el.dataset.pt, el.dataset.pid));
  D.on('agent-more', (el) => {
    const id = el.dataset.id, a = S.getAgent(id);
    D.menu(el, [
      { label: '查看個人檔案', run: () => { location.hash = D.profileHref('agent', id); } },
      { label: '編輯基本資料', run: () => F.editAgent(id) },
      { label: '變更上家', run: () => F.changeUpline(id) },
      a.relation === '直屬' ? { label: '調整級別', run: () => F.changeTier(id) } : null,
      a.relation === '直屬' ? { label: '查看帳務明細', run: () => nav.go('/accounts', { ledger: id }) } : null,
      '-',
      a.status === 'active' ? { label: '封存代理', danger: true, run: () => F.archiveAgent(id) } : { label: '恢復代理', run: () => F.restoreAgent(id) },
      { label: '刪除代理', danger: true, run: () => F.deleteAgent(id) }
    ]);
  });
  D.on('customer-more', (el) => {
    const id = el.dataset.id, c = S.getCustomer(id);
    D.menu(el, [
      { label: '查看個人檔案', run: () => { location.hash = D.profileHref('customer', id); } },
      { label: '登記客人購買', run: () => F.recordPurchase(id) },
      { label: '登記服務使用', run: () => F.recordService(id) },
      { label: '發送訊息', run: () => D.send([{ type: 'customer', id }], { scene: '回訪關心' }) },
      { label: '記錄聯繫', run: () => F.logContact('customer', id) },
      { label: '編輯基本資料', run: () => F.editCustomer(id) },
      c && !c.convertedAgentId ? { label: '轉為代理', run: () => F.convertToAgent(id) } : null,
      '-',
      c && c.status === 'active' ? { label: '封存客人', danger: true, run: () => F.archiveCustomer(id) } : { label: '恢復客人', run: () => F.restoreCustomer(id) },
      { label: '刪除客人', danger: true, run: () => F.deleteCustomer(id) }
    ]);
  });
  D.on('customer-archive', (el) => F.archiveCustomer(el.dataset.id));
  D.on('customer-restore', (el) => F.restoreCustomer(el.dataset.id));
  D.on('customer-delete', (el) => F.deleteCustomer(el.dataset.id));
  D.on('agent-delete', (el) => F.deleteAgent(el.dataset.id));

  /** 上次聯繫日：聯繫紀錄與發送紀錄取較新者 */
  function lastContact(pid) {
    const c = S.listContacts({ personId: pid }).map((x) => x.date);
    const m = S.listMessages({ targetId: pid }).map((x) => x.at.slice(0, 10));
    return c.concat(m).sort().pop() || null;
  }
  D.lastContact = lastContact;
  function unansweredOf(pid) { return S.listMessages({ targetId: pid, filter: '未回覆' }).filter((m) => !m.auto).length; }

  /* ================================================================ 追蹤關係名單 */
  const sel = new Set();
  D.onChange('sel', (el) => {
    const k = el.value;
    if (el.checked) sel.add(k); else sel.delete(k);
    paintBatch();
  });
  D.onChange('sel-all', (el) => {
    document.querySelectorAll('input[data-change="sel"]').forEach((c) => { c.checked = el.checked; if (el.checked) sel.add(c.value); else sel.delete(c.value); });
    paintBatch();
  });
  function paintBatch() {
    const bar = document.querySelector('.dk-batch'); if (!bar) return;
    const n = sel.size;
    bar.classList.toggle('is-on', n > 0);
    bar.querySelector('[data-n]').textContent = n;
  }
  D.on('batch-send', () => {
    const targets = Array.from(sel).map((k) => { const [type, id] = k.split(':'); return { type, id }; });
    if (!targets.length) return ui.toast('請先勾選對象', { type: 'error' });
    const types = new Set(targets.map((t) => t.type));
    D.send(targets, { scene: types.has('customer') ? '回訪關心' : '關係溫度', type: '批次發送' }).then((r) => { if (!r.cancelled) { sel.clear(); paintBatch(); document.querySelectorAll('input[data-change="sel"],input[data-change="sel-all"]').forEach((c) => { c.checked = false; }); } });
  });
  D.on('batch-clear', () => { sel.clear(); document.querySelectorAll('input[data-change^="sel"]').forEach((c) => { c.checked = false; }); paintBatch(); });

  D.page('/relations', (ctx) => {
    const q = ctx.query, st = S.getSettings();
    const statuses = nav.list(q.status);
    const agents = S.listAgents({ relation: '直屬' });
    const customers = S.listCustomers();
    const allNodes = S.listNodes({});
    /* exscene：排除某情境（工作台「今日該聯繫」帶 exscene=重要日子，與工作台同一條件） */
    const nodeMatch = (n) => (!statuses.length || statuses.indexOf(n.status) >= 0) && (!q.exscene || n.scene !== q.exscene);
    // 每位對象 → 列
    function rowsFor(type, people) {
      const out = [];
      const kw = (q.kw || '').trim().toLowerCase();
      people.forEach((p) => {
        if (kw && [p.name, p.nickname, p.fullName].every((x) => !x || String(x).toLowerCase().indexOf(kw) < 0)) return;
        if (type === 'agent') {
          if (q.activity && D.activity(p.id).key !== q.activity) return;
          if (q.tier && p.orderTier !== q.tier) return;
        } else {
          if (q.stage && p.stage !== q.stage) return;
          if (q.plan && p.plan !== q.plan) return;
          if (q.product && (p.inUse || []).indexOf(q.product) < 0) return;
        }
        if (q.source && p.source !== q.source) return;
        if (q.month && !(p.birthday && +p.birthday.slice(0, 2) === +q.month) && !(S.listImportantDates().some((d) => d.personId === p.id && +d.date.slice(5, 7) === +q.month))) return;
        const mine = allNodes.filter((n) => n.personType === type && n.personId === p.id);
        if (statuses.length || q.exscene) mine.filter(nodeMatch).forEach((n) => out.push({ type, p, n }));
        else out.push({ type, p, n: mine.find((n) => n.status !== '已完成' && n.status !== '已暫停') || mine.find((n) => n.status === '已暫停') || null });
      });
      return out;
    }
    const aRows = rowsFor('agent', agents), cRows = rowsFor('customer', customers);
    setTimeout(() => { const r = document.querySelector('.dk-table tr.is-fresh'); if (r && !r.dataset.seen) { r.dataset.seen = '1'; r.scrollIntoView({ block: 'center', behavior: 'smooth' }); } }, 60);
    const type = q.type || (aRows.length || !cRows.length ? 'agent' : 'customer');
    const rows = (type === 'agent' ? aRows : cRows).sort((x, y) => (x.n ? x.n.date : '9999') < (y.n ? y.n.date : '9999') ? -1 : 1);
    const statusCount = (s) => allNodes.filter((n) => n.status === s && n.personType === type).length;
    const tr = rows.map(({ type: t, p, n }) => {
      const key = t + ':' + p.id;
      const b = t === 'agent' ? S.getBalance(p.id) : null;
      const left = t === 'customer' ? (p.sessionsTotal ? `剩 ${p.sessionsLeft} 次` : '—') : (n ? fmt.days(n.daysLeft) : '—');
      const isFresh = D.isFresh(t, p.id);
      return `<tr class="${isFresh ? 'is-fresh' : ''}" data-row-key="${e(key)}">
        <td class="dk-td-check"><input type="checkbox" data-change="sel" value="${e(key)}"${sel.has(key) ? ' checked' : ''} aria-label="選取 ${e(p.name)}"></td>
        <td>${D.avatarName(p.nickname || p.name, (t === 'agent' ? e(S.tierName(p.orderTier)) + '　' + D.activity(p.id).key : e(D.stageName(p.stage))) + (isFresh ? '　' + ui.tag('剛更新', 'info') : '') + (t === 'customer' && p.contactMissing ? '　' + ui.tag('缺聯絡方式', 'warn') : ''), D.profileHref(t, p.id))}</td>
        <td>${n ? `<div>${e(n.kind)}</div><div class="xc-fine xc-num">${fmt.date(n.date)}</div>` : '<span class="dk-dim">沒有節點</span>'}</td>
        <td>${n ? ui.tag(n.status, n.status === '今日節點' ? 'info' : undefined) : ''}</td>
        ${t === 'customer' ? `<td>${e((p.inUse || []).map(D.productName).join('、') || '—')}</td>` : ''}
        <td class="xc-num">${e(left)}</td>
        ${t === 'agent' ? `<td class="is-num">${fmt.num(b.available)}</td>` : ''}
        <td>${D.blank(p.source)}</td>
        <td class="xc-num">${fmt.date((n && n.lastContactAt) || lastContact(p.id))}</td>
        <td class="is-num">${n ? n.unanswered : unansweredOf(p.id)}</td>
        <td>${D.lineTag(p)}</td>
        <td class="dk-td-act"><button class="xc-btn xc-btn--sm" data-do="send" data-pt="${t}" data-pid="${e(p.id)}" ${n && n.templateId ? `data-tpl="${e(n.templateId)}"` : `data-scene="${t === 'agent' ? '關係溫度' : '回訪關心'}"`} ${n ? `data-node="${e(n.key)}"` : ''} data-type="${n ? (n.scene === '重要日子' ? e(n.kind) : '節點到期關心') : '手動訊息'}">發送訊息</button>
          ${n && n.status === '已暫停' ? `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="node-resume" data-node="${e(n.key)}">恢復追蹤</button>` : ''}
          <button class="xc-btn xc-btn--sm xc-btn--ghost dk-icon-btn" data-do="node-more" data-pt="${t}" data-pid="${e(p.id)}" data-node="${n ? e(n.key) : ''}" data-status="${n ? e(n.status) : ''}" aria-label="更多動作">⋯</button></td></tr>`;
    }).join('');
    const filters = type === 'agent'
      ? D.chips([['', '全部']].concat(D.ACTIVITY.map((k) => [k, k])), q.activity || '', 'activity', { label: '活躍' }) + D.chips([['', '全部']].concat(st.tiers.map((t) => [t.key, t.name])), q.tier || '', 'tier', { label: '制度' })
      : D.chips([['', '全部']].concat(st.customerStages.map((s) => [s.key, s.name])), q.stage || '', 'stage', { label: '階段' }) + D.chips([['', '全部']].concat(st.plans.map((p) => [p.id, p.name])), q.plan || '', 'plan', { label: '制度' }) +
        D.chips([['', '全部']].concat(st.rhythm.productUsage.map((u) => [u.productId, u.name])), q.product || '', 'product', { label: '產品' });
    const months = [['', '全部']].concat(Array.from({ length: 12 }, (_, i) => [String(i + 1), (i + 1) + ' 月']));
    return D.head('追蹤關係名單', `符合篩選：代理 ${aRows.length}、客人 ${cRows.length}${statuses.length ? '，節點狀態 ' + e(statuses.join('、')) : ''}${q.exscene ? '，不含' + e(q.exscene) : ''}` + D.listSum({ count: aRows.length + cRows.length, agents: aRows.length, customers: cRows.length }), `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="purchase">登記客人購買</button>`) +
      D.filtered(ctx, [statuses.length && '節點狀態 ' + statuses.join('、'), q.exscene && '不含' + q.exscene, q.activity && '活躍 ' + q.activity, q.kw && '搜尋「' + q.kw + '」', q.month && '重要日子 ' + q.month + ' 月']) +
      D.tabs([['agent', '代理', aRows.length], ['customer', '客人', cRows.length]], type, 'type') +
      D.filterbar({ q, search: { key: 'kw', placeholder: '搜尋稱呼或姓名' }, applied: [q.kw && { label: '搜尋：' + q.kw, keys: ['kw'] }, q.exscene && { label: '不含' + q.exscene, keys: ['exscene'] }] }) +
      `<div class="dk-filters">
        ${D.chips([['', '全部']].concat(NODE_STATUS.map((s) => [s, s, statusCount(s)])), statuses.join(','), 'status', { label: '狀態' })}
        ${filters}
        <div class="dk-filters__row"><label class="dk-sel"><span class="dk-chips__label">來源管道</span><select class="xc-select" data-change="q" data-k="source"><option value="">全部</option>${st.sourceChannels.map((s) => `<option${q.source === s ? ' selected' : ''}>${e(s)}</option>`).join('')}</select></label>
        <label class="dk-sel"><span class="dk-chips__label">重要日子月份</span><select class="xc-select" data-change="q" data-k="month">${months.map((m) => `<option value="${m[0]}"${(q.month || '') === m[0] ? ' selected' : ''}>${m[1]}</option>`).join('')}</select></label>
        ${Object.keys(q).filter((k) => k !== 'type').length ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="go" data-href="#/relations?type=${type}">清除篩選</button>` : ''}</div>
      </div>` +
      (rows.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense"><thead><tr><th class="dk-td-check"><input type="checkbox" data-change="sel-all" aria-label="全選"></th><th>稱呼</th><th>下一個節點</th><th>狀態</th>${type === 'customer' ? '<th>使用中產品</th><th>剩餘次數</th>' : '<th>剩餘天數</th><th class="is-num">可用貨款</th>'}<th>來源</th><th>上次聯繫日</th><th class="is-num">未回覆</th><th>LINE</th><th></th></tr></thead><tbody>${tr}</tbody></table></div>`
        : D.emptyState({ title: '沒有符合篩選的' + (type === 'agent' ? '代理' : '客人'), text: (type === 'agent' ? cRows.length ? `客人頁籤有 ${cRows.length} 位符合` : '' : aRows.length ? `代理頁籤有 ${aRows.length} 位符合` : ''), actions: [{ label: '清除篩選', href: '#/relations?type=' + type }].concat((type === 'agent' ? cRows.length : aRows.length) ? [{ label: '查看' + (type === 'agent' ? '客人' : '代理'), q: { type: type === 'agent' ? 'customer' : 'agent' } }] : []) })) +
      `<div class="dk-batch${sel.size ? ' is-on' : ''}"><span>已勾選 <b class="xc-num" data-n>${sel.size}</b> 位</span><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="batch-clear">清除</button><button class="xc-btn xc-btn--gold xc-btn--sm" data-do="batch-send">${icon('message')}勾選後批次發送</button></div>`;
  });
  D.onChange('q', (el) => { const p = {}; p[el.dataset.k] = el.value || null; nav.setQuery(p); });

  /* ================================================================ 代理組織名單 */
  D.page('/agents', (ctx) => {
    const q = ctx.query, view = q.view || 'list', st = S.getSettings();
    const showArch = q.archived === '1';
    const all = S.listAgents({ includeArchived: true });
    const list = all.filter((a) => (showArch || a.status === 'active') && (!q.relation || a.relation === q.relation) && (!q.tier || a.orderTier === q.tier));
    const name = (id) => { const a = all.find((x) => x.id === id); return a ? a.name : '星慈'; };
    const rows = list.map((a) => {
      const b = a.relation === '直屬' ? S.getBalance(a.id) : null;
      return `<tr class="${a.status !== 'active' ? 'is-archived' : ''}" data-nav="${e(D.profileHref('agent', a.id))}">
        <td>${D.avatarName(a.fullName || a.name, '稱呼 ' + e(a.nickname || a.name))}</td>
        <td>${a.relation === '直屬' ? ui.tag('直屬代理', 'gold') : ui.tag('下層代理（僅紀錄）', 'muted')}${a.status !== 'active' ? ' ' + ui.tag('已封存') : ''}</td>
        <td>${e(name(a.uplineId))}</td><td>${e(a.introducerId ? name(a.introducerId) : '星慈')}</td><td>${D.blank(a.source)}</td><td class="xc-num">${fmt.date(a.joinedAt)}</td>
        <td>${a.relation === '直屬' ? e(S.tierName(a.orderTier)) : '—'}</td><td>${D.blank(a.leaderTier)}</td>
        <td class="is-num">${b ? fmt.num(b.entryAmount) : '—'}</td><td class="is-num">${b ? fmt.num(b.available) : '—'}</td>
        <td class="dk-mono-s">${a.relation === '直屬' ? D.blank(a.googleAccount) : '—'}</td><td>${a.relation === '直屬' ? D.lineTag(a) : '—'}</td>
        <td class="dk-td-act"><button class="xc-btn xc-btn--sm xc-btn--ghost dk-icon-btn" data-do="agent-more" data-id="${e(a.id)}" aria-label="更多動作">⋯</button></td></tr>`;
    }).join('');
    const directs = all.filter((a) => a.relation === '直屬' && a.status === 'active');
    return D.head('代理組織名單', `直屬代理 ${directs.length} 位，下層代理 ${all.filter((a) => a.relation === '下層' && a.status === 'active').length} 位${view === 'list' && (q.relation || q.tier || showArch) ? '，符合篩選 ' + list.length + ' 位' : ''}` + D.listSum({ count: list.length }),
      `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="import" data-kind="agent">匯入現有名單</button><button class="xc-btn xc-btn--sm" data-do="agent-add">新增代理</button>`) +
      `<div class="dk-filterbar"><div class="xc-segment"><button class="${view === 'list' ? 'is-active' : ''}" data-do="setq" data-k="view" data-v="list">列表檢視</button><button class="${view === 'org' ? 'is-active' : ''}" data-do="setq" data-k="view" data-v="org">組織圖檢視</button></div>
        ${view === 'list' ? D.chips([['', '全部'], ['直屬', '直屬代理'], ['下層', '下層代理']], q.relation || '', 'relation') + D.chips([['', '全部級別']].concat(st.tiers.map((t) => [t.key, t.name])), q.tier || '', 'tier') +
          `<button class="xc-chip${showArch ? ' is-active' : ''}" data-do="setq" data-k="archived" data-v="${showArch ? '' : '1'}">含已封存</button>` : ''}</div>` +
      (view === 'org' ? orgChart(all.filter((a) => a.status === 'active'))
        : (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense"><thead><tr><th>姓名</th><th>身分</th><th>上家</th><th>介紹人</th><th>來源</th><th>加入時間</th><th>叫貨級別</th><th>領導人層級</th><th class="is-num">入代金額</th><th class="is-num">可用貨款</th><th>Google 帳號</th><th>LINE</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : D.emptyState({ title: '沒有符合篩選的代理', actions: [{ label: '清除篩選', keys: 'relation,tier,archived' }] })));
  });
  function orgChart(agents) {
    const self = S.getSelf();
    const node = (a) => {
      const kids = agents.filter((x) => x.uplineId === a.id);
      const b = a.relation === '直屬' ? S.getBalance(a.id) : null;
      return `<li><a class="dk-org__node${a.relation === '下層' ? ' is-record' : ''}" href="${e(D.profileHref('agent', a.id))}">${ui.avatar(a.name, 'xc-avatar--sm')}<span class="dk-org__name">${e(a.nickname || a.name)}</span><span class="dk-org__meta">${a.relation === '直屬' ? e(S.tierName(a.orderTier)) + (b ? '　' + fmt.money(b.available) : '') : '下層（僅紀錄）'}</span></a>${kids.length ? `<ul>${kids.map(node).join('')}</ul>` : ''}</li>`;
    };
    const directs = agents.filter((a) => a.relation === '直屬');
    return `<div class="dk-org xc-card"><ul class="dk-org__tree"><li><div class="dk-org__node is-upline">${ui.avatar(self.upline, 'xc-avatar--sm xc-avatar--light')}<span class="dk-org__name">${e(self.upline)}</span><span class="dk-org__meta">${e(self.uplineLeaderTier)}・上線（僅標示）</span></div>
      <ul><li><a class="dk-org__node is-self" href="#/settings/tiers">${ui.avatar(self.displayName, 'xc-avatar--sm')}<span class="dk-org__name">${e(self.displayName)}</span><span class="dk-org__meta">${e(self.leaderTier)}・${e(S.tierName(self.orderTier))}</span></a>
      <ul>${directs.map(node).join('')}</ul></li></ul></li></ul>
      <div class="dk-org__legend xc-fine"><span><i class="is-self"></i>星慈</span><span><i></i>直屬代理（點擊看個人檔案）</span><span><i class="is-record"></i>下層代理，僅紀錄</span><span><i class="is-upline"></i>上線，僅標示</span></div></div>`;
  }

  /* ================================================================ 客人資料名單 */
  D.page('/customers', (ctx) => {
    const q = ctx.query, st = S.getSettings(), self = S.getSelf();
    const showArch = q.archived === '1';
    const list = S.listCustomers({ stage: q.stage || undefined, tag: q.tag || undefined, source: q.source || undefined, includeArchived: showArch, noContact: q.contact === 'missing' || undefined });
    const all = S.listCustomers();
    const missingN = all.filter((c) => c.contactMissing).length;
    const rows = list.map((c) => {
      const intro = c.introducerId ? (S.getCustomer(c.introducerId) || {}).name : null;
      return `<tr class="${c.status !== 'active' ? 'is-archived' : ''}${D.isFresh('customer', c.id) ? ' is-fresh' : ''}" data-nav="${e(D.profileHref('customer', c.id))}">
        <td>${D.avatarName(c.name, (c.status !== 'active' ? '已封存' : c.referrals ? '已介紹 ' + c.referrals + ' 人' : '') + (c.contactMissing ? ' ' + ui.tag('缺聯絡方式', 'warn') : ''))}</td>
        <td>${c.stage ? ui.tag(D.stageName(c.stage), 'plain') : '—'}</td>
        <td>${c.tags.map((t) => ui.tag(t, t === '合作夥伴' ? 'gold' : 'muted')).join(' ') || '—'}</td>
        <td>${D.blank(intro)}</td><td>${D.blank(c.source)}</td><td class="xc-num">${fmt.date(c.joinedAt)}</td>
        <td>${e(c.inUse.map(D.productName).join('、') || '—')}</td>
        <td class="is-num">${c.storedValue ? fmt.num(c.storedValue) : '—'}</td>
        <td class="is-num">${c.sessionsTotal ? c.sessionsLeft + ' / ' + c.sessionsTotal : '—'}</td>
        <td class="is-num">${fmt.num(c.totalSpent)}</td>
        <td class="xc-num">${c.birthday ? e(c.birthday.replace('-', '.')) : '—'}</td><td>${D.blank(c.ig)}</td><td>${D.lineTag(c)}${!c.lineBound && c.line && c.line.displayName ? `<div class="xc-fine">${e(c.line.displayName)}</div>` : ''}</td>
        <td class="dk-td-act">${c.contactMissing ? `<button class="xc-btn xc-btn--sm" data-do="customer-edit" data-id="${e(c.id)}">補上聯絡方式</button>` : ''}<button class="xc-btn xc-btn--sm xc-btn--line" data-do="service" data-id="${e(c.id)}">登記服務使用</button><button class="xc-btn xc-btn--sm xc-btn--ghost dk-icon-btn" data-do="customer-more" data-id="${e(c.id)}" aria-label="更多動作">⋯</button></td></tr>`;
    }).join('');
    return D.head('客人資料名單', `名單 ${all.length} 位，預約 App 客人總數 ${fmt.num(self.customerHeadcount)} 位` + D.listSum({ count: list.length }),
      `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="import" data-kind="customer">匯入現有名單</button><button class="xc-btn xc-btn--sm xc-btn--line" data-do="service">登記服務使用</button><button class="xc-btn xc-btn--sm xc-btn--line" data-do="purchase">登記客人購買</button><button class="xc-btn xc-btn--sm" data-do="customer-add">新增客人</button>`) +
      `<div class="dk-filters">${D.chips([['', '全部']].concat(st.customerStages.map((s) => [s.key, s.name, all.filter((c) => c.stage === s.key).length])), q.stage || '', 'stage', { label: '階段' })}
      ${D.chips([['', '全部'], ['合作夥伴', '合作夥伴', all.filter((c) => c.tags.indexOf('合作夥伴') >= 0).length]], q.tag || '', 'tag', { label: '標籤' })}
      ${D.chips([['', '全部']].concat(st.sourceChannels.map((s) => [s, s])), q.source || '', 'source', { label: '來源' })}
      ${D.chips([['', '全部'], ['missing', '缺聯絡方式', missingN]], q.contact || '', 'contact', { label: '聯絡方式' })}
      <button class="xc-chip${showArch ? ' is-active' : ''}" data-do="setq" data-k="archived" data-v="${showArch ? '' : '1'}">含已封存</button></div>` +
      (q.contact === 'missing' && list.length ? `<div class="xc-hint dk-mt">沒有 IG 也沒有 LINE 的客人無法回訪，也無法分辨同名的客人；按「補上聯絡方式」填入 IG 或 LINE 名稱</div>` : '') +
      (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense"><thead><tr><th>稱呼</th><th>客人階段</th><th>標籤</th><th>介紹人</th><th>來源</th><th>加入時間</th><th>使用中產品</th><th class="is-num">儲值餘額</th><th class="is-num">剩餘次數</th><th class="is-num">累計消費</th><th>生日</th><th>IG</th><th>LINE</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : D.emptyState({ title: q.contact === 'missing' ? '所有客人都有聯絡方式' : '沒有符合篩選的客人', actions: [{ label: '清除篩選', keys: 'stage,tag,source,archived,contact' }] }));
  });

  /* ================================================================ 個人關係檔案 */
  D.on('profile-pick', (el) => { location.hash = D.profileHref(el.dataset.pt, el.dataset.pid); });
  D.page('/people/:type/:id', (ctx) => {
    const type = ctx.params.type === 'customer' ? 'customer' : 'agent', id = ctx.params.id;
    const p = D.person(type, id);
    if (!p) return D.head('個人關係檔案') + D.empty('查無此人', '可能已被刪除', '<a class="xc-btn xc-btn--sm" href="#/agents">回到代理組織名單</a>');
    return type === 'agent' ? agentProfile(p) : customerProfile(p);
  });
  D.page('/people', () => {
    const ag = S.listAgents(), cs = S.listCustomers();
    return D.head('個人關係檔案', '選擇一位代理或客人') + `<div class="dk-people-pick"><section class="xc-card"><h2 class="xc-h2">代理</h2><div class="dk-pick">${ag.map((a) => `<a href="${D.profileHref('agent', a.id)}">${ui.avatar(a.name, 'xc-avatar--sm')}<span>${e(a.nickname || a.name)}</span></a>`).join('')}</div></section><section class="xc-card"><h2 class="xc-h2">客人</h2><div class="dk-pick">${cs.map((c) => `<a href="${D.profileHref('customer', c.id)}">${ui.avatar(c.name, 'xc-avatar--sm')}<span>${e(c.name)}</span></a>`).join('')}</div></section></div>`;
  });
  function profileHead(p, type, tags, extraBtns) {
    return `<header class="dk-prof-head">
      <a class="dk-back" href="${type === 'agent' ? '#/agents' : '#/customers'}">${type === 'agent' ? '代理組織名單' : '客人資料名單'}</a>
      <div class="dk-prof-head__main">${ui.avatar(p.nickname || p.name, 'xc-avatar--lg')}<div><h1 class="xc-h1">${e(p.fullName || p.name)}${p.nickname && p.nickname !== p.name ? `<span class="dk-prof-nick">${e(p.nickname)}</span>` : ''}</h1><div class="xc-row dk-gap-s">${tags}</div></div></div>
      <div class="dk-head__actions">
        <button class="xc-btn xc-btn--sm" data-do="send" data-pt="${type}" data-pid="${e(p.id)}" data-scene="${type === 'agent' ? '關係溫度' : '回訪關心'}">${icon('message')}發送訊息</button>
        <button class="xc-btn xc-btn--sm xc-btn--line" data-do="ig" data-pt="${type}" data-pid="${e(p.id)}">看 IG</button>
        <button class="xc-btn xc-btn--sm xc-btn--line" data-do="contact" data-pt="${type}" data-pid="${e(p.id)}">記錄聯繫</button>
        ${type === 'customer' || p.relation === '直屬' ? `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="date-add" data-pt="${type}" data-pid="${e(p.id)}">加入行事曆</button>` : ''}${extraBtns || ''}
      </div></header>`;
  }
  function sec(title, body, act, cls) { return `<section class="dk-sec ${cls || ''}"><header class="dk-sec__head"><h2 class="xc-h2">${e(title)}</h2>${act || ''}</header>${body}</section>`; }
  function kv(pairs) { return `<dl class="dk-dl dk-dl--2">${pairs.filter(Boolean).map(([k, v]) => `<div><dt>${e(k)}</dt><dd>${v}</dd></div>`).join('')}</dl>`; }
  function datesSection(type, p) {
    const items = [];
    if (p.birthday) items.push(['生日', p.birthday.replace('-', '.'), '每年']);
    if (type === 'agent' && p.joinedAt) items.push(['加入週年', fmt.date(p.joinedAt).slice(5), '每年']);
    S.listImportantDates().filter((d) => d.personId === p.id).forEach((d) => items.push([d.title, fmt.date(d.date), d.repeat ? '每年' : '單次', d.id]));
    return sec('重要日子', items.length ? `<ul class="dk-list">${items.map((x) => `<li><span>${e(x[0])}</span><span class="xc-num">${e(x[1])}</span><span class="xc-fine">${e(x[2])}</span>${x[3] ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="date-remove" data-id="${e(x[3])}">移除</button>` : '<span></span>'}</li>`).join('')}</ul>` : '<p class="dk-dim">尚未記錄重要日子</p>',
      `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="date-add" data-pt="${type}" data-pid="${e(p.id)}">新增</button>`);
  }
  D.on('date-remove', (el) => ui.confirm({ title: '移除重要日子', message: XC.gas && XC.gas.active ? '移除後不再提醒，Google 行事曆上的事件一併移除。' : '移除後不再提醒；串接 Google 行事曆後會一併移除行事曆上的事件。', confirmLabel: '移除', danger: true }).then((ok) => { if (ok) ui.act(() => S.removeImportantDate(el.dataset.id), '已移除'); }));
  function nodesSection(type, p) {
    const list = S.listNodes({ personType: type, personId: p.id });
    return sec('節點歷程', list.length ? `<ul class="dk-nodes">${list.map((n) => `<li class="is-${e(n.status)}"><span class="dk-nodes__dot"></span><div><div class="dk-strong">${e(n.kind)}</div><div class="xc-fine xc-num">${fmt.date(n.date)}　${e(fmt.days(n.daysLeft))}${n.unanswered ? '　未回覆 ' + n.unanswered + ' 次' : ''}</div></div>${ui.tag(n.status, n.status === '今日節點' ? 'info' : undefined)}
      <span class="dk-nodes__acts">${n.status === '已暫停' ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="node-resume" data-node="${e(n.key)}">恢復追蹤</button>` : n.status !== '已完成' ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="node-postpone" data-node="${e(n.key)}">延後節點</button><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="node-pause" data-node="${e(n.key)}">暫停追蹤</button><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="node-complete" data-node="${e(n.key)}">完成</button>` : ''}</span></li>`).join('')}</ul>` : '<p class="dk-dim">目前沒有節點</p>');
  }
  function contactsSection(type, p) {
    const c = S.listContacts({ personId: p.id }).map((x) => ({ at: x.date, kind: x.method, text: x.summary + (x.nextDate ? '　下次 ' + fmt.date(x.nextDate) : ''), tag: '聯繫' }));
    const m = S.listMessages({ targetId: p.id }).map((x) => ({ at: x.at, kind: x.type, text: x.content, tag: x.result, replied: x.replied, id: x.id }));
    const all = c.concat(m).sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 12);
    return sec('聯繫紀錄', all.length ? `<ol class="dk-timeline dk-timeline--rich">${all.map((x) => `<li><span class="xc-num xc-fine">${fmt.datetime(x.at)}</span><div><div class="xc-row dk-gap-s"><span class="dk-strong">${e(x.kind)}</span>${ui.tag(x.tag, x.tag === '聯繫' ? 'plain' : undefined)}${x.id ? (x.replied ? ui.tag('已回覆') : `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="replied" data-id="${e(x.id)}">標記已回覆</button>`) : ''}</div><p class="dk-clip">${e(x.text)}</p></div></li>`).join('')}</ol>` : '<p class="dk-dim">還沒有聯繫紀錄</p>',
      `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="contact" data-pt="${type}" data-pid="${e(p.id)}">記錄聯繫</button>`);
  }
  D.on('replied', (el) => ui.act(() => S.markReplied(el.dataset.id), '已標記回覆，節點完成'));
  D.on('agent-edit', (el) => F.editAgent(el.dataset.id));
  D.on('customer-edit', (el) => F.editCustomer(el.dataset.id));
  D.on('convert', (el) => F.convertToAgent(el.dataset.id));
  D.on('payout', (el) => F.payout(el.dataset.id));
  D.on('tier-change', (el) => F.changeTier(el.dataset.id));
  D.on('agent-archive', (el) => F.archiveAgent(el.dataset.id));
  D.on('agent-restore', (el) => F.restoreAgent(el.dataset.id));
  D.on('upline', (el) => F.changeUpline(el.dataset.id));
  D.on('pair', (el) => F.pairLine(el.dataset.pt, el.dataset.pid));
  D.on('unpair', (el) => F.unpairLine(el.dataset.pt, el.dataset.pid));

  function agentProfile(a) {
    const direct = a.relation === '直屬';
    const upName = a.uplineId ? (S.getAgent(a.uplineId) || {}).name : '星慈';
    const b = direct ? S.getBalance(a.id) : null;
    const orders = S.listOrders({ agentId: a.id, includeRecordOnly: true });
    const shipped = orders.filter((o) => o.status === '已出貨');
    const act = direct ? D.activity(a.id) : null;
    const tags = (direct ? ui.tag('直屬代理', 'gold') + ui.tag(S.tierName(a.orderTier), 'plain') : ui.tag('下層代理（僅紀錄）', 'muted')) + (a.leaderTier ? ui.tag(a.leaderTier, 'gold') : '') + (act ? D.activityTag(act.key) : '') + (a.status !== 'active' ? ui.tag('已封存') : '');
    let html = profileHead(a, 'agent', tags);
    if (direct) {
      html += `<div class="xc-grid xc-grid--4 dk-stats">
        <div class="xc-stat" data-nav="${e(nav.href('/accounts', { ledger: a.id }))}"><span class="xc-label">可用貨款</span><span class="xc-stat__value xc-blue">${ui.money(b.available, { count: true })}</span><span class="xc-stat__foot">${ui.tag(b.status)}</span></div>
        <div class="xc-stat" data-nav="${e(nav.href('/orders', { status: '待確認,待出貨', agent: a.name }))}" data-metric="hold" data-metric-value="${b.hold}"><span class="xc-label">預扣中</span><span class="xc-stat__value">${ui.money(b.hold, { count: true })}</span><span class="xc-stat__foot">帳面餘額 ${fmt.money(b.book)}</span></div>
        <div class="xc-stat" data-nav="${e(nav.href('/orders', { status: '已出貨', agent: a.name }))}" data-metric="amount" data-metric-value="${shipped.reduce((s, o) => s + o.netAmount, 0)}"><span class="xc-label">累計叫貨</span><span class="xc-stat__value">${ui.money(shipped.reduce((s, o) => s + o.netAmount, 0), { count: true })}</span><span class="xc-stat__foot">${shipped.length} 張已出貨</span></div>
        <div class="xc-stat" data-nav="${e(nav.href('/orders', { status: '已出貨', agent: a.name }))}" data-metric="profit" data-metric-value="${shipped.reduce((s, o) => s + o.netProfit, 0)}"><span class="xc-label">利潤累計</span><span class="xc-stat__value">${ui.money(shipped.reduce((s, o) => s + o.netProfit, 0), { count: true })}</span><span class="xc-stat__foot">出貨時鎖定</span></div></div>`;
    }
    const ledger = direct ? S.listLedger(a.id).slice(-6).reverse() : [];
    html += `<div class="dk-prof">
      <div class="dk-prof__col">
        ${sec('基本資料', kv([['姓名', e(a.fullName || a.name)], ['稱呼', e(a.nickname || a.name)], ['上家', e(upName)], ['介紹人', e(a.introducerId ? (S.getAgent(a.introducerId) || {}).name : '星慈')], ['來源管道', D.blank(a.source)], ['加入時間', fmt.date(a.joinedAt)],
          direct ? ['叫貨級別', e(S.tierName(a.orderTier))] : null, ['領導人層級', D.blank(a.leaderTier)], direct ? ['入代金額', `<span class="xc-num">${fmt.money(a.entryAmount)}</span>`] : null, direct ? ['入代日期', fmt.date(a.entryDate)] : null,
          ['生日', a.birthday ? e(a.birthday.replace('-', '.')) : D.blank(null)], ['IG 帳號', D.blank(a.ig)],
          direct ? ['Google 帳號', D.blank(a.googleAccount)] : null, direct ? ['官方 LINE', D.lineTag(a) + (a.line && a.line.displayName ? ' <span class="xc-fine">' + e(a.line.displayName) + '</span>' : '')] : null, direct ? ['收件資料', D.blank(fmt.shipTo(a.shipTo))] : null, ['喜好與備註', D.blank(a.notes)]]),
          `<span class="xc-row dk-gap-s"><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="upline" data-id="${e(a.id)}">變更上家</button>${direct ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="tier-change" data-id="${e(a.id)}">調整級別</button>` : ''}<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="agent-edit" data-id="${e(a.id)}">編輯</button></span>`)}
        ${datesSection('agent', a)}
        ${direct ? nodesSection('agent', a) : ''}
        ${contactsSection('agent', a)}
      </div>
      <div class="dk-prof__col">
        ${sec('叫貨紀錄', orders.length ? `<div class="dk-mini-table xc-table-wrap"><table class="xc-table"><thead><tr><th>叫貨單號</th><th>日期</th><th>狀態</th><th class="is-num">金額</th></tr></thead><tbody>${orders.map((o) => `<tr ${o.recordOnly ? '' : `data-nav="${e(nav.href('/orders', { status: o.status, id: o.id }))}"`}><td class="xc-num">${e(o.no)}</td><td class="xc-num">${fmt.date(o.createdAt)}</td><td>${ui.tag(o.status)}${o.recordOnly ? ' ' + ui.tag('僅紀錄') : ''}</td><td class="is-num">${fmt.num(o.total)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="dk-dim">尚無叫貨</p>',
          direct ? `<a class="dk-more" href="${e(nav.href('/orders', { status: '待確認,待出貨,已出貨,已取消', agent: a.name }))}">處理叫貨出貨</a>` : '')}
        ${direct ? sec('帳務明細', `<ol class="dk-ledger">${ledger.map((x) => { const d = x.book !== 0 ? x.book : -x.hold; return `<li><div class="dk-ledger__l"><span class="dk-ledger__type">${e(x.type)}</span><span class="xc-fine">${fmt.datetime(x.date)}</span></div><div class="dk-ledger__r"><span class="xc-num ${d >= 0 ? 'dk-pos' : ''}">${fmt.signed(d)}</span><span class="xc-fine xc-num">可用 ${fmt.num(x.availableAfter)}</span></div></li>`; }).join('')}</ol>`, `<a class="dk-more" href="${e(nav.href('/accounts', { ledger: a.id }))}">查看帳務明細</a>`) : ''}
        ${direct ? sec('級別紀錄', a.tierHistory.length ? `<ul class="dk-list">${a.tierHistory.map((t) => `<li><span class="xc-num">${fmt.date(t.date)}</span><span>${e(S.tierName(t.from))} → ${e(S.tierName(t.to))}</span><span class="xc-fine">${e(t.reason)}</span><span></span></li>`).join('')}</ul>` : `<p class="dk-dim">入代至今維持 ${e(S.tierName(a.orderTier))}</p>`) : ''}
        ${direct ? sec('利潤紀錄', shipped.length ? `<ul class="dk-list">${shipped.map((o) => `<li><span class="xc-num">${fmt.date(o.shippedAt)}</span><span class="xc-num">${e(o.no)}</span><span class="xc-fine">${e(o.profitRule ? (o.profitRule.method === 'ratio' ? '依比例 ' + D.pct(o.profitRule.rate) : o.profitRule.method) : '原始資料')}${o.profitLog && o.profitLog.length ? '，已更正' : ''}</span><span class="xc-num dk-strong">${fmt.money(o.netProfit)}</span></li>`).join('')}</ul>` : '<p class="dk-dim">尚無已出貨的叫貨單</p>') : ''}
        ${sec('帳號與封存', `<p class="dk-p">封存後不出現在名單與排行，歷史業績保留。有預扣中叫貨單或貨款餘額不為零時不可封存。沒有任何紀錄的代理可直接刪除。</p>`, `<span class="xc-row dk-gap-s">${a.status === 'active' ? `<button class="xc-btn xc-btn--danger xc-btn--sm" data-do="agent-archive" data-id="${e(a.id)}">封存代理</button>` : `<button class="xc-btn xc-btn--line xc-btn--sm" data-do="agent-restore" data-id="${e(a.id)}">恢復代理</button>`}<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="agent-delete" data-id="${e(a.id)}">刪除代理</button></span>`)}
      </div></div>`;
    return html;
  }
  function customerProfile(c) {
    const ps = S.partnerSummary(c.id);
    const intro = c.introducerId ? S.getCustomer(c.introducerId) : null;
    const plan = c.plan ? S.getSettings().plans.find((x) => x.id === c.plan) : null;
    const isPartner = c.tags.indexOf('合作夥伴') >= 0 || ps.referrals > 0;
    const tags = (c.stage ? ui.tag(D.stageName(c.stage), 'plain') : '') + c.tags.map((t) => ui.tag(t, t === '合作夥伴' ? 'gold' : 'muted')).join('') + D.lineTag(c) + (c.status !== 'active' ? ui.tag('已封存') : '');
    let html = profileHead(c, 'customer', tags, c.convertedAgentId ? `<a class="xc-btn xc-btn--sm xc-btn--line" href="${D.profileHref('agent', c.convertedAgentId)}">查看代理檔案</a>` : `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="convert" data-id="${e(c.id)}">轉為代理</button>`);
    const purchases = (c.purchases || []).slice().reverse();
    const services = (c.services || []).slice().reverse();
    html += `<div class="dk-prof"><div class="dk-prof__col">
      ${sec('基本資料', kv([['稱呼', e(c.name)], ['客人階段', c.stage ? e(D.stageName(c.stage)) : D.blank(null)], ['介紹人', intro ? `<a href="${D.profileHref('customer', intro.id)}">${e(intro.name)}</a>` : D.blank(null)], ['來源管道', D.blank(c.source)], ['加入時間', fmt.date(c.joinedAt)], ['生日', c.birthday ? e(c.birthday.replace('-', '.')) : D.blank(null)], ['IG 帳號', D.blank(c.ig)], ['LINE', c.line && c.line.bound ? '已綁定' + (c.line.displayName ? '（' + e(c.line.displayName) + '）' : '') : c.line && c.line.displayName ? e(c.line.displayName) + '（未綁定）' : D.blank(null)], ['電話', D.blank(c.phone)], ['使用中產品', e(c.inUse.map(D.productName).join('、') || '—')], ['累計消費', `<span class="xc-num">${fmt.money(c.totalSpent)}</span>`], ['喜好與備註', D.blank(c.notes)]]), `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="customer-edit" data-id="${e(c.id)}">編輯</button>`)}
      ${datesSection('customer', c)}
      ${nodesSection('customer', c)}
      ${contactsSection('customer', c)}
    </div><div class="dk-prof__col">
      ${sec('儲值與療程', `<div class="dk-plan"><div><span class="xc-label">方案名稱</span><div class="dk-strong">${plan ? e(plan.name) : '—'}</div></div><div><span class="xc-label">儲值金額</span><div class="xc-num">${plan && plan.amount ? fmt.money(plan.amount + (plan.bonus || 0)) : '—'}</div></div><div><span class="xc-label">儲值餘額</span><div class="xc-num xc-blue">${fmt.money(c.storedValue)}</div></div><div><span class="xc-label">總次數</span><div class="xc-num">${c.sessionsTotal || 0}</div></div><div><span class="xc-label">已用次數</span><div class="xc-num">${c.sessionsUsed || 0}</div></div><div><span class="xc-label">剩餘次數</span><div class="xc-num dk-strong">${c.sessionsLeft}</div></div><div><span class="xc-label">最近服務日</span><div class="xc-num">${fmt.date(c.lastServiceAt)}</div></div></div>
        ${c.sessionsTotal ? ui.meter(c.sessionsLeft, c.sessionsTotal, { status: c.sessionsLeft <= 2 ? '偏低' : '' }) : ''}
        ${services.length ? `<h3 class="dk-sub">服務使用</h3><ul class="dk-list">${services.map((s) => `<li><span class="xc-num">${fmt.date(s.at)}</span><span>扣 ${s.sessions} 次${s.storedDeduct ? '、儲值 ' + fmt.money(s.storedDeduct) : ''}</span><span class="xc-fine">${e(s.note)}</span><span></span></li>`).join('')}</ul>` : ''}`,
        `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="service" data-id="${e(c.id)}">登記服務使用</button>`)}
      ${sec('購買紀錄', purchases.length ? `<ul class="dk-list">${purchases.map((x) => `<li><span class="xc-num">${fmt.date(x.at)}</span><span>${e(x.planId ? D.planName(x.planId) : D.productName(x.productId))}${x.qty > 1 ? ' ×' + x.qty : ''}</span><span class="xc-fine">開始 ${fmt.date(x.startDate)}</span><span class="xc-num dk-strong">${fmt.money(x.amount)}</span></li>`).join('')}</ul>` : `<p class="dk-dim">名單建立前的消費合計 ${fmt.money(c.totalSpent)}，之後的購買會逐筆列在這裡</p>`,
        `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="purchase-of" data-id="${e(c.id)}">登記客人購買</button>`)}
      ${isPartner ? sec('合作夥伴', `<div class="dk-plan dk-plan--3"><div><span class="xc-label">已介紹人數</span><div class="xc-num dk-strong">${ps.referrals}</div></div><div><span class="xc-label">分潤累計</span><div class="xc-num">${fmt.money(ps.earned)}</div></div><div><span class="xc-label">已發放金額</span><div class="xc-num">${fmt.money(ps.paidOut)}</div></div></div>
        ${ps.referrals ? `<div class="dk-pick dk-mt">${S.listCustomers().filter((x) => x.introducerId === c.id).map((x) => `<a href="${D.profileHref('customer', x.id)}">${ui.avatar(x.name, 'xc-avatar--sm')}<span>${e(x.name)}</span></a>`).join('')}</div>` : ''}<p class="xc-fine">每介紹 1 位分潤 ${fmt.money(S.getSettings().partnerBonusPerReferral)}，介紹人數依客人資料的介紹人自動計算</p>`,
        `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="payout" data-id="${e(c.id)}">登記分潤發放</button>`) : ''}
      ${sec('名單與封存', `<p class="dk-p">${c.status === 'active' ? '封存後不出現在客人名單、排行與追蹤名單，紀錄保留，可隨時恢復。' : '這位客人已封存，紀錄保留。'}有購買、服務或發送紀錄者只能封存；建錯且沒有紀錄的名單可刪除。</p>`,
        `<span class="xc-row dk-gap-s">${c.status === 'active' ? `<button class="xc-btn xc-btn--danger xc-btn--sm" data-do="customer-archive" data-id="${e(c.id)}">封存客人</button>` : `<button class="xc-btn xc-btn--line xc-btn--sm" data-do="customer-restore" data-id="${e(c.id)}">恢復客人</button>`}<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="customer-delete" data-id="${e(c.id)}">刪除客人</button></span>`)}
    </div></div>`;
    return html;
  }

  /* ================================================================ 重要日子行事曆 */
  function eventsIn(ym) {
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7), mm = ym.slice(5, 7);
    const out = [];
    /* 對象範圍與工作台、追蹤名單相同：直屬且未封存的代理、未封存的客人（下層代理僅紀錄，不列入） */
    const people = S.listAgents({ relation: '直屬' }).map((a) => ['agent', a]).concat(S.listCustomers().map((c) => ['customer', c]));
    people.forEach(([t, p]) => {
      if (p.birthday && p.birthday.slice(0, 2) === mm) out.push({ date: ym + '-' + p.birthday.slice(3, 5), title: '生日', pt: t, pid: p.id, name: p.nickname || p.name });
      if (t === 'agent' && p.joinedAt && p.joinedAt.slice(5, 7) === mm && +p.joinedAt.slice(0, 4) < y) out.push({ date: ym + '-' + p.joinedAt.slice(8, 10), title: '加入週年', pt: t, pid: p.id, name: p.nickname || p.name });
    });
    S.listImportantDates().forEach((d) => {
      const p = D.person(d.personType, d.personId); if (!p || !S.inNodeScope(d.personType, d.personId)) return;
      if ((d.repeat && d.date.slice(5, 7) === mm) || (!d.repeat && d.date.slice(0, 7) === ym)) out.push({ date: ym + '-' + d.date.slice(8, 10), title: d.title, pt: d.personType, pid: d.personId, name: p.nickname || p.name, id: d.id });
    });
    return out.sort((a, b) => a.date < b.date ? -1 : 1);
  }
  D.on('cal-sync', (el) => {
    if (XC.gas && XC.gas.active) {
      /* 正式部署版：資料中心把生日、加入週年與重要日子單向寫入專用日曆 */
      el.disabled = true;
      return XC.gas.call('calendar.sync', {}).then((r) => { el.disabled = false; ui.toast('已同步到 Google 行事曆「' + r.calendar + '」：新增 ' + r.created + '、更新 ' + r.updated + '、移除 ' + r.removed); },
        (er) => { el.disabled = false; ui.toast((er && er.message) || '同步失敗', { type: 'error', duration: 6000 }); });
    }
    /* Google 行事曆尚未串接：不顯示「已同步」，改說明目前狀態 */
    ui.modal({ title: '同步到 Google 行事曆', body: '<p class="dk-p">Google 行事曆尚未串接。重要日子已記錄在系統內，工作台與追蹤名單會照常提醒；串接後會把生日、加入週年與自訂紀念日單向寫入行事曆。</p>', foot: [{ label: '知道了', onClick: (c) => c() }, { label: '查看串接狀態', variant: 'ghost', onClick: (c) => { c(); nav.go('/settings/accounts', { sub: '串接狀態' }); } }] });
  });
  D.page('/calendar', (ctx) => {
    const q = ctx.query, view = q.view || 'month';
    const t = S.today();
    const ym = q.ym || (q.date ? q.date.slice(0, 7) : t.slice(0, 7));
    const y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    const prev = m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0');
    const next = m === 12 ? (y + 1) + '-01' : y + '-' + String(m + 1).padStart(2, '0');
    const ev = eventsIn(ym);
    const sel = q.date || null;
    let body;
    if (view === 'month') {
      const first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
      let cells = '';
      for (let i = 0; i < first; i++) cells += '<div class="dk-cal__cell is-out"></div>';
      for (let d = 1; d <= days; d++) {
        const iso = ym + '-' + String(d).padStart(2, '0');
        const es = ev.filter((x) => x.date === iso);
        cells += `<div class="dk-cal__cell${iso === t ? ' is-today' : ''}${iso === sel ? ' is-sel' : ''}" data-nav="${e(nav.href('/calendar', { view, ym, date: iso }))}"><span class="dk-cal__d xc-num">${d}</span>${es.map((x) => `<a class="dk-cal__ev" href="${D.profileHref(x.pt, x.pid)}">${e(x.name)}　${e(x.title)}</a>`).join('')}</div>`;
      }
      body = `<div class="dk-cal xc-card"><div class="dk-cal__wk">${'日一二三四五六'.split('').map((w) => `<span>${w}</span>`).join('')}</div><div class="dk-cal__grid">${cells}</div></div>`;
      if (sel) {
        const es = ev.filter((x) => x.date === sel);
        body += `<section class="dk-sec dk-mt">${D.listSum({ count: es.length })}<header class="dk-sec__head"><h2 class="xc-h2">${fmt.date(sel)}（${D.weekday(sel)}）</h2><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="setq" data-k="date" data-v="">關閉</button></header>${es.length ? evList(es) : '<p class="dk-dim">這天沒有重要日子</p>'}</section>`;
      }
    } else body = ev.length ? `<section class="dk-sec">${evList(ev)}</section>` : D.emptyState({ title: y + '.' + String(m).padStart(2, '0') + ' 沒有重要日子', text: '這個月沒有生日、加入週年或自訂紀念日；可按右上角「新增重要日子」加入', actions: [{ label: '查看下個月', q: { ym: next } }] });
    return D.head('重要日子行事曆', '生日、加入週年與自訂紀念日；串接 Google 行事曆後單向同步',
      `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="cal-sync">同步到 Google 行事曆</button><button class="xc-btn xc-btn--sm" data-do="date-add">新增重要日子</button>`) +
      `<div class="dk-filterbar"><div class="xc-segment"><button class="${view === 'month' ? 'is-active' : ''}" data-do="setq" data-k="view" data-v="month">月曆檢視</button><button class="${view === 'list' ? 'is-active' : ''}" data-do="setq" data-k="view" data-v="list">清單檢視</button></div>
      <div class="dk-cal__nav"><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="setq" data-k="ym" data-v="${prev}" data-k2="date" data-v2="" aria-label="上個月">‹</button><span class="xc-h3 xc-num">${y}.${String(m).padStart(2, '0')}</span><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="setq" data-k="ym" data-v="${next}" data-k2="date" data-v2="" aria-label="下個月">›</button>${ym !== t.slice(0, 7) ? `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="setq" data-k="ym" data-v="${t.slice(0, 7)}">本月</button>` : ''}</div><span class="xc-meta">本月 ${ev.length} 個重要日子</span></div>` + body;
  });
  function evList(es) {
    return `<ul class="dk-list dk-list--ev">${es.map((x) => `<li><span class="xc-num">${fmt.date(x.date)}（${D.weekday(x.date)}）</span><span>${D.avatarName(x.name, e(x.title), D.profileHref(x.pt, x.pid))}</span><span class="xc-fine">${e(fmt.days(D.diffDays(S.today(), x.date)))}</span><span class="dk-row__acts"><button class="xc-btn xc-btn--sm" data-do="send" data-pt="${x.pt}" data-pid="${e(x.pid)}" data-scene="重要日子" data-type="${e(x.title)}" ${x.title === '生日' ? 'data-tpl="t-birthday-1"' : x.title === '加入週年' ? 'data-tpl="t-anniv-1"' : ''}>發送訊息</button></span></li>`).join('')}</ul>`;
  }
})();
