/*!
 * 訊息與範本（desk/js/pages-msg.js）
 *   互動範本庫、自動發送管理、訊息發送紀錄
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, nav = XC.nav, D = XC.desk, e = D.e;
  const AUDIENCES = ['客人', '代理', '共用', '公開'];

  /* ================================================================ 互動範本庫 */
  function highlight(text) { return e(text).replace(/\{([^{}\s]+)\}/g, (m, k) => `<mark class="dk-var${S.knownVars.indexOf(k) < 0 ? ' is-bad' : ''}">{${k}}</mark>`); }
  function tplForm(t, copy) {
    const st = S.getSettings();
    const isEdit = t && !copy;
    const m = D.form({
      title: isEdit ? '修改範本' : copy ? '複製範本' : '新增範本', wide: true,
      intro: isEdit && t.autoType ? `<div class="xc-hint">這則範本正被「${e(t.autoType)}」使用，修改後下一次發送即套用；已發送的紀錄內容不變。</div>` : '',
      fields: [
        { name: 'scene', label: '情境', type: 'select', value: t ? t.scene : (nav.current().query.scene || st.templateScenes[0]), options: st.templateScenes, required: true },
        { name: 'audience', label: '對象', type: 'select', value: t ? t.audience : '客人', options: AUDIENCES },
        { name: 'title', label: '範本名稱', value: t ? (copy ? t.title + '（複製）' : t.title) : '', required: true },
        { name: 'usage', label: '使用方式', type: 'select', value: t ? t.usage : 'LINE 發送', options: ['LINE 發送', '複製使用'] },
        { name: 'principle', label: '心理原理', value: t ? t.principle || '' : '' },
        { name: 'timing', label: '適用時機', value: t ? t.timing || '' : '' },
        { name: 'content', label: '訊息內容', type: 'textarea', rows: 6, wide: true, value: t ? t.content : '', required: true, help: '變數：' + S.knownVars.map((v) => `<button type="button" class="dk-varbtn" data-var="${e(v)}">{${e(v)}}</button>`).join('') },
        { name: 'active', label: '啟用狀態', type: 'checkbox', checkLabel: '啟用', value: t ? t.active !== false : true }
      ],
      submitLabel: isEdit ? '儲存範本' : '新增範本',
      onSubmit: (v) => {
        const data = { scene: v.scene, audience: v.audience, title: v.title, usage: v.usage, principle: v.principle || null, timing: v.timing || null, content: v.content, active: v.active };
        if (isEdit) S.updateTemplate(t.id, data); else S.addTemplate(data);
        ui.toast(isEdit ? '已儲存範本' : '已新增範本');
      }
    });
    m.body.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-var]'); if (!b) return;
      const ta = m.body.querySelector('textarea[name="content"]');
      const s = ta.selectionStart, en = ta.selectionEnd, ins = '{' + b.dataset.var + '}';
      ta.value = ta.value.slice(0, s) + ins + ta.value.slice(en); ta.focus(); ta.selectionStart = ta.selectionEnd = s + ins.length;
    });
  }
  D.on('tpl-add', () => tplForm(null));
  D.on('tpl-edit', (el) => tplForm(S.getTemplate(el.dataset.id)));
  D.on('tpl-copy', (el) => tplForm(S.getTemplate(el.dataset.id), true));
  D.on('tpl-archive', (el) => {
    const t = S.getTemplate(el.dataset.id);
    const inUse = S.listAutoSend().filter((a) => a.templateId === t.id);
    if (inUse.length) {
      ui.modal({ title: '無法封存範本', className: 'dk-blocked', body: `<div class="dk-blocked__box">${ui.icon('lock')}<div><div class="xc-h3">「${e(t.title)}」正被自動發送使用</div><p class="dk-p">使用中：${e(inUse.map((a) => a.type).join('、'))}。請先到自動發送管理更換範本，再封存。</p></div></div>`,
        foot: [{ label: '返回', variant: 'ghost', onClick: (c) => c() }, { label: '前往自動發送管理', onClick: (c) => { c(); nav.go('/autosend'); } }] });
      return;
    }
    ui.confirm({ title: '封存範本', message: '「' + t.title + '」封存後不會出現在發送預覽，可在「含已封存」中恢復。', confirmLabel: '封存範本', danger: true }).then((ok) => { if (ok) ui.act(() => S.archiveTemplate(t.id), '已封存範本'); });
  });
  D.on('tpl-restore', (el) => ui.act(() => S.updateTemplate(el.dataset.id, { status: 'active' }), '已恢復範本'));
  D.on('tpl-preview', (el) => {
    const t = S.getTemplate(el.dataset.id);
    if (t.usage === 'LINE 發送') return D.send([{ type: 'self' }], { templateId: t.id, type: '範本預覽' });
    const text = S.renderTemplate(t, {}).text;
    ui.modal({ title: '預覽效果', body: `<div class="dk-copy-preview">${e(text)}</div><p class="xc-fine">${t.scene === '限動素材' ? '限動素材為公開發布用，不走 LINE 一對一發送' : '常見問答為複製使用，貼到聊天室回覆即可'}</p>`,
      foot: [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }, { label: '複製內容', onClick: (c) => { copy(text).then((ok) => ui.toast(ok ? '已複製' : '無法自動複製，請長按內容自行複製', ok ? {} : { type: 'error' })); c(); } }] });
  });
  /* 複製文字：先用剪貼簿 API，被拒時改用文字框選取複製；回傳 Promise<是否成功> */
  function copy(text) {
    const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); return ok; } catch (err) { return false; } };
    try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(() => true, () => fallback()); } catch (err) { /* 改用備援 */ }
    return Promise.resolve(fallback());
  }
  D.copy = copy;

  D.page('/templates', (ctx) => {
    const q = ctx.query, st = S.getSettings();
    const showArch = q.archived === '1';
    const all = S.listTemplates({ includeArchived: true });
    const scene = q.scene || st.templateScenes[0];
    const list = all.filter((t) => t.scene === scene && (showArch || t.status === 'active'));
    const tabs = st.templateScenes.map((s) => [s, s, all.filter((t) => t.scene === s && t.status === 'active').length]);
    const cards = list.map((t) => {
      const auto = S.listAutoSend().filter((a) => a.templateId === t.id).map((a) => a.type);
      return `<article class="dk-tpl${t.status !== 'active' ? ' is-archived' : ''}">
        <header class="dk-tpl__head"><h3 class="xc-h3">${e(t.title)}</h3><div class="xc-row dk-gap-s">${ui.tag(t.audience, 'plain')}${ui.tag(t.usage, t.usage === 'LINE 發送' ? 'info' : 'muted')}${auto.length ? ui.tag('自動發送使用中', 'gold') : ''}${t.active === false ? ui.tag('未啟用') : ''}${t.status !== 'active' ? ui.tag('已封存') : ''}</div></header>
        <p class="dk-tpl__body">${highlight(t.content)}</p>
        <dl class="dk-tpl__meta">${t.principle ? `<div><dt>心理原理</dt><dd>${e(t.principle)}</dd></div>` : ''}${t.timing ? `<div><dt>適用時機</dt><dd>${e(t.timing)}</dd></div>` : ''}${auto.length ? `<div><dt>自動發送</dt><dd>${e(auto.join('、'))}</dd></div>` : ''}<div><dt>變數</dt><dd>${S.templateVars(t.content).map((v) => '{' + e(v) + '}').join(' ') || '無'}</dd></div></dl>
        <footer class="dk-tpl__foot"><button class="xc-btn xc-btn--sm xc-btn--line" data-do="tpl-preview" data-id="${e(t.id)}">預覽效果</button><span class="dk-flex"></span><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="tpl-copy" data-id="${e(t.id)}">複製範本</button><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="tpl-edit" data-id="${e(t.id)}">修改範本</button>${t.status === 'active' ? `<button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="tpl-archive" data-id="${e(t.id)}">封存範本</button>` : `<button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="tpl-restore" data-id="${e(t.id)}">恢復</button>`}</footer></article>`;
    }).join('');
    return D.head('互動範本庫', `${st.templateScenes.length} 類情境，共 ${all.filter((t) => t.status === 'active').length} 則；常見問答與限動素材為複製使用`, `<button class="xc-btn xc-btn--sm" data-do="tpl-add">新增範本</button>`) +
      D.tabs(tabs, scene, 'scene') +
      `<div class="dk-filterbar"><button class="xc-chip${showArch ? ' is-active' : ''}" data-do="setq" data-k="archived" data-v="${showArch ? '' : '1'}">含已封存</button></div>` +
      (list.length ? `<div class="dk-tpls">${cards}</div>` : D.empty('這個情境還沒有範本', '新增後就能在發送預覽中選用', `<button class="xc-btn xc-btn--sm" data-do="tpl-add">新增範本</button>`));
  });

  /* ================================================================ 自動發送管理 */
  /* 事件通知：叫貨、出貨、貨款有變動的當下通知對方（對照表見 CORE_GUIDE「事件與通知對照表」）；其餘為定時與節點通知 */
  const EVENT_TYPES = ['新叫貨與付款回報通知（星慈）', '叫貨收到通知', '叫貨確認通知', '叫貨調整通知', '叫貨退回修改通知', '叫貨取消通知', '出貨通知', '物流單號通知', '退貨退回通知',
    '加值入帳通知', '付款補件通知', '入帳更正通知', '重新入帳通知', '帳務調整通知', '退款結清通知', '級別調整通知'];
  const AUTO_TYPES = EVENT_TYPES.concat(['生日祝福']);
  const TIMES = ['即時', '08:00', '09:00', '10:00', '12:00', '15:00', '18:00', '20:00', '21:00'];
  D.onChange('auto-mode', (el) => { const r = ui.act(() => S.updateAutoSend(el.dataset.type, { mode: el.value }), el.value === 'auto' ? '已改為自動，' + el.dataset.type + '會依時間自動送出' : '已改為手動，' + el.dataset.type + '改進今日工作台'); if (r === null) nav._dispatch(); });
  D.on('auto-mode', (el) => { const r = ui.act(() => S.updateAutoSend(el.dataset.type, { mode: el.dataset.v }), el.dataset.v === 'auto' ? '已儲存設定：' + el.dataset.type + '改為自動發送' : '已儲存設定：' + el.dataset.type + '改為手動，改進今日工作台'); });
  D.onChange('auto-time', (el) => ui.act(() => S.updateAutoSend(el.dataset.type, { time: el.value }), '已儲存設定，自下一次生效'));
  D.onChange('auto-tpl', (el) => { if (ui.act(() => S.updateAutoSend(el.dataset.type, { templateId: el.value || null }), '已更換範本') === null) nav._dispatch(); });
  D.on('auto-test', (el) => {
    const a = S.listAutoSend().find((x) => x.type === el.dataset.type);
    if (!a.templateId) return ui.toast('這類通知由系統產生，沒有範本', { type: 'error' });
    D.send([{ type: 'self' }], { templateId: a.templateId, type: '發送測試', vars: sampleVars() });
  });
  D.on('auto-preview', (el) => {
    const a = S.listAutoSend().find((x) => x.type === el.dataset.type);
    const sample = a.audience === '客人' ? S.listCustomers()[0] : S.listAgents({ relation: '直屬' })[0];
    if (!a.templateId) {
      /* 與 store 自動寫入給星慈的通知同一格式（core/store.js noticesFor），以現有叫貨單與付款回報為例 */
      const so = S.listOrders({ status: '待確認' })[0] || S.listOrders({})[0] || {};
      const sp = S.listPayments({})[0] || {};
      const sAgent = (id, fb) => { const x = S.getAgent(id); return x ? (x.nickname || x.name) : fb; };
      const sItems = (so.items || []).length, sQty = (so.items || []).reduce((s, l) => s + (l.qty || 0), 0);
      const orderText = `📦 新叫貨通知\n${sAgent(so.agentId, '庭儀')} 剛送出叫貨單 ${so.no || 'XC261120-01'}\n共 ${sItems} 項 ${sQty} 件，總金額 NT$ ${fmt.num(so.total || 0)}\n本單計價：${(so.pricing && so.pricing.label) || ''}\n有空到經營後台確認這張叫貨單就搞定，衝啦 💪`;
      const payText = `💰 新付款回報\n${sAgent(sp.agentId, '明潔')} 回報補貨加值 NT$ ${fmt.num(sp.amount || 10000)}\n匯款日期 ${fmt.date(sp.paidAt || S.today())}${sp.last5 ? '，帳號末五碼 ' + sp.last5 : ''}\n到經營後台「待核對付款」看一下截圖，核對完入帳就搞定 ✨`;
      ui.modal({ title: '預覽訊息', body: `<p class="xc-meta">以 ${e(so.no || '最近一張叫貨單')} 與最近一筆付款回報為例</p><div class="dk-copy-preview">${e(orderText)}</div><div class="dk-copy-preview dk-mt">${e(payText)}</div><p class="xc-fine">這類通知由系統依叫貨單與付款回報自動組成，傳到星慈的 LINE。</p>`, foot: [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }] });
      return;
    }
    const r = S.renderTemplate(a.templateId, { targetType: a.audience === '客人' ? 'customer' : 'agent', targetId: sample.id, vars: sampleVars() });
    ui.modal({ title: '預覽訊息', body: `<p class="xc-meta">以 ${e(sample.nickname || sample.name)} 為例</p><div class="dk-bubble">${e(r.text)}</div>${r.missing.length ? `<p class="xc-fine">變數無資料：${e(r.missing.join('、'))}（已留白）</p>` : ''}`,
      foot: [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }, { label: '發送測試給自己', onClick: (c) => { c(); setTimeout(() => D.send([{ type: 'self' }], { templateId: a.templateId, type: '發送測試', vars: sampleVars() }), 280); } }] });
  });
  function sampleVars() {
    const o = S.listOrders({})[0] || {};
    return { '叫貨單號': o.no || '', '金額': o.total ? o.total.toLocaleString('en-US') : '', '物流單號': o.trackingNo || 'TW1234567890', '加值金額': '10,000', '補件原因': '帳號末五碼對不上', '可用貨款': '', '日期': fmt.date(S.today()),
      '原因': '庫存不足先調整', '原金額': o.total ? (o.total + 1120).toLocaleString('en-US') : '', '差額': '少 NT$ 1,120', '調整內容': '純・真高活性外泌體 20 → 18 件', '退回金額': o.total ? o.total.toLocaleString('en-US') : '',
      '更正前金額': '10,000', '更正後金額': '9,000' };
  }
  const EVENT_DESC = {
    '新叫貨與付款回報通知（星慈）': '代理送出叫貨、付款回報、補件重新回報、補貨加值需求時傳給星慈',
    '叫貨收到通知': '代理送出叫貨後', '叫貨確認通知': '確認叫貨後', '叫貨調整通知': '調整待確認或待出貨的數量後',
    '叫貨退回修改通知': '已確認的單退回修改', '叫貨取消通知': '取消並釋回貨款（含原因與退回金額）', '出貨通知': '確認出貨並扣款',
    '物流單號通知': '出貨後補填或更改物流單號', '退貨退回通知': '退貨金額回到貨款', '加值入帳通知': '核對入帳、登記補貨加值',
    '付款補件通知': '付款回報退回補件', '入帳更正通知': '更正入帳金額（更正前後與目前可用貨款）', '重新入帳通知': '以正確金額重新入帳',
    '帳務調整通知': '手動調整、沖正貨款', '退款結清通知': '退款結清', '級別調整通知': '調整叫貨級別'
  };
  D.page('/autosend', () => {
    const list = S.listAutoSend(), tpls = S.listTemplates({ usage: 'LINE 發送', activeOnly: true }), rh = S.getSettings().rhythm;
    const fc = S.lineUsageForecast(), lq = S.lineQuota();
    const per = {}; fc.rows.forEach((r) => { per[r.type] = r; });
    const row = (a) => {
      const sys = a.audience === '星慈';
      const f = per[a.type];
      const ev = EVENT_TYPES.indexOf(a.type) >= 0;
      return `<tr><td><div class="dk-strong">${e(a.type)}</div>${EVENT_DESC[a.type] ? `<div class="xc-fine">${e(EVENT_DESC[a.type])}</div>` : ''}</td><td>${ui.tag(a.audience, 'plain')}</td>
        <td>${`<div class="xc-segment dk-seg-sm"><button class="${a.mode === 'auto' ? 'is-active' : ''}" data-do="auto-mode" data-type="${e(a.type)}" data-v="auto">自動</button><button class="${a.mode === 'manual' ? 'is-active' : ''}" data-do="auto-mode" data-type="${e(a.type)}" data-v="manual">手動</button></div>`}</td>
        <td>${a.mode === 'auto' ? (ev ? '<span class="dk-dim">事件發生當下</span>' : `<select class="xc-select dk-sel-sm" data-change="auto-time" data-type="${e(a.type)}">${TIMES.map((t) => `<option${(a.time || '即時') === t ? ' selected' : ''}>${t}</option>`).join('')}</select>`) : `<span class="dk-dim">${sys ? '不傳送' : ev ? '列入今日工作台「待發送通知」' : '進今日工作台'}</span>`}</td>
        <td>${sys ? '<span class="dk-dim">系統通知</span>' : `<select class="xc-select dk-sel-sm" data-change="auto-tpl" data-type="${e(a.type)}"><option value="">未指定</option>${tpls.map((t) => `<option value="${e(t.id)}"${t.id === a.templateId ? ' selected' : ''}>${e(t.scene + '｜' + t.title)}</option>`).join('')}</select>`}</td>
        <td class="is-num"><span class="xc-num">${f ? f.perMonth : 0}</span> 則${f && f.basis ? `<div class="xc-fine">${e(f.basis)}</div>` : ''}</td>
        <td>${a.lastResult ? `${ui.tag(a.lastResult.result)}<div class="xc-fine xc-num">${fmt.datetime(a.lastResult.at)}</div>` : '<span class="dk-dim">尚未發送</span>'}</td>
        <td class="dk-td-act"><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="auto-preview" data-type="${e(a.type)}">預覽訊息</button>${sys ? '' : `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="auto-test" data-type="${e(a.type)}">發送測試給自己</button>`}</td></tr>`;
    };
    const auto = EVENT_TYPES.map((t) => list.find((a) => a.type === t)).filter(Boolean), manual = list.filter((a) => EVENT_TYPES.indexOf(a.type) < 0);
    const table = (rows) => `<div class="xc-table-wrap"><table class="xc-table dk-table"><thead><tr><th>訊息類型</th><th>對象</th><th>發送方式</th><th>發送時間</th><th>使用範本</th><th class="is-num">預估每月</th><th>最近發送結果</th><th></th></tr></thead><tbody>${rows.map(row).join('')}</tbody></table></div>`;
    return D.head('自動發送管理', '每類可切換自動或手動；變更即儲存設定，時間自下一次生效') +
      `<div class="dk-forecast is-${lq.limit === null ? 'unset' : fc.total > (lq.limit || 0) ? 'out' : fc.share >= 0.8 ? 'low' : 'ok'}"><div><span class="xc-label">官方 LINE 每月用量預估</span><div class="dk-forecast__v">依目前設定約 <b class="xc-num">${fc.total}</b> 則／月${lq.limit === null ? '' : `，占每月上限 <b class="xc-num">${fmt.num(lq.limit)}</b> 則的 ${D.pct(fc.share)}`}</div>
        <div class="xc-fine">${lq.limit === null ? '尚未設定每月上限，到「綁定帳號與 LINE → 官方 LINE 方案」填寫後可比對' : `本月已用 ${fmt.num(lq.used)} 則，剩 ${fmt.num(lq.remaining)} 則（${lq.source === 'api' ? '官方 LINE 更新於 ' + fmt.datetime(lq.updatedAt) : '依系統紀錄'}）`}；自動類型依近 90 天叫貨、出貨與付款回報筆數 × 已綁定比例估算，手動類型依近 90 天實際推播</div></div>
        <a class="xc-btn xc-btn--line xc-btn--sm" href="#/settings/accounts">官方 LINE 方案</a></div>` +
      `<div class="dk-rule-card" data-nav="#/settings/rhythm"><div><span class="xc-label">追問規則</span><div class="dk-strong">未回覆追問次數上限 <span class="xc-num">${rh.maxUnanswered}</span> 次，達上限後自動暫停追蹤</div></div><span class="dk-more">節點規律設定</span></div>` +
      `<section class="xc-section"><div class="xc-section__head"><h2 class="xc-h2">叫貨與貨款事件通知</h2><span class="xc-meta">事件發生時通知對方；自動＝當下送出（未綁定 LINE 者列入今日自動發送結果），手動＝列入今日工作台「待發送通知」，發送或略過後消失</span></div>${table(auto)}</section>` +
      `<section class="xc-section"><div class="xc-section__head"><h2 class="xc-h2">定時與節點通知</h2><span class="xc-meta">生日、週年、貨款偏低、節點到期；自動＝設定時間送出，手動＝到期時進入今日工作台，按「發送訊息」預覽後送出</span></div>${table(manual)}</section>`;
  });

  /* ================================================================ 訊息發送紀錄 */
  D.on('msg-copy', (el) => {
    const m = S.listMessages().find((x) => x.id === el.dataset.id); if (!m) return;
    if (m.targetType === 'self') return;
    copy(m.content).then((ok) => { if (ok) { XC.line.openChat(D.person(m.targetType, m.targetId)); ui.toast('訊息已複製，貼到聊天室即可'); } else { ui.toast('無法自動複製，請長按內容自行複製', { type: 'error' }); ui.modal({ title: '請長按自行複製', body: `<div class="dk-bubble" style="user-select:all">${e(m.content)}</div>`, foot: [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }] }); } });
  });
  D.on('msg-replied', (el) => ui.act(() => S.markReplied(el.dataset.id), '已標記回覆'));
  D.on('msg-view', (el) => {
    const m = S.listMessages().find((x) => x.id === el.dataset.id);
    ui.modal({ title: m.type, body: `<p class="xc-meta">${fmt.datetime(m.at)}　${e(m.targetName)}　${e(m.method)}</p><div class="dk-bubble">${e(m.content)}</div>`, foot: [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }] });
  });
  /* 待發送通知（手動類型的事件通知）：發送後或略過後從今日工作台消失 */
  D.on('pending-send', (el) => D.flow.sendPending(el.dataset.id));
  D.on('pending-dismiss', (el) => D.flow.dismissPending(el.dataset.id));
  function pendingView(ctx) {
    const list = S.listPendingNotices({ status: '待發送' }), done = S.listPendingNotices({ status: ['已發送', '已略過', '已取代'] }).slice(0, 20);
    const ref = (x) => { const o = x.orderId ? S.getOrder(x.orderId) : null; return o ? '叫貨單 ' + o.no : x.paymentId ? '付款回報' : ''; };
    const rows = (l, act) => l.map((x) => `<tr><td class="xc-num">${fmt.datetime(x.createdAt)}</td><td>${D.avatarName(x.targetName, '代理', D.profileHref('agent', x.targetId))}</td><td>${e(x.type)}<div class="xc-fine">${e(ref(x))}</div></td>
      <td class="dk-msg-cell"><div class="dk-clip">${e(x.content)}</div></td><td>${act ? '' : ui.tag(x.status, x.status === '已發送' ? 'ok' : 'muted')}</td>
      <td class="dk-td-act">${act ? `<button class="xc-btn xc-btn--sm" data-do="pending-send" data-id="${e(x.id)}">${ui.icon('message')}預覽並發送</button><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="pending-dismiss" data-id="${e(x.id)}">不需發送</button>` : ''}</td></tr>`).join('');
    const head = '<thead><tr><th>產生時間</th><th>對象</th><th>通知類型</th><th>內容</th><th></th><th></th></tr></thead>';
    return D.head('待發送通知', `${list.length} 則；「自動發送管理」設為手動的事件通知會列在這裡，發送或略過後從今日工作台消失` + D.listSum({ count: list.length }), `<a class="xc-btn xc-btn--line xc-btn--sm" href="#/autosend">自動發送管理</a><a class="xc-btn xc-btn--line xc-btn--sm" href="#/messages">訊息發送紀錄</a>`) +
      (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense">${head}<tbody>${rows(list, true)}</tbody></table></div>` : D.emptyState({ title: '沒有待發送的通知', text: '手動類型的事件通知都已處理' })) +
      (done.length ? `<section class="xc-section"><div class="xc-section__head"><h2 class="xc-h3">最近處理</h2></div><div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense">${head}<tbody>${rows(done, false)}</tbody></table></div></section>` : '');
  }
  D.page('/messages', (ctx) => {
    const q = ctx.query;
    if (q.view === 'pending') return pendingView(ctx);
    const pendN = S.listPendingNotices({ status: '待發送' }).length;
    const filters = ['', '自動發送', '手動發送', '發送失敗', '未綁定 LINE', '未回覆'];
    const results = nav.list(q.result);
    /* push＝1：只看經官方 LINE 推播且已送出的訊息（頂端「LINE 本月可發送」點進來的口徑）；from／to：期間 */
    const base = { targetId: q.target || undefined, date: q.date || undefined, result: results.length ? results : undefined, linePush: q.push === '1' || undefined, from: q.from || undefined, to: q.to || undefined };
    const people = S.listAgents({ includeArchived: true }).map((a) => [a.id, a.nickname || a.name, a.relation === '直屬' ? '代理' : '下層代理']).concat(S.listCustomers({ includeArchived: true }).map((c) => [c.id, c.name, '客人']));
    const lq = S.lineQuota();
    const list = S.listMessages(Object.assign({ filter: q.filter || undefined }, base));
    const count = (f) => S.listMessages(Object.assign({ filter: f || undefined }, base)).length;
    /* 寄給星慈本人的系統通知：不產生個人檔案連結，也不提供重新發送與複製開啟聊天 */
    const who = (m) => m.targetType === 'self' ? D.avatarName('星慈', '系統通知') : m.targetName ? D.avatarName(m.targetName, m.targetType === 'agent' ? '代理' : '客人', D.profileHref(m.targetType, m.targetId)) : '—';
    const rows = list.map((m) => `<tr><td class="xc-num">${fmt.datetime(m.at)}</td><td>${who(m)}</td>
      <td>${e(m.type)}</td><td>${e(m.method)}</td><td>${ui.tag(m.result)}${m.failReason ? `<div class="xc-fine">${e(m.failReason)}</div>` : ''}${m.scheduledAt ? `<div class="xc-fine xc-num">${fmt.datetime(m.scheduledAt)}</div><div class="xc-fine">串接官方 LINE 後依排程送出</div>` : ''}</td>
      <td>${m.replied ? ui.tag(m.targetType === 'self' ? '系統通知' : '已回覆', m.targetType === 'self' ? 'muted' : undefined) : `<button class="xc-btn xc-btn--ghost xc-btn--sm" data-do="msg-replied" data-id="${e(m.id)}">標記已回覆</button>`}</td>
      <td class="dk-msg-cell"><button class="dk-clip-btn" data-do="msg-view" data-id="${e(m.id)}">${e(m.content)}</button></td>
      <td class="dk-td-act">${m.targetType === 'self' ? '' : `<button class="xc-btn xc-btn--sm xc-btn--line" data-do="resend" data-id="${e(m.id)}">重新發送</button><button class="xc-btn xc-btn--sm xc-btn--ghost" data-do="msg-copy" data-id="${e(m.id)}">複製訊息並開啟聊天</button>`}</td></tr>`).join('');
    const tname = q.target ? (D.personName('agent', q.target) || D.personName('customer', q.target)) : '';
    const pushNote = q.push === '1' ? `官方 LINE 本月${lq.limit === null ? '已發送 ' + lq.used + ' 則（尚未設定每月上限）' : '剩 ' + lq.remaining + '／' + lq.limit + ' 則'}，${lq.source === 'api' ? '官方 LINE 更新於 ' + fmt.datetime(lq.updatedAt) + '；名單為本系統送出的推播' : '依系統紀錄'}` : '';
    return D.head('訊息發送紀錄', `${list.length} 則${q.date ? '，日期 ' + fmt.date(q.date) : ''}${q.from || q.to ? '，' + fmt.date(q.from) + ' – ' + fmt.date(q.to) : ''}${results.length ? '，結果 ' + e(results.join('、')) : ''}${q.target ? '，對象 ' + e(tname) : ''}` + D.listSum({ count: list.length }),
      pendN ? `<a class="xc-btn xc-btn--sm" href="#/messages?view=pending">待發送通知 ${pendN} 則</a>` : '') +
      D.filtered(ctx, [q.push === '1' && '官方 LINE 推播（已送出）', tname && '對象 ' + tname, (q.from || q.to) && '期間 ' + fmt.date(q.from) + ' – ' + fmt.date(q.to), q.date && '日期 ' + fmt.date(q.date), results.length && '結果 ' + results.join('、')], e(pushNote)) +
      `<div class="dk-filterbar">${D.chips(filters.map((f) => [f, f || '全部', count(f)]), q.filter || '', 'filter')}</div>` +
      D.filterbar({ q, people: { key: 'target', label: '對象', all: '全部對象', options: people }, period: { label: '期間' },
        extra: `<button type="button" class="xc-chip${q.push === '1' ? ' is-active' : ''}" data-do="setq" data-k="push" data-v="${q.push === '1' ? '' : '1'}">只看官方 LINE 推播</button>`,
        applied: [tname && { label: '對象：' + tname, keys: ['target'] }, q.push === '1' && { label: '官方 LINE 推播（已送出）', keys: ['push'] }, (q.from || q.to) && { label: '期間：' + fmt.date(q.from) + ' – ' + fmt.date(q.to), keys: ['from', 'to'] }, q.date && { label: '日期：' + fmt.date(q.date), keys: ['date'] }, results.length && { label: '結果：' + results.join('、'), keys: ['result'] }] }) +
      (list.length ? `<div class="xc-table-wrap"><table class="xc-table dk-table dk-table--dense"><thead><tr><th>日期時間</th><th>對象</th><th>訊息類型</th><th>發送方式</th><th>結果</th><th>是否回覆</th><th>內容</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>` : D.emptyState({ title: '沒有符合篩選的發送紀錄', text: q.push === '1' ? '本月還沒有經官方 LINE 推播的訊息' : '', actions: (q.target || q.date || q.from || q.to || results.length || q.push || q.filter) ? [{ label: '清除篩選', keys: 'target,date,from,to,result,push,filter' }] : [] }));
  });
})();
