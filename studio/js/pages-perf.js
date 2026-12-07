/*!
 * 業績與利潤（desk/js/pages-perf.js）
 *   組織業績總覽（9 個指標）、直屬代理業績表、經營排行榜（頒獎台）— 全部由 XC.store 的真實資料計算
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, nav = XC.nav, D = XC.desk, F = D.flow, e = D.e, C = D.chart;
  const PERIODS = ['本月', '上月', '本季', '年度', '自訂期間'];

  /* 期間 → {from,to}；自訂期間由 from/to 查詢參數帶入 */
  function rangeOf(q) {
    if (q.period === '自訂期間' || (!q.period && q.from)) return { from: q.from || S.periodRange('年度').from, to: q.to || S.today() };
    return S.periodRange(q.period || '本月');
  }
  function prevRange(r) {
    const days = D.diffDays(r.from, r.to) + 1;
    const f = new Date(r.from + 'T00:00');
    // 整月對整月
    if (r.from.slice(8) === '01') {
      const months = (+r.to.slice(0, 4) - +r.from.slice(0, 4)) * 12 + (+r.to.slice(5, 7) - +r.from.slice(5, 7)) + 1;
      const pf = new Date(f.getFullYear(), f.getMonth() - months, 1), pt = new Date(f.getFullYear(), f.getMonth(), 0);
      if (r.to === S.today()) { const cut = new Date(pf.getFullYear(), pf.getMonth() + months - 1, +r.to.slice(8)); return { from: D.ymd(pf), to: D.ymd(cut < pt ? cut : pt) }; }
      return { from: D.ymd(pf), to: D.ymd(pt) };
    }
    return { from: D.addDays(r.from, -days), to: D.addDays(r.from, -1) };
  }
  D.rangeOf = rangeOf;
  const perf = (r, inc) => S.performance({ period: { from: r.from, to: r.to }, includeRecordOnly: !!inc });
  function periodQuery(q) { const o = { period: q.period || '本月' }; if (o.period === '自訂期間') { o.from = q.from; o.to = q.to; } return o; }
  /* 期間 → 名單頁查詢：叫貨單依出貨日（業績口徑）、帳務明細依明細日期 */
  const shippedQ = (r, extra) => Object.assign({ status: '已出貨', by: 'shipped', from: r.from, to: r.to }, extra || {});
  const ledgerQ = (r, extra) => Object.assign({ from: r.from, to: r.to }, extra || {});
  const mt = (k, v) => ` data-metric="${k}" data-metric-value="${v}"`;
  function periodBar(q) {
    const cur = q.period || '本月', r = rangeOf(q);
    return `<div class="dk-period"><div class="xc-segment">${PERIODS.map((p) => `<button class="${p === cur ? 'is-active' : ''}" data-do="period" data-v="${p}">${p}</button>`).join('')}</div>
      ${cur === '自訂期間' ? `<span class="dk-range"><input type="date" class="xc-input" value="${e(r.from)}" data-change="range" data-k="from" aria-label="開始日期"><span>至</span><input type="date" class="xc-input" value="${e(r.to)}" data-change="range" data-k="to" aria-label="結束日期"></span>` : `<span class="xc-meta xc-num">${fmt.date(r.from)} – ${fmt.date(r.to)}</span>`}</div>`;
  }
  D.on('period', (el) => { const v = el.dataset.v; if (v === '自訂期間') { const r = rangeOf(nav.current().query); nav.setQuery({ period: v, from: r.from, to: r.to }); } else nav.setQuery({ period: v, from: null, to: null }); });
  D.onChange('range', (el) => { const p = {}; p[el.dataset.k] = el.value; nav.setQuery(p); });

  function monthsBack(n) {
    const t = S.today(); const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1 - i, 1);
      const last = new Date(d.getFullYear(), d.getMonth() + 1, 0);
      out.push({ label: (d.getMonth() + 1) + '月', from: D.ymd(d), to: D.ymd(last) > t ? t : D.ymd(last), ym: D.ymd(d).slice(0, 7) });
    }
    return out;
  }
  function chg(cur, prev) {
    if (!prev) return cur ? '<span class="dk-delta is-up">新增</span>' : '<span class="dk-delta">持平</span>';
    const p = (cur - prev) / prev;
    return `<span class="dk-delta ${p > 0 ? 'is-up' : p < 0 ? 'is-down' : ''}">${p > 0 ? '＋' : p < 0 ? '－' : ''}${Math.abs(p * 100).toFixed(1)}%</span>`;
  }
  D.chg = chg;
  const card = (title, sub, body, opt) => `<section class="dk-panel ${opt && opt.cls || ''}"${opt && opt.nav ? '' : ''}><header class="dk-panel__head"><h2 class="dk-panel__title">${e(title)}</h2>${sub ? `<span class="xc-meta">${sub}</span>` : ''}${opt && opt.action ? `<span class="dk-flex"></span>${opt.action}` : ''}</header>${body}</section>`;
  const listBtn = (href) => `<a class="xc-btn xc-btn--line xc-btn--sm" data-nav="${e(href)}" href="${e(href)}">查看名單</a>`;

  /* ================================================================ 組織業績總覽 */
  D.page('/performance', (ctx) => {
    const q = ctx.query, r = rangeOf(q), pr = prevRange(r), pq = periodQuery(q);
    const P = perf(r), PP = perf(pr);
    const rows = P.rows.filter((x) => !x.archived);
    const allRows = P.rows;   // 含已封存代理：與合計同一口徑（各級別利潤、業績集中度）
    const directs = S.listAgents({ relation: '直屬' });
    const tiers = S.getSettings().tiers;
    const T = P.totals, TP = PP.totals;

    /* 1 業績與變化 */
    const months = monthsBack(12);
    const series = months.map((m) => ({ label: m.label, value: perf(m).totals.amount, from: m.from, to: m.to }));
    const curYm = r.to.slice(0, 7);
    const bars = C.bars(series.map((s) => ({ label: s.label, value: s.value, highlight: s.value > 0 && s.from.slice(0, 7) >= r.from.slice(0, 7) && s.from.slice(0, 7) <= curYm, nav: nav.href('/performance/agents', { period: '自訂期間', from: s.from, to: s.to }), metric: 'amount' })), { label: '近 12 個月業績', height: 230, width: innerWidth < 600 ? 380 : 680 });
    const avg = series.reduce((s, x) => s + x.value, 0) / series.filter((x) => x.value).length || 0;
    const m1 = card('業績與變化', `${fmt.date(r.from)} – ${fmt.date(r.to)}`, `
      <div class="dk-big" data-nav="${e(nav.href('/performance/agents', pq))}"${mt('amount', T.amount)}><span class="xc-money dk-big__v">${ui.money(T.amount, { count: true })}</span>${chg(T.amount, TP.amount)}<span class="xc-meta">較前期 ${fmt.money(TP.amount)}，已出貨 ${T.orderCount} 張叫貨單</span></div>
      <div class="dk-legend"><span><i style="background:${C.colors.BLUE}"></i>所選期間</span><span><i style="background:${C.colors.STONE}"></i>其他月份</span><span class="xc-fine">有出貨月份平均 ${fmt.money(Math.round(avg))}，點擊月份看業績表</span></div>${bars}`, { cls: 'is-span2' });

    /* 2 利潤 */
    const byTier = tiers.map((t) => ({ t, v: allRows.filter((x) => x.tier === t.key).reduce((s, x) => s + x.profit, 0) }));
    const maxT = Math.max(1, ...byTier.map((x) => x.v));
    const m2 = card('利潤', '出貨時鎖定', `<div class="dk-big" data-nav="${e(nav.href('/ranking', Object.assign({ tab: 'agent', dim: '利潤貢獻' }, pq)))}"${mt('profit', T.profit)}><span class="dk-big__v">${ui.money(T.profit, { count: true })}</span>${chg(T.profit, TP.profit)}</div>
      <div class="xc-label dk-mt">依代理叫貨級別</div>${C.hbars(byTier.map((x) => ({ label: x.t.name, value: x.v, max: maxT, nav: nav.href('/performance/agents', Object.assign({ tier: x.t.key, record: '0' }, pq)), metric: 'profit' })))}
      <div class="dk-kv-line"><span class="xc-meta">利潤率（整體）</span><span class="xc-num dk-strong">${T.amount ? D.pct(T.profit / T.amount, 1) : '—'}</span></div>`);

    /* 3 貨款進出 */
    const ledger = S.listLedger(null, { from: r.from, to: r.to });
    const spanDays = D.diffDays(r.from, r.to);
    let buckets = [];
    if (spanDays <= 62) { let s = r.from; while (s <= r.to) { const end = D.addDays(s, 6) > r.to ? r.to : D.addDays(s, 6); buckets.push({ label: fmt.md(s) + '–', from: s, to: end }); s = D.addDays(end, 1); } }
    else { const start = new Date(r.from + 'T00:00'); for (let d = new Date(start.getFullYear(), start.getMonth(), 1); D.ymd(d) <= r.to; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) { const last = new Date(d.getFullYear(), d.getMonth() + 1, 0); buckets.push({ label: (d.getMonth() + 1) + '月', from: D.ymd(d) < r.from ? r.from : D.ymd(d), to: D.ymd(last) > r.to ? r.to : D.ymd(last) }); } }
    const sumType = (list, types) => list.filter((x) => types.indexOf(x.type) >= 0).reduce((s, x) => s + Math.abs(x.amount), 0);
    const inLedger = (b) => ledger.filter((x) => x.date.slice(0, 10) >= b.from && x.date.slice(0, 10) <= b.to);
    const topIn = sumType(ledger, ['入代', '補貨加值']), deducted = sumType(ledger, ['叫貨扣款']);
    const holdNow = S.accountsOverview().totals.hold;
    const m3 = card('貨款進出', '', `<div class="dk-trio">
        <div data-nav="${e(nav.href('/ledger', ledgerQ(r, { group: '加值' })))}"${mt('amount', topIn)}><span class="xc-label">加值入帳</span><span class="xc-num dk-trio__v">${fmt.num(topIn)}</span></div>
        <div data-nav="${e(nav.href('/ledger', ledgerQ(r, { type: '叫貨扣款' })))}"${mt('amount', deducted)}><span class="xc-label">叫貨扣款</span><span class="xc-num dk-trio__v">${fmt.num(deducted)}</span></div>
        <div data-nav="${e(nav.href('/orders', { status: '待確認,待出貨' }))}"${mt('hold', holdNow)}><span class="xc-label">預扣中</span><span class="xc-num dk-trio__v">${fmt.num(holdNow)}</span></div></div>
      <div class="dk-legend"><span><i style="background:${C.colors.INK}"></i>加值入帳（含入代）</span><span><i style="background:${C.colors.STONE}"></i>叫貨扣款</span></div>
      ${C.pairs(buckets.map((b) => { const l = inLedger(b); return { label: b.label, a: sumType(l, ['入代', '補貨加值']), b: sumType(l, ['叫貨扣款']), navA: nav.href('/ledger', ledgerQ(b, { group: '加值' })), navB: nav.href('/ledger', ledgerQ(b, { type: '叫貨扣款' })), metric: 'amount' }; }), { aName: '加值入帳', bName: '叫貨扣款', label: '貨款進出', width: innerWidth < 600 ? 320 : 380, height: 200 })}`);

    /* 4 活躍分布 */
    const actCount = {}; D.ACTIVITY.forEach((k) => { actCount[k] = 0; });
    directs.forEach((a) => { actCount[D.activity(a.id).key] += 1; });
    const actCls = { '活躍': 'is-ok', '放緩': 'is-warn', '沉睡': 'is-danger', '入代後未叫貨': 'is-muted' };
    const rhA = S.getSettings().rhythm;
    const actDesc = { '活躍': rhA.activeDays + ' 天內有叫貨', '放緩': (rhA.activeDays + 1) + '–' + rhA.slowDays + ' 天', '沉睡': '超過 ' + rhA.slowDays + ' 天', '入代後未叫貨': '尚未出貨' };
    const m4 = card('活躍分布', '依最近一次叫貨', `${C.stack(D.ACTIVITY.map((k) => ({ label: k, value: actCount[k], cls: actCls[k], nav: nav.href('/relations', { type: 'agent', activity: k }), metric: 'agents' })))}
      <ul class="dk-legend-list">${D.ACTIVITY.map((k) => `<li data-nav="${e(nav.href('/relations', { type: 'agent', activity: k }))}"${mt('agents', actCount[k])}><span class="dk-dot ${actCls[k]}"></span><span class="dk-strong">${k}</span><span class="xc-meta">${actDesc[k]}</span><span class="xc-num">${actCount[k]}</span><span class="xc-num xc-fine">${directs.length ? D.pct(actCount[k] / directs.length) : '0%'}</span></li>`).join('')}</ul>`,
      { action: listBtn(nav.href('/relations', { type: 'agent' })) });

    /* 5 成長與衰退 */
    const prevMap = {}; PP.rows.forEach((x) => { prevMap[x.agentId] = x.amount; });
    const deltas = rows.map((x) => ({ x, d: x.amount - (prevMap[x.agentId] || 0), p: prevMap[x.agentId] ? (x.amount - prevMap[x.agentId]) / prevMap[x.agentId] : (x.amount ? 1 : 0) }));
    const up = deltas.filter((z) => z.d > 0).sort((a, b) => b.d - a.d).slice(0, 3);
    const down = deltas.filter((z) => z.d < 0).sort((a, b) => a.d - b.d).slice(0, 3);
    const gl = (list, cls) => list.length ? list.map((z) => `<li data-nav="${e(D.profileHref('agent', z.x.agentId))}">${D.avatarName(z.x.name, e(z.x.tierName))}<span class="xc-num dk-delta ${cls}">${fmt.signed(z.d)}</span></li>`).join('') : '<li class="dk-dim">沒有</li>';
    const m5 = card('成長與衰退', '與前期相比', `<div class="dk-gd"><div><div class="xc-label">成長最多</div><ul class="dk-mini-list">${gl(up, 'is-up')}</ul></div><div><div class="xc-label">衰退最多</div><ul class="dk-mini-list">${gl(down, 'is-down')}</ul></div></div>`,
      { action: listBtn(nav.href('/ranking', Object.assign({ tab: 'agent', dim: '成長幅度' }, pq))) });

    /* 6 業績集中度 */
    const sorted = rows.filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
    const segCols = [C.colors.BLUE, C.colors.INK, '#5A5D66', '#8E8A80', C.colors.STONE, '#ECE8E0', '#F3F0EA'];
    const segs = sorted.slice(0, 5).map((x, i) => ({ label: x.name, value: x.amount, color: segCols[i], nav: D.profileHref('agent', x.agentId) }));
    const others = sorted.slice(5).reduce((s, x) => s + x.amount, 0);
    if (others) segs.push({ label: '其餘', value: others, color: segCols[5], nav: nav.href('/performance/agents', Object.assign({ rest: '5', record: '0' }, pq)), metric: 'amount' });
    /* 已封存代理的歷史業績仍在合計內，圓環另列一塊，各塊占比加總為 100% */
    if (T.archived && T.archived.amount) segs.push({ label: '已封存代理', value: T.archived.amount, color: segCols[6], nav: nav.href('/performance/agents', Object.assign({ archivedOnly: '1' }, pq)), metric: 'amount' });
    const top = sorted[0];
    const m6 = card('業績集中度', '各代理占比', T.amount ? `<div class="dk-donut-wrap">${C.donut(segs, { center: top ? D.pct(top.amount / T.amount) : '', centerLabel: top ? top.name + ' 占比' : '', label: '業績集中度' })}
      <ul class="dk-legend-list">${segs.map((s) => `<li data-nav="${e(s.nav)}"${s.metric ? mt(s.metric, s.value) : ''}><span class="dk-dot" style="background:${s.color}"></span><span class="dk-strong">${e(s.label)}</span><span class="xc-num">${D.pct(s.value / T.amount, 1)}</span><span class="xc-num xc-fine">${C.shortNum(s.value)}</span></li>`).join('')}</ul></div>` : noData());

    /* 7 級別分布 */
    const tierHead = tiers.map((t) => ({ t, n: directs.filter((a) => a.orderTier === t.key).length, amt: allRows.filter((x) => x.tier === t.key).reduce((s, x) => s + x.amount, 0) }));
    const m7 = card('級別分布', '人數與業績占比', `${C.hbars(tierHead.map((x) => ({ label: x.t.name, value: x.n, max: Math.max(1, directs.length), text: x.n + ' 位', nav: nav.href('/agents', { relation: '直屬', tier: x.t.key }), metric: 'count' })))}
      <p class="xc-fine dk-mt">${tierHead.filter((x) => x.n).map((x) => `${x.t.name} ${x.n} 位貢獻 ${T.amount ? D.pct(x.amt / T.amount) : '0%'} 業績`).join('；') || '尚無直屬代理'}</p>`);

    /* 8 貨款消化率 */
    const ov = S.accountsOverview().rows.filter((x) => !x.archived);
    const rate = (list) => { const inn = list.reduce((s, x) => s + x.entryAmount + x.totalTopUp, 0); return inn ? list.reduce((s, x) => s + x.totalDeducted, 0) / inn : 0; };
    const overall = rate(ov);
    const m8 = card('貨款消化率', '累計叫貨扣款 ÷（入代＋加值）', `<div class="dk-big" data-nav="${e(nav.href('/accounts', {}))}"><span class="dk-big__v xc-num"><span data-count="${Math.round(overall * 100)}" data-count-key="digest">${Math.round(overall * 100)}</span><small>%</small></span></div>
      ${C.hbars(tiers.map((t) => { const l = ov.filter((x) => S.getAgent(x.agentId).orderTier === t.key); const v = rate(l); return { label: t.name, value: v, max: 1, text: l.length ? D.pct(v) : '—', nav: nav.href('/accounts', { tier: t.key }) }; }))}`);

    /* 9 新進代理表現 */
    const since = D.addDays(S.today(), -90);
    const fresh = directs.filter((a) => (a.entryDate || a.joinedAt || '') >= since).sort((a, b) => a.entryDate < b.entryDate ? 1 : -1);
    const m9 = card('新進代理表現', '近 90 天入代', fresh.length ? `<div class="dk-mini-table xc-table-wrap"><table class="xc-table dk-table"><thead><tr><th>代理</th><th>級別</th><th>入代日期</th><th class="is-num">入代金額</th><th class="is-num">首單金額</th><th class="is-num">累計叫貨</th><th>入代金額消化</th><th>活躍狀態</th></tr></thead><tbody>${fresh.map((a) => {
      const os = S.listOrders({ agentId: a.id }).filter((o) => o.status !== '已取消').sort((x, y) => x.createdAt < y.createdAt ? -1 : 1);
      const shippedAmt = os.filter((o) => o.status === '已出貨').reduce((s, o) => s + o.netAmount, 0);
      const b = S.getBalance(a.id); const act = D.activity(a.id);
      const dig = b.entryAmount ? b.totalDeducted / b.entryAmount : 0;
      return `<tr data-nav="${e(D.profileHref('agent', a.id))}"><td>${D.avatarName(a.name, '')}</td><td>${ui.tag(S.tierName(a.orderTier), 'plain')}</td><td class="xc-num">${fmt.date(a.entryDate)}</td><td class="is-num">${fmt.num(b.entryAmount)}</td><td class="is-num">${os[0] ? fmt.num(os[0].total) : '—'}</td><td class="is-num">${fmt.num(shippedAmt)}</td><td class="dk-dig">${ui.meter(Math.min(dig, 1), 1)}<span class="xc-num">${D.pct(dig)}</span></td><td>${D.activityTag(act.key)}</td></tr>`;
    }).join('')}</tbody></table></div>` : noData('近 90 天沒有新入代的代理'), { cls: 'is-span3', action: listBtn(nav.href('/agents', { relation: '直屬' })) });

    return D.head('組織業績總覽', `直屬代理 ${directs.length} 位，業績以出貨日認列`, '') + periodBar(q) +
      `<div class="dk-dash">${m1}${m2}${m3}${m4}${m6}${m5}${m7}${m8}${m9}</div>`;
  });
  function noData(t) { return `<div class="dk-nodata">${e(t || '這個期間沒有出貨紀錄')}<br><button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="period" data-v="年度">改看年度</button></div>`; }

  /* ================================================================ 直屬代理業績表 */
  D.on('perf-toggle', (el) => { const q = nav.current().query; nav.setQuery({ open: q.open === el.dataset.id ? null : el.dataset.id }); });
  D.on('perf-export', () => {
    const q = nav.current().query, r = rangeOf(q);
    const P = perf(r, true), PP = perf(prevRange(r));
    const lines = [['叫貨人', '叫貨人階級', '上級', '叫貨金額', '叫貨總數量', '上級利潤', '加值金額', '可用貨款', '月對月變化', '活躍狀態']];
    P.rows.filter((x) => !x.archived).forEach((x) => { const pv = (PP.rows.find((y) => y.agentId === x.agentId) || {}).amount || 0; lines.push([x.name, x.relation === '直屬' ? x.tierName : '下層', x.upline, x.amount, x.qty, x.relation === '直屬' ? x.profit : recordProfit(x.agentId, r), x.topUp, x.available === undefined ? '' : x.available, pv ? ((x.amount - pv) / pv * 100).toFixed(1) + '%' : '', x.relation === '直屬' ? D.activity(x.agentId).key : '僅紀錄']); });
    F.download('直屬代理業績表_' + r.from + '_' + r.to + '.csv', lines); ui.toast('已匯出試算表');
  });
  D.on('perf-statement', () => F.statementPick());
  function recordProfit(agentId, r) {
    return S.listOrders({ agentId, status: '已出貨', includeRecordOnly: true }).filter((o) => o.shippedAt.slice(0, 10) >= r.from && o.shippedAt.slice(0, 10) <= r.to).reduce((s, o) => s + (o.profit || 0), 0);
  }
  D.page('/performance/agents', (ctx) => {
    const q = Object.assign({ period: ctx.query.period || (ctx.query.from ? '自訂期間' : '年度') }, ctx.query);
    const r = rangeOf(q), pr = prevRange(r);
    const P = perf(r, true), PP = perf(pr), Pdirect = perf(r);
    const prevMap = {}; PP.rows.forEach((x) => { prevMap[x.agentId] = x.amount; });
    /* rest＝5：業績集中度「其餘」（第 6 名起的直屬代理）；archivedOnly：只看已封存代理小計 */
    const restIds = q.rest ? new Set(Pdirect.rows.filter((x) => !x.archived && x.amount > 0).sort((a, b) => b.amount - a.amount).slice(+q.rest).map((x) => x.agentId)) : null;
    const rows = P.rows.filter((x) => !x.archived && !q.archivedOnly && (!q.tier || x.tier === q.tier) && (!q.agent || x.name === q.agent) && (x.relation === '直屬' || (q.record !== '0' && !q.rest)) && (!restIds || restIds.has(x.agentId)))
      .sort((a, b) => (a.relation === b.relation ? b.amount - a.amount : a.relation === '直屬' ? -1 : 1));
    /* 已封存代理：合計含其歷史業績，表格另列小計，使各列加總＝合計 */
    const archRows = (q.rest || q.agent ? [] : Pdirect.rows.filter((x) => x.archived && (!q.tier || x.tier === q.tier)));
    const arch = archRows.reduce((a, x) => { a.amount += x.amount; a.qty += x.qty; a.profit += x.profit; a.topUp += x.topUp; a.n += 1; return a; }, { amount: 0, qty: 0, profit: 0, topUp: 0, n: 0 });
    const directRows = rows.filter((x) => x.relation === '直屬');
    const shown = directRows.reduce((a, x) => { a.amount += x.amount; a.qty += x.qty; a.profit += x.profit; a.topUp += x.topUp; return a; }, { amount: arch.amount, qty: arch.qty, profit: arch.profit, topUp: arch.topUp });
    const T = Pdirect.totals;
    const pq = periodQuery(q);
    const body = rows.map((x) => {
      const isDirect = x.relation === '直屬';
      const profit = isDirect ? x.profit : recordProfit(x.agentId, r);
      const open = q.open === x.agentId;
      const prods = Object.keys(x.byProduct).sort((a, b) => x.byProduct[b] - x.byProduct[a]);
      return `<tr class="dk-tr-click${open ? ' is-open' : ''}" data-do="perf-toggle" data-id="${e(x.agentId)}">
        <td><div class="dk-perf__who"><span class="dk-caret">${open ? '−' : '＋'}</span>${D.avatarName(x.name, '', D.profileHref('agent', x.agentId))}</div></td>
        <td>${isDirect ? e(x.tierName) : ui.tag('僅紀錄')}</td><td>${e(x.upline)}</td>
        <td class="is-num dk-strong">${fmt.num(x.amount)}</td><td class="is-num">${fmt.num(x.qty)}</td>
        <td class="is-num">${fmt.num(profit)}${isDirect ? '' : `<div class="xc-fine">歸${e(x.upline)}</div>`}</td>
        <td class="is-num">${isDirect ? fmt.num(x.topUp) : '—'}</td><td class="is-num">${isDirect ? fmt.num(x.available) : '—'}</td>
        <td class="is-num">${isDirect ? chg(x.amount, prevMap[x.agentId] || 0) : '—'}</td>
        <td>${isDirect ? D.activityTag(D.activity(x.agentId).key) : '—'}</td></tr>` +
        (open ? `<tr class="dk-expand"><td colspan="10"><div class="dk-expand__in"><div class="dk-expand__head"><span class="dk-expand__t">各品項數量・<span class="xc-num">${prods.length}</span> 項・共 <span class="xc-num">${fmt.num(x.qty)}</span> 件</span><span class="dk-expand__acts"><a class="xc-btn xc-btn--line xc-btn--sm" href="${D.profileHref('agent', x.agentId)}">查看個人檔案</a>${isDirect ? `<button class="xc-btn xc-btn--line xc-btn--sm" data-do="statement" data-id="${e(x.agentId)}">產出月結對帳圖</button>` : ''}</span></div>${prods.length ? `<div class="dk-prodgrid">${prods.map((n) => `<div title="${e(n)}"><span>${e(n)}</span><span class="xc-num">${fmt.num(x.byProduct[n])}</span></div>`).join('')}</div>` : '<p class="dk-dim">這個期間沒有出貨</p>'}</div></td></tr>` : '');
    }).join('') + (arch.n ? `<tr class="dk-archived-row"><td>${D.avatarName('已封存代理', arch.n + ' 位，不列入排行')}</td><td>—</td><td>—</td><td class="is-num dk-strong">${fmt.num(arch.amount)}</td><td class="is-num">${fmt.num(arch.qty)}</td><td class="is-num">${fmt.num(arch.profit)}</td><td class="is-num">${fmt.num(arch.topUp)}</td><td class="is-num">—</td><td class="is-num">—</td><td><a class="dk-link" href="#/agents?archived=1&relation=直屬">${ui.tag('已封存')}</a></td></tr>` : '');
    const stat = (label, v, href, foot, blue, metric) => `<div class="xc-stat" data-nav="${e(href)}" data-metric="${metric}" data-metric-value="${v}"><span class="xc-label">${label}</span><span class="xc-stat__value${blue ? ' xc-blue' : ''}">${ui.money(v, { count: true })}</span><span class="xc-stat__foot">${foot}</span></div>`;
    return D.head('直屬代理業績表', '沿用原本總表的欄位用字；下層代理僅紀錄，不計入合計',
      `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="perf-statement">產出月結對帳圖</button><button class="xc-btn xc-btn--sm" data-do="perf-export">匯出試算表</button>`) +
      D.filtered(ctx, [q.agent && '代理 ' + q.agent, q.tier && '級別 ' + S.tierName(q.tier), q.rest && '第 ' + (+q.rest + 1) + ' 名起', q.archivedOnly && '只看已封存代理'], '合計列改為篩選合計') + periodBar(q) +
      `<div class="xc-grid xc-grid--3 dk-stats">${stat('總業績', T.amount, nav.href('/orders', shippedQ(r)), '直屬代理已出貨 ' + T.orderCount + ' 張，已扣退貨', true, 'amount')}${stat('利潤合計', T.profit, nav.href('/orders', shippedQ(r)), '利潤率 ' + (T.amount ? D.pct(T.profit / T.amount, 1) : '—'), false, 'profit')}${stat('加值合計', T.topUp, nav.href('/ledger', ledgerQ(r, { type: '補貨加值' })), '期間內補貨加值，含後台直接登記', false, 'amount')}</div>` +
      D.filterbar({ q, people: { key: 'agent', label: '代理', all: '全部代理', options: P.rows.filter((x) => !x.archived).map((x) => [x.name, x.name, x.relation === '直屬' ? x.tierName : '下層紀錄']) },
        extra: D.chips([['', '全部級別']].concat(S.getSettings().tiers.map((t) => [t.key, t.name])), q.tier || '', 'tier') + `<button class="xc-chip${q.record === '0' ? '' : ' is-active'}" data-do="setq" data-k="record" data-v="${q.record === '0' ? '' : '0'}">含下層紀錄</button>`,
        applied: [q.agent && { label: '代理：' + q.agent, keys: ['agent'] }, q.rest && { label: '第 ' + (+q.rest + 1) + ' 名起', keys: ['rest'] }, q.archivedOnly && { label: '只看已封存代理', keys: ['archivedOnly'] }] }) + D.listSum({ count: directRows.length + arch.n, amount: shown.amount, profit: shown.profit, topUp: shown.topUp, qty: shown.qty }) +
      `<div class="xc-table-wrap"><table class="xc-table dk-table dk-perf"><thead><tr><th>叫貨人</th><th>叫貨人階級</th><th>上級</th><th class="is-num">叫貨金額</th><th class="is-num">叫貨總數量</th><th class="is-num">上級利潤</th><th class="is-num">加值金額</th><th class="is-num">可用貨款</th><th class="is-num">月對月變化</th><th>活躍狀態</th></tr></thead><tbody>${body || `<tr><td colspan="10" class="dk-td-empty">${q.tier && !q.agent ? e('目前沒有' + S.tierName(q.tier) + '級別的直屬代理') : q.agent ? e(q.agent + '不在目前的篩選條件內') : '這個期間沒有符合篩選的代理業績'}<button type="button" class="dk-fclear" data-do="fclear" data-keys="agent,tier,rest,archivedOnly">清除篩選</button></td></tr>`}</tbody>
      <tfoot><tr><td colspan="3">${q.tier || q.rest || q.archivedOnly || q.agent ? '篩選合計' : '直屬合計'}</td><td class="is-num">${fmt.num(q.tier || q.rest || q.archivedOnly || q.agent ? shown.amount : T.amount)}</td><td class="is-num">${fmt.num(q.tier || q.rest || q.archivedOnly || q.agent ? shown.qty : T.qty)}</td><td class="is-num">${fmt.num(q.tier || q.rest || q.archivedOnly || q.agent ? shown.profit : T.profit)}</td><td class="is-num">${fmt.num(q.tier || q.rest || q.archivedOnly || q.agent ? shown.topUp : T.topUp)}</td><td colspan="3"></td></tr></tfoot></table></div>`;
  });

  /* ================================================================ 經營排行榜
   * 頒獎台（前三名）＋本期榮譽＋名次列表。數字一律由 store 計算，口徑與業績表相同：
   *   叫貨金額／叫貨次數／利潤貢獻＝performance()（出貨日認列、扣除退貨）；成長幅度＝與前一個同長度期間的叫貨金額差；
   *   貨品消化速度＝累計叫貨扣款 ÷（入代＋加值）；客人＝listCustomers() 的累計消費、購買與服務次數、介紹人數。
   * 名次變化：代理與前一個同長度期間相比；客人與本月初（上月底）相比。
   * 樣式在 desk.css「經營排行榜（.rk-）」區段。 */
  const AGENT_DIMS = ['叫貨金額', '叫貨次數', '成長幅度', '利潤貢獻', '貨品消化速度'];
  const CUST_DIMS = ['累計消費', '回購次數', '介紹人數'];
  const RK_PERIODS = ['本月', '本季', '年度', '自訂期間'];
  const RK_MONEY = ['叫貨金額', '利潤貢獻', '累計消費'];

  /* 數值 → 顯示片段 {pre, num, suf, text} */
  function rkParts(dim, v) {
    const n = Math.round(Math.abs(v));
    if (dim === '貨品消化速度') { const p = Math.round(v * 100); return { pre: '', num: p, suf: '%', text: p + '%' }; }
    if (dim === '成長幅度') { const sg = v > 0 ? '＋' : v < 0 ? '－' : ''; return { pre: sg + 'NT$', num: n, suf: '', text: sg + 'NT$ ' + fmt.num(n) }; }
    if (RK_MONEY.indexOf(dim) >= 0) { const sg = v < 0 ? '－' : ''; return { pre: sg + 'NT$', num: n, suf: '', text: sg + 'NT$ ' + fmt.num(n) }; }
    const unit = dim === '介紹人數' ? '位' : '次';
    return { pre: '', num: n, suf: unit, text: fmt.num(n) + ' ' + unit };
  }
  function rkGapText(dim, gap) {
    if (dim === '貨品消化速度') return '差 ' + Math.round(gap * 100) + ' 個百分點';
    if (RK_MONEY.indexOf(dim) >= 0 || dim === '成長幅度') return '差 NT$ ' + fmt.num(Math.round(gap));
    return '差 ' + fmt.num(Math.round(gap)) + (dim === '介紹人數' ? ' 位' : ' 次');
  }
  const rkPeriodWord = (p) => p === '本月' ? '本月' : p === '本季' ? '本季' : p === '年度' ? '今年' : p === '上月' ? '上個月' : '這段期間';
  const rkStarTitle = (p) => p === '本月' ? '本月之星' : p === '本季' ? '本季之星' : p === '年度' ? '年度之星' : '本期之星';

  /* 貨品消化速度：某日（含）為止的累計叫貨扣款 ÷（入代＋加值），與 accountsOverview 同一算法 */
  function digestAsOf(date) {
    const sums = {};
    S.listLedger(null, { to: date }).forEach((x) => {
      const o = sums[x.agentId] || (sums[x.agentId] = { inn: 0, out: 0 });
      if (x.type === '入代' || x.type === '補貨加值') o.inn += x.amount; else if (x.type === '叫貨扣款') o.out += x.amount;
    });
    const out = {}; Object.keys(sums).forEach((k) => { out[k] = sums[k].inn ? sums[k].out / sums[k].inn : 0; });
    return out;
  }
  /* 代理：某期間各人的指標值（只含未封存直屬代理） */
  function agentValues(r, dim) {
    const P = perf(r);
    const prev = {};
    if (dim === '成長幅度') perf(prevRange(r)).rows.forEach((x) => { prev[x.agentId] = x.amount; });
    let dig = null;
    if (dim === '貨品消化速度') {
      if (r.to >= S.today()) { dig = {}; S.accountsOverview().rows.forEach((o) => { const inn = o.entryAmount + o.totalTopUp; dig[o.agentId] = inn ? o.totalDeducted / inn : 0; }); }
      else dig = digestAsOf(r.to);
    }
    return P.rows.filter((x) => !x.archived).map((x) => ({
      id: x.agentId, type: 'agent', name: x.name, sub: x.tierName, row: x,
      v: dim === '叫貨金額' ? x.amount : dim === '叫貨次數' ? x.orderCount : dim === '成長幅度' ? x.amount - (prev[x.agentId] || 0) : dim === '利潤貢獻' ? x.profit : (dig[x.agentId] || 0)
    }));
  }
  /* 客人：累計值；asOf 指定時只算該日之前的紀錄（名次變化用） */
  function customerValues(dim, asOf) {
    const all = S.listCustomers({ includeArchived: true });
    return S.listCustomers().map((c) => {
      let v;
      const before = (x) => !asOf || String(x.at || x.date || '').slice(0, 10) < asOf;
      if (dim === '累計消費') v = asOf ? c.totalSpent - (c.purchases || []).filter((x) => !before(x)).reduce((s, x) => s + (x.amount || 0), 0) : c.totalSpent;
      else if (dim === '回購次數') v = (c.purchases || []).filter(before).length + (c.services || []).filter(before).length;
      else v = asOf ? c.referrals - all.filter((o) => o.introducerType === 'customer' && o.introducerId === c.id && String(o.joinedAt || '') >= asOf).length : c.referrals;
      const stg = S.getSettings().customerStages.find((x) => x.key === c.stage);
      return { id: c.id, type: 'customer', name: c.name, sub: stg ? (stg.label || stg.name) : '', v, cust: c };
    });
  }
  /* 名次：同分同名次；全部為 0 時不給名次 */
  function rankList(list) {
    list.sort((a, b) => b.v - a.v);
    const any = list.some((x) => x.v !== 0);
    list.forEach((x) => { x.rank = any ? 1 + list.filter((y) => y.v > x.v).length : null; });
    return list;
  }
  /* 連續叫貨：到期間最後一個月為止，連續有出貨的月數 */
  function orderStreak(agentId, endIso) {
    const months = new Set(S.listOrders({ agentId, status: '已出貨' }).filter((o) => o.shippedAt && o.shippedAt.slice(0, 10) <= endIso).map((o) => o.shippedAt.slice(0, 7)));
    let n = 0, y = +endIso.slice(0, 4), m = +endIso.slice(5, 7);
    while (months.has(y + '-' + (m < 10 ? '0' : '') + m)) { n += 1; m -= 1; if (!m) { m = 12; y -= 1; } }
    return n;
  }

  /* ---------- 圖形（SVG 自繪） ---------- */
  const RK_STAR = 'M12 0c.55 6.6 5.4 11.45 12 12-6.6.55-11.45 5.4-12 12-.55-6.6-5.4-11.45-12-12C6.6 11.45 11.45 6.6 12 0z';
  const rkDefs = () => `<svg class="rk-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>
    <symbol id="rk-star" viewBox="0 0 24 24"><path d="${RK_STAR}"/></symbol>
    <linearGradient id="rk-m1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FBEFCB"/><stop offset=".45" stop-color="#D9B872"/><stop offset=".75" stop-color="#B08A45"/><stop offset="1" stop-color="#EBD39A"/></linearGradient>
    <linearGradient id="rk-m2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FAF8F3"/><stop offset=".45" stop-color="#D5D1C8"/><stop offset=".75" stop-color="#A29D92"/><stop offset="1" stop-color="#E7E3DA"/></linearGradient>
    <linearGradient id="rk-m3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FAE3D6"/><stop offset=".45" stop-color="#D9A48D"/><stop offset=".75" stop-color="#A86A55"/><stop offset="1" stop-color="#EDC4B1"/></linearGradient>
    <radialGradient id="rk-glow"><stop offset="0" stop-color="#FFF6DF" stop-opacity=".95"/><stop offset=".45" stop-color="#F0D9A4" stop-opacity=".35"/><stop offset="1" stop-color="#F0D9A4" stop-opacity="0"/></radialGradient>
    <linearGradient id="rk-rib" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2A2D34"/><stop offset="1" stop-color="#121418"/></linearGradient>
  </defs></svg>`;
  /* 名次徽章：緞帶＋金屬圓章＋星冠（第一名三星、第二三名一星） */
  function rkMedal(rank) {
    const g = `url(#rk-m${rank})`;
    const crown = rank === 1
      ? `<use href="#rk-star" x="21" y="0" width="14" height="14" fill="${g}"/><use href="#rk-star" x="10" y="5" width="9" height="9" fill="${g}"/><use href="#rk-star" x="37" y="5" width="9" height="9" fill="${g}"/>`
      : `<use href="#rk-star" x="22.5" y="2" width="11" height="11" fill="${g}"/>`;
    return `<svg class="rk-medal rk-medal--${rank}" viewBox="0 0 56 72" aria-hidden="true" focusable="false">
      <path d="M17 44 L11 70 L19 65 L24 71 L28 48 Z" fill="url(#rk-rib)"/><path d="M39 44 L45 70 L37 65 L32 71 L28 48 Z" fill="url(#rk-rib)"/>
      <path d="M17 44 L11 70 M39 44 L45 70" stroke="#B8975A" stroke-width=".7" fill="none" opacity=".8"/>
      ${crown}
      <circle cx="28" cy="36" r="17" fill="${g}"/>
      <circle cx="28" cy="36" r="13.6" fill="none" stroke="rgba(255,255,255,.7)" stroke-width=".8"/>
      <circle cx="28" cy="36" r="17" fill="none" stroke="rgba(22,24,29,.18)" stroke-width=".6"/>
      <use href="#rk-star" x="20" y="28" width="16" height="16" fill="rgba(255,255,255,.82)"/>
    </svg>`;
  }
  const rkArrow = (dir) => `<svg class="rk-arrow" viewBox="0 0 12 12" aria-hidden="true" focusable="false"><path d="${dir === 'up' ? 'M2.5 7.5 6 4l3.5 3.5' : 'M2.5 4.5 6 8l3.5-3.5'}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function rkMove(x, opt) {
    const short = opt && opt.short;
    if (x.v <= 0 || !x.rank) return `<span class="rk-move is-flat">${short ? '—' : '名次持平'}</span>`;
    if (!x.prevRank) return `<span class="rk-move is-new">${short ? '新' : '新進榜'}</span>`;
    const d = x.prevRank - x.rank;
    if (d > 0) return `<span class="rk-move is-up" title="上期第 ${x.prevRank} 名">${rkArrow('up')}${short ? d : `上升 ${d} 名`}</span>`;
    if (d < 0) return `<span class="rk-move is-down" title="上期第 ${x.prevRank} 名">${rkArrow('down')}${short ? -d : `下降 ${-d} 名`}</span>`;
    return `<span class="rk-move is-flat">${short ? '—' : '名次持平'}</span>`;
  }
  const rkFig = (dim, v, key, delay, cls) => {
    const p = rkParts(dim, v);
    return `<span class="rk-fig ${cls || ''}">${p.pre ? `<small>${p.pre}</small>` : ''}<b data-rk-num="${p.num}" data-rk-key="${e(key)}" data-rk-delay="${delay || 0}">${fmt.num(p.num)}</b>${p.suf ? `<small>${p.suf}</small>` : ''}</span>`;
  };
  const rkCheer = (x, ctx, icon) => `<button type="button" class="rk-cheer${icon ? ' rk-cheer--icon' : ''}" data-do="rk-cheer" data-type="${x.type}" data-id="${e(x.id)}" data-rank="${x.rank || ''}" data-prev="${x.prevRank || ''}" data-dim="${e(ctx.dim)}" data-period="${e(ctx.period || '')}" data-v="${x.v}"${ctx.honor ? ` data-honor="${e(ctx.honor)}" data-reason="${e(ctx.reason)}"` : ''} aria-label="發送祝賀給${e(x.name)}"${icon ? ` title="發送祝賀"` : ''}><svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M10 2.2c.4 3.9 3.1 6.6 7 7-3.9.4-6.6 3.1-7 7-.4-3.9-3.1-6.6-7-7 3.9-.4 6.6-3.1 7-7z" fill="currentColor"/></svg>${icon ? '' : '<span>發送祝賀</span>'}</button>`;

  /* ---------- 轉場與揭曉 ---------- */
  let rkLast = null;
  const rkNum = {};
  const rkReduce = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  window.addEventListener('hashchange', () => { if (nav.current().path !== '/ranking') rkLast = null; });
  function rkPlay(mode) {
    const root = document.querySelector('#view .rk'); if (!root) return;
    const still = mode === 'static' || rkReduce();
    root.setAttribute('data-mode', still ? 'static' : mode);
    root.querySelectorAll('[data-rk-num]').forEach((el) => {
      const to = +el.dataset.rkNum, key = el.dataset.rkKey;
      const from = mode === 'switch' && rkNum[key] !== undefined ? rkNum[key] : 0;
      rkNum[key] = to;
      if (still || from === to) { el.textContent = fmt.num(to); return; }
      el.textContent = fmt.num(from);
      const delay = mode === 'reveal' ? +el.dataset.rkDelay || 0 : 60;
      setTimeout(() => { el.__xcVal = from; ui.countUp(el, to, { duration: mode === 'reveal' ? 1100 : 620 }); }, delay);
    });
  }
  function rkLeave(fn) {
    const b = document.querySelector('#view .rk-board');
    if (!b || rkReduce()) return fn();
    b.classList.add('is-leaving'); setTimeout(fn, 170);
  }
  D.on('rk-setq', (el) => rkLeave(() => { const p = {}; p[el.dataset.k] = el.dataset.v || null; if (el.dataset.k2) p[el.dataset.k2] = el.dataset.v2 || null; nav.setQuery(p); }));
  D.on('rk-period', (el) => rkLeave(() => D.actions.period(el)));

  /* ---------- 發送祝賀：先開 LINE 預覽，帶入「排行進步」或「成就肯定」 ---------- */
  D.on('rk-cheer', (el) => {
    const d = el.dataset, type = d.type, rank = +d.rank || 0, prev = +d.prev || 0, dim = d.dim, v = +d.v;
    const p = D.person(type, d.id); if (!p) return;
    const who = p.nickname || p.name;
    const kind = type === 'agent' && prev && rank && prev > rank ? '排行進步' : '成就肯定';
    const pw = rkPeriodWord(d.period);
    const vt = rkParts(dim, v).text;
    const what = dim === '成長幅度' ? `比前一期多了 ${vt.replace('＋', '')}` : dim === '貨品消化速度' ? `貨款消化到 ${vt}` : dim === '叫貨次數' ? `共叫貨 ${vt}` : vt;
    let text;
    if (d.honor && type === 'agent') {
      text = `${who}，恭喜你成為${pw}的「${d.honor}」，${d.reason}。這是你一點一滴累積出來的成果，真心替你開心，也謝謝你一直這麼努力。`;
    } else if (type === 'customer') {
      text = dim === '介紹人數'
        ? `${who}，謝謝你把身邊重要的朋友介紹給我，這份信任我會好好珍惜。有你一路陪著，真的很幸運；有任何保養上的需要，隨時跟我說。`
        : `${who}，謝謝你一路以來的信任和支持，能陪你一起把自己照顧好，是我很珍惜的事。有任何保養上的需要，隨時跟我說。`;
    } else if (kind === '排行進步') {
      text = `${who}，${pw}你的${dim}從第 ${prev} 名進到第 ${rank} 名，${what}。這份進步我都有看到，謝謝你一路用心經營，接下來有任何需要，隨時跟我說。`;
    } else if (rank === 1) {
      text = `${who}，${pw}你的${dim}是團隊第一，${what}。這是你一點一滴累積出來的成果，真心替你開心，也謝謝你一直這麼努力。`;
    } else {
      text = `${who}，${pw}你的${dim}排在團隊第 ${rank} 名，${what}。看得到你的用心，謝謝你一路的投入，我們一起把下一步走得更穩。`;
    }
    /* 範本：依對象分開抓同名範本（代理＝代理／共用；客人＝只抓對象為客人的範本），找不到時用內建文字 */
    const aud = type === 'customer' ? ['客人'] : ['代理', '共用'];
    const pool = (k) => S.listTemplates({ usage: 'LINE 發送', activeOnly: true }).filter((t) => (t.title || '') === k && aud.indexOf(t.audience) >= 0);
    const tk = d.honor && type === 'agent' ? '成就肯定' : kind;
    const cands = pool(tk);
    let tpl = null;
    if (cands.length) {
      const has = (w) => cands.find((t) => (t.content || '').indexOf(w) >= 0);
      const plain = cands.find((t) => ['團隊第一', '成長'].every((w) => (t.content || '').indexOf(w) < 0)) || cands[0];
      /* 客人：介紹人數（含「最佳推薦」榮譽卡）選含「介紹」的一則；回購次數（含「回購常客」）選含「回來」的一則 */
      if (type === 'customer') tpl = (dim === '介紹人數' && has('介紹')) || (dim === '回購次數' && has('回來')) || plain;
      else if (d.honor) tpl = (d.honor === '最佳成長' && has('成長')) || plain;
      else if (tk === '成就肯定' && rank === 1) tpl = has('團隊第一') || plain;
      else tpl = tk === '成就肯定' ? plain : cands[0];
    }
    const opt = { targets: [{ type, id: d.id }], type: '排行祝賀', vars: { 金額: d.honor ? d.reason : vt } };
    if (tpl) {
      opt.templateId = tpl.id;
      /* 榮譽卡：範本內容前加榮譽名稱，原因由 {金額} 帶入成績 */
      if (d.honor && type === 'agent') opt.content = '🏅 ' + d.honor + '\n' + S.renderTemplate(tpl.id, { targetType: type, targetId: d.id, vars: opt.vars }).text;
    } else { opt.scene = '關係溫度'; opt.content = text; }
    XC.line.open(opt);
  });

  D.page('/ranking', (ctx) => {
    const q = ctx.query, tab = q.tab === 'customer' ? 'customer' : 'agent';
    const dims = tab === 'agent' ? AGENT_DIMS : CUST_DIMS;
    const dim = dims.indexOf(q.dim) >= 0 ? q.dim : dims[0];
    const period = tab === 'agent' ? (q.period || (q.from ? '自訂期間' : '本月')) : '';
    const r = tab === 'agent' ? rangeOf(Object.assign({}, q, { period })) : null;

    /* 揭曉方式：進頁或切換頁籤＝依序揭曉；同頁切換維度或期間＝平順轉場；資料更新重繪＝靜止 */
    const sig = [tab, dim, period, r ? r.from + r.to : ''].join('|');
    const mode = !rkLast || rkLast.tab !== tab ? 'reveal' : rkLast.sig === sig ? 'static' : 'switch';
    rkLast = { sig, tab };

    let list, prevList, note = '', cap;
    if (tab === 'agent') {
      list = rankList(agentValues(r, dim));
      const pr = prevRange(r);
      prevList = rankList(agentValues(pr, dim));
      if (dim === '貨品消化速度') note = '以累計叫貨扣款占入代與加值的比例衡量，越高代表貨品消化越快';
      if (dim === '成長幅度') note = '與前一個同長度期間相比的叫貨金額差';
      cap = `${fmt.date(r.from)} – ${fmt.date(r.to)}`;
    } else {
      const ms = S.periodRange('本月').from;
      list = rankList(customerValues(dim));
      prevList = rankList(customerValues(dim, ms));
      if (dim === '回購次數') note = '依系統內登記的購買與服務使用次數計算';
      cap = `累計至 ${fmt.date(S.today())}，名次與上月底相比`;
    }
    const prevMap = {}; prevList.forEach((x) => { prevMap[x.id] = x; });
    list.forEach((x) => { const pv = prevMap[x.id]; x.prevRank = pv && pv.v > 0 ? pv.rank : null; });

    /* 已封存代理不列入排名，但叫貨金額、叫貨次數、利潤貢獻的歷史數字仍計入合計：另列一行，名單加總＝業績表合計 */
    let archLine = null;
    if (tab === 'agent' && ['叫貨金額', '叫貨次數', '利潤貢獻'].indexOf(dim) >= 0) {
      const A = perf(r).totals.archived;
      if (A && A.count) archLine = { n: A.count, v: dim === '叫貨金額' ? A.amount : dim === '叫貨次數' ? A.orderCount : A.profit };
    }
    const listTotal = list.reduce((s, x) => s + x.v, 0) + (archLine ? archLine.v : 0);

    /* 本期進步最多（名次上升最多者，只標一位） */
    let best = null;
    list.forEach((x) => { if (x.v > 0 && x.prevRank && x.prevRank > x.rank && (!best || x.prevRank - x.rank > best.prevRank - best.rank)) best = x; });
    const marks = (x) => (best === x ? '<span class="rk-mark rk-mark--best">本期進步最多</span>' : '');
    const cctx = { dim, period };

    /* ---------- 頒獎台 ---------- */
    const podium = list.filter((x) => x.v > 0).slice(0, 3);
    const stepDelay = { 3: 0, 2: 520, 1: 1040 };
    const step = (x, i) => {
      const pos = i + 1, href = D.profileHref(x.type, x.id);
      const d0 = stepDelay[podium.length === 3 ? pos : pos + (3 - podium.length)];
      return `<li class="rk-step rk-step--${pos}" style="--rk-d:${d0}ms">
        <div class="rk-step__who" data-nav="${e(href)}" role="link" aria-label="第 ${x.rank} 名 ${e(x.name)}，查看個人關係檔案">
          ${pos === 1 ? `<svg class="rk-glint" viewBox="0 0 200 200" aria-hidden="true" focusable="false"><g class="rk-glint__rays">${[0, 30, 60, 90, 120, 150].map((a) => `<line x1="100" y1="14" x2="100" y2="186" transform="rotate(${a} 100 100)"/>`).join('')}</g><circle cx="100" cy="100" r="62" fill="url(#rk-glow)"/></svg>` : ''}
          ${rkMedal(pos)}
          <span class="rk-step__id">${ui.avatar(x.name)}<span class="rk-step__nm"><span class="rk-step__name">${e(x.name)}</span><span class="rk-step__sub">${e(x.sub || '')}</span></span></span>
          ${rkFig(dim, x.v, 'p' + pos, d0 + 320, pos === 1 ? 'rk-fig--lead' : '')}
          <span class="rk-step__meta">${rkMove(x)}${marks(x)}</span>
        </div>
        ${rkCheer(x, cctx)}
        <div class="rk-plinth" aria-hidden="true"><span class="rk-plinth__no">${x.rank}</span></div>
      </li>`;
    };
    const ribbons = `<svg class="rk-stage__fx" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <path d="M-40 300 C 220 190, 470 170, 720 230 S 1080 330, 1240 220" class="rk-rib rk-rib--a"/>
        <path d="M-40 330 C 260 230, 520 230, 760 280 S 1100 350, 1240 270" class="rk-rib rk-rib--b"/>
        <path d="M-60 120 C 200 60, 420 40, 640 90" class="rk-rib rk-rib--c"/>
        <path d="M820 40 C 960 70, 1080 120, 1260 110" class="rk-rib rk-rib--c"/>
      </svg>
      <svg class="rk-stage__stars" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
        <use href="#rk-star" x="110" y="70" width="12" height="12"/><use href="#rk-star" x="1060" y="96" width="16" height="16"/>
        <use href="#rk-star" x="980" y="300" width="9" height="9"/><use href="#rk-star" x="200" y="250" width="8" height="8"/>
      </svg>`;
    const noneText = tab === 'agent' ? '這個期間還沒有出貨紀錄，頒獎台暫時留白' : '還沒有可排名的紀錄';
    const stage = `<section class="rk-stage" aria-label="頒獎台">${ribbons}
      <header class="rk-stage__cap"><h2 class="rk-stage__dim">${e(dim)}</h2><span class="rk-stage__range xc-num">${e(cap)}</span></header>
      ${note ? `<p class="rk-stage__note">${e(note)}</p>` : ''}
      ${podium.length ? `<ol class="rk-podium rk-podium--n${podium.length}">${podium.map(step).join('')}</ol>`
        : `<div class="rk-stage__none"><p>${e(noneText)}</p>${tab === 'agent' ? `<div class="rk-stage__alt">${period !== '本季' ? '<button type="button" class="xc-btn xc-btn--line xc-btn--sm" data-do="rk-period" data-v="本季">改看本季</button>' : ''}${period !== '年度' ? '<button type="button" class="xc-btn xc-btn--sm" data-do="rk-period" data-v="年度">改看年度</button>' : ''}</div>` : ''}</div>`}
    </section>`;

    /* ---------- 本期榮譽（依資料計算，沒有符合者不顯示） ---------- */
    const honors = [];
    const topBy = (arr, f) => arr.reduce((b, x) => (f(x) > (b ? f(b) : 0) ? x : b), null);
    if (tab === 'agent') {
      const base = agentValues(r, '叫貨金額');
      const star = topBy(base, (x) => x.v);
      if (star) honors.push({ key: 'star', dim: '叫貨金額', title: rkStarTitle(period), x: star, reason: `叫貨金額 ${rkParts('叫貨金額', star.v).text}` });
      const grow = topBy(dim === '成長幅度' ? list : agentValues(r, '成長幅度'), (x) => x.v);
      if (grow) honors.push({ key: 'grow', dim: '成長幅度', title: '最佳成長', x: grow, reason: `較前期 ${rkParts('成長幅度', grow.v).text}` });
      const streaks = base.map((x) => ({ x, n: orderStreak(x.id, r.to) })).filter((z) => z.n >= 2).sort((a, b) => b.n - a.n);
      if (streaks.length) honors.push({ key: 'streak', dim: '叫貨次數', title: '連續叫貨', x: streaks[0].x, reason: `連續 ${streaks[0].n} 個月出貨` + (streaks.length > 1 ? `，另有 ${streaks.length - 1} 位` : '') });
      const dig = topBy(dim === '貨品消化速度' ? list : agentValues(r, '貨品消化速度'), (x) => x.v);
      if (dig && dig.v >= 0.5) honors.push({ key: 'digest', dim: '貨品消化速度', title: '消化最快', x: dig, reason: `貨款消化 ${rkParts('貨品消化速度', dig.v).text}` });
    } else {
      const sp = topBy(customerValues('累計消費'), (x) => x.v);
      if (sp) honors.push({ key: 'star', dim: '累計消費', title: '貴賓之星', x: sp, reason: `累計消費 ${rkParts('累計消費', sp.v).text}` });
      const rf = topBy(customerValues('介紹人數'), (x) => x.v);
      if (rf) honors.push({ key: 'refer', dim: '介紹人數', title: '最佳推薦', x: rf, reason: `介紹 ${rf.v} 位朋友` });
      const rb = topBy(customerValues('回購次數'), (x) => x.v);
      if (rb && rb.v >= 2) honors.push({ key: 'repeat', dim: '回購次數', title: '回購常客', x: rb, reason: `回購 ${rb.v} 次` });
    }
    const honorIcon = (k) => `<svg class="rk-honor__icon" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="18.5" fill="none" stroke="currentColor" stroke-width=".8"/><circle cx="20" cy="20" r="15" fill="none" stroke="currentColor" stroke-width=".5" stroke-dasharray="1.2 2.2"/>${
      k === 'grow' ? '<path d="M12 25l6-6 4 4 7-8M24 15h5v5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>'
      : k === 'streak' ? '<path d="M11 24h4v-5h-4zM18 24h4v-8h-4zM25 24h4v-11h-4z" fill="none" stroke="currentColor" stroke-width="1.2"/>'
      : k === 'digest' ? '<path d="M14 13h12l-4 7 4 7H14l4-7z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>'
      : k === 'refer' ? '<circle cx="16" cy="17" r="3.2" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="25" cy="17" r="3.2" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M10.5 27c1-3.4 3-5 5.5-5s4.5 1.6 5.5 5M19.5 27c1-3.4 3-5 5.5-5s4.5 1.6 5.5 5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>'
      : k === 'repeat' ? '<path d="M13 18a7 7 0 0 1 12-4l2 2M27 22a7 7 0 0 1-12 4l-2-2M27 12v4h-4M13 28v-4h4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>'
      : `<use href="#rk-star" x="12" y="12" width="16" height="16" fill="currentColor"/>`}</svg>`;
    const honorHtml = honors.length ? `<section class="rk-honors" aria-label="${tab === 'agent' ? '本期榮譽' : '累計榮譽'}">
      <h2 class="rk-sec">${tab === 'agent' ? '本期榮譽' : '累計榮譽'}</h2>
      <ul class="rk-honors__list">${honors.map((h) => `<li class="rk-honor">
        <div class="rk-honor__main" data-nav="${e(D.profileHref(h.x.type, h.x.id))}" role="link" aria-label="${e(h.title)}：${e(h.x.name)}，查看個人關係檔案">
          ${honorIcon(h.key)}<div class="rk-honor__t"><span class="rk-honor__title">${e(h.title)}</span><span class="rk-honor__name">${e(h.x.name)}</span><span class="rk-honor__reason xc-num">${e(h.reason)}</span></div>
        </div>${rkCheer(Object.assign({}, h.x, { rank: null, prevRank: null }), { dim: h.dim, period, honor: h.title, reason: h.reason }, true)}</li>`).join('')}</ul>
    </section>` : '';

    /* ---------- 名次列表（頒獎台以外） ---------- */
    const rest = list.slice(podium.length);
    const top = list[0];
    const maxAbs = Math.max(1e-9, ...list.map((x) => Math.abs(x.v)));
    const row = (x, i) => {
      const w = (Math.abs(x.v) / maxAbs * 100).toFixed(1);
      const gap = top && top.v > x.v && top.v > 0 ? rkGapText(dim, top.v - x.v) : '';
      return `<li class="rk-row" data-nav="${e(D.profileHref(x.type, x.id))}" style="--rk-i:${i}" aria-label="${x.rank ? `第 ${x.rank} 名 ` : ''}${e(x.name)}，查看個人關係檔案">
        <span class="rk-row__no xc-num">${x.rank || '—'}</span>
        <span class="rk-row__move">${rkMove(x, { short: true })}</span>
        ${D.avatarName(x.name, e(x.sub || '') + marks(x))}
        <span class="rk-row__bar"><span class="rk-row__track"><i class="${x.v < 0 ? 'is-neg' : ''}" style="width:${w}%"></i></span><span class="rk-row__gap">${e(gap)}</span></span>
        ${rkFig(dim, x.v, 'r' + (podium.length + i), 0, 'rk-row__val')}
        ${rkCheer(x, cctx, true)}
      </li>`;
    };
    const listHtml = (rest.length || archLine) ? `<section class="rk-list" aria-label="名次列表">
      <header class="rk-list__head"><h2 class="rk-sec">${podium.length ? `第 ${podium.length + 1} 名起` : '名次列表'}</h2>${top && top.v > 0 ? `<span class="xc-meta">長條為與第一名 ${e(top.name)} 的比例</span>` : ''}</header>
      <ol class="rk-rows">${rest.map(row).join('')}${archLine ? `<li class="rk-row is-archived"><span class="rk-row__no xc-num">—</span><span class="rk-row__move"></span>${D.avatarName('已封存代理', archLine.n + ' 位，不列入排名')}<span class="rk-row__bar"></span><span class="rk-fig rk-row__val">${e(rkParts(dim, archLine.v).text)}</span><span></span></li>` : ''}</ol>
    </section>` : '';

    /* ---------- 篩選（沿用全站篩選元件，切換時先淡出再重繪） ---------- */
    const tabsHtml = D.tabs([['agent', '代理排行'], ['customer', '客人排行']], tab, 'tab').replace(/data-do="setq"/g, 'data-do="rk-setq" data-k2="dim" data-v2=""');
    const chipsHtml = D.chips(dims.map((d) => [d, d]), dim, 'dim').replace(/data-do="setq"/g, 'data-do="rk-setq"');
    const pers = period === '上月' ? ['本月', '上月', '本季', '年度', '自訂期間'] : RK_PERIODS;
    const periodHtml = tab === 'agent' ? `<div class="rk-period dk-period"><div class="xc-segment">${pers.map((p) => `<button type="button" class="${p === period ? 'is-active' : ''}" data-do="rk-period" data-v="${p}">${p === '自訂期間' ? '自訂' : p}</button>`).join('')}</div>
      ${period === '自訂期間' ? `<span class="dk-range"><input type="date" class="xc-input" value="${e(r.from)}" data-change="range" data-k="from" aria-label="開始日期"><span>至</span><input type="date" class="xc-input" value="${e(r.to)}" data-change="range" data-k="to" aria-label="結束日期"></span>` : ''}</div>` : '';

    requestAnimationFrame(() => rkPlay(mode));
    return D.head('經營排行榜', '僅在後台顯示，代理端看不到') + tabsHtml +
      `<div class="rk" data-mode="${mode}">${rkDefs()}
        <div class="rk-controls"><div class="rk-controls__dims">${chipsHtml}</div>${periodHtml}</div>
        <div class="rk-board">${stage}${honorHtml}${listHtml}</div>
      </div>` +
      D.listSum({ count: list.length, sum: listTotal, amount: dim === '叫貨金額' ? listTotal : '', profit: dim === '利潤貢獻' ? listTotal : '' });
  });
})();
