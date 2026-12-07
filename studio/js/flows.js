/*!
 * 後台作業流程（desk/js/flows.js）
 * 每個流程只透過 XC.store 寫入；會送出 LINE 通知的動作一律先開 LINE 預覽（通知預覽模式）。
 */
(function () {
  'use strict';
  const S = XC.store, ui = XC.ui, fmt = XC.fmt, D = XC.desk, e = D.e;
  const F = D.flow = {};
  const act = (fn, ok) => ui.act(fn, ok);
  const autoCfg = (type) => S.listAutoSend().find((x) => x.type === type);
  const n = (v) => Number(v || 0).toLocaleString('en-US');

  /**
   * 會通知代理的動作（事件與通知對照表）：
   *   自動：先開 LINE 預覽（通知預覽模式），按確認才執行動作並送出通知
   *   手動：直接執行動作；store 建立「待發送通知」，接著開 LINE 預覽讓星慈發送（關掉也會留在今日工作台，之後再發）
   * refs：{orderId, paymentId} 對應的叫貨單或付款回報（找出這次產生的待發送通知）
   */
  function withNotice(type, agentId, vars, confirmLabel, run, refs) {
    const cfg = autoCfg(type);
    if (!S.isAutoNotice(type)) {
      const r = run(undefined);
      if (r === null || r === undefined) return;
      const pn = S.listPendingNotices({ status: '待發送', agentId }).find((x) => x.type === type && (!refs || (refs.orderId ? x.orderId === refs.orderId : refs.paymentId ? x.paymentId === refs.paymentId : true)));
      if (pn) { ui.toast(type + '設為手動，已列入今日工作台「待發送通知」'); setTimeout(() => F.sendPending(pn.id), 320); }
      return;
    }
    D.send([{ type: 'agent', id: agentId }], {
      templateId: cfg.templateId, vars, type,
      notice: { confirmLabel, onConfirm: (content) => run(content) !== null }
    });
  }
  F.withNotice = withNotice;
  /** 發送待發送通知：開 LINE 預覽，送出後該則待辦完成 */
  F.sendPending = (id) => {
    const pn = S.listPendingNotices({}).find((x) => x.id === id); if (!pn || pn.status !== '待發送') return ui.toast('這則通知已處理', { type: 'error' });
    D.send([{ type: 'agent', id: pn.targetId }], { templateId: pn.templateId, type: pn.type, content: pn.content, pendingId: pn.id, orderId: pn.orderId || null, paymentId: pn.paymentId || null });
  };
  F.dismissPending = (id) => {
    const pn = S.listPendingNotices({}).find((x) => x.id === id); if (!pn) return;
    D.form({ title: '不需發送這則通知', cols: 1, intro: `<p class="dk-p">${e(pn.targetName)}・${e(pn.type)}。不發送，從今日工作台移除，紀錄保留在「待發送通知 → 最近處理」。</p>`,
      fields: [{ name: 'reason', label: '原因', type: 'select', options: ['已當面或電話說明', '已用其他方式傳送', '這次不需要通知'], required: true }],
      submitLabel: '不需發送', onSubmit: (v) => { S.dismissNotice(id, v.reason); ui.toast('已移除這則待發送通知'); } });
  };
  /* 補充說明：同一個原因選單＋補充，組成代理收到的原因文字 */
  const reasonText = (v) => v.reason + (v.more ? '，' + v.more : '');

  /* ================================================================ 叫貨單 */
  F.confirmOrder = (id) => {
    const o = S.getOrder(id); if (!o) return;
    withNotice('叫貨確認通知', o.agentId, { '叫貨單號': o.no, '金額': n(o.total) }, '確認叫貨',
      (content) => act(() => S.confirmOrder(id, { noticeContent: content }), '已確認叫貨，' + o.agentName + ' 的叫貨單進入備貨'), { orderId: id });
  };

  F.shipOrder = (id) => {
    const o = S.getOrder(id); if (!o) return;
    const b = S.getBalance(o.agentId);
    const rule = S.getSettings().profitRules[o.tierAtOrder];
    const est = XC.pricing.profit(o, rule, { selfCost: (pid) => { const p = S.getProduct(pid); return p ? p.selfCost : null; } });
    D.form({
      title: '確認出貨並扣款', cols: 1,
      intro: `<dl class="xc-kv dk-kv-tight">
        <dt>叫貨單</dt><dd class="xc-num">${e(o.no)}　${e(o.agentName)}</dd>
        <dt>本單計價</dt><dd>${e(o.pricing.label)}</dd>
        <dt>本次扣款</dt><dd class="xc-num">${fmt.money(o.holdAmount)}<span class="dk-dim">（預扣轉正式扣款${o.shippingCharged ? '，含運費 ' + fmt.money(o.shippingCharged) : ''}）</span></dd>
        ${D.shipKv(o)}
        <dt>出貨後帳面餘額</dt><dd class="xc-num">${fmt.money(b.book - o.holdAmount)}</dd>
        <dt>出貨後可用貨款</dt><dd class="xc-num">${fmt.money(b.available)}</dd>
        <dt>本單利潤</dt><dd class="xc-num">${fmt.money(est)}<span class="dk-dim">（出貨時鎖定）</span></dd></dl>`,
      fields: [{ name: 'trackingNo', label: '物流單號', value: o.trackingNo || '', placeholder: '可之後再填', help: '出貨通知會帶入物流單號' }],
      submitLabel: '下一步：預覽出貨通知',
      onSubmit: (v) => {
        setTimeout(() => withNotice('出貨通知', o.agentId, { '叫貨單號': o.no, '物流單號': v.trackingNo || '', '可用貨款': n(b.available) }, '確認出貨並扣款',
          (content) => act(() => S.shipOrder(id, { trackingNo: v.trackingNo || null, noticeContent: content }), '已出貨並扣款，' + o.agentName + ' 的貨款已更新'), { orderId: id }), 280);
      }
    });
  };

  /* 取消：原因必選（代理收到的叫貨取消通知會帶入原因與退回的貨款金額） */
  const CANCEL_REASONS = ['代理要求取消', '商品缺貨', '品項或數量要重新下單', '重複送出的叫貨單', '其他'];
  F.cancelOrder = (id) => {
    const o = S.getOrder(id);
    D.form({
      title: '取消並釋回貨款', cols: 1, danger: true,
      intro: `<p class="dk-p">取消後會新增一筆「取消釋回」，${e(o.agentName)} 的可用貨款回復 <b class="xc-num">${fmt.money(o.holdAmount)}</b>${o.shippingCharged ? `（貨品 ${fmt.money(o.holdAmount - o.shippingCharged)}＋運費 ${fmt.money(o.shippingCharged)}）` : ''}。取消後無法復原，${e(o.agentName)} 會收到取消原因與退回金額。</p>`,
      fields: [{ name: 'reason', label: '取消原因', type: 'select', options: [['', '請選擇']].concat(CANCEL_REASONS), required: true },
        { name: 'more', label: '補充說明', placeholder: '選「其他」時請寫明原因' }],
      submitLabel: '下一步：預覽取消通知', danger: true,
      onSubmit: (v) => {
        if (v.reason === '其他' && !v.more) throw new XC.StoreError('required', '選「其他」時請填寫補充說明');
        const reason = v.reason === '其他' ? v.more : reasonText(v);
        const after = S.getBalance(o.agentId).available + o.holdAmount;
        setTimeout(() => withNotice('叫貨取消通知', o.agentId, { '叫貨單號': o.no, '原因': reason, '退回金額': n(o.holdAmount), '可用貨款': n(after) }, '取消並釋回貨款',
          (content) => act(() => S.cancelOrder(id, reason, { noticeContent: content }), '已取消並釋回貨款，已通知 ' + o.agentName), { orderId: id }), 280);
      }
    });
  };
  /* 退回修改：待出貨（已確認）改回待確認 */
  F.reopenOrder = (id) => {
    const o = S.getOrder(id);
    D.form({ title: '退回修改', cols: 1, intro: `<p class="dk-p">${e(o.no)} 會改回「待確認」，可再調整數量後重新確認；預扣貨款不變。${e(o.agentName)} 會收到退回修改通知。</p>`,
      fields: [{ name: 'reason', label: '退回原因', type: 'select', options: [['', '請選擇'], '部分品項缺貨，要調整數量', '代理要求修改品項', '確認時數量有誤', '其他'], required: true }, { name: 'more', label: '補充說明' }],
      submitLabel: '下一步：預覽退回修改通知',
      onSubmit: (v) => {
        const reason = reasonText(v);
        setTimeout(() => withNotice('叫貨退回修改通知', o.agentId, { '叫貨單號': o.no, '原因': reason }, '退回修改',
          (content) => act(() => S.reopenOrder(id, reason, { noticeContent: content }), '已退回修改，叫貨單改回待確認'), { orderId: id }), 280);
      } });
  };

  /* 調整數量（待確認、待出貨）：每次輸入都用 store.quoteOrderQty 依送出時鎖定的規則重新計價，視窗即時顯示調整前後與差額；
   * 單項可直接移除（數量 0）；整張歸零時提示改用取消；儲存前預覽「叫貨調整通知」 */
  const BELOW = { fallback: '改用指定級別價', block: '不可送出', keep: '維持原級別價' };
  function lockedRuleText(o, rule) {
    const parts = [];
    if (rule) {
      parts.push('保級門檻 ' + fmt.money(rule.threshold));
      parts.push('未滿' + (BELOW[rule.below] || '') + (rule.below === 'fallback' ? '（' + S.priceColumnName(rule.fallbackTier) + '）' : ''));
      parts.push('最低叫貨金額 ' + (rule.minOrder ? fmt.money(rule.minOrder) : '不限'));
    }
    const sh = o.shipping;
    parts.push(sh && sh.enabled ? '運費 ' + fmt.money(sh.base) + (sh.freeThreshold ? '，滿 ' + fmt.money(sh.freeThreshold) + ' 免運' : '') + (sh.fromBalance ? '' : '（不從貨款扣）') : '不收運費');
    return parts.join('　');
  }
  F.editQty = (id) => {
    const o = S.getOrder(id);
    const rows = o.items.map((l) => `<div class="dk-qty-row dk-qty-row--rm" data-pid="${e(l.productId)}"><span class="dk-qty-row__name">${e(l.name)}<span class="dk-dim">${l.category === '體驗品' ? '　體驗品' : ''}　原 ${l.qty} 件</span></span><span class="xc-num dk-dim" data-unit="${e(l.productId)}">${fmt.money(l.unitPrice)}</span><input class="xc-input dk-num-input" type="number" min="0" step="1" name="q_${e(l.productId)}" value="${l.qty}" aria-label="${e(l.name)} 數量"><button type="button" class="xc-btn xc-btn--ghost xc-btn--sm dk-qty-row__rm" data-rm="${e(l.productId)}">移除</button></div>`).join('');
    const cmp = (k, label) => `<tr data-row="${k}"><th>${label}</th><td class="is-num" data-b></td><td class="is-num" data-a></td><td class="is-num" data-d></td></tr>`;
    let last = null;
    const readMap = (m) => { const map = {}; m.body.querySelectorAll('.dk-qty-row').forEach((r) => { const v = r.querySelector('input').value; map[r.dataset.pid] = v === '' ? '' : Number(v); }); return map; };
    const rule0 = S.quoteOrderQty(id, {}).rule;
    const m0 = D.form({
      title: o.status === '待出貨' ? '調整待出貨數量' : '修改數量', wide: true, cols: 1,
      intro: `<p class="dk-p">${e(o.no)}　${e(o.agentName)}${o.status === '待出貨' ? '　已確認、備貨中' : ''}。依這張單送出時鎖定的規則重新計價，預扣差額自動補扣或釋回；數量改為 0 或按「移除」即移除該品項。</p>
        <div class="dk-lockrule"><span class="xc-label">本單鎖定規則</span><span>${e(lockedRuleText(o, rule0))}</span></div>
        <div class="dk-qty-list">${rows}</div>
        <div class="dk-qty-cmp"><table class="xc-table"><thead><tr><th></th><th class="is-num">調整前</th><th class="is-num">調整後</th><th class="is-num">差額</th></tr></thead><tbody>
        ${o.shipping && o.shipping.enabled ? cmp('total', '貨品小計') + cmp('ship', '運費') : cmp('total', '叫貨總金額')}${cmp('charge', '預扣金額')}${cmp('profit', '本單利潤（預估）')}</tbody></table>
        <div class="dk-qty-label"><span class="xc-label">本單計價</span><span data-label-b class="dk-dim"></span><span aria-hidden="true">→</span><b data-label-a></b></div>
        <div class="dk-qty-changes xc-fine" data-qty-changes></div>
        <div class="xc-hint" data-qty-hint hidden></div></div>`,
      fields: [{ name: 'reason', label: '調整原因', type: 'select', options: [['', '請選擇'], '部分品項缺貨', '代理要求調整', '補貨數量有誤', '其他'], required: true }, { name: 'more', label: '補充說明', placeholder: '代理會在通知裡看到原因' }],
      submitLabel: '下一步：預覽調整通知',
      onInput: (form, m) => {
        let r = null, err = null;
        try { r = S.quoteOrderQty(id, readMap(m)); } catch (ex) { err = ex; }
        const hint = m.body.querySelector('[data-qty-hint]');
        if (!r) {
          hint.hidden = false; hint.className = 'xc-hint xc-hint--danger'; last = null;
          hint.innerHTML = e(err.message) + (err.code === 'all-zero' ? `　<button type="button" class="xc-btn xc-btn--danger xc-btn--sm" data-go-cancel>改用取消並釋回貨款</button>` : '');
          const b = hint.querySelector('[data-go-cancel]'); if (b) b.onclick = () => { m.close(); setTimeout(() => F.cancelOrder(id), 280); };
          return;
        }
        last = r;
        const set = (k, b, a) => { const tr = m.body.querySelector(`[data-row="${k}"]`); tr.querySelector('[data-b]').textContent = fmt.money(b); tr.querySelector('[data-a]').textContent = fmt.money(a); const d = tr.querySelector('[data-d]'); d.textContent = fmt.signed(a - b); d.classList.toggle('dk-pos', a - b > 0); };
        set('total', r.before.total, r.after.total); set('charge', r.before.charge, r.after.charge); set('profit', r.before.profit, r.after.profit);
        if (r.after.shipping && r.after.shipping.enabled && m.body.querySelector('[data-row="ship"]')) {   /* 運費依送出時鎖定的規則重算（滿額免運） */
          set('ship', r.before.shippingFee, r.after.shippingFee);
          const tr = m.body.querySelector('[data-row="ship"]');
          if (r.after.shipping.waived) tr.querySelector('[data-a]').textContent = '免運';
          tr.querySelector('th').textContent = '運費' + (r.after.shipping.fromBalance ? '' : '（不從貨款扣）');
        }
        m.body.querySelector('[data-label-b]').textContent = r.before.label; m.body.querySelector('[data-label-a]').textContent = r.after.label;
        r.after.lines.forEach((l) => { const u = m.body.querySelector(`[data-unit="${l.productId}"]`); if (u) u.textContent = fmt.money(l.unitPrice); });
        m.body.querySelectorAll('.dk-qty-row').forEach((row) => row.classList.toggle('is-removed', Number(row.querySelector('input').value) === 0));
        m.body.querySelector('[data-qty-changes]').textContent = r.changes.length ? '調整內容：' + r.changes.map((c) => c.text).join('；') : '數量尚未變動';
        const block = r.blockers[0];
        hint.className = 'xc-hint' + (block ? ' xc-hint--danger' : r.after.protected ? ' xc-hint--ok' : '');
        hint.textContent = block ? block.message : [r.after.hint, r.after.shipping && r.after.shipping.hint].filter(Boolean).join('；');
        hint.hidden = !hint.textContent;
      },
      onSubmit: (v, close, m) => {
        const map = readMap(m);
        const r = S.quoteOrderQty(id, map);
        if (!r.changes.length) throw new XC.StoreError('invalid', '數量沒有變動');
        if (!r.canSave) throw new XC.StoreError(r.blockers[0].code, r.blockers[0].message);
        const reason = v.reason === '其他' && v.more ? v.more : reasonText(v);
        const avail = S.getBalance(o.agentId).available - r.diffHold;
        setTimeout(() => withNotice('叫貨調整通知', o.agentId, { '叫貨單號': o.no, '原金額': n(r.before.total), '金額': n(r.after.total), '差額': diffText(r.diffTotal), '調整內容': r.changes.map((c) => c.text).join('；'), '原因': reason, '可用貨款': n(avail) },
          '儲存調整並通知代理', (content) => act(() => S.updateOrderQty(id, map, reason, { noticeContent: content }), '已調整數量並重新計價：' + fmt.money(r.before.total) + ' → ' + fmt.money(r.after.total)), { orderId: id }), 280);
      }
    });
    m0.body.addEventListener('click', (ev) => { const b = ev.target.closest('[data-rm]'); if (!b) return; const inp = b.closest('.dk-qty-row').querySelector('input'); inp.value = 0; inp.dispatchEvent(new Event('input', { bubbles: true })); });
  };
  const diffText = (v) => v > 0 ? '多 NT$ ' + n(v) : v < 0 ? '少 NT$ ' + n(-v) : '金額不變';

  /* 填物流單號：已出貨的單補填（或更改）時預覽「物流單號通知」；出貨前先填的會帶入出貨通知 */
  F.setTracking = (id) => {
    const o = S.getOrder(id);
    const shipped = o.status === '已出貨';
    D.form({ title: o.trackingNo ? '更改物流單號' : '填物流單號', cols: 1,
      intro: shipped ? `<p class="dk-p">${e(o.no)}　${e(o.agentName)}　${fmt.date(o.shippedAt)} 已出貨。儲存後 ${e(o.agentName)} 會收到物流單號通知。</p>` : `<p class="dk-p">出貨時會一起帶入出貨通知。</p>`,
      fields: [{ name: 'no', label: '物流單號', value: o.trackingNo || '', required: true }], submitLabel: shipped ? '下一步：預覽物流單號通知' : '儲存物流單號',
      onSubmit: (v) => {
        if (v.no === o.trackingNo) return;
        if (!shipped) { act(() => S.setTracking(id, v.no), '已填物流單號'); return; }
        setTimeout(() => withNotice('物流單號通知', o.agentId, { '叫貨單號': o.no, '物流單號': v.no }, '儲存並通知代理',
          (content) => act(() => S.setTracking(id, v.no, { noticeContent: content }), '已填物流單號，已通知 ' + o.agentName), { orderId: id }), 280);
      } });
  };
  /* 補填收件資料（缺收件資料的待辦）：三欄都要填，可一併存到代理檔案，之後的叫貨單自動帶入 */
  F.fillShipTo = (id) => {
    const o = S.getOrder(id), r = o.recipient || S.recipientOf(id);
    D.form({ title: '補填收件資料', cols: 1, intro: `<p class="dk-p">${e(o.no)}　${e(o.agentName)}${r.missing.length ? '　缺：' + e(r.missing.join('、')) : ''}</p>`,
      fields: [{ name: 'name', label: '收件人', value: r.name, required: true }, { name: 'phone', label: '電話', value: r.phone, required: true, inputmode: 'tel' },
        { name: 'address', label: '地址', value: r.address, required: true }, { name: 'save', label: '代理檔案', type: 'checkbox', checkLabel: '一併存到代理檔案，之後的叫貨單自動帶入', value: true }],
      submitLabel: '儲存收件資料', onSubmit: (v) => { S.setOrderShipTo(id, { name: v.name, phone: v.phone, address: v.address }, { saveToAgent: v.save }); ui.toast('已補填收件資料'); } });
  };

  /* 退貨退回：綁定叫貨單與品項數量；金額預設＝退貨品項金額，上限為本單剩餘可退金額；業績與利潤依實扣金額沖減 */
  function returnFields(orderId) {
    const r = S.returnable(orderId);
    const rows = r.items.map((l) => `<div class="dk-qty-row" data-pid="${e(l.productId)}" data-price="${l.charged ? l.unitPrice : 0}"><span class="dk-qty-row__name">${e(l.name)}<span class="dk-dim">　可退 ${l.left} 件${l.charged ? '' : '（未扣款）'}</span></span><span class="xc-num dk-dim">${fmt.money(l.unitPrice)}</span><input class="xc-input dk-num-input" type="number" min="0" max="${l.left}" step="1" name="r_${e(l.productId)}" value="0" ${l.left ? '' : 'disabled'} aria-label="${e(l.name)} 退貨數量"></div>`).join('');
    return { r, html: `<div class="dk-qty-list" data-ret-items>${rows}</div><div class="dk-qty-sum">退貨品項金額 <b class="xc-num" data-ret-sum>NT$ 0</b>　本單剩餘可退 <b class="xc-num">${fmt.money(r.remaining)}</b></div>` };
  }
  function readReturn(m) {
    const items = {}; let sum = 0;
    m.body.querySelectorAll('[data-ret-items] .dk-qty-row').forEach((row) => { const q = Number(row.querySelector('input').value) || 0; if (q > 0) { items[row.dataset.pid] = q; sum += q * Number(row.dataset.price); } });
    return { items, sum };
  }
  F.returnOrder = (id) => {
    const o = S.getOrder(id);
    const rf = returnFields(id);
    if (!rf.r.remaining) return ui.toast('這張叫貨單已無可退金額', { type: 'error' });
    let touched = false;
    D.form({ title: '退貨退回', cols: 1, wide: true, intro: `<p class="dk-p">${e(o.no)}　實際扣款 ${fmt.money(rf.r.charged)}，已退 ${fmt.money(rf.r.returned)}。選擇退貨品項與數量，金額回到貨款，業績與利潤同步沖減。</p>${rf.html}`,
      fields: [{ name: 'amount', label: '退回金額', type: 'number', min: 1, required: true, help: '預設為退貨品項金額，可改為較低的金額（例如部分折讓），不可超過品項金額與本單剩餘可退金額' }, { name: 'reason', label: '原因', required: true }],
      submitLabel: '儲存退貨',
      onInput: (form, m) => { const x = readReturn(m); m.body.querySelector('[data-ret-sum]').textContent = fmt.money(x.sum); if (!touched) form.elements.amount.value = x.sum || ''; form.elements.amount.oninput = () => { touched = true; }; },
      onSubmit: (v, close, m) => {
        const x = readReturn(m); if (!Object.keys(x.items).length) throw new XC.StoreError('invalid', '請填寫退貨數量');
        const text = Object.keys(x.items).map((k) => (o.items.find((l) => l.productId === k) || {}).name + ' ×' + x.items[k]).join('、');
        const avail = S.getBalance(o.agentId).available + Number(v.amount || 0);
        setTimeout(() => withNotice('退貨退回通知', o.agentId, { '叫貨單號': o.no, '退回金額': n(v.amount), '原因': v.reason, '調整內容': text, '可用貨款': n(avail) }, '儲存退貨並通知代理',
          (content) => act(() => S.returnOrder(id, { items: x.items, amount: v.amount, reason: v.reason, noticeContent: content }), '已退貨退回 ' + fmt.money(v.amount) + '，業績與利潤同步沖減'), { orderId: id }), 280);
      } });
  };

  F.correctProfit = (id) => {
    const o = S.getOrder(id);
    D.form({ title: '更正利潤', cols: 1, fields: [{ name: 'value', label: '更正後本單利潤', type: 'number', value: o.profit, required: true }, { name: 'reason', label: '更正原因', required: true }],
      submitLabel: '儲存更正', onSubmit: (v) => { S.correctProfit(id, v.value, v.reason); ui.toast('已更正利潤'); } });
  };

  F.orderImage = (id) => {
    const o = S.getOrder(id);
    D.image({
      title: '叫貨明細', subtitle: `${o.no}　${o.agentName}　${fmt.date(o.createdAt)}`, filename: '叫貨明細_' + o.no,
      kv: o.shipping && o.shipping.enabled
        ? [['本單計價', o.pricing.label], ['正品小計', fmt.money(o.mainSubtotal)], ['體驗品小計', fmt.money(o.trialSubtotal)], ['叫貨總數量', fmt.num(o.qtyTotal) + ' 件'], ['貨品小計', fmt.money(o.total)],
          ['運費' + (o.shipping.waived ? '（已達免運）' : o.shipping.fee && !o.shipping.fromBalance ? '（不從貨款扣）' : ''), o.shipping.waived ? '免運' : fmt.money(o.shipping.fee)], [o.status === '已出貨' ? '本次扣款' : '本次預扣', fmt.money(o.holdAmount), true]]
        : [['本單計價', o.pricing.label], ['正品小計', fmt.money(o.mainSubtotal)], ['體驗品小計', fmt.money(o.trialSubtotal)], ['叫貨總數量', fmt.num(o.qtyTotal) + ' 件'], ['總金額', fmt.money(o.total), true]],
      table: { head: ['商品', '分類', '單價', '數量', '小計'], widths: [420, 120, 140, 100, 156], align: ['', '', 'r', 'r', 'r'],
        rows: o.items.map((l) => [l.name, l.category, fmt.num(l.unitPrice), fmt.num(l.qty), fmt.num(l.subtotal)]) }
    });
  };

  /* 今日出貨清單（待出貨）：備貨總表（各品項合計，正品與體驗品分開）＋寄送明細（每位代理一張）；可列印頁面與 CSV */
  F.exportShipList = () => {
    const pl = S.listShipPlan();
    if (!pl.orderCount) return ui.toast('目前沒有待出貨的叫貨單', { type: 'error' });
    const pickRows = (list) => list.map((x) => `<tr><td>${e(x.name)}${x.spec ? `<span class="dk-dim">　${e(x.spec)}</span>` : ''}</td><td class="is-num xc-num dk-strong">${fmt.num(x.qty)}</td><td class="xc-fine dk-pick-orders">${e(x.orders.join('、'))}</td></tr>`).join('');
    const pickTable = (title, list) => list.length ? `<h4 class="dk-sub">${title}<span class="xc-fine">${list.length} 項 ${fmt.num(list.reduce((s, x) => s + x.qty, 0))} 件</span></h4><table class="xc-table dk-table dk-table--dense"><thead><tr><th>品項</th><th class="is-num">合計數量</th><th class="dk-pick-orders">叫貨單號</th></tr></thead><tbody>${pickRows(list)}</tbody></table>` : '';
    const sheet = (g) => `<article class="dk-shipcard${g.complete ? '' : ' is-missing'}"><header><div class="dk-strong">${e(g.name)}</div><div class="xc-fine">${e(g.orders.map((x) => x.no).join('、'))}</div></header>
      <dl class="dk-dl dk-dl--inline"><div><dt>收件人</dt><dd>${D.blank(g.recipient && g.recipient.name)}</dd></div><div><dt>電話</dt><dd class="xc-num">${D.blank(g.recipient && g.recipient.phone)}</dd></div><div class="is-wide"><dt>地址</dt><dd>${D.blank(g.recipient && g.recipient.address)}</dd></div><div><dt>運費</dt><dd class="xc-num">${g.shippingFee ? fmt.money(g.shippingFee) : '—'}</dd></div></dl>
      ${g.complete ? '' : `<div class="xc-hint xc-hint--danger">缺收件資料：${e(g.missing.join('、'))}　${g.orders.filter((x) => !x.recipient.complete).map((x) => `<button type="button" class="xc-btn xc-btn--sm" data-fill-ship="${e(x.id)}">補填 ${e(x.no)}</button>`).join('')}</div>`}
      <table class="xc-table dk-table dk-table--dense"><thead><tr><th>品項</th><th>分類</th><th class="is-num">數量</th></tr></thead><tbody>${g.items.map((x) => `<tr><td>${e(x.name)}</td><td>${e(x.category)}</td><td class="is-num xc-num">${fmt.num(x.qty)}</td></tr>`).join('')}</tbody></table></article>`;
    const m = ui.modal({ title: '今日出貨清單', wide: true, className: 'dk-shiplist-modal',
      body: `<p class="xc-meta">${fmt.date(pl.date)}　待出貨 ${pl.orderCount} 張、${pl.agents.length} 位代理${pl.missingCount ? `，<b class="dk-warn-num">${pl.missingCount} 位缺收件資料</b>` : ''}</p>
        <section class="dk-shippart"><h3 class="xc-h3">備貨總表</h3>${pickTable('正品', pl.picking.main)}${pickTable('體驗品', pl.picking.trial)}</section>
        <section class="dk-shippart"><h3 class="xc-h3">寄送明細<span class="xc-fine">每位代理一張</span></h3><div class="dk-shipcards">${pl.agents.map(sheet).join('')}</div></section>`,
      foot: [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }, { label: '下載 CSV', variant: 'line', onClick: () => { shipCsv(pl); ui.toast('已下載備貨總表與寄送明細 CSV'); } }, { label: '列印出貨清單', onClick: () => printShipList(pl) }] });
    m.body.addEventListener('click', (ev) => { const b = ev.target.closest('[data-fill-ship]'); if (b) { m.close(); setTimeout(() => F.fillShipTo(b.dataset.fillShip), 280); } });
    return m;
  };
  function shipCsv(pl) {
    const d = fmt.date(pl.date);
    const a = [['備貨總表', d], ['分類', '品項', '規格', '合計數量', '叫貨單號']];
    pl.picking.main.concat(pl.picking.trial).forEach((x) => a.push([x.category, x.name, x.spec || '', x.qty, x.orders.join(' ')]));
    download('今日出貨清單_備貨總表_' + d + '.csv', a);
    const b = [['寄送明細', d], ['代理', '收件人', '電話', '地址', '品項', '分類', '數量', '運費', '叫貨單號', '收件資料']];
    pl.agents.forEach((g) => g.items.forEach((x, i) => b.push([g.name, g.recipient ? g.recipient.name : '', g.recipient ? g.recipient.phone : '', g.recipient ? g.recipient.address : '', x.name, x.category, x.qty, i === 0 ? g.shippingFee : '', g.orders.map((o) => o.no).join(' '), g.complete ? '' : '缺收件資料：' + g.missing.join('、')])));
    setTimeout(() => download('今日出貨清單_寄送明細_' + d + '.csv', b), 300);
  }
  /* 可列印頁面：新視窗開啟，備貨總表一頁、每位代理一張寄送明細（分頁列印） */
  function printShipList(pl) {
    const esc = (v) => String(v === null || v === undefined ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const pick = (t, list) => list.length ? `<h3>${t}</h3><table><thead><tr><th>品項</th><th>規格</th><th class="r">合計數量</th><th>叫貨單號</th><th class="ck">已備</th></tr></thead><tbody>${list.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.spec || '')}</td><td class="r b">${x.qty}</td><td>${esc(x.orders.join('、'))}</td><td class="ck">□</td></tr>`).join('')}</tbody></table>` : '';
    const sheets = pl.agents.map((g) => `<section class="sheet"><h2>寄送明細・${esc(g.name)}</h2><table class="kv"><tr><th>收件人</th><td>${esc(g.recipient && g.recipient.name) || '<b class="miss">缺收件資料</b>'}</td><th>電話</th><td>${esc(g.recipient && g.recipient.phone) || '<b class="miss">缺收件資料</b>'}</td></tr><tr><th>地址</th><td colspan="3">${esc(g.recipient && g.recipient.address) || '<b class="miss">缺收件資料</b>'}</td></tr><tr><th>叫貨單號</th><td>${esc(g.orders.map((o) => o.no).join('、'))}</td><th>運費</th><td>${g.shippingFee ? 'NT$ ' + g.shippingFee.toLocaleString('en-US') : '—'}</td></tr></table>
      <table><thead><tr><th>品項</th><th>分類</th><th class="r">數量</th><th class="ck">已裝箱</th></tr></thead><tbody>${g.items.map((x) => `<tr><td>${esc(x.name)}</td><td>${esc(x.category)}</td><td class="r b">${x.qty}</td><td class="ck">□</td></tr>`).join('')}</tbody></table></section>`).join('');
    const html = `<!DOCTYPE html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><title>今日出貨清單 ${esc(fmt.date(pl.date))}</title><style>
      body{font:14px/1.6 "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif;color:#16181D;margin:24px}h1{font:600 22px "Noto Serif TC",serif;margin:0 0 4px}h2{font:600 18px "Noto Serif TC",serif;margin:0 0 10px}h3{font-size:15px;margin:18px 0 6px}
      .meta{color:#6B6E76;margin:0 0 12px}table{width:100%;border-collapse:collapse;margin:0 0 10px}th,td{border:1px solid #D8D4CC;padding:6px 8px;text-align:left;vertical-align:top}th{background:#F3F0EA;font-weight:600}.r{text-align:right}.b{font-weight:700}.ck{width:52px;text-align:center}
      .kv th{width:80px}.miss{color:#B23A3A}.sheet{page-break-before:always;padding-top:8px}.bar{margin:0 0 16px}@media print{.bar{display:none}body{margin:12mm}}</style></head><body>
      <div class="bar"><button onclick="window.print()">列印</button></div><h1>今日出貨清單</h1><p class="meta">${esc(fmt.date(pl.date))}　待出貨 ${pl.orderCount} 張、${pl.agents.length} 位代理</p>
      <h2>備貨總表</h2>${pick('正品', pl.picking.main)}${pick('體驗品', pl.picking.trial)}${sheets}</body></html>`;
    const w = window.open('', '_blank');
    if (!w) { ui.toast('瀏覽器擋下了新視窗，請允許開啟後再試，或改用「下載 CSV」', { type: 'error' }); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }
  F.printShipList = printShipList;
  function download(name, rows) {
    const csv = '﻿' + rows.map((r) => r.map((c) => '"' + String(c === null || c === undefined ? '' : c).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  F.download = download;

  /* ================================================================ 付款回報 */
  F.creditPayment = (id, amount) => {
    const p = S.listPayments().find((x) => x.id === id); if (!p) return;
    const amt = amount !== undefined ? amount : p.amount;
    const b = S.getBalance(p.agentId);
    withNotice('加值入帳通知', p.agentId, { '加值金額': n(amt), '可用貨款': n(b.available + amt) }, '核對入帳',
      (content) => act(() => S.creditPayment(id, { amount: amt, noticeContent: content }), '已入帳，' + p.agentName + ' 可用貨款增加 ' + fmt.money(amt)), { paymentId: id });
  };
  F.editCredit = (id) => {
    const p = S.listPayments().find((x) => x.id === id);
    D.form({ title: '修改入帳金額', cols: 1, intro: `<p class="dk-p">${e(p.agentName)} 回報 ${fmt.money(p.amount)}。依實際到帳金額入帳。</p>`,
      fields: [{ name: 'amount', label: '入帳金額', type: 'number', min: 1, value: p.amount, required: true }], submitLabel: '下一步：預覽入帳通知',
      onSubmit: (v) => { setTimeout(() => F.creditPayment(id, v.amount), 280); } });
  };
  F.returnPayment = (id) => {
    const p = S.listPayments().find((x) => x.id === id);
    D.form({ title: '退回補件', cols: 1, intro: `<p class="dk-p">${e(p.agentName)} 的回報將標示「需補資料」，代理可在前台重新上傳。</p>`,
      fields: [{ name: 'reason', label: '退回原因', type: 'select', options: ['匯款金額與截圖不符', '帳號末五碼對不上', '截圖不清楚', '尚未收到款項', '其他'], required: true },
        { name: 'more', label: '補充說明', placeholder: '可省略' }],
      submitLabel: '下一步：預覽補件通知',
      onSubmit: (v) => {
        const reason = v.reason + (v.more ? '，' + v.more : '');
        setTimeout(() => withNotice('付款補件通知', p.agentId, { '補件原因': reason }, '退回補件',
          (content) => act(() => S.returnPayment(id, reason, { noticeContent: content }), '已退回補件'), { paymentId: id }), 280);
      } });
  };
  /* 更正入帳金額（已入帳的付款回報）：沖正原入帳 → 付款回報改為「已更正」；正確金額大於 0 時接著「以正確金額重新入帳」（今日工作台也會列入待重新入帳） */
  F.correctCredit = (id) => {
    const p = S.listPayments().find((x) => x.id === id); if (!p) return;
    if (p.status !== '已入帳' || !p.ledgerId) return ui.toast('只有已入帳的回報可以更正入帳金額', { type: 'error' });
    const b = S.getBalance(p.agentId);
    D.form({ title: '更正入帳金額', cols: 1,
      intro: `<p class="dk-p">${e(p.agentName)}　${fmt.date(p.paidAt)} 匯款，已入帳 <b class="xc-num">${fmt.money(p.creditedAmount)}</b>。更正會先沖正原入帳（明細保留），再以正確金額重新入帳；兩個步驟都會通知 ${e(p.agentName)}。</p>`,
      fields: [{ name: 'correct', label: '正確金額', type: 'number', min: 0, value: '', required: true, help: '實際到帳金額；款項沒有到帳填 0（不重新入帳）' },
        { name: 'reason', label: '更正原因', type: 'select', options: [['', '請選擇'], '實際到帳金額不同', '入帳金額打錯', '款項沒有到帳', '其他'], required: true }, { name: 'more', label: '補充說明' }],
      submitLabel: '下一步：預覽更正通知',
      onSubmit: (v) => {
        if (!(v.correct >= 0)) throw new XC.StoreError('invalid', '請填寫正確金額，沒有到帳填 0');
        if (v.correct === p.creditedAmount) throw new XC.StoreError('invalid', '正確金額與已入帳金額相同，不需要更正');
        if (b.available - p.creditedAmount < 0) throw new XC.StoreError('negative', '沖正後可用貨款會變成負數，請先處理預扣中的叫貨單');
        const reason = reasonText(v);
        setTimeout(() => withNotice('入帳更正通知', p.agentId, { '更正前金額': n(p.creditedAmount), '更正後金額': n(v.correct), '原因': reason, '可用貨款': n(b.available - p.creditedAmount) }, '確認更正',
          (content) => {
            const r = act(() => S.reverseEntry(p.ledgerId, reason, { correctAmount: v.correct, noticeContent: content }), '已更正入帳金額，原入帳已沖正');
            if (r && v.correct > 0) setTimeout(() => offerRecredit(id), 420);
            return r;
          }, { paymentId: id }), 280);
      } });
  };
  function offerRecredit(id) {
    const p = S.listPayments().find((x) => x.id === id); if (!p || p.status !== '已更正') return;
    ui.modal({ title: '以正確金額重新入帳', body: `<p class="dk-p">原入帳 ${fmt.money(p.correctedFrom)} 已沖正。現在以正確金額 <b class="xc-num">${fmt.money(p.correctTo)}</b> 重新入帳？</p><p class="xc-fine">稍後再處理也可以：今日工作台「待重新入帳」與「核對加值付款 → 已更正」都有入口。</p>`,
      foot: [{ label: '稍後再處理', variant: 'ghost', onClick: (c) => c() }, { label: '以正確金額重新入帳', onClick: (c) => { c(); setTimeout(() => F.recredit(id), 280); } }] });
  }
  F.recredit = (id) => {
    const p = S.listPayments().find((x) => x.id === id); if (!p) return;
    if (p.status !== '已更正') return ui.toast('這筆回報不是入帳已更正的狀態', { type: 'error' });
    const b = S.getBalance(p.agentId);
    D.form({ title: '以正確金額重新入帳', cols: 1, intro: `<p class="dk-p">${e(p.agentName)}　原入帳 ${fmt.money(p.correctedFrom)}，${fmt.datetime(p.correctedAt)} 已更正：${e(p.correctReason || '')}。重新入帳的明細會連到原回報與更正明細。</p>`,
      fields: [{ name: 'amount', label: '正確金額', type: 'number', min: 1, value: p.correctTo || '', required: true }],
      submitLabel: '下一步：預覽重新入帳通知',
      onSubmit: (v) => {
        if (!(v.amount > 0)) throw new XC.StoreError('invalid', '重新入帳金額需大於 0');
        setTimeout(() => withNotice('重新入帳通知', p.agentId, { '加值金額': n(v.amount), '更正前金額': n(p.correctedFrom), '原因': p.correctReason || '', '可用貨款': n(b.available + v.amount) }, '以正確金額重新入帳',
          (content) => act(() => S.recreditPayment(id, { amount: v.amount, reason: p.correctReason, noticeContent: content }), '已以正確金額重新入帳 ' + fmt.money(v.amount)), { paymentId: id }), 280);
      } });
  };
  F.screenshot = (id) => {
    const p = S.listPayments().find((x) => x.id === id);
    const isRef = p.screenshot && XC.blobs && XC.blobs.isRef(p.screenshot);
    const isImg = isRef || (p.screenshot && /^data:image|^https?:|\.(png|jpe?g|webp)$/i.test(p.screenshot) && /^data:|^https?:/.test(p.screenshot));
    const u = isRef ? XC.blobs.url(p.screenshot) : p.screenshot;
    ui.modal({ title: '匯款截圖', className: 'dk-shot-modal',
      body: `<div class="dk-shot">${isImg ? `<img ${isRef ? `data-blob-src="${e(p.screenshot)}"` : ''}${u ? ` src="${e(u)}"` : ''} alt="匯款截圖">` : `<div class="dk-shot__ph">${ui.icon('ledger')}<div class="xc-h3">${e(p.screenshot || '沒有上傳截圖')}</div><div class="xc-meta">${p.screenshot ? '截圖存放在星慈的 Google 雲端硬碟，串接後在這裡直接顯示' : '可退回補件請代理上傳'}</div></div>`}</div>
        <dl class="xc-kv dk-kv-tight xc-mt-2"><dt>代理</dt><dd>${e(p.agentName)}</dd><dt>回報金額</dt><dd class="xc-num">${fmt.money(p.amount)}</dd><dt>匯款日期</dt><dd class="xc-num">${fmt.date(p.paidAt)}</dd><dt>帳號末五碼</dt><dd class="xc-num">${D.blank(p.last5)}</dd><dt>備註</dt><dd>${D.blank(p.note)}</dd></dl>`,
      foot: p.status === '待核對' ? [{ label: '退回補件', variant: 'ghost', onClick: (c) => { c(); setTimeout(() => F.returnPayment(id), 280); } }, { label: '核對入帳', onClick: (c) => { c(); setTimeout(() => F.creditPayment(id), 280); } }] : [{ label: '關閉', variant: 'ghost', onClick: (c) => c() }] });
  };

  /* ================================================================ 貨款帳戶 */
  const METHODS = ['銀行匯款', '現金', '轉帳（其他）'];
  F.topUp = (agentId) => {
    const directs = S.listAgents({ relation: '直屬' });
    D.form({ title: '登記補貨加值', fields: [
      { name: 'agentId', label: '代理', type: 'select', value: agentId, options: directs.map((a) => [a.id, a.name]), required: true },
      { name: 'amount', label: '加值金額', type: 'number', min: 1, required: true, value: '' },
      { name: 'date', label: '加值日期', type: 'date', value: S.today(), required: true },
      { name: 'method', label: '收款方式', type: 'select', options: METHODS },
      { name: 'note', label: '備註', wide: true }
    ], submitLabel: '儲存加值',
    onSubmit: (v) => {
      if (!(v.amount > 0)) throw new XC.StoreError('invalid', '加值金額需大於 0');
      const b = S.getBalance(v.agentId), a = S.getAgent(v.agentId);
      setTimeout(() => withNotice('加值入帳通知', v.agentId, { '加值金額': n(v.amount), '可用貨款': n(b.available + v.amount) }, '儲存加值',
        (content) => act(() => S.addTopUp(v.agentId, { amount: v.amount, date: v.date, method: v.method, note: v.note, noticeContent: content }), '已登記加值，' + a.name + ' 可用貨款增加 ' + fmt.money(v.amount))), 280);
    } });
  };
  F.changeTier = (agentId) => {
    const a = S.getAgent(agentId), tiers = S.getSettings().tiers;
    D.form({ title: '調整級別', intro: `<p class="dk-p">新級別只套用之後的叫貨；已送出的叫貨單與既有貨款不變。</p>`, fields: [
      { name: 'from', label: '原級別', type: 'static', value: S.tierName(a.orderTier) },
      { name: 'to', label: '新級別', type: 'select', options: tiers.filter((t) => t.key !== a.orderTier).map((t) => [t.key, t.name]), required: true },
      { name: 'date', label: '生效日期', type: 'date', value: S.today(), required: true },
      { name: 'reason', label: '調整原因', required: true }
    ], submitLabel: '下一步：預覽級別調整通知', onSubmit: (v) => {
      const nr = S.getSettings().replenishRules[v.to];
      setTimeout(() => withNotice('級別調整通知', agentId, { '調整內容': S.tierName(a.orderTier) + ' → ' + S.tierName(v.to), '日期': fmt.date(v.date), '門檻差額': nr ? n(nr.threshold) : '', '原因': v.reason }, '確認調整',
        (content) => act(() => S.changeTier(agentId, v.to, { effectiveDate: v.date, reason: v.reason, noticeContent: content }), '已調整級別為 ' + S.tierName(v.to))), 280);
    } });
  };
  F.adjust = (agentId) => {
    const shipped = S.listOrders({ agentId, status: '已出貨' }).filter((o) => o.refundable > 0);
    const b = S.getBalance(agentId);
    let curOrder = null, touched = false;
    D.form({ title: '手動調整', wide: true, intro: `<p class="dk-p">目前可用貨款 <b class="xc-num">${fmt.money(b.available)}</b>。調整後可用貨款不可為負；明細只能新增，不能修改。退貨退回需對應已出貨的叫貨單與品項數量。</p>`, fields: [
      { name: 'kind', label: '類型', type: 'select', options: ['退貨退回', '金額更正', '其他增加', '其他減少'], required: true },
      { name: 'orderId', label: '對應叫貨單', type: 'select', options: [['', shipped.length ? '請選擇已出貨的叫貨單' : '沒有可退貨的已出貨叫貨單']].concat(shipped.map((o) => [o.id, o.no + '　可退 ' + fmt.money(o.refundable)])) },
      { html: '<div data-adj-items></div>', wide: true },
      { name: 'amount', label: '金額', type: 'number', required: true, help: '金額更正可填負數' },
      { name: 'date', label: '日期', type: 'date', value: S.today() },
      { name: 'reason', label: '原因', wide: true, required: true }
    ], submitLabel: '儲存調整',
    onInput: (form, m) => {
      const ret = form.elements.kind.value === '退貨退回';
      form.elements.orderId.closest('.xc-field').style.display = ret ? '' : 'none';
      const box = m.body.querySelector('[data-adj-items]');
      const oid = ret ? form.elements.orderId.value : '';
      if (oid !== curOrder) { curOrder = oid; touched = false; box.innerHTML = oid ? returnFields(oid).html : ''; }
      form.elements.amount.oninput = () => { touched = true; };
      if (ret && oid && !touched) { const x = readReturn(m); m.body.querySelector('[data-ret-sum]').textContent = fmt.money(x.sum); form.elements.amount.value = x.sum || ''; }
      else if (ret && oid) { const x = readReturn(m); m.body.querySelector('[data-ret-sum]').textContent = fmt.money(x.sum); }
      const help = m.body.querySelector('[data-help="amount"]'); if (help) help.textContent = ret ? '預設為退貨品項金額，不可超過本單剩餘可退金額' : '金額更正可填負數';
    },
    onSubmit: (v, close, m) => {
      if (v.kind === '退貨退回') {
        if (!v.orderId) throw new XC.StoreError('required', '退貨退回需選擇對應的已出貨叫貨單');
        const x = readReturn(m); if (!Object.keys(x.items).length) throw new XC.StoreError('invalid', '請填寫退貨數量');
        const ro = S.getOrder(v.orderId);
        const text = Object.keys(x.items).map((k) => (ro.items.find((l) => l.productId === k) || {}).name + ' ×' + x.items[k]).join('、');
        setTimeout(() => withNotice('退貨退回通知', agentId, { '叫貨單號': ro.no, '退回金額': n(v.amount), '原因': v.reason, '調整內容': text, '可用貨款': n(b.available + Number(v.amount || 0)) }, '儲存並通知代理',
          (content) => act(() => S.adjustBalance(agentId, { kind: '退貨退回', orderId: v.orderId, items: x.items, amount: v.amount, date: v.date, reason: v.reason, noticeContent: content }), '已退貨退回，業績與利潤同步沖減'), { orderId: v.orderId }), 280);
        return;
      }
      const signed = v.kind === '其他減少' ? -Math.abs(v.amount) : v.kind === '其他增加' ? Math.abs(v.amount) : Number(v.amount);
      if (!signed) throw new XC.StoreError('invalid', '金額不可為 0');
      if (b.available + signed < 0) throw new XC.StoreError('negative', '調整後可用貨款不可為負');
      setTimeout(() => withNotice('帳務調整通知', agentId, { '調整內容': (signed > 0 ? '貨款增加 NT$ ' : '貨款減少 NT$ ') + n(Math.abs(signed)), '原因': v.reason, '可用貨款': n(b.available + signed) }, '儲存並通知代理',
        (content) => act(() => S.adjustBalance(agentId, { kind: v.kind, amount: v.amount, date: v.date, reason: v.reason, noticeContent: content }), '已儲存調整')), 280);
    } });
  };
  F.settle = (agentId) => {
    const a = S.getAgent(agentId), b = S.getBalance(agentId);
    if (b.hold > 0) return ui.modal({ title: '退款結清', body: `<p class="dk-p">${e(a.name)} 還有預扣中的叫貨單 <b class="xc-num">${fmt.money(b.hold)}</b>，請先出貨或取消後再結清。</p>`,
      foot: [{ label: '返回', variant: 'ghost', onClick: (c) => c() }, { label: '查看叫貨單', onClick: (c) => { c(); XC.nav.go('/orders', { agent: a.name }); } }] });
    D.form({ title: '退款結清', intro: `<p class="dk-p">退款結清後帳面餘額歸零，${e(a.name)} 之後若要封存代理即可執行。</p>`, fields: [
      { name: 'avail', label: '可用貨款', type: 'static', valueHtml: `<span class="xc-num">${fmt.money(b.book)}</span>` },
      { name: 'amount', label: '退款金額', type: 'number', value: b.book, required: true },
      { name: 'date', label: '退款日期', type: 'date', value: S.today(), required: true },
      { name: 'method', label: '退款方式', type: 'select', options: METHODS },
      { name: 'note', label: '備註', wide: true }
    ], submitLabel: '下一步：預覽結清通知', danger: true, onSubmit: (v) => {
      if (v.amount !== b.book) throw new XC.StoreError('invalid', '退款金額需等於可用貨款 ' + fmt.money(b.book));
      setTimeout(() => withNotice('退款結清通知', agentId, { '金額': n(v.amount), '日期': fmt.date(v.date) }, '確認結清',
        (content) => act(() => S.settleRefund(agentId, Object.assign({}, v, { noticeContent: content })), '已退款結清')), 280);
    } });
  };
  F.statement = (agentId, ym) => {
    ym = ym || D.ym();
    const st = S.monthlyStatement(agentId, ym);
    D.image({
      title: '月結對帳', subtitle: `${st.name}　${ym.replace('-', '.')}`, filename: '月結對帳_' + st.name + '_' + ym,
      kv: ui.statementLines(st),
      table: st.orders.length ? { head: ['叫貨單號', '訂貨日期', '狀態', '金額'], widths: [300, 220, 200, 216], align: ['', '', '', 'r'],
        rows: st.orders.map((o) => [o.no, fmt.date(o.createdAt), o.status, fmt.num(o.total) + (o.shippingFee ? '＋運' + fmt.num(o.shippingFee) : '')]) } : null
    });
  };
  F.statementPick = (agentId) => {
    const directs = S.listAgents({ relation: '直屬' });
    D.form({ title: '產出月結對帳圖', fields: [
      { name: 'agentId', label: '代理', type: 'select', value: agentId || (directs[0] && directs[0].id), options: directs.map((a) => [a.id, a.name]), required: true },
      { name: 'ym', label: '月份', type: 'month', value: D.ym(), required: true }
    ], submitLabel: '產出圖片', onSubmit: (v) => { setTimeout(() => F.statement(v.agentId, v.ym), 280); } });
  };
  F.reverse = (entryId) => {
    const x = S.listLedger(null).find((l) => l.id === entryId);
    /* 付款回報的入帳：改走「更正入帳金額」（沖正後可再以正確金額重新入帳） */
    if (x && x.type === '補貨加值' && x.paymentId) {
      const p = S.listPayments().find((y) => y.id === x.paymentId);
      if (p && p.status === '已入帳' && p.ledgerId === x.id) return F.correctCredit(p.id);
    }
    const extra = x && x.type === '退貨退回' && x.orderId ? '叫貨單上的這筆退貨會一併標示已沖正，業績與利潤加回。' : x && x.type === '補貨加值' && x.paymentId ? '對應的付款回報改標示「已更正」，前台同步顯示。' : '';
    D.form({ title: '沖正這筆明細', cols: 1, intro: `<p class="dk-p">新增一筆效果相反的「金額更正」，原明細保留不變。${extra}</p>`, fields: [{ name: 'reason', label: '沖正原因', required: true }],
      submitLabel: '下一步：預覽帳務調整通知', danger: true, onSubmit: (v) => {
        const b = S.getBalance(x.agentId);
        setTimeout(() => withNotice('帳務調整通知', x.agentId, { '調整內容': x.type + '沖正，' + (x.book > 0 ? '貨款減少 NT$ ' : '貨款增加 NT$ ') + n(Math.abs(x.book)), '原因': v.reason, '可用貨款': n(b.available - x.book + x.hold) }, '確認沖正',
          (content) => act(() => S.reverseEntry(entryId, v.reason, { noticeContent: content }), '已沖正'), x.orderId ? { orderId: x.orderId } : null), 280);
      } });
  };

  /* ================================================================ 名單與關係 */
  F.ig = (type, id) => {
    const p = D.person(type, id); if (!p) return;
    if (p.ig) { const h = String(p.ig).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, ''); window.open('https://www.instagram.com/' + encodeURIComponent(h), '_blank', 'noopener'); return; }
    D.form({ title: '補上 IG 帳號', cols: 1, intro: `<p class="dk-p">${e(p.nickname || p.name)} 還沒有 IG 帳號，填入後就能從這裡直接開啟。</p>`,
      fields: [{ name: 'ig', label: 'IG 帳號', placeholder: '@帳號', required: true }], submitLabel: '儲存並開啟',
      onSubmit: (v) => { (type === 'customer' ? S.updateCustomer : S.updateAgent)(id, { ig: v.ig }); ui.toast('已儲存 IG 帳號'); setTimeout(() => F.ig(type, id), 200); } });
  };
  F.logContact = (type, id, nodeKey) => {
    const p = D.person(type, id);
    D.form({ title: '記錄聯繫', intro: `<p class="dk-p">${e(p.nickname || p.name)}</p>`, fields: [
      { name: 'date', label: '日期', type: 'date', value: S.today(), required: true },
      { name: 'method', label: '方式', type: 'select', options: ['LINE', '電話', '當面', 'IG 私訊', '其他'] },
      { name: 'summary', label: '摘要', type: 'textarea', rows: 3, wide: true, required: true },
      { name: 'nextDate', label: '下次聯繫日', type: 'date' },
      { name: 'done', label: '節點', type: 'checkbox', checkLabel: '對方有回覆，這個節點完成', value: !!nodeKey }
    ], submitLabel: '儲存紀錄', onSubmit: (v) => {
      S.logContact({ personType: type, personId: id, method: v.method, summary: v.summary, nextDate: v.nextDate || null, date: v.date, nodeKey });
      if (nodeKey && v.done) S.completeNode(nodeKey);
      if (v.nextDate) S.addImportantDate({ personType: type, personId: id, title: '約定聯繫', date: v.nextDate, repeat: false, leadDays: 1 });
      ui.toast('已儲存紀錄');
    } });
  };
  F.postpone = (key, cur) => {
    D.form({ title: '延後節點', cols: 1, fields: [{ name: 'date', label: '新的節點日期', type: 'date', value: D.addDays(S.today(), 7), required: true }, { name: 'reason', label: '原因' }],
      submitLabel: '延後節點', onSubmit: (v) => { S.postponeNode(key, v.date, v.reason); ui.toast('已延後至 ' + fmt.date(v.date)); } });
  };
  F.pause = (key) => act(() => S.pauseNode(key), '已暫停追蹤');
  F.resume = (key) => act(() => S.resumeNode(key), '已恢復追蹤');
  F.noReply = (key) => { const r = act(() => S.markNoReply(key)); if (r) ui.toast(r >= S.getSettings().rhythm.maxUnanswered ? '未回覆達 ' + r + ' 次，已自動暫停追蹤' : '已記為未回覆（' + r + ' 次）'); };
  F.complete = (key) => act(() => S.completeNode(key), '節點已完成');

  /* ---------------- 客人選擇器（登記客人購買）：稱呼、IG、LINE 名稱、電話末碼搜尋；每筆列出可分辨同名客人的資料 ---------------- */
  function custCard(c, cur) {
    const lp = c.lastPurchase;
    return `<button type="button" class="dk-cpick__item${cur ? ' is-cur' : ''}" data-cid="${e(c.id)}" role="option" aria-selected="${cur ? 'true' : 'false'}">
      ${ui.avatar(c.name, 'xc-avatar--sm')}
      <span class="dk-cpick__main"><span class="dk-cpick__name">${e(c.name)}${c.contactMissing ? ` ${ui.tag('缺聯絡方式', 'warn')}` : ''}</span>
        <span class="dk-cpick__meta">${c.ig ? 'IG ' + e(c.ig) : '<span class="dk-dim">沒有 IG</span>'}　${c.lineBound ? 'LINE 已綁定' : c.line && c.line.displayName ? 'LINE ' + e(c.line.displayName) + '（未綁定）' : 'LINE 未綁定'}${c.phone ? '　電話末三碼 ' + e(String(c.phone).replace(/\D/g, '').slice(-3)) : ''}</span>
        <span class="dk-cpick__meta">${lp ? '上次購買 ' + fmt.date(lp.at) + '・' + e(lp.name) : c.totalSpent ? '名單建立前累計 ' + fmt.money(c.totalSpent) + (c.lastServiceAt ? '・最近服務 ' + fmt.date(c.lastServiceAt) : '') : '尚無購買紀錄'}　介紹人 ${e(c.introducerName || '無')}</span></span></button>`;
  }
  function customerPicker(selectedId) {
    return `<div class="dk-cpick" data-cpick><label class="xc-label" for="cpick-q">客人<span class="dk-req">必填</span></label>
      <input type="hidden" name="cid" value="${e(selectedId || '')}">
      <div class="dk-cpick__sel" data-cpick-sel></div>
      <div class="dk-cpick__box"><input id="cpick-q" type="search" class="xc-input" placeholder="輸入稱呼、IG、LINE 名稱或電話末碼" autocomplete="off" data-cpick-q aria-label="搜尋客人">
        <div class="dk-cpick__label xc-fine" data-cpick-label>最近登記</div><div class="dk-cpick__list" role="listbox" data-cpick-list></div></div>
      <span class="xc-error" data-err="cid"></span></div>`;
  }
  function bindPicker(m, selectedId, onPick) {
    const root = m.body.querySelector('[data-cpick]'), q = root.querySelector('[data-cpick-q]'), list = root.querySelector('[data-cpick-list]'), label = root.querySelector('[data-cpick-label]'), sel = root.querySelector('[data-cpick-sel]'), hidden = root.querySelector('input[name="cid"]');
    const paint = () => {
      const kw = q.value.trim();
      let rows = S.findCustomers(kw, { limit: 12 });
      if (!kw && !rows.length) rows = S.listCustomers().slice(0, 6);
      label.textContent = kw ? (rows.length ? '符合「' + kw + '」' + rows.length + ' 位' : '') : '最近登記';
      list.innerHTML = rows.length ? rows.map((c) => custCard(c, c.id === hidden.value)).join('') : `<div class="dk-cpick__none">找不到「${e(kw)}」，可改用 IG、LINE 名稱或電話末碼搜尋<br><button type="button" class="xc-btn xc-btn--sm xc-btn--line" data-cpick-new>新增這位客人</button></div>`;
    };
    const choose = (id) => {
      hidden.value = id || '';
      const c = id ? S.getCustomer(id) : null;
      sel.innerHTML = c ? `<div class="dk-cpick__chosen">${custCard(c, true)}<button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-cpick-change>更換客人</button></div>` : '';
      root.classList.toggle('is-chosen', !!c);
      if (c && onPick) onPick(c);
      if (!c) { q.value = ''; paint(); setTimeout(() => q.focus(), 30); }
    };
    q.addEventListener('input', paint);
    q.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); const f = list.querySelector('[data-cid]'); if (f) choose(f.dataset.cid); } });
    root.addEventListener('click', (ev) => {
      const it = ev.target.closest('[data-cid]'); if (it && list.contains(it)) return choose(it.dataset.cid);
      if (ev.target.closest('[data-cpick-change]')) return choose(null);
      if (ev.target.closest('[data-cpick-new]')) { const kw = q.value.trim(); m.close(); setTimeout(() => F.addCustomer({ name: kw, then: (c) => F.recordPurchase(c.id) }), 280); }
    });
    paint(); if (selectedId) choose(selectedId);
  }
  F.recordPurchase = (customerId, opt) => {
    opt = opt || {};
    const st = S.getSettings();
    const prods = S.listProducts({ status: '上架', category: '正品' });
    const from = XC.nav.current().path;
    const m = D.form({ title: '登記客人購買', wide: true, fields: [
      { html: customerPicker(customerId), wide: true },
      { name: 'kind', label: '購買內容', type: 'select', options: [['plan', '療程或儲值方案'], ['product', '產品']] },
      { name: 'planId', label: '方案', type: 'select', options: st.plans.map((p) => [p.id, p.name + (p.amount ? '　' + fmt.money(p.amount) : '') + '　' + p.sessions + ' 次']) },
      { name: 'productId', label: '產品', type: 'select', options: prods.map((p) => [p.id, p.name]) },
      { name: 'qty', label: '數量或次數', type: 'number', value: 1, min: 1 },
      { name: 'amount', label: '金額', type: 'number', min: 0, required: true },
      { name: 'date', label: '購買日', type: 'date', value: S.today(), required: true },
      { name: 'startDate', label: '開始使用日', type: 'date', value: S.today() }
    ], submitLabel: '儲存並計算節點',
    onInput: (form) => {
      const k = form.elements.kind.value;
      form.elements.planId.closest('.xc-field').style.display = k === 'plan' ? '' : 'none';
      form.elements.productId.closest('.xc-field').style.display = k === 'product' ? '' : 'none';
      if (k === 'plan' && !form.elements.amount.dataset.touched) { const p = st.plans.find((x) => x.id === form.elements.planId.value); form.elements.amount.value = p && p.amount ? p.amount : ''; }
      form.elements.amount.oninput = () => { form.elements.amount.dataset.touched = '1'; };
    },
    onSubmit: (v, close, mm) => {
      const cid = mm.body.querySelector('input[name="cid"]').value;
      if (!cid) { mm.body.querySelector('[data-err="cid"]').textContent = '請先搜尋並選擇客人'; throw new XC.StoreError('required', '請先選擇客人'); }
      const r = S.recordPurchase(cid, { planId: v.kind === 'plan' ? v.planId : null, productId: v.kind === 'product' ? v.productId : null, qty: v.qty, amount: v.amount || 0, date: v.date, startDate: v.startDate });
      D.markFresh('customer', cid);
      setTimeout(() => F.purchaseResult(r, { from }), 300);
    } });
    bindPicker(m, customerId);
    return m;
  };
  /* 登記後的結果卡：新的購買紀錄、更新後的節點與下次回訪日；從追蹤關係名單進來時，返回後該列醒目標示「剛更新」 */
  F.purchaseResult = (r, opt) => {
    opt = opt || {};
    const c = r.customer, pu = r.purchase;
    const what = pu.planId ? D.planName(pu.planId) : D.productName(pu.productId);
    const nodes = (r.nodes || []).filter((x) => x.status !== '已完成').slice(0, 4);
    const back = () => { if (opt.from === '/relations') XC.nav.go('/relations', Object.assign({}, XC.nav.current().query, { type: 'customer' })); };
    ui.modal({ title: '已登記購買', className: 'dk-result-modal',
      body: `<div class="dk-result"><div class="dk-result__who">${ui.avatar(c.name)}<div><div class="xc-h3">${e(c.name)}</div><div class="xc-fine">${c.ig ? 'IG ' + e(c.ig) + '　' : ''}${c.lineBound ? 'LINE 已綁定' : 'LINE 未綁定'}　累計消費 ${fmt.money(c.totalSpent)}</div></div></div>
        <section><h4 class="dk-sub">新的購買紀錄</h4><dl class="dk-dl dk-dl--inline"><div><dt>購買日</dt><dd class="xc-num">${fmt.date(pu.at)}</dd></div><div><dt>內容</dt><dd>${e(what)}${pu.qty > 1 ? ' ×' + pu.qty : ''}</dd></div><div><dt>金額</dt><dd class="xc-num dk-strong">${fmt.money(pu.amount)}</dd></div><div><dt>開始使用</dt><dd class="xc-num">${fmt.date(pu.startDate)}</dd></div></dl></section>
        <section><h4 class="dk-sub">下次回訪日</h4><div class="dk-result__big xc-num xc-blue">${r.nextRevisit ? fmt.date(r.nextRevisit) : '—'}</div>${r.nextRevisit ? `<div class="xc-fine">${e(fmt.days(D.diffDays(S.today(), r.nextRevisit)))}，依「節點規律設定 → 產品使用規律」計算</div>` : ''}</section>
        <section><h4 class="dk-sub">更新後的節點</h4>${nodes.length ? `<ul class="dk-list">${nodes.map((x) => `<li><span class="xc-num">${fmt.date(x.date)}</span><span>${e(x.kind)}</span><span>${ui.tag(x.status, x.status === '今日節點' ? 'info' : undefined)}</span></li>`).join('')}</ul>` : '<p class="dk-dim">目前沒有節點</p>'}</section></div>`,
      onClose: back,
      foot: [{ label: opt.from === '/relations' ? '返回追蹤關係名單' : '關閉', variant: 'ghost', onClick: (cl) => cl() },
        { label: '查看個人檔案', variant: 'line', onClick: (cl) => { opt.from = null; cl(); location.hash = D.profileHref('customer', c.id); } },
        { label: '發送訊息', onClick: (cl) => { cl(); setTimeout(() => D.send([{ type: 'customer', id: c.id }], { scene: '體驗後追蹤', type: '購買後關心', nodeKey: r.nextNode ? r.nextNode.key : undefined }), 280); } }] });
  };
  F.recordService = (customerId) => {
    const cs = S.listCustomers();
    D.form({ title: '登記服務使用', fields: [
      { name: 'cid', label: '客人', type: 'select', value: customerId, options: cs.map((c) => [c.id, c.name + (c.sessionsTotal ? '　剩 ' + c.sessionsLeft + ' 次' : '')]), required: true },
      { name: 'date', label: '服務日期', type: 'date', value: S.today(), required: true },
      { name: 'sessions', label: '扣除次數', type: 'number', value: 1, min: 0 },
      { name: 'storedDeduct', label: '扣除儲值金額', type: 'number', value: 0, min: 0 },
      { name: 'note', label: '備註', wide: true }
    ], submitLabel: '儲存並計算回訪日',
    onSubmit: (v) => { S.recordService(v.cid, { date: v.date, sessions: v.sessions, storedDeduct: v.storedDeduct, note: v.note }); ui.toast('已儲存，回訪日已重新計算'); } });
  };

  const tierOpts = () => S.getSettings().tiers.map((t) => [t.key, t.name]);
  F.addAgent = () => {
    const st = S.getSettings(), agents = S.listAgents();
    D.form({ title: '新增代理', wide: true, fields: [
      { name: 'name', label: '姓名', required: true },
      { name: 'nickname', label: '稱呼' },
      { name: 'relation', label: '身分', type: 'select', options: [['直屬', '直屬代理'], ['下層', '下層代理（僅紀錄）']] },
      { name: 'uplineId', label: '上家', type: 'select', options: agents.filter((a) => a.relation === '直屬').map((a) => [a.id, a.name]) },
      { name: 'orderTier', label: '入代級別', type: 'select', options: tierOpts(), value: 'ceo' },
      { name: 'entryAmount', label: '入代金額', type: 'number', min: 0, value: st.tiers[0].entryThreshold },
      { name: 'entryDate', label: '入代日期', type: 'date', value: S.today() },
      { name: 'googleAccount', label: 'Google 帳號', type: 'email', placeholder: 'name@gmail.com', help: '填入後即可登入叫貨專區' },
      { name: 'introducerId', label: '介紹人', type: 'select', options: [['', '星慈']].concat(agents.map((a) => [a.id, a.name])) },
      { name: 'source', label: '來源管道', type: 'select', options: [''].concat(st.sourceChannels) },
      { name: 'birthday', label: '生日', type: 'text', placeholder: 'MM-DD，例 03-18' },
      { name: 'ig', label: 'IG 帳號', placeholder: '@帳號' }
    ], submitLabel: '新增代理',
    onInput: (form) => {
      const direct = form.elements.relation.value === '直屬';
      ['uplineId'].forEach((k) => { form.elements[k].closest('.xc-field').style.display = direct ? 'none' : ''; });
      ['entryAmount', 'entryDate', 'googleAccount'].forEach((k) => { form.elements[k].closest('.xc-field').style.display = direct ? '' : 'none'; });
      const t = st.tiers.find((x) => x.key === form.elements.orderTier.value);
      if (direct && !form.elements.entryAmount.dataset.touched && t) form.elements.entryAmount.value = t.entryThreshold;
      form.elements.entryAmount.oninput = () => { form.elements.entryAmount.dataset.touched = '1'; };
    },
    onSubmit: (v) => {
      const direct = v.relation === '直屬';
      if (v.birthday && !/^\d{2}-\d{2}$/.test(v.birthday)) throw new XC.StoreError('invalid', '生日請用 MM-DD 格式');
      const a = S.addAgent({ name: v.name, nickname: v.nickname || v.name, relation: v.relation, uplineId: direct ? null : v.uplineId,
        orderTier: v.orderTier, entryAmount: direct ? v.entryAmount : null, entryDate: direct ? v.entryDate : null, joinedAt: v.entryDate || S.today(),
        googleAccount: direct ? (v.googleAccount || null) : null, introducerId: v.introducerId || null, source: v.source || null, birthday: v.birthday || null, ig: v.ig || null });
      ui.toast('已新增代理' + (direct && v.googleAccount ? '，' + a.name + ' 可登入叫貨專區' : ''));
    } });
  };
  F.editAgent = (id) => {
    const a = S.getAgent(id), st = S.getSettings();
    D.form({ title: '編輯基本資料', wide: true, fields: [
      { name: 'fullName', label: '姓名', value: a.fullName || a.name }, { name: 'nickname', label: '稱呼', value: a.nickname },
      { name: 'source', label: '來源管道', type: 'select', value: a.source || '', options: [''].concat(st.sourceChannels) },
      { name: 'leaderTier', label: '領導人層級', type: 'select', value: a.leaderTier || '', options: [['', '無']].concat(st.leaderTiers.map((t) => [t.name, t.name])) },
      { name: 'birthday', label: '生日', value: a.birthday || '', placeholder: 'MM-DD' }, { name: 'ig', label: 'IG 帳號', value: a.ig || '' },
      a.relation === '直屬' ? { name: 'googleAccount', label: 'Google 帳號', type: 'email', value: a.googleAccount || '', help: '修改後立即改變登入權限' } : null,
      a.relation === '直屬' ? { name: 'shipName', label: '收件人', value: (S.parseShipTo(a.shipTo) || {}).name || '' } : null,
      a.relation === '直屬' ? { name: 'shipPhone', label: '收件電話', value: (S.parseShipTo(a.shipTo) || {}).phone || '', inputmode: 'tel' } : null,
      a.relation === '直屬' ? { name: 'shipAddress', label: '收件地址', value: (S.parseShipTo(a.shipTo) || {}).address || '', wide: true, help: '叫貨單沒有填收件資料時，今日出貨清單從這裡帶入' } : null,
      { name: 'notes', label: '喜好與備註', type: 'textarea', rows: 3, wide: true, value: a.notes || '' }
    ].filter(Boolean), submitLabel: '儲存',
    onSubmit: (v) => {
      if (v.birthday && !/^\d{2}-\d{2}$/.test(v.birthday)) throw new XC.StoreError('invalid', '生日請用 MM-DD 格式'); if ('googleAccount' in v && !v.googleAccount) v.googleAccount = null;
      if ('shipName' in v) { v.shipTo = v.shipName || v.shipPhone || v.shipAddress ? { name: v.shipName, phone: v.shipPhone, address: v.shipAddress } : null; delete v.shipName; delete v.shipPhone; delete v.shipAddress; }
      S.updateAgent(id, v); ui.toast('已儲存');
    } });
  };
  F.changeUpline = (id) => {
    const a = S.getAgent(id);
    const b = a.relation === '直屬' ? S.getBalance(id) : null;
    const opts = [['', '星慈（改為直屬）']].concat(S.listAgents().filter((x) => x.id !== id && x.relation === '直屬').map((x) => [x.id, x.name]));
    D.form({ title: '變更上家', cols: 1, intro: '<p class="dk-p">只更新組織圖；歷史叫貨單的上家維持原樣。</p>', fields: [
      { name: 'cur', label: '目前上家', type: 'static', value: a.uplineId ? S.getAgent(a.uplineId).name : '星慈' },
      { name: 'uplineId', label: '新上家', type: 'select', value: a.uplineId || '', options: opts }
    ], submitLabel: '變更上家', onSubmit: (v) => {
      if (v.uplineId && b && (b.book !== 0 || b.hold > 0)) throw new XC.StoreError('has-balance', a.name + ' 還有貨款帳戶餘額 ' + fmt.money(b.book) + '，改為下層前請先退款結清');
      S.changeUpline(id, v.uplineId || null); ui.toast('已變更上家');
    } });
  };
  F.archiveAgent = (id) => {
    const a = S.getAgent(id), c = S.canArchiveAgent(id);
    if (!c.ok) {
      const go = c.code === 'has-hold' ? { label: '查看叫貨單', run: () => XC.nav.go('/orders', { agent: a.name }) } : { label: '退款結清', run: () => F.settle(id) };
      ui.modal({ title: '無法封存代理', className: 'dk-blocked',
        body: `<div class="dk-blocked__box">${ui.icon('lock')}<div><div class="xc-h3">${e(a.name)} 目前不可封存</div><p class="dk-p">${e(c.message)}</p></div></div><p class="xc-fine">防呆規則：有預扣中叫貨單或貨款餘額不為零時不可封存。</p>`,
        foot: [{ label: '返回', variant: 'ghost', onClick: (cl) => cl() }, { label: go.label, onClick: (cl) => { cl(); setTimeout(go.run, 280); } }] });
      return;
    }
    ui.confirm({ title: '封存代理', message: a.name + ' 封存後不會出現在名單與排行，歷史業績保留，可隨時恢復。', confirmLabel: '封存代理', danger: true })
      .then((ok) => { if (ok) act(() => S.archiveAgent(id), '已封存代理'); });
  };
  F.restoreAgent = (id) => act(() => S.restoreAgent(id), '已恢復代理');
  /* 刪除代理：只限沒有任何紀錄者（store.deleteAgent 檢查）；有紀錄改為封存 */
  F.deleteAgent = (id) => {
    const a = S.getAgent(id); if (!a) return;
    ui.confirm({ title: '刪除代理', message: '只有沒有叫貨、貨款與發送紀錄的代理可以刪除（例如建錯的名單）；有紀錄者請改用封存。刪除後無法復原。', confirmLabel: '刪除代理', danger: true })
      .then((ok) => { if (ok && act(() => S.deleteAgent(id), '已刪除代理 ' + a.name) !== null && XC.nav.current().path.indexOf('/people/') === 0) location.hash = '#/agents'; });
  };
  F.archiveCustomer = (id) => {
    const c = S.getCustomer(id); if (!c) return;
    ui.confirm({ title: '封存客人', message: c.name + ' 封存後不出現在客人名單、排行與追蹤名單，紀錄保留，可隨時恢復。', confirmLabel: '封存客人', danger: true })
      .then((ok) => { if (ok) act(() => S.archiveCustomer(id), '已封存客人'); });
  };
  F.restoreCustomer = (id) => act(() => S.restoreCustomer(id), '已恢復客人');
  F.deleteCustomer = (id) => {
    const c = S.getCustomer(id); if (!c) return;
    if (S.customerHasRecords(id)) return ui.modal({ title: '無法刪除客人', className: 'dk-blocked', body: `<div class="dk-blocked__box">${ui.icon('lock')}<div><div class="xc-h3">${e(c.name)} 已有紀錄</div><p class="dk-p">有購買、服務、發送、聯繫或介紹紀錄的客人只能封存，紀錄會保留。</p></div></div>`,
      foot: [{ label: '返回', variant: 'ghost', onClick: (cl) => cl() }, c.status === 'active' ? { label: '封存客人', onClick: (cl) => { cl(); setTimeout(() => F.archiveCustomer(id), 280); } } : null].filter(Boolean) });
    ui.confirm({ title: '刪除客人', message: c.name + ' 沒有任何紀錄，刪除後從名單移除，無法復原。', confirmLabel: '刪除客人', danger: true })
      .then((ok) => { if (ok && act(() => S.deleteCustomer(id), '已刪除客人') !== null && XC.nav.current().path.indexOf('/people/') === 0) location.hash = '#/customers'; });
  };

  F.importList = (kind) => {
    D.form({ title: kind === 'agent' ? '匯入現有名單（代理）' : '匯入現有名單（客人）', cols: 1, wide: true,
      intro: `<p class="dk-p">從試算表複製後貼上，每行一位，欄位以逗號或 Tab 分隔。</p><p class="xc-fine">${kind === 'agent' ? '欄位順序：姓名、稱呼、級別（CEO／市場總監／特約經理／鑽石 VIP）、上家姓名（直屬留空）、Google 帳號、來源' : '欄位順序：稱呼、客人階段（例 3,300）、來源、生日（MM-DD）、IG 帳號、LINE 名稱（IG 或 LINE 至少一項）'}</p>`,
      fields: [{ name: 'text', label: '名單內容', type: 'textarea', rows: 8, required: true }], submitLabel: '匯入名單',
      onSubmit: (v) => {
        const st = S.getSettings();
        const rows = v.text.split(/\n/).map((l) => l.split(/\t|,|，/).map((x) => x.trim())).filter((r) => r[0]);
        let ok = 0; const errs = [];
        rows.forEach((r, i) => {
          try {
            if (kind === 'agent') {
              const tier = (st.tiers.find((t) => t.name === r[2] || t.key === r[2]) || st.tiers[0]).key;
              const up = r[3] ? S.findAgentByName(r[3]) : null;
              S.addAgent({ name: r[0], nickname: r[1] || r[0], orderTier: tier, relation: up ? '下層' : '直屬', uplineId: up ? up.id : null, googleAccount: r[4] || null, source: r[5] || null });
            } else {
              const stage = st.customerStages.find((s) => s.name === r[1] || s.key === r[1]);
              S.addCustomer({ name: r[0], nickname: r[0], stage: stage ? stage.key : null, source: r[2] || null, birthday: r[3] || null, ig: r[4] || null, line: { bound: false, displayName: r[5] || null, userId: null } });
            }
            ok++;
          } catch (err) { errs.push('第 ' + (i + 1) + ' 行：' + err.message); }
        });
        if (errs.length) ui.toast('已匯入 ' + ok + ' 筆，' + errs.length + ' 筆未匯入：' + errs[0], { type: 'error', duration: 5000 });
        else ui.toast('已匯入 ' + ok + ' 筆');
      } });
  };

  /* 新增客人：IG 或 LINE 至少填一項（沒有聯絡方式就無法回訪，也無法分辨同名的客人） */
  const CONTACT_HELP = 'IG 或 LINE 至少填一項：沒有聯絡方式就無法回訪，也無法分辨同名的客人';
  const contactCheck = (v) => { if (!(v.ig || v.lineName)) throw new XC.StoreError('required', CONTACT_HELP); };
  F.addCustomer = (opt) => {
    opt = opt || {};
    const st = S.getSettings(), cs = S.listCustomers();
    D.form({ title: '新增客人', intro: `<div class="xc-hint">${e(CONTACT_HELP)}</div>`, fields: [
      { name: 'name', label: '稱呼', required: true, value: opt.name || '' }, { name: 'stage', label: '客人階段', type: 'select', options: [['', '未分類']].concat(st.customerStages.map((s) => [s.key, s.name + '　' + s.label])) },
      { name: 'ig', label: 'IG 帳號', placeholder: '@帳號', help: 'IG 或 LINE 至少一項' }, { name: 'lineName', label: 'LINE 名稱', placeholder: '對方的 LINE 顯示名稱', help: '加入官方 LINE 後可在「待配對 LINE 好友」綁定' },
      { name: 'phone', label: '電話', type: 'text', inputmode: 'tel', placeholder: '選填，可用末碼搜尋' },
      { name: 'source', label: '來源管道', type: 'select', options: [''].concat(st.sourceChannels) },
      { name: 'introducerId', label: '介紹人', type: 'select', options: [['', '無']].concat(cs.map((c) => [c.id, c.name + (c.ig ? '　' + c.ig : '')])) },
      { name: 'birthday', label: '生日', placeholder: 'MM-DD' },
      { name: 'partner', label: '標籤', type: 'checkbox', checkLabel: '合作夥伴' }
    ], submitLabel: '新增客人', onSubmit: (v) => {
      contactCheck(v);
      const c = S.addCustomer({ name: v.name, nickname: v.name, stage: v.stage || null, source: v.source || null, introducerId: v.introducerId || null, introducerType: v.introducerId ? 'customer' : null,
        birthday: v.birthday || null, ig: v.ig || null, phone: v.phone || null, line: { bound: false, displayName: v.lineName || null, userId: null }, tags: v.partner ? ['合作夥伴'] : [] });
      ui.toast('已新增客人');
      if (opt.then) setTimeout(() => opt.then(c), 300);
    } });
  };
  F.editCustomer = (id) => {
    const c = S.getCustomer(id), st = S.getSettings(), cs = S.listCustomers().filter((x) => x.id !== id);
    const bound = !!(c.line && c.line.bound);
    D.form({ title: '編輯基本資料', intro: c.contactMissing ? `<div class="xc-hint xc-hint--danger">這位客人缺聯絡方式：${e(CONTACT_HELP)}</div>` : '', fields: [
      { name: 'name', label: '稱呼', value: c.name, required: true }, { name: 'stage', label: '客人階段', type: 'select', value: c.stage || '', options: [['', '未分類']].concat(st.customerStages.map((s) => [s.key, s.name + '　' + s.label])) },
      { name: 'ig', label: 'IG 帳號', value: c.ig || '' },
      bound ? { name: 'lineStatic', label: 'LINE', type: 'static', value: '已綁定' + (c.line.displayName ? '（' + c.line.displayName + '）' : '') } : { name: 'lineName', label: 'LINE 名稱', value: (c.line && c.line.displayName) || '' },
      { name: 'phone', label: '電話', value: c.phone || '', inputmode: 'tel' },
      { name: 'source', label: '來源管道', type: 'select', value: c.source || '', options: [''].concat(st.sourceChannels) },
      { name: 'introducerId', label: '介紹人', type: 'select', value: c.introducerId || '', options: [['', '無']].concat(cs.map((x) => [x.id, x.name])), help: '修改後會重算合作夥伴的介紹人數' },
      { name: 'birthday', label: '生日', value: c.birthday || '', placeholder: 'MM-DD' },
      { name: 'partner', label: '標籤', type: 'checkbox', checkLabel: '合作夥伴', value: c.tags.indexOf('合作夥伴') >= 0 },
      { name: 'notes', label: '喜好與備註', type: 'textarea', rows: 3, wide: true, value: c.notes || '' }
    ], submitLabel: '儲存', onSubmit: (v) => {
      if (!bound) contactCheck(v);
      const tags = c.tags.filter((t) => t !== '合作夥伴'); if (v.partner) tags.push('合作夥伴');
      const patch = { name: v.name, nickname: v.name, stage: v.stage || null, source: v.source || null, introducerId: v.introducerId || null, introducerType: v.introducerId ? 'customer' : null, birthday: v.birthday || null, ig: v.ig || null, phone: v.phone || null, tags, notes: v.notes };
      if (!bound) patch.line = Object.assign({}, c.line || {}, { bound: false, displayName: v.lineName || null });
      S.updateCustomer(id, patch);
      ui.toast('已儲存');
    } });
  };
  F.convertToAgent = (id) => {
    const c = S.getCustomer(id), st = S.getSettings();
    D.form({ title: '轉為代理', intro: `<p class="dk-p">保留 ${e(c.name)} 的客人紀錄與聯繫紀錄，不重複建檔。</p>`, fields: [
      { name: 'orderTier', label: '入代級別', type: 'select', options: tierOpts() },
      { name: 'entryAmount', label: '入代金額', type: 'number', value: st.tiers[0].entryThreshold },
      { name: 'entryDate', label: '入代日期', type: 'date', value: S.today() },
      { name: 'googleAccount', label: 'Google 帳號', type: 'email' }
    ], submitLabel: '轉為代理', onInput: (form) => { const t = st.tiers.find((x) => x.key === form.elements.orderTier.value); if (t && !form.elements.entryAmount.dataset.touched) form.elements.entryAmount.value = t.entryThreshold; form.elements.entryAmount.oninput = () => { form.elements.entryAmount.dataset.touched = 1; }; },
    onSubmit: (v) => { const a = S.convertToAgent(id, { orderTier: v.orderTier, entryAmount: v.entryAmount, entryDate: v.entryDate, joinedAt: v.entryDate, googleAccount: v.googleAccount || null }); ui.toast('已轉為代理'); setTimeout(() => { location.hash = D.profileHref('agent', a.id); }, 300); } });
  };
  F.payout = (id) => {
    const s = S.partnerSummary(id);
    D.form({ title: '登記分潤發放', cols: 1, intro: `<p class="dk-p">已介紹 ${s.referrals} 人，分潤累計 ${fmt.money(s.earned)}，已發放 ${fmt.money(s.paidOut)}，未發放 <b class="xc-num">${fmt.money(s.unpaid)}</b>。</p>`,
      fields: [{ name: 'amount', label: '發放金額', type: 'number', min: 1, value: Math.max(0, s.unpaid), required: true }], submitLabel: '登記分潤發放',
      onSubmit: (v) => { S.recordPartnerPayout(id, v.amount); ui.toast('已登記分潤發放'); } });
  };
  F.addDate = (type, id) => {
    const people = S.listAgents({ relation: '直屬' }).map((a) => ['agent:' + a.id, a.name + '（代理）']).concat(S.listCustomers().map((c) => ['customer:' + c.id, c.name + '（客人）']));
    D.form({ title: '新增重要日子', fields: [
      { name: 'who', label: '對象', type: 'select', value: type ? type + ':' + id : '', options: people, required: true },
      { name: 'title', label: '名稱', required: true, placeholder: '例：結婚紀念日' },
      { name: 'date', label: '日期', type: 'date', required: true, value: S.today() },
      { name: 'leadDays', label: '提前提醒天數', type: 'number', value: S.getSettings().rhythm.importantDayLeadDays.birthday, min: 0 },
      { name: 'repeat', label: '重複', type: 'checkbox', checkLabel: '每年重複', value: true }
    ], submitLabel: '新增重要日子', onSubmit: (v) => {
      const [pt, pid] = v.who.split(':');
      S.addImportantDate({ personType: pt, personId: pid, title: v.title, date: v.date, repeat: v.repeat, leadDays: v.leadDays });
      ui.toast(XC.gas && XC.gas.active ? '已新增重要日子，並同步到 Google 行事曆' : '已新增重要日子；串接 Google 行事曆後會同步寫入');
    } });
  };
  F.pairLine = (type, id) => {
    const p = D.person(type, id);
    if (XC.gas && XC.gas.active) {
      /* 正式部署版：從官方 LINE 新加入的好友中選一位配對（需要 LINE 使用者 ID 才能推播） */
      const friends = S.listLineFriends({ status: '待配對' });
      if (!friends.length) return ui.modal({ title: '配對 LINE 好友', body: `<p class="dk-p">目前沒有待配對的 LINE 好友。請 ${e(p.nickname || p.name)} 用手機加入官方 LINE 好友，或傳一則訊息給官方帳號，再回來配對。</p>`, foot: [{ label: '知道了', onClick: (c) => c() }] });
      return D.form({ title: '配對 LINE 好友', cols: 1, intro: `<p class="dk-p">選擇 ${e(p.nickname || p.name)} 的 LINE 帳號，之後訊息直接由官方帳號發送。</p>`,
        fields: [{ name: 'uid', label: 'LINE 好友', type: 'select', required: true, options: friends.map((f) => [f.userId, (f.displayName || 'LINE 好友') + (f.lastMessage ? '｜' + f.lastMessage.slice(0, 16) : '')]) }], submitLabel: '配對到此人',
        onSubmit: (v) => { S.pairLineFriend(v.uid, { type, id }); ui.toast('已配對到 ' + (p.nickname || p.name)); } });
    }
    D.form({ title: '配對 LINE 好友', cols: 1, intro: `<p class="dk-p">把官方 LINE 好友配對到 ${e(p.nickname || p.name)}，之後訊息可直接由官方帳號發送。</p>`,
      fields: [{ name: 'displayName', label: 'LINE 顯示名稱', required: true, value: (p.line && p.line.displayName) || '' }], submitLabel: '配對到此人',
      onSubmit: (v) => { (type === 'customer' ? S.updateCustomer : S.updateAgent)(id, { line: { bound: true, displayName: v.displayName, userId: (p.line && p.line.userId) || null } }); ui.toast('已配對到 ' + (p.nickname || p.name)); } });
  };
  F.unpairLine = (type, id) => {
    const p = type === 'self' ? S.getSelf() : D.person(type, id);
    ui.confirm({ title: '解除綁定', message: '解除後，' + (p.nickname || p.name) + ' 的訊息改為複製後手動貼到聊天室。', confirmLabel: '解除綁定', danger: true })
      .then((ok) => { if (ok) act(() => S.unpairLine(type, id), '已解除綁定'); });
  };
})();
