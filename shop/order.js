/*!
 * 直屬代理・叫貨專區（order/order.js）
 * 畫面層：資料、計價、導覽、LINE 預覽一律接 core（XC.store／XC.pricing／XC.nav／XC.line）。
 * 本檔只保存兩種前台暫存：叫貨草稿（xc.order.cart.<代理>）與登入狀態（xc.order.signedIn）。
 */
(function () {
  'use strict';
  var S = XC.store, ui = XC.ui, nav = XC.nav, fmt = XC.fmt, PR = XC.pricing;
  var esc = ui.esc;
  var view = document.getElementById('view');

  var TABS = [['/shop', '我要叫貨', 'cart'], ['/shipments', '出貨進度', 'truck'], ['/wallet', '我的貨款', 'wallet'], ['/overview', '叫貨總覽', 'chart'], ['/sales', '銷售情況', 'box']];
  var SIGN_KEY = 'xc.order.signedIn';
  var ICON_EXTRA = {
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/><path d="M3.5 9V5M3.5 9h4"/>',
    erase: '<path d="M8.5 19.5h11"/><path d="M4.6 14.6l8.8-8.8a2 2 0 0 1 2.8 0l2 2a2 2 0 0 1 0 2.8L11 17.8H7.8z"/>',
    image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 15.5l-5-4.5-8.5 8.5"/>',
    upload: '<path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9"/><path d="M4.5 15v3a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-3"/>',
    out: '<path d="M14 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4"/><path d="M10 16l4-4-4-4M14 12H4.5"/>',
    swap: '<path d="M7 7.5h12l-3.5-3.5M17 16.5H5l3.5 3.5"/>',
    redo: '<path d="M19.5 8.5A8 8 0 1 0 20 13"/><path d="M20 4v4.5h-4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>'
  };
  function icon(name) {
    if (ICON_EXTRA[name]) return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + ICON_EXTRA[name] + '</svg>';
    return ui.icon(name);
  }

  /* ================================================================
   * 身分、草稿
   * ================================================================ */
  /* 登入身分一律由 XC.session 判斷（前台登入帳號白名單）；網址參數 ?as= 不能登入也不能切換身分 */
  function signedIn() { return XC.session.signedIn(); }
  function setSignedIn(v) { if (!v) XC.session.signOut(); }
  function me() { return XC.session.agentId(); }
  if (/[?&]as=/.test(location.search)) { try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) { /* */ } }
  XC.session.consumeHandoff();
  function agent() { return S.getAgent(me()); }
  function callName(a) { a = a || agent(); return a ? (a.nickname || a.name) : ''; }
  function tierPrice() { return PR.priceName(agent().orderTier); }

  function cartKey() { return 'xc.order.cart.' + me(); }
  function cart() {
    try { var c = JSON.parse(localStorage.getItem(cartKey())); if (c && c.items) return c; } catch (e) { /* */ }
    return { items: {}, shipTo: null, stockNote: '' };
  }
  var cartWarned = false;
  function saveCart(c) {
    try { localStorage.setItem(cartKey(), JSON.stringify(c)); cartWarned = false; return true; }
    catch (e) { if (!cartWarned) { cartWarned = true; ui.toast('瀏覽器儲存空間不足，叫貨草稿無法暫存；送出前請勿重新整理', { type: 'error', duration: 5000 }); } return false; }
  }
  function cartItems(c) {
    c = c || cart();
    return Object.keys(c.items).filter(function (k) { return c.items[k] > 0; }).map(function (k) { return { productId: k, qty: c.items[k] }; });
  }
  function quote() { return S.quoteOrder(me(), cartItems()); }

  /* ================================================================
   * 小工具
   * ================================================================ */
  function money(n, key) { return ui.money(n, key ? { count: true } : {}).replace('<span data-count', '<span data-count-key="' + key + '" data-count'); }
  function navAttr(path, q) { return nav.attr(path, q); }
  function dayDiff(a, b) { var d = function (s) { var m = String(s).slice(0, 10).split('-'); return Date.UTC(+m[0], +m[1] - 1, +m[2]); }; return Math.round((d(b) - d(a)) / 86400000); }
  function monogram(name) { var s = String(name).replace(/^\((試|旅行)\)/, '').replace(/^[^\w一-鿿]+/, ''); return s.charAt(0) || '·'; }
  function tagHtml(text, v) { return ui.tag(text, v); }
  var ORDER_FRONT = { '待確認': '已送出', '待出貨': '備貨中', '已出貨': '已出貨', '已取消': '已取消' };
  var ORDER_BACK = { '已送出': '待確認', '備貨中': '待出貨', '已出貨': '已出貨', '已取消': '已取消' };
  var ORDER_TAG = { '已送出': 'gold', '備貨中': 'warn', '已出貨': 'ok', '已取消': 'muted' };
  var PAY_FRONT = { '待核對': '已回報，待核對', '已入帳': '已入帳', '已退回': '需補資料', '已更正': '入帳已更正', '已補件': '已補件' };
  var PAY_TAG = { '待核對': 'warn', '已入帳': 'ok', '已退回': 'danger', '已更正': 'muted', '已補件': 'muted' };
  /* 收件資料三欄（叫貨單、代理檔案皆用 {name, phone, address}；舊資料一段文字自動拆欄） */
  function shipObj(v) { var o = v ? S.parseShipTo(v) : null; return o || { name: '', phone: '', address: '' }; }
  /* 星慈傳給這位代理、與這筆紀錄有關的通知（叫貨單 orderId、付款回報 paymentId） */
  function noticesHtml(f) {
    var list = S.listMessages({ targetId: me() }).filter(function (m) { return (f.orderId && m.orderId === f.orderId) || (f.paymentId && m.paymentId === f.paymentId); })
      .filter(function (m) { return m.result !== '已排程'; }).slice(0, 6);
    if (!list.length) return '';
    return '<div class="of-notices"><div class="xc-label">星慈的通知</div><ul>' + list.map(function (m) {
      /* 已補件結案的回報：當時的補件通知只留標題（已處理），不再出現要求補件的文字 */
      if (f.closed && m.type === '付款補件通知') return '<li><div class="of-notices__h"><span>' + esc(m.type) + '・已處理</span><span class="xc-fine">' + fmt.datetime(m.at) + '</span></div></li>';
      return '<li><div class="of-notices__h"><span>' + esc(m.type) + '</span><span class="xc-fine">' + fmt.datetime(m.at) + '</span></div><div class="of-notices__b">' + esc(m.content) + '</div></li>';
    }).join('') + '</ul></div>';
  }
  var LEDGER_TAG = { '入代貨款': 'ok', '加值入帳': 'ok', '退貨退回': 'ok', '預扣中': 'warn', '叫貨扣款': 'plain', '取消退回': 'muted', '金額更正': 'gold', '退款結清': 'muted' };

  /* ---------------- 運費（依後台「運費設定」；叫貨單顯示送出時鎖定的運費） ---------------- */
  function shipOn(q) { return !!(q && q.shipping && q.shipping.enabled && q.lines && q.lines.length); }
  /* 運費金額文字：免運／NT$ 150；不從貨款扣時另註明 */
  function shipValue(sh) { return sh.waived ? '免運' : fmt.money(sh.fee); }
  function shipNote(sh) { return sh.waived ? '已達 ' + fmt.money(sh.freeThreshold) : sh.fee && !sh.fromBalance ? '另付，不從貨款扣' : sh.fee ? '從貨款扣除' : ''; }
  function shipHintHtml(q) {
    if (!shipOn(q) || !q.shipping.hint) return '';
    return '<div class="of-shiphint' + (q.shipping.waived ? ' is-free' : '') + '" role="status">' + ui.icon('truck') + '<span>' + esc(q.shipping.hint) + '</span></div>';
  }
  /* 叫貨單上鎖定的運費（期初叫貨單沒有運費資料：不顯示） */
  function orderShip(o) { return o.shipping && o.shipping.enabled ? o.shipping : null; }
  function orderShipRow(o, tag) {
    var sh = orderShip(o); if (!sh) return '';
    var note = shipNote(sh);
    return '<div><dt>' + (tag || '運費') + '</dt><dd>' + esc(shipValue(sh)) + (note ? '<span class="of-dd-note">' + esc(note) + '</span>' : '') + '</dd></div>';
  }

  function empty(title, text, action) {
    return '<div class="of-card of-empty"><div class="of-empty__mark">' + ui.icon('star') + '</div><div class="of-empty__title">' + esc(title) + '</div>' +
      '<div>' + esc(text) + '</div>' + (action || '') + '</div>';
  }
  function head(title, sub, right) {
    return '<header class="of-head"><div><h1 class="of-head__title">' + esc(title) + '</h1>' + (sub ? '<p class="of-head__sub">' + sub + '</p>' : '') + '</div>' + (right || '') + '</header>';
  }
  function copyText(text) {
    var ok = function () { ui.toast('已複製'); };
    try { if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(ok, fb); } catch (e) { /* */ }
    fb();
    function fb() {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); ok(); } catch (e) { ui.toast('無法複製，請長按文字自行複製', { type: 'error' }); }
      ta.remove();
    }
  }

  /* ================================================================
   * 圖表（SVG）
   * ================================================================ */
  function arc(cx, cy, r0, r1, a0, a1) {
    var p = function (r, a) { return [cx + r * Math.sin(a), cy - r * Math.cos(a)]; };
    var large = a1 - a0 > Math.PI ? 1 : 0;
    var A = p(r1, a0), B = p(r1, a1), C = p(r0, a1), D = p(r0, a0);
    return 'M' + A[0].toFixed(2) + ' ' + A[1].toFixed(2) + 'A' + r1 + ' ' + r1 + ' 0 ' + large + ' 1 ' + B[0].toFixed(2) + ' ' + B[1].toFixed(2) +
      'L' + C[0].toFixed(2) + ' ' + C[1].toFixed(2) + 'A' + r0 + ' ' + r0 + ' 0 ' + large + ' 0 ' + D[0].toFixed(2) + ' ' + D[1].toFixed(2) + 'Z';
  }
  /** segments：[{value, color, nav, label}]；center：HTML */
  function donut(segments, size, thick, center) {
    var total = segments.reduce(function (s, x) { return s + Math.max(0, x.value); }, 0);
    var c = size / 2, r1 = c - 1, r0 = r1 - thick, a = 0, out = '';
    var list = segments.filter(function (x) { return x.value > 0; });
    if (!total) out = '<circle cx="' + c + '" cy="' + c + '" r="' + (r1 - thick / 2) + '" fill="none" stroke="var(--xc-muted-soft)" stroke-width="' + thick + '"/>';
    list.forEach(function (x) {
      var sweep = x.value / total * Math.PI * 2;
      var a1 = a + sweep;
      if (sweep >= Math.PI * 2 - 1e-6) a1 = a + Math.PI * 2 - 1e-4;
      out += '<path d="' + arc(c, c, r0, r1, a, a1) + '" fill="' + x.color + '" stroke="var(--xc-surface)" stroke-width="2"' +
        (x.nav ? ' ' + x.nav : '') + ' data-tip="' + esc(x.label + '|' + (x.tip || '')) + '"><title>' + esc(x.label) + '</title></path>';
      a = a1;
    });
    return '<div class="of-chart" style="padding:0;position:relative"><svg viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="比例圖">' + out +
      '<foreignObject x="' + (c - r0) + '" y="' + (c - 22) + '" width="' + (r0 * 2) + '" height="44"><div xmlns="http://www.w3.org/1999/xhtml" style="text-align:center">' + (center || '') + '</div></foreignObject></svg><div class="of-tip"></div></div>';
  }
  /**
   * 折線（或階梯線）
   *   pts：[{x:Number, y:Number, tip:'標題|內容', nav:'data-nav=…'}]；opt：{w, h, step, color, xTicks:[{x,label}], yFmt, area}
   */
  function chartW() { return window.innerWidth < 600 ? 360 : window.innerWidth < 1024 ? 600 : 1080; }
  function lineChart(pts, opt) {
    var w = opt.w || 640, h = opt.h || 220, pl = 44, pr = 14, pt = 14, pb = 26;
    if (!pts.length) return '';
    var xs = pts.map(function (p) { return p.x; }), ys = pts.map(function (p) { return p.y; });
    var x0 = opt.xMin !== undefined ? opt.xMin : Math.min.apply(null, xs), x1 = opt.xMax !== undefined ? opt.xMax : Math.max.apply(null, xs);
    if (x1 === x0) x1 = x0 + 1;
    var yMax = Math.max.apply(null, ys.concat([0]));
    var mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, yMax))));
    var stepY = [1, 2, 2.5, 5, 10].map(function (k) { return k * mag; }).filter(function (s) { return yMax / s <= 4; })[0] || mag * 10;
    var top = Math.max(stepY, Math.ceil(yMax / stepY) * stepY);
    var X = function (v) { return pl + (v - x0) / (x1 - x0) * (w - pl - pr); };
    var Y = function (v) { return pt + (1 - v / top) * (h - pt - pb); };
    var grid = '';
    for (var g = 0; g <= top + 1e-6; g += stepY) {
      grid += '<line class="grid" x1="' + pl + '" x2="' + (w - pr) + '" y1="' + Y(g).toFixed(1) + '" y2="' + Y(g).toFixed(1) + '"/>' +
        '<text class="axis" x="' + (pl - 8) + '" y="' + (Y(g) + 3).toFixed(1) + '" text-anchor="end">' + esc((opt.yFmt || fmt.num)(g)) + '</text>';
    }
    (opt.xTicks || []).forEach(function (t) { grid += '<text class="axis" x="' + X(t.x).toFixed(1) + '" y="' + (h - 6) + '" text-anchor="middle">' + esc(t.label) + '</text>'; });
    var d = '', len = 0, prev = null;
    pts.forEach(function (p, i) {
      var px = X(p.x), py = Y(p.y);
      if (i === 0) d = 'M' + px.toFixed(1) + ' ' + py.toFixed(1);
      else if (opt.step) { d += 'H' + px.toFixed(1) + 'V' + py.toFixed(1); len += Math.abs(px - prev[0]) + Math.abs(py - prev[1]); }
      else { d += 'L' + px.toFixed(1) + ' ' + py.toFixed(1); len += Math.hypot(px - prev[0], py - prev[1]); }
      prev = [px, py];
    });
    if (opt.extendTo !== undefined) { var ex = X(opt.extendTo); d += 'H' + ex.toFixed(1); len += Math.abs(ex - prev[0]); }
    var color = opt.color || 'var(--xc-ink)';
    var area = opt.area ? '<path class="fade" d="' + d + 'V' + Y(0).toFixed(1) + 'H' + X(pts[0].x).toFixed(1) + 'Z" fill="' + color + '" fill-opacity=".07"/>' : '';
    var marks = pts.map(function (p) {
      var px = X(p.x).toFixed(1), py = Y(p.y).toFixed(1);
      return '<circle class="hit" cx="' + px + '" cy="' + py + '" r="14" ' + (p.nav || '') + ' data-tip="' + esc(p.tip || '') + '"/>' +
        (opt.dots === false && !p.dot ? '' : '<circle class="dot fade" cx="' + px + '" cy="' + py + '" r="' + (p.big ? 4.5 : 3.5) + '" stroke="' + color + '" pointer-events="none"/>');
    }).join('');
    return '<div class="of-chart"><svg viewBox="0 0 ' + w + ' ' + h + '" role="img" aria-label="' + esc(opt.label || '走勢圖') + '">' + grid + area +
      '<path class="draw" style="--len:' + Math.ceil(len + 10) + '" d="' + d + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      marks + '</svg><div class="of-tip"></div></div>';
  }
  /* 圖表提示 */
  document.addEventListener('mouseover', function (e) {
    var el = e.target.closest && e.target.closest('.of-chart [data-tip]');
    if (!el) return;
    var box = el.closest('.of-chart'), tip = box.querySelector('.of-tip');
    var t = (el.getAttribute('data-tip') || '').split('|');
    if (!t[0]) return;
    tip.innerHTML = '<b>' + esc(t[0]) + '</b>' + (t[1] ? '<br>' + esc(t[1]) : '');
    var r = el.getBoundingClientRect(), br = box.getBoundingClientRect();
    tip.style.left = (r.left + r.width / 2 - br.left) + 'px'; tip.style.top = (r.top + r.height / 2 - br.top) + 'px';
    tip.classList.add('is-on');
  });
  document.addEventListener('mouseout', function (e) {
    var el = e.target.closest && e.target.closest('.of-chart [data-tip]');
    if (el) { var tip = el.closest('.of-chart').querySelector('.of-tip'); if (tip) tip.classList.remove('is-on'); }
  });

  /* ================================================================
   * 圖片產出（叫貨明細圖、月結對帳圖）— canvas → PNG 下載
   * ================================================================ */
  function sheetImage(o) {
    var W = 1080, pad = 72, rowH = 56;
    var rows = o.rows || [], totals = o.totals || [], meta = o.meta || [];
    var H = 330 + meta.length * 46 + 70 + rows.length * rowH + 40 + totals.length * 58 + 150;
    var c = document.createElement('canvas'); c.width = W; c.height = H;
    var g = c.getContext('2d');
    var SERIF = '"XC Serif", "Noto Serif TC", serif', SANS = '"XC Sans", "Noto Sans TC", sans-serif', NUM = '"XC Num", "Inter", sans-serif';
    g.fillStyle = '#F7F5F0'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#16181D'; g.fillRect(0, 0, W, 210);
    g.strokeStyle = 'rgba(184,151,90,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(pad, 210); g.lineTo(W - pad, 210); g.stroke();
    g.fillStyle = '#E9D7AE'; g.font = '600 26px ' + SERIF; g.fillText('星慈・叫貨專區', pad, 78);
    g.fillStyle = '#F3EFE6'; g.font = '600 52px ' + SERIF; g.fillText(o.title, pad, 156);
    var y = 270;
    g.font = '400 26px ' + SANS; g.fillStyle = '#6B6E76'; g.fillText(o.sub || '', pad, y); y += 30;
    meta.forEach(function (m) { y += 46; g.fillStyle = '#6B6E76'; g.font = '400 26px ' + SANS; g.fillText(m[0], pad, y); g.fillStyle = '#16181D'; g.textAlign = 'right'; g.font = '500 27px ' + NUM + ',' + SANS; g.fillText(m[1], W - pad, y); g.textAlign = 'left'; });
    y += 50; g.strokeStyle = 'rgba(22,24,29,.14)'; g.lineWidth = 1; g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke();
    rows.forEach(function (r) {
      y += rowH;
      g.fillStyle = '#16181D'; g.font = '400 27px ' + SANS;
      var name = r[0]; while (g.measureText(name).width > 520 && name.length > 2) name = name.slice(0, -2) + '…';
      g.fillText(name, pad, y - 16);
      g.fillStyle = '#6B6E76'; g.font = '400 25px ' + NUM + ',' + SANS; g.textAlign = 'right'; g.fillText(r[1], W - pad - 220, y - 16);
      g.fillStyle = '#16181D'; g.font = '500 27px ' + NUM + ',' + SANS; g.fillText(r[2], W - pad, y - 16); g.textAlign = 'left';
      g.strokeStyle = 'rgba(22,24,29,.07)'; g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke();
    });
    y += 20;
    totals.forEach(function (t) {
      y += 58; g.fillStyle = t[2] ? '#16181D' : '#6B6E76'; g.font = (t[2] ? '500 30px ' : '400 26px ') + SANS; g.fillText(t[0], pad, y);
      g.textAlign = 'right'; g.fillStyle = '#16181D'; g.font = (t[2] ? '600 40px ' : '500 28px ') + NUM + ',' + SANS; g.fillText(t[1], W - pad, y); g.textAlign = 'left';
    });
    g.fillStyle = '#9A9CA2'; g.font = '400 22px ' + SANS; g.fillText(o.foot || '', pad, H - 60);
    g.fillStyle = '#B8975A'; g.fillRect(pad, H - 40, 60, 2);
    c.toBlob(function (blob) {
      if (!blob) return ui.toast('無法產出圖片，請再試一次', { type: 'error' });
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = o.file; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      ui.toast(o.done || '已產出圖片');
    }, 'image/png');
  }
  function orderImage(id) {
    var o = S.getOrder(id); if (!o || o.agentId !== me()) return ui.toast('查無叫貨單', { type: 'error' });
    var front = ORDER_FRONT[o.status];
    sheetImage({
      title: '叫貨明細', sub: callName() + '　' + o.no,
      meta: [['叫貨日期', fmt.date(o.createdAt)], ['狀態', front], ['本單計價', o.pricing && o.pricing.label ? o.pricing.label : tierPrice()]].concat(o.trackingNo ? [['物流單號', o.trackingNo]] : []),
      rows: o.items.map(function (l) { return [l.name, '× ' + l.qty, fmt.num(l.subtotal)]; }),
      totals: orderShip(o)
        ? [['正品小計', fmt.money(o.mainSubtotal)], ['體驗品小計', fmt.money(o.trialSubtotal)], ['貨品小計', fmt.money(o.total)],
          ['運費' + (shipNote(orderShip(o)) ? '（' + shipNote(orderShip(o)) + '）' : ''), shipValue(orderShip(o))], [o.status === '已出貨' ? '本次扣款' : '本次預扣', fmt.money(o.holdAmount), true]]
        : [['正品小計', fmt.money(o.mainSubtotal)], ['體驗品小計', fmt.money(o.trialSubtotal)], ['總金額', fmt.money(o.total), true]],
      foot: '共 ' + o.items.length + ' 項 ' + o.qtyTotal + ' 件　產出日期 ' + fmt.date(S.today()),
      file: '叫貨明細_' + o.no + '.png', done: '已產出叫貨明細圖'
    });
  }
  function statementDialog() {
    var a = agent(), months = [], t = S.today();
    var y = +String(a.entryDate || t).slice(0, 4), m = +String(a.entryDate || t).slice(5, 7);
    while ((y + '-' + String(m).padStart(2, '0')) <= t.slice(0, 7)) { months.unshift(y + '-' + String(m).padStart(2, '0')); m++; if (m > 12) { m = 1; y++; } }
    var md = ui.modal({
      title: '下載月結對帳圖',
      body: '<div class="xc-field"><label class="xc-label" for="of-ym">對帳月份</label><select id="of-ym" class="xc-select">' +
        months.map(function (x) { return '<option value="' + x + '">' + x.replace('-', '.') + '</option>'; }).join('') + '</select>' +
        '<span class="xc-help">內容：期初與期末餘額、當月全部貨款明細類型（入代、加值、扣款、退貨、更正、結清、預扣與釋回）與當月叫貨單。</span></div>',
      foot: [{ label: '返回', variant: 'ghost' }, { label: '下載月結對帳圖', onClick: function (close) {
        var ym = md.body.querySelector('#of-ym').value; var st = S.monthlyStatement(me(), ym);
        var lines = ui.statementLines(st);
        sheetImage({ title: '月結對帳', sub: callName() + '　' + ym.replace('-', '.'),
          meta: lines.filter(function (x) { return !x[2]; }).map(function (x) { return [x[0], x[1]]; }),
          rows: st.orders.length ? st.orders.map(function (o) { return [o.no + '　' + fmt.date(o.createdAt), ORDER_FRONT[o.status], fmt.num(o.total) + (o.shippingFee ? '＋運' + fmt.num(o.shippingFee) : '')]; }) : [['當月沒有叫貨單', '', '']],
          totals: lines.filter(function (x) { return x[2]; }).map(function (x) { return [x[0], x[1], true]; }), foot: '產出日期 ' + fmt.date(S.today()),
          file: '月結對帳_' + callName() + '_' + ym + '.png', done: '已產出月結對帳圖' });
        close();
      } }]
    });
  }

  /* ================================================================
   * 頂部列、導覽、選單
   * ================================================================ */
  document.getElementById('tabbar').innerHTML = TABS.map(function (t) {
    return '<a class="xc-tabbar__item" data-route="' + t[0] + '" href="#' + t[0] + '">' + ui.icon(t[2]) + '<span>' + t[1] + '</span></a>';
  }).join('');
  document.getElementById('topnav').innerHTML = TABS.map(function (t) {
    return '<a data-route="' + t[0] + '" href="#' + t[0] + '">' + ui.icon(t[2]) + '<span>' + t[1] + '</span></a>';
  }).join('');
  var whoEl = document.getElementById('who');
  function paintWho() {
    if (!signedIn()) { whoEl.innerHTML = ''; return; }
    var a = agent(); if (!a) return;
    whoEl.innerHTML = ui.tag(S.tierName(a.orderTier), 'gold') + '<span class="of-who__name xc-hide-sm">' + esc(callName(a)) + '</span>' +
      '<button type="button" class="of-who__btn" data-act="menu" aria-haspopup="menu" aria-label="帳號選單">' + ui.avatar(a.name) + '</button>';
  }
  S.subscribe(paintWho);
  var menu = document.createElement('div');
  menu.className = 'of-menu'; menu.setAttribute('role', 'menu');
  document.body.appendChild(menu);
  function openMenu() {
    var a = agent();
    menu.innerHTML = '<div class="of-menu__head"><div style="font:600 var(--xc-t-lg)/1.3 var(--xc-serif)">' + esc(a.fullName || a.name) + '</div>' +
      '<div class="xc-fine">直屬代理・叫貨級別 ' + esc(S.tierName(a.orderTier)) + (a.googleAccount ? '<br>' + esc(a.googleAccount) : '') + '</div></div>' +
      '<a class="of-menu__item" role="menuitem" href="#/shop" data-act="close-menu">' + ui.icon('cart') + '回到我要叫貨</a>' +
      (XC.session.remote && XC.session.remote() ? '' : '<button class="of-menu__item" role="menuitem" type="button" data-act="switch">' + icon('swap') + '切換身分</button>') +
      '<button class="of-menu__item" role="menuitem" type="button" data-act="logout">' + icon('out') + '登出</button>' +
      '<a class="of-menu__item" role="menuitem" href="../index.html" data-home>' + ui.icon('home') + '回到入口頁</a>';
    menu.classList.add('is-open');
  }
  function closeMenu() { menu.classList.remove('is-open'); }
  function switchAgent(id) {
    if (ui.act(function () { return XC.session.switchTo(id); }) === null) return false;
    ui._numCache = {}; closeMenu(); paintWho();
    nav.go('/shop');
    return true;
  }
  function switchDialog() {
    var cur = me();
    var md = ui.modal({
      title: '切換身分',
      body: '<p class="xc-meta" style="margin:0 0 12px">選擇要檢視的直屬代理（限已開通登入帳號者）。</p><div class="xc-chips">' + XC.session.whitelist().map(function (a) {
        return '<button type="button" class="xc-chip' + (a.id === cur ? ' is-active' : '') + '" data-pick="' + a.id + '">' + esc(a.name) + '</button>';
      }).join('') + '</div>'
    });
    md.body.addEventListener('click', function (e) { var b = e.target.closest('[data-pick]'); if (b) { md.close(); if (switchAgent(b.dataset.pick)) ui.toast('已切換為 ' + b.textContent); } });
  }

  /* ================================================================
   * 登入
   * ================================================================ */
  var loginAs = null;
  /* 停用狀態加說明：外觀為停用，按下顯示原因（事件委派最前面處理），不使用 disabled 以免按了沒有反應 */
  function off(why) { return ' aria-disabled="true" data-why="' + esc(why || '目前無法操作') + '" title="' + esc(why || '目前無法操作') + '"'; }
  function setOff(btn, on, why) { if (on) { btn.setAttribute('aria-disabled', 'true'); btn.setAttribute('data-why', why); btn.title = why; } else { btn.removeAttribute('aria-disabled'); btn.removeAttribute('data-why'); btn.removeAttribute('title'); } }
  var G_ICON = '<svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
  /* 以白名單內的代理登入（確認版登入視窗、登入身分・切換共用） */
  function doSignIn(id) {
    if (ui.act(function () { return XC.session.signIn(id); }) === null) { if (nav.current().path === '/login') view.innerHTML = renderLogin(); return false; }
    loginAs = id; ui._numCache = {}; paintWho(); ui.toast('歡迎回來，' + callName()); nav.go('/shop');
    return true;
  }
  /* 確認版帳號：代理代號@confirm.local（a-mingjie → mingjie@confirm.local） */
  function confirmEmail(a) { return String(a.id).replace(/^a-/, '') + '@confirm.local'; }
  function isConfirmAcc(email) { return !!(S.isConfirmAccount && S.isConfirmAccount(email)); }
  /** 可快速開通的期初直屬代理：未封存、尚未設定登入帳號 */
  function quickCandidates() { return S.listAgents({ relation: '直屬' }).filter(function (a) { return a.status === 'active' && !(a.googleAccount && String(a.googleAccount).trim()); }); }
  /**
   * 確認版登入：模擬 Google 帳號選擇視窗（確認版沒有串接 Google；正式部署版走 Google Identity Services，不經這裡）
   *   有已開通帳號 → 列出帳號，點選即登入；「使用其他帳號」展開開通方式
   *   沒有已開通帳號 → 說明並提供「前往後台開通帳號」「以期初代理快速開通並登入」
   */
  function googleChooser() {
    var list = XC.session.whitelist(), cands = quickCandidates();
    var pre = list.filter(function (a) { return a.id === loginAs; })[0];
    if (pre) list = [pre].concat(list.filter(function (a) { return a !== pre; }));
    var acc = list.map(function (a) {
      return '<li><button type="button" class="of-gsim__acc" data-gpick="' + esc(a.id) + '">' +
        '<span class="of-gsim__av" aria-hidden="true">' + esc(String(a.name || '?').slice(0, 1)) + '</span>' +
        '<span class="of-gsim__who"><b>' + esc(a.name) + '</b><small>' + esc(a.googleAccount) + '</small></span>' +
        (isConfirmAcc(a.googleAccount) ? '<span class="xc-tag xc-tag--muted of-gsim__tag">確認版帳號</span>' : '') + '</button></li>';
    }).join('');
    var quick = cands.length
      ? '<div class="of-gsim__opt"><div class="of-gsim__opt-title">以期初代理快速開通並登入</div>' +
          '<p class="xc-fine">替選定的直屬代理建立確認版帳號（代理代號@confirm.local）並直接登入。後台名單會標示「確認版帳號」，正式部署不會帶入。</p>' +
          '<div class="of-gsim__quick"><select class="xc-select" data-gquick-sel aria-label="選擇期初直屬代理">' + cands.map(function (a) {
            return '<option value="' + esc(a.id) + '">' + esc(a.name) + '（' + esc(confirmEmail(a)) + '）</option>';
          }).join('') + '</select><button type="button" class="xc-btn xc-btn--sm" data-gquick>快速開通並登入</button></div></div>'
      : '<div class="of-gsim__opt"><div class="of-gsim__opt-title">以期初代理快速開通並登入</div><p class="xc-fine">所有直屬代理都已設定登入帳號，請直接從上方選擇帳號。</p></div>';
    var admin = '<div class="of-gsim__opt"><div class="of-gsim__opt-title">前往後台開通帳號</div>' +
      '<p class="xc-fine">到後台「綁定帳號與 LINE → 前台登入帳號」替代理填入 Google 帳號，開通後回到這裡登入。</p>' +
      '<button type="button" class="xc-btn xc-btn--line xc-btn--sm" data-gadmin>前往後台開通帳號</button></div>';
    var body = '<div class="of-gsim">' +
      '<div class="of-gsim__brand"><span class="of-login__g">' + G_ICON + '</span><span>以 Google 帳號登入</span></div>' +
      '<p class="of-gsim__note" role="note">確認版登入：模擬 Google 帳號選擇，不會連線到 Google。正式上線後，代理會用自己的 Google 帳號登入。</p>' +
      (list.length
        ? '<div class="of-gsim__head"><b>選擇帳號</b><span class="xc-fine">繼續前往「星慈叫貨專區」</span></div><ul class="of-gsim__list">' + acc + '</ul>' +
          '<button type="button" class="of-gsim__other" data-gother aria-expanded="false">使用其他帳號・開通方式</button>' +
          '<div class="of-gsim__more" hidden>' + quick + admin + '</div>'
        : '<div class="of-gsim__empty" role="status"><b>目前還沒有開通的代理帳號</b><span class="xc-fine">叫貨專區只開放後台「前台登入帳號」名單內的直屬代理。可用以下任一方式開通：</span></div>' +
          '<div class="of-gsim__more">' + quick + admin + '</div>') +
      '</div>';
    var md = ui.modal({ title: '確認版登入', body: body, className: 'of-gsim-modal' });
    md.body.addEventListener('click', function (e) {
      var t;
      if ((t = e.target.closest('[data-gpick]'))) { md.close(); doSignIn(t.getAttribute('data-gpick')); return; }
      if ((t = e.target.closest('[data-gother]'))) {
        var more = md.body.querySelector('.of-gsim__more'); more.hidden = !more.hidden; t.setAttribute('aria-expanded', String(!more.hidden));
        if (!more.hidden) more.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        return;
      }
      if ((t = e.target.closest('[data-gadmin]'))) { md.close(); nav.go('/settings/accounts', { sub: '前台登入帳號', add: '1', from: 'order' }, 'desk'); return; }
      if ((t = e.target.closest('[data-gquick]'))) {
        var id = md.body.querySelector('[data-gquick-sel]').value, a = S.getAgent(id);
        if (!a) return ui.toast('請先選擇代理', { type: 'error' });
        var email = confirmEmail(a);
        t.disabled = true; t.textContent = '開通中…';
        if (ui.act(function () { return S.updateAgent(id, { googleAccount: email }); }) === null) { t.disabled = false; t.textContent = '快速開通並登入'; return; }
        md.close(); ui.toast('已開通確認版帳號 ' + email);
        doSignIn(id);
      }
    });
    return md;
  }
  function renderLogin() {
    var list = XC.session.whitelist();
    var cur = list.filter(function (a) { return a.id === loginAs; })[0] || list[0] || null;
    loginAs = cur ? cur.id : null;
    var g = '<svg viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.6 0 20.2 0 24s.9 7.4 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';
    return '<section class="of-login">' +
      '<div class="of-login__art"></div>' +
      '<div class="of-login__visual"><img src="../assets/img/logo-wordmark.png" alt=""></div>' +
      '<div class="of-login__inner">' +
        '<img class="of-login__logo" src="../assets/img/logo-mark-sm.png" alt="星慈">' +
        '<div><h1 class="of-login__title">叫貨專區<small>叫貨、貨款與出貨進度，<br>每一筆都清楚好算。</small></h1></div>' +
        (XC.session.remote && XC.session.remote()
          /* 正式部署版：Google 登入按鈕（Google Identity Services），後端驗證後比對前台登入帳號名單 */
          ? '<div><div class="of-login__gsi" data-gsi style="display:flex;justify-content:center;min-height:56px"></div>' +
            '<p class="of-login__only">僅限星慈直屬代理使用</p><p class="xc-fine" data-gsi-msg role="alert" style="text-align:center;margin:10px 0 0;color:var(--xc-danger,#A4432F);min-height:1.5em"></p></div>'
          : '<div>' +
          '<button type="button" class="xc-btn of-login__google" data-act="signin" aria-haspopup="dialog"><span class="of-login__g">' + g + '</span>以 Google 帳號登入</button>' +
          '<p class="of-login__only">僅限星慈直屬代理使用</p>' +
          (cur ? '<div class="of-login__as"><button type="button" class="of-login__as-toggle" data-act="as-toggle" aria-expanded="false">登入身分 <b>' + esc(cur.name) + '</b>・切換</button>' +
            '<div class="of-login__as-list">' + list.map(function (a) {
              return '<button type="button" class="xc-chip' + (a.id === cur.id ? ' is-active' : '') + '" data-act="as" data-id="' + a.id + '">' + esc(a.name) + '</button>';
            }).join('') + '</div></div>'
            : '<p class="xc-fine of-login__none" style="text-align:center;margin:12px 0 0">確認版：目前沒有已開通的登入帳號，按上方按鈕可開通</p>') +
        '</div>') +
        '<p class="xc-fine" style="text-align:center;margin:0;line-height:1.9">登入後即可查看個人貨款與叫貨紀錄<br>如需開通帳號，請透過官方 LINE 與星慈聯繫</p>' +
        '<p class="xc-fine" style="text-align:center;margin:0"><a href="../index.html" data-home style="color:inherit">回到入口頁</a></p>' +
      '</div></section>';
  }

  /* ================================================================
   * 我要叫貨（就是要給你好算）
   * ================================================================ */
  var lastInsufficient = false;
  function walletCard(q, key) {
    var b = S.getBalance(me());
    var a = agent();
    var full = Math.max(b.entryAmount || 0, b.available, 1);
    var charge = q.lines.length ? q.charge : 0;
    var after = b.available - charge;
    var afterPct = Math.max(0, after) / full * 100;
    var chargePct = (Math.max(0, b.available) - Math.max(0, after)) / full * 100;
    var cls = 'of-level' + (b.status === '偏低' || b.status === '用完' ? ' is-low' : '') + (after < 0 ? ' is-over' : '');
    var ticks = ''; for (var i = 0; i <= 20; i++) ticks += '<i></i>';
    return '<div class="of-wallet__top"><div><div class="xc-label">可用貨款' + (b.status !== '充足' ? '　' + tagHtml(b.status) : '') + '</div>' +
        '<div class="of-big xc-blue">' + money(b.available, key + '-avail') + '</div></div>' +
        '<div class="of-wallet__tier"><div class="xc-label">叫貨級別</div><b>' + esc(S.tierName(a.orderTier)) + '</b></div></div>' +
      '<div class="' + cls + '"><div class="of-level__ticks" aria-hidden="true">' + ticks + '</div>' +
        '<div class="of-level__track" role="meter" aria-label="貨款水位" aria-valuemin="0" aria-valuemax="' + full + '" aria-valuenow="' + Math.max(0, after) + '">' +
          '<div class="of-level__after" style="width:' + afterPct.toFixed(2) + '%"></div>' +
          '<div class="of-level__charge" style="left:' + afterPct.toFixed(2) + '%;width:' + chargePct.toFixed(2) + '%"></div></div>' +
        '<div class="of-level__foot"><span>' + (charge ? '扣款後 <span class="xc-num">' + fmt.money(after) + '</span>' : '水位 <span class="xc-num">' + Math.round(b.available / full * 100) + '%</span>') + '</span>' +
        '<span>入代金額 <span class="xc-num">' + fmt.money(b.entryAmount) + '</span></span></div></div>';
  }
  /* where＝'dock'（手機結算列）：免運提示改放在結算面板內的運費列，避免兩個提示框疊在一起 */
  function hintHtml(q, where) {
    if (!q.lines.length) return '';
    var shipHint = where === 'dock' ? '' : shipHintHtml(q);
    var other = q.blockers.filter(function (x) { return x.code !== 'insufficient' && x.code !== 'empty'; });
    if (other.length) return '<div class="xc-hint xc-hint--danger" role="status">' + esc(other[0].message) + '</div>' + shipHint;
    return (q.hint ? '<div class="xc-hint' + (q.protected ? ' xc-hint--ok' : '') + '" role="status">' + esc(q.hint) + '</div>' : '') + shipHint;
  }
  function panelHtml(q, where) {
    var b = q.balance || { available: S.getBalance(me()).available, after: S.getBalance(me()).available };
    var ins = q.lines.length ? q.blockers.filter(function (x) { return x.code === 'insufficient'; })[0] : null;
    var k = 'shop-' + where;
    var count = '<button type="button" class="of-panel__count" data-act="sheet">' + (q.lines.length ? '共 <b>' + q.itemCount + '</b> 項 <b>' + q.qtyTotal + '</b> 件' : '尚未選擇商品') + '</button>';
    var html = '';
    if (where === 'aside') {
      html += shipOn(q)
        ? '<div class="of-panel__sub"><div><span>貨品小計</span><span class="xc-num">' + fmt.money(q.total) + '</span></div>' +
          '<div><span>運費' + (shipNote(q.shipping) ? '<small>' + esc(shipNote(q.shipping)) + '</small>' : '') + '</span><span class="xc-num" data-ship-fee>' + esc(shipValue(q.shipping)) + '</span></div></div>'
        : '<div class="of-panel__sub"><div><span>正品小計</span><span class="xc-num">' + fmt.money(q.mainSubtotal) + '</span></div>' +
          '<div><span>體驗品小計</span><span class="xc-num">' + fmt.money(q.trialSubtotal) + '</span></div></div>';
    } else if (shipOn(q)) {
      html += '<div class="of-panel__subline"><span>貨品小計 <b class="xc-num">' + fmt.money(q.total) + '</b></span><span>運費 <b class="xc-num" data-ship-fee>' + esc(shipValue(q.shipping)) + '</b>' +
        (q.shipping.fee && !q.shipping.fromBalance ? '<small>另付</small>' : '') + '</span></div>' +
        (q.shipping.hint ? '<div class="of-panel__freeship' + (q.shipping.waived ? ' is-free' : '') + '" role="status">' + ui.icon('truck') + '<span>' + esc(q.shipping.hint) + '</span></div>' : '');
    }
    if (!q.lines.length && where === 'dock') return '<div class="of-panel__foot" style="margin:0;padding:0;border:0">' + count + '<button type="button" class="xc-btn"' + off('還沒有選商品，按商品的「＋」加入，或「帶入上次叫貨」') + '>確認叫貨內容</button></div>';
    html += '<div class="of-panel__row"><div><div class="of-panel__label">本次扣款</div><div class="of-panel__value">' + money(q.lines.length ? q.charge : 0, k + '-charge') + '</div></div>' +
      '<div class="of-panel__after"><div class="of-panel__label">扣款後餘額</div><div class="of-panel__num">' + (b.after < 0 ? '<span class="xc-money" style="color:#F6CFCB">' + esc(fmt.money(b.after)) + '</span>' : money(b.after, k + '-after')) + '</div></div></div>';
    if (ins) {
      html += '<div class="of-panel__short" role="alert"><span>貨款不足</span><b>' + fmt.money(ins.amount) + '</b></div>' +
        '<div class="of-panel__foot">' + count + '<div class="of-panel__acts"><button type="button" class="xc-btn xc-btn--line xc-btn--sm" data-act="sheet">調整數量</button>' +
        '<button type="button" class="xc-btn xc-btn--sm" data-act="topup" data-amount="' + ins.amount + '">前往加值</button></div></div>' +
        '<button type="button" class="of-panel__notify" data-act="notify" data-short="' + ins.amount + '">通知星慈我要補貨加值</button>';
    } else {
      html += '<div class="of-panel__foot">' + count + '<button type="button" class="xc-btn" data-act="confirm"' + (q.canSubmit ? '' : off(q.blockers[0] && q.blockers[0].message)) + '>確認叫貨內容</button></div>';
    }
    return html;
  }
  function asideLines(q) {
    if (!q.lines.length) return '<div class="of-empty" style="padding:24px 0"><div class="of-empty__title" style="font-size:15px">還沒有選商品</div><div class="xc-fine">按商品的「＋」加入，或「帶入上次叫貨」</div></div>';
    return '<ul>' + q.lines.map(function (l) {
      return '<li class="of-line"><span class="of-line__name">' + esc(l.name) + '</span><span class="of-line__qty">× ' + l.qty + '</span><span class="of-line__sub">' + fmt.num(l.subtotal) + '</span></li>';
    }).join('') + '</ul>';
  }
  function stepper(pid, qty) {
    return '<div class="of-step" data-pid="' + esc(pid) + '"><button type="button" data-d="-1" aria-label="減少"' + (qty > 0 ? '' : off('數量已是 0')) + '>−</button>' +
      '<input type="number" inputmode="numeric" min="0" max="9999" value="' + qty + '" aria-label="數量" data-qty>' +
      '<button type="button" data-d="1" aria-label="增加">+</button></div>';
  }
  function cardSub(q, pid) {
    var l = q.lines.filter(function (x) { return x.productId === pid; })[0];
    if (!l) return '<span class="of-prod__sub">小計<span class="xc-num">—</span></span>';
    return '<span class="of-prod__sub">小計<span class="xc-num">' + fmt.money(l.subtotal) + '</span>' +
      (l.unitPrice !== l.tierUnitPrice ? '<span class="of-prod__note">本單每件 ' + fmt.money(l.unitPrice) + '</span>' : '') + '</span>';
  }
  function renderShop(ctx) {
    var a = agent(), c = cart(), q = quote();
    var cat = ctx.query.cat || '';
    var all = S.orderableProducts(a.orderTier);
    var list = all.filter(function (p) { return !cat || p.category === cat; });
    var price = tierPrice();
    var last = S.listOrders({ agentId: me() }).filter(function (o) { return o.status !== '已取消'; })[0];
    var tabs = [['', '全部商品', all.length], ['正品', '正品', all.filter(function (p) { return p.category === '正品'; }).length], ['體驗品', '體驗品', all.filter(function (p) { return p.category === '體驗品'; }).length]];
    function group(catName) {
      var ps = list.filter(function (p) { return p.category === catName; });
      if (!ps.length) return '';
      return '<div class="of-cat">' + catName + '</div><div class="of-grid">' + ps.map(function (p) {
        var qty = c.items[p.id] || 0;
        return '<article class="of-prod' + (qty ? ' is-in' : '') + '" data-card="' + p.id + '">' +
          '<div class="of-prod__media">' + XC.photos.frame(p, { size: 'card', zoom: true }) +
            (p.isNew ? '<span class="of-prod__flag">新品</span>' : '') + '</div>' +
          '<div class="of-prod__body"><h3 class="of-prod__name">' + esc(p.name) + (p.spec ? '<span class="of-prod__spec">' + esc(p.spec) + '</span>' : '') + '</h3>' +
          '<div class="of-prod__price">' + esc(price) + ' <b>' + fmt.money(p.prices[a.orderTier]) + '</b></div></div>' +
          '<div class="of-prod__row"><span data-sub="' + p.id + '">' + cardSub(q, p.id) + '</span>' + stepper(p.id, qty) + '</div>' +
        '</article>';
      }).join('') + '</div>';
    }
    lastInsufficient = !!(q.lines.length && q.blockers.some(function (x) { return x.code === 'insufficient'; }));
    var body = list.length ? group('正品') + group('體驗品') : empty('這個分類目前沒有可叫貨的商品', '換個分類看看，或稍後再回來。');
    return '<div class="of-shop">' +
      '<div class="of-shop__main">' +
        head('就是要給你好算', esc(callName(a)) + '，今天想補哪些貨？價格依叫貨級別 ' + esc(S.tierName(a.orderTier)) + ' 顯示') +
        '<div class="of-card of-wallet of-only-m of-click" data-dyn="wallet" ' + navAttr('/wallet') + '>' + walletCard(q, 'm') + '</div>' +
        '<div class="xc-tabs of-tabs" role="tablist" style="margin-top:24px">' + tabs.map(function (t) {
          return '<a class="xc-tabs__item' + (cat === t[0] ? ' is-active' : '') + '" role="tab" href="' + esc(nav.href('/shop', t[0] ? { cat: t[0] } : null)) + '">' + t[1] + '<span class="xc-num">' + t[2] + '</span></a>';
        }).join('') + '</div>' +
        '<div class="of-bar" style="margin-top:16px"><div class="of-quick">' +
          '<button type="button" class="xc-btn xc-btn--line xc-btn--sm" data-act="last"' + (last ? '' : off('還沒有叫貨紀錄，無法帶入上次叫貨')) + '>' + icon('clock') + '帶入上次叫貨' + (last ? '<span class="xc-num xc-meta">' + fmt.date(last.createdAt) + '</span>' : '') + '</button>' +
          '<button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-act="clear">' + icon('erase') + '清空重選</button></div></div>' +
        body +
        '<div class="of-shop-pad"></div>' +
      '</div>' +
      '<aside class="of-card of-aside of-only-d" aria-label="結算">' +
        '<div class="of-wallet of-aside__wallet of-click" data-dyn="wallet-d" ' + navAttr('/wallet') + '>' + walletCard(q, 'd') + '</div>' +
        '<div class="of-aside__list"><div class="xc-row xc-row--between" style="margin-bottom:6px"><span class="of-sec__title" style="font-size:15px">本次叫貨</span><span class="xc-meta" data-dyn="count">' + (q.lines.length ? '共 ' + q.itemCount + ' 項 ' + q.qtyTotal + ' 件' : '') + '</span></div><div data-dyn="lines">' + asideLines(q) + '</div></div>' +
        '<div data-dyn="hint-d">' + hintHtml(q) + '</div>' +
        '<div class="of-panel" data-dyn="panel-d">' + panelHtml(q, 'aside') + '</div>' +
      '</aside>' +
      '<div class="of-dock of-only-m"><div data-dyn="hint-m">' + hintHtml(q, 'dock') + '</div><div class="of-panel" data-dyn="panel-m">' + panelHtml(q, 'dock') + '</div></div>' +
    '</div>';
  }
  function refreshShop() {
    var q = quote(), c = cart();
    document.querySelectorAll('.of-step[data-pid]').forEach(function (st) {
      var pid = st.getAttribute('data-pid'), qty = c.items[pid] || 0;
      var inp = st.querySelector('input'); if (document.activeElement !== inp) inp.value = qty;
      setOff(st.querySelector('[data-d="-1"]'), qty <= 0, '數量已是 0');
      var card = st.closest('[data-card]'); if (card) card.classList.toggle('is-in', qty > 0);
    });
    document.querySelectorAll('[data-sub]').forEach(function (el) { el.innerHTML = cardSub(q, el.getAttribute('data-sub')); });
    var set = function (sel, html) { document.querySelectorAll(sel).forEach(function (el) { el.innerHTML = html; ui.animateNumbers(el, true); }); };
    set('[data-dyn="wallet"]', walletCard(q, 'm'));
    set('[data-dyn="wallet-d"]', walletCard(q, 'd'));
    set('[data-dyn="lines"]', asideLines(q));
    set('[data-dyn="count"]', q.lines.length ? '共 ' + q.itemCount + ' 項 ' + q.qtyTotal + ' 件' : '');
    set('[data-dyn="hint-m"]', hintHtml(q, 'dock')); set('[data-dyn="hint-d"]', hintHtml(q));
    set('[data-dyn="panel-m"]', panelHtml(q, 'dock')); set('[data-dyn="panel-d"]', panelHtml(q, 'aside'));
    var ins = !!(q.lines.length && q.blockers.some(function (x) { return x.code === 'insufficient'; }));
    if (ins && !lastInsufficient) document.querySelectorAll('.of-panel').forEach(function (el) { ui.shake(el); });
    lastInsufficient = ins;
    if (sheet) paintSheet();
  }
  function setQty(pid, n) {
    var c = cart(); n = Math.max(0, Math.min(9999, Math.round(Number(n) || 0)));
    if (n) c.items[pid] = n; else delete c.items[pid];
    saveCart(c); refreshShop();
  }
  /* 本次叫貨清單（視窗）：調整數量 */
  var sheet = null;
  function paintSheet() {
    if (!sheet) return;
    var q = quote(), c = cart();
    var ids = sheet.ids;
    sheet.body.innerHTML = ids.length ? ids.map(function (pid) {
      var p = S.getProduct(pid); var l = q.lines.filter(function (x) { return x.productId === pid; })[0];
      return '<div class="of-sheet-line"><div><div>' + esc(p ? p.name : pid) + '</div><div class="xc-fine xc-num">' + (l ? fmt.money(l.unitPrice) + ' × ' + l.qty + ' ＝ ' + fmt.money(l.subtotal) : '已移除') + '</div></div>' + stepper(pid, c.items[pid] || 0) + '</div>';
    }).join('') +
      (shipOn(q) ? '<div class="xc-row xc-row--between" style="margin-top:16px"><span class="xc-meta">貨品小計</span><span class="xc-num">' + fmt.money(q.total) + '</span></div>' +
        '<div class="xc-row xc-row--between" style="margin-top:6px"><span class="xc-meta">運費' + (shipNote(q.shipping) ? '（' + esc(shipNote(q.shipping)) + '）' : '') + '</span><span class="xc-num">' + esc(shipValue(q.shipping)) + '</span></div>' : '') +
      '<div class="xc-row xc-row--between" style="margin-top:' + (shipOn(q) ? 10 : 16) + 'px"><span class="xc-meta">本次扣款</span><span class="of-mid">' + ui.money(q.lines.length ? q.charge : 0) + '</span></div>' +
      (q.balance && q.balance.insufficient ? '<div class="xc-hint xc-hint--danger" style="margin-top:12px">貨款不足 ' + fmt.money(q.balance.insufficient) + '，可減少數量或先加值</div>' : (q.hint ? '<div class="xc-hint' + (q.protected ? ' xc-hint--ok' : '') + '" style="margin-top:12px">' + esc(q.hint) + '</div>' : '')) +
      (shipHintHtml(q) ? '<div style="margin-top:8px">' + shipHintHtml(q) + '</div>' : '')
      : '<div class="of-empty" style="padding:24px 0"><div class="of-empty__title">還沒有選商品</div></div>';
  }
  function openSheet() {
    var ids = cartItems().map(function (x) { return x.productId; });
    var md = ui.modal({ title: '本次叫貨', body: '', foot: [{ label: '完成', onClick: function (close) { close(); } }], onClose: function () { sheet = null; } });
    sheet = { body: md.body, ids: ids };
    paintSheet();
  }
  function loadItems(items, label) {
    var tier = agent().orderTier;
    var ok = {}; S.orderableProducts(tier).forEach(function (p) { ok[p.id] = true; });
    var c = cart(); c.items = {};
    var skipped = 0;
    items.forEach(function (l) { if (ok[l.productId]) c.items[l.productId] = (c.items[l.productId] || 0) + l.qty; else skipped++; });
    saveCart(c);
    ui.toast('已帶入' + label + ' ' + Object.keys(c.items).length + ' 項' + (skipped ? '，' + skipped + ' 項目前無法叫貨已略過' : ''));
  }
  function loadLast() {
    var last = S.listOrders({ agentId: me() }).filter(function (o) { return o.status !== '已取消'; })[0];
    if (!last) return ui.toast('還沒有叫貨紀錄', { type: 'error' });
    var go = function () { loadItems(last.items, '上次叫貨'); refreshShop(); };
    if (cartItems().length) ui.confirm({ title: '帶入上次叫貨', message: '會以 ' + fmt.date(last.createdAt) + ' 的叫貨單 ' + last.no + ' 取代目前已選的商品。', confirmLabel: '帶入上次叫貨' }).then(function (y) { if (y) go(); });
    else go();
  }
  function reorder(id) {
    var o = S.getOrder(id); if (!o || o.agentId !== me()) return;
    var go = function () { loadItems(o.items, '叫貨單 ' + o.no + ' 的'); nav.go('/shop'); };
    if (cartItems().length) ui.confirm({ title: '照這張再叫一次', message: '會以叫貨單 ' + o.no + ' 取代目前已選的商品，價格依目前級別重新計算。', confirmLabel: '照這張再叫一次' }).then(function (y) { if (y) go(); });
    else go();
  }
  function suggestTopUp(short) {
    var opts = S.getSettings().receiving.topUpOptions || [];
    var pick = opts.filter(function (x) { return x >= short; })[0];
    return pick || Math.ceil(short / 1000) * 1000;
  }
  function notifyTopUp(short) {
    var amount = suggestTopUp(short);
    var notices = S.previewNotices('topup.request', me(), { shortfall: short, amount: amount });
    XC.line.notice({ title: '通知星慈我要補貨加值', notices: notices, confirmLabel: '送出通知',
      summary: '<p class="xc-meta" style="margin:0 0 14px">確認後會傳給星慈以下內容，同時你也會收到一則回覆。</p>' }).then(function (ok) {
      if (!ok) return;
      ui.act(function () { return S.requestTopUp(me(), { shortfall: short, amount: amount }); }, '已通知星慈');
    });
  }

  /* ================================================================
   * 確認叫貨內容、送出完成
   * ================================================================ */
  function renderConfirm() {
    var a = agent(), c = cart(), items = cartItems(c);
    if (!items.length) return head('確認叫貨內容') + empty('還沒有選商品', '先到「我要叫貨」挑選商品與數量，再回來確認。', '<a class="xc-btn" href="#/shop">去叫貨</a>');
    var q = S.quoteOrder(me(), items);
    /* 收件資料：草稿 → 代理檔案 → 上一張叫貨單；分成收件人、電話、地址三欄（星慈的今日出貨清單直接帶入） */
    var lastShip = (S.listOrders({ agentId: me() }).filter(function (o) { return o.shipTo; })[0] || {}).shipTo;
    var shipTo = shipObj(c.shipTo !== null && c.shipTo !== undefined ? c.shipTo : (a.shipTo || lastShip || null));
    function lines(catName) {
      var ls = q.lines.filter(function (l) { return l.category === catName; });
      if (!ls.length) return '';
      return '<div class="of-cat" style="margin-top:8px">' + catName + '</div><ul class="of-items">' + ls.map(function (l) {
        return '<li><span>' + esc(l.name) + (l.spec ? '<span class="of-prod__spec">' + esc(l.spec) + '</span>' : '') + '</span><span class="of-items__sub">' + fmt.money(l.subtotal) + '</span>' +
          '<span class="of-items__meta">' + fmt.money(l.unitPrice) + ' × ' + l.qty + '</span></li>';
      }).join('') + '</ul>';
    }
    var blocker = q.blockers[0];
    return head('確認叫貨內容', '送出前再看一次，送出後會先從可用貨款預扣，出貨後正式扣款') +
      '<div class="of-confirm">' +
        '<div class="xc-stack">' +
          '<section class="of-card of-pad"><div class="of-sec__head" style="margin:0"><h2 class="of-sec__title">叫貨明細</h2><span class="xc-meta">共 ' + q.itemCount + ' 項 ' + q.qtyTotal + ' 件</span></div>' + lines('正品') + lines('體驗品') + '</section>' +
          '<section class="of-card of-pad"><h2 class="of-sec__title" style="margin-bottom:12px">收件與庫存</h2><div class="of-form">' +
            '<div class="of-ship3">' +
              '<div class="xc-field"><label class="xc-label" for="of-ship-name">收件人</label><input id="of-ship-name" class="xc-input" data-ship-field="name" autocomplete="name" value="' + esc(shipTo.name) + '" placeholder="收件人姓名"></div>' +
              '<div class="xc-field"><label class="xc-label" for="of-ship-phone">電話</label><input id="of-ship-phone" class="xc-input xc-num" data-ship-field="phone" inputmode="tel" autocomplete="tel" value="' + esc(shipTo.phone) + '" placeholder="09xx-xxx-xxx"></div>' +
              '<div class="xc-field of-ship3__addr"><label class="xc-label" for="of-ship-addr">地址</label><input id="of-ship-addr" class="xc-input" data-ship-field="address" autocomplete="street-address" value="' + esc(shipTo.address) + '" placeholder="縣市、區、路名與門牌"></div>' +
            '</div><span class="xc-help">星慈出貨時依這裡寄送；三欄都填，出貨清單才不會缺收件資料</span>' +
            '<div class="xc-field"><label class="xc-label" for="of-stock">目前剩餘庫存（選填）</label><textarea id="of-stock" class="xc-textarea" rows="2" data-cart-field="stockNote" placeholder="例：外泌體剩 6 罐、面膜剩 1 盒">' + esc(c.stockNote || '') + '</textarea><span class="xc-help">幫星慈一起抓下一次的量</span></div>' +
          '</div></section>' +
        '</div>' +
        '<aside class="of-confirm__side"><section class="of-card of-pad">' +
          '<dl class="of-sum">' +
            '<div><dt>正品小計</dt><dd>' + fmt.money(q.mainSubtotal) + '</dd></div>' +
            '<div><dt>體驗品小計</dt><dd>' + fmt.money(q.trialSubtotal) + '</dd></div>' +
            (shipOn(q)
              ? '<div><dt>貨品小計</dt><dd>' + fmt.money(q.total) + '</dd></div>' +
                '<div><dt>運費</dt><dd data-ship-fee>' + esc(shipValue(q.shipping)) + (shipNote(q.shipping) ? '<span class="of-dd-note">' + esc(shipNote(q.shipping)) + '</span>' : '') + '</dd></div>'
              : '<div><dt>總金額</dt><dd>' + fmt.money(q.total) + '</dd></div>') +
            '<div><dt>本單計價</dt><dd><span class="of-pricing-label">' + esc(q.label) + '</span></dd></div>' +
            '<div class="is-total"><dt>本次扣款</dt><dd class="xc-blue">' + money(q.charge, 'cf-charge') + '</dd></div>' +
            '<div><dt>扣款後餘額</dt><dd>' + fmt.money(q.balance.after) + '</dd></div>' +
          '</dl>' +
          (q.hint ? '<div class="xc-hint' + (q.protected ? ' xc-hint--ok' : '') + '" style="margin-top:16px">' + esc(q.hint) + '</div>' : '') +
          (shipHintHtml(q) ? '<div style="margin-top:8px">' + shipHintHtml(q) + '</div>' : '') +
          (blocker ? '<div class="xc-hint xc-hint--danger" style="margin-top:10px">' + esc(blocker.message) + '</div>' : '') +
          '<div class="xc-stack" style="margin-top:20px;gap:8px">' +
            '<button type="button" class="xc-btn xc-btn--lg xc-btn--block" data-act="submit"' + (q.canSubmit ? '' : off(q.blockers[0] && q.blockers[0].message)) + '>送出叫貨</button>' +
            (blocker && blocker.code === 'insufficient' ? '<button type="button" class="xc-btn xc-btn--line xc-btn--block" data-act="topup" data-amount="' + blocker.amount + '">前往加值</button>' : '') +
            '<a class="xc-btn xc-btn--ghost xc-btn--block" href="#/shop">返回修改</a>' +
          '</div></section></aside>' +
      '</div>';
  }
  function submitOrder() {
    var items = cartItems(), c = cart();
    var q = S.quoteOrder(me(), items);
    if (!q.canSubmit) return ui.toast(q.blockers[0].message, { type: 'error' });
    var notices = S.previewNotices('order.submit', me(), { items: items });
    XC.line.notice({
      title: '送出叫貨前，確認通知內容', notices: notices, confirmLabel: '確認送出叫貨',
      summary: '<div class="xc-row xc-row--between" style="margin-bottom:14px"><span class="xc-meta">本次預扣' + (shipOn(q) && q.shipping.charged ? '（含運費 ' + esc(fmt.money(q.shipping.charged)) + '）' : '') + '</span><span class="of-mid">' + ui.money(q.charge) + '</span></div>'
    }).then(function (ok) {
      if (!ok) return;
      var st = shipObj(c.shipTo !== null && c.shipTo !== undefined ? c.shipTo : (agent().shipTo || null));
      var o = ui.act(function () { return S.submitOrder(me(), items, { shipTo: st.name || st.phone || st.address ? st : null, stockNote: (c.stockNote || '').trim() || null }); }, '已送出叫貨');
      if (!o) return;
      /* 正式部署版：資料中心寫入後才清空草稿、前往完成頁（失敗時草稿保留，畫面已提示） */
      S.whenSaved().then(function (saved) {
        saveCart({ items: {}, shipTo: c.shipTo, stockNote: '' });
        nav.go('/done', { id: (saved && saved.id) || o.id });
      }, function () { /* 已顯示「這次的變更沒有存入」 */ });
    });
  }
  function renderDone(ctx) {
    var o = S.getOrder(ctx.query.id);
    if (!o || o.agentId !== me()) return empty('找不到這張叫貨單', '可能已切換身分，到「出貨進度」查看全部叫貨單。', '<a class="xc-btn" href="#/shipments">查看出貨進度</a>');
    var b = S.getBalance(me());
    return '<div class="of-done">' +
      '<div class="of-done__seal">' + ui.icon('check') + '</div>' +
      '<h1 class="of-done__title">星慈已收到這張叫貨單</h1>' +
      '<p class="xc-meta" style="margin:10px 0 0">叫貨單 <span class="xc-num">' + esc(o.no) + '</span>　' + fmt.datetime(o.createdAt) + '</p>' +
      '<section class="of-card of-done__card"><dl class="of-sum">' +
        '<div class="is-total" style="border:0;padding:0"><dt>本次預扣</dt><dd class="xc-blue of-mid">' + money(o.holdAmount, 'done-hold') + '</dd></div>' +
        (orderShip(o) ? '<div><dt>貨品小計</dt><dd>' + fmt.money(o.total) + '</dd></div>' + orderShipRow(o) : '') +
        '<div><dt>扣款時點</dt><dd>出貨後正式扣款</dd></div>' +
        '<div><dt>本單計價</dt><dd>' + esc(o.pricing.label) + '</dd></div>' +
        '<div><dt>目前可用貨款</dt><dd>' + fmt.money(b.available) + '</dd></div>' +
      '</dl></section>' +
      '<div class="of-done__acts"><a class="xc-btn" ' + navAttr('/shipments', { id: o.id }) + ' href="#/shipments?id=' + esc(o.id) + '">查看出貨進度</a>' +
        '<button type="button" class="xc-btn xc-btn--line" data-act="img-order" data-order="' + esc(o.id) + '">' + icon('image') + '產出叫貨明細圖</button></div>' +
    '</div>';
  }

  /* ================================================================
   * 出貨進度
   * ================================================================ */
  function renderShipments(ctx) {
    var qy = ctx.query;
    var all = S.listOrders({ agentId: me() });
    var pid = qy.product || '', from = qy.from || '', to = qy.to || '';
    var pids = nav.list(pid).map(function (x) { return S.canonicalProductId(x); });
    var hasP = function (l) { return pids.indexOf(S.canonicalProductId(l.productId)) >= 0; };
    var base = all.filter(function (o) {
      if (pids.length && !o.items.some(hasP)) return false;
      if ((from || to) && !((!from || o.createdAt.slice(0, 10) >= from) && (!to || o.createdAt.slice(0, 10) <= to))) return false;
      return true;
    });
    var sel = nav.list(qy.status);
    var list = base.filter(function (o) { return !sel.length || sel.indexOf(ORDER_FRONT[o.status]) >= 0; });
    var tabs = [['', '全部']].concat(['已送出', '備貨中', '已出貨', '已取消'].map(function (s) { return [s, s]; }));
    var pName = '';
    if (pids.length === 1) { var p = S.getProduct(pids[0]); pName = p ? p.name : ((all.map(function (o) { return o.items; }).reduce(function (s, x) { return s.concat(x); }, []).filter(hasP)[0] || {}).name || pid); }
    else if (pids.length > 1) pName = pids.length + ' 個品項';
    var chips = (pid ? '<button type="button" class="xc-chip is-active" data-act="unq" data-key="product">品項：' + esc(pName) + ' <span class="xc-chip__x">×</span></button>' : '') +
      ((from || to) ? '<button type="button" class="xc-chip is-active" data-act="unq" data-key="from,to">' + fmt.date(from) + ' – ' + fmt.date(to) + ' <span class="xc-chip__x">×</span></button>' : '') +
      (sel.length > 1 ? '<button type="button" class="xc-chip is-active" data-act="unq" data-key="status">狀態：' + esc(sel.join('、')) + ' <span class="xc-chip__x">×</span></button>' : '');
    var cards = list.map(function (o) { return orderCard(o, qy.id === o.id); }).join('');
    /* 名單合計（與叫貨總覽、我的貨款卡片同一口徑）：金額扣除退貨；有品項篩選時另列該品項金額 */
    var sum = { count: list.length, amount: 0, qty: 0, hold: 0, pAmount: 0, pQty: 0 };
    list.forEach(function (o) {
      sum.amount += o.netAmount; sum.qty += o.qtyTotal;
      if (o.status === '待確認' || o.status === '待出貨') sum.hold += o.holdAmount;
      if (pids.length) o.items.filter(hasP).forEach(function (l) { sum.pAmount += l.netSubtotal; sum.pQty += l.qty; });
    });
    var sumLine = '<p class="xc-meta of-listsum" style="margin:0 0 14px"' + (list.length ? '' : ' hidden') + ' data-list-count="' + sum.count + '" data-list-amount="' + sum.amount + '" data-list-qty="' + sum.qty + '" data-list-hold="' + sum.hold + '" data-list-product-amount="' + sum.pAmount + '">' +
      sum.count + ' 張，合計 ' + fmt.money(sum.amount) + '（已扣退貨）、' + fmt.num(sum.qty) + ' 件' + (sum.hold ? '，預扣中 ' + fmt.money(sum.hold) : '') + (pids.length ? '；' + esc(pName) + ' ' + fmt.money(sum.pAmount) + '、' + fmt.num(sum.pQty) + ' 件' : '') + '</p>';
    return head('我的出貨進度', '星慈確認或出貨後，這裡會即時更新') +
      '<div class="xc-tabs of-tabs" role="tablist">' + tabs.map(function (t) {
        var n = base.filter(function (o) { return !t[0] || ORDER_FRONT[o.status] === t[0]; }).length;
        var q = Object.assign({}, qy, { status: t[0] || null, id: null });
        return '<a class="xc-tabs__item' + ((sel.join(',') === t[0]) ? ' is-active' : '') + '" role="tab" href="' + esc(nav.href('/shipments', q)) + '">' + t[1] + '<span class="xc-num">' + n + '</span></a>';
      }).join('') + '</div>' +
      (chips ? '<div class="of-filters">' + chips + '</div>' : '') + sumLine +
      (cards ? '<div class="of-orders">' + cards + '</div>' : empty(all.length ? '這個篩選沒有叫貨單' : '還沒有叫貨紀錄', all.length ? '換個狀態看看，或清除篩選條件。' : '第一張叫貨單送出後，進度會出現在這裡。', '<a class="xc-btn" href="#/shop">去叫貨</a>'));
  }
  function orderCard(o, open) {
    var front = ORDER_FRONT[o.status];
    var stage = { '待確認': 0, '待出貨': 1, '已出貨': 2 }[o.status];
    var steps = [['已送出', o.createdAt], ['備貨中', o.confirmedAt], ['已出貨', o.shippedAt]];
    var track = o.status === '已取消'
      ? '<div class="xc-hint" style="margin:20px 0 16px;background:var(--xc-muted-soft);color:var(--xc-mute)">已取消，預扣貨款已退回' + (o.cancelReason ? '：' + esc(o.cancelReason) : '') + '</div>'
      : '<div class="of-track">' + steps.map(function (s, i) {
          var cls = i < stage ? ' is-done' : i === stage ? (stage === 2 ? ' is-done' : ' is-current') : '';
          return '<div class="of-track__s' + cls + '">' + s[0] + '<small>' + (s[1] && i <= stage ? fmt.md(s[1]) : '') + '</small></div>';
        }).join('') + '</div>';
    var holdTag = o.status === '已出貨' ? tagHtml('已扣款', 'plain') : o.status === '已取消' ? tagHtml('取消退回', 'muted') : tagHtml('預扣中', 'warn');
    var brief = o.items.slice(0, 2).map(function (l) { return l.name + ' ×' + l.qty; }).join('、') + (o.items.length > 2 ? ' 等 ' + o.items.length + ' 項' : '');
    var detail = open ? '<div class="of-order__detail"><ul class="of-items">' + o.items.map(function (l) {
      return '<li><span>' + esc(l.name) + '</span><span class="of-items__sub">' + fmt.money(l.subtotal) + '</span><span class="of-items__meta">' + fmt.money(l.unitPrice) + ' × ' + l.qty + '</span></li>';
    }).join('') + '</ul><dl class="of-sum" style="margin-top:12px">' +
      '<div><dt>本單計價</dt><dd>' + esc(o.pricing && o.pricing.label || '') + '</dd></div>' +
      '<div><dt>正品小計</dt><dd>' + fmt.money(o.mainSubtotal) + '</dd></div><div><dt>體驗品小計</dt><dd>' + fmt.money(o.trialSubtotal) + '</dd></div>' +
      orderShipRow(o) +
      (orderShip(o) && orderShip(o).charged ? '<div><dt>' + (o.status === '已出貨' ? '本次扣款' : o.status === '已取消' ? '已退回預扣' : '本次預扣') + '</dt><dd>' + fmt.money(o.holdAmount) + '</dd></div>' : '') +
      (o.returns && o.returns.length ? '<div><dt>退貨退回</dt><dd>' + fmt.money(o.returns.reduce(function (s, r) { return s + r.amount; }, 0)) + '</dd></div>' : '') +
      (o.shipTo ? '<div><dt>收件資料</dt><dd style="white-space:pre-line;font-family:var(--xc-font)">' + esc(fmt.shipTo(o.shipTo)) + '</dd></div>' : '') +
      (o.stockNote ? '<div><dt>當時庫存</dt><dd style="font-family:var(--xc-font)">' + esc(o.stockNote) + '</dd></div>' : '') + '</dl>' + noticesHtml({ orderId: o.id }) + '</div>' : '';
    /* 最新一則與這張單有關的通知（取消、調整、退回修改、物流單號…）不用展開也看得到 */
    var lastN = S.listMessages({ targetId: me() }).filter(function (m) { return m.orderId === o.id && m.result !== '已排程'; })[0];
    var latest = !open && lastN ? '<div class="of-order__news"><span class="xc-label">最新通知</span><span>' + esc(lastN.type) + '</span><span class="xc-fine">' + fmt.md(lastN.at) + '</span></div>' : '';
    return '<article class="of-card of-order' + (open ? ' is-focus' : '') + '" id="order-' + esc(o.id) + '">' +
      '<div class="of-order__head"><div><div class="of-order__no">' + esc(o.no) + '</div><div class="xc-meta">叫貨日期 ' + fmt.date(o.createdAt) + '</div></div>' + tagHtml(front, ORDER_TAG[front]) + '</div>' +
      track +
      '<div class="of-order__sum"><div class="of-order__brief">' + esc(brief) + '</div><div style="text-align:right;flex:none"><div class="of-mid">' + ui.money(o.netAmount) + '</div>' +
        (orderShip(o) ? '<div class="xc-fine of-order__ship">運費 ' + esc(shipValue(orderShip(o))) + (orderShip(o).fee && !orderShip(o).fromBalance ? '（另付）' : '') + '</div>' : '') + holdTag + '</div></div>' +
      '<div class="of-order__track"><span class="xc-meta">物流單號</span>' + (o.trackingNo
        ? '<span class="xc-row" style="gap:8px"><span class="xc-num">' + esc(o.trackingNo) + '</span><button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-act="copy" data-copy="' + esc(o.trackingNo) + '">' + ui.icon('copy') + '複製物流單號</button></span>'
        : '<span class="xc-fine">' + (o.status === '已取消' ? '—' : '出貨後顯示') + '</span>') + '</div>' +
      latest + detail +
      '<div class="of-order__acts">' +
        '<button type="button" class="xc-btn xc-btn--line xc-btn--sm" data-act="detail" data-order="' + esc(o.id) + '" aria-expanded="' + open + '">' + (open ? '收合明細' : '查看明細') + '</button>' +
        '<button type="button" class="xc-btn xc-btn--sm" data-act="reorder" data-order="' + esc(o.id) + '">' + icon('redo') + '照這張再叫一次</button>' +
        '<button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-act="img-order" data-order="' + esc(o.id) + '">' + icon('image') + '產出叫貨明細圖</button>' +
      '</div></article>';
  }

  /* ================================================================
   * 我的貨款
   * ================================================================ */
  function ledgerSigned(e) {
    if (e.type === '叫貨預扣') return { v: -e.amount, cls: 'of-hold' };
    if (e.type === '取消釋回') return { v: e.amount, cls: '' };
    if (e.type === '叫貨扣款' || e.type === '退款結清') return { v: -e.amount, cls: '' };
    return { v: e.book, cls: e.book > 0 ? 'of-plus' : '' };
  }
  function ledgerNote(e) {
    if (e.orderId) {
      var o = S.getOrder(e.orderId);
      var base = '叫貨單 ' + (o ? o.no : e.note || '') + (e.note && /修改數量/.test(e.note) ? '（修改數量）' : '');
      /* 運費從貨款扣：分列貨品與運費；只有運費的明細（修改數量跨越免運門檻）標示運費 */
      if (e.shipping && e.shipping === e.amount) return base + '・運費 ' + fmt.money(e.shipping) + (e.type === '取消釋回' && o && o.status !== '已取消' ? '（達免運門檻）' : '');
      if (e.shipping) return base + '・貨品 ' + fmt.money(e.amount - e.shipping) + '＋運費 ' + fmt.money(e.shipping);
      return base;
    }
    if (e.type === '入代') return '入代貨款';
    if (e.paymentId) return e.subtype === '重新入帳' ? '付款回報重新入帳（金額更正後）' : e.subtype === '沖正' ? '付款回報入帳更正' : '付款回報入帳';
    return e.reason || e.note || e.frontLabel;
  }
  function renderWallet(ctx) {
    var id = me(), qy = ctx.query;
    var b = S.getBalance(id);
    var all = S.listLedger(id);
    var basis = all.reduce(function (s, e) { return s + Math.max(0, e.book); }, 0);
    var used = Math.max(0, basis - b.book);
    var pct = basis ? Math.max(0, b.available) / basis : 0;
    /* 點進去的名單與數字同一口徑：可用貨款與帳面＝全部明細合計；預扣中＝目前預扣的叫貨單；已用＝使帳面減少的明細 */
    var mt = function (k, v) { return ' data-metric="' + k + '" data-metric-value="' + v + '"'; };
    var navAvail = navAttr('/wallet', { focus: 'ledger' }) + mt('available', b.available);
    var navHold = navAttr('/shipments', { status: '已送出,備貨中' }) + mt('hold', b.hold);
    var navUsed = navAttr('/wallet', { sign: 'out', focus: 'ledger' }) + mt('out', used);
    var ring = donut([
      { value: Math.max(0, b.available), color: 'var(--xc-blue)', label: '可用貨款', tip: fmt.money(b.available), nav: navAvail },
      { value: b.hold, color: 'var(--xc-warn)', label: '預扣中', tip: fmt.money(b.hold), nav: navHold },
      { value: used, color: '#E4E1DA', label: '已用', tip: fmt.money(used), nav: navUsed }
    ], 148, 14, '<div class="xc-fine">剩餘</div><div class="of-ring__center">' + Math.round(pct * 1000) / 10 + '<small style="font-size:12px">%</small></div>');
    var pays = S.listPayments({ agentId: id });
    var payHtml = pays.length ? pays.slice(0, 3).map(function (p) {
      var bar = p.status === '已入帳' ? 'of-pay__bar is-ok' : p.status === '已退回' ? 'of-pay__bar is-bad' : 'of-pay__bar';
      return '<div class="of-pay of-click" ' + navAttr('/topup', { view: p.id }) + '>' +
        '<div class="xc-row xc-row--between"><div><div>回報加值 <span class="xc-num">' + fmt.money(p.amount) + '</span></div>' +
        '<div class="xc-fine">' + fmt.date(p.paidAt) + ' 匯款' + (p.last5 ? '，末五碼 ' + esc(p.last5) : '') + '</div></div>' + tagHtml(PAY_FRONT[p.status], PAY_TAG[p.status]) + '</div>' +
        '<div class="' + bar + '"><i class="is-on"></i><i class="' + (p.status === '已入帳' || p.status === '已補件' ? 'is-on' : '') + '"></i></div>' +
        (p.status === '已退回' ? '<div class="xc-row xc-row--between" style="margin-top:10px"><span class="xc-error">' + esc(p.returnReason || '資料不完整') + '</span><button type="button" class="xc-btn xc-btn--sm" data-act="resubmit" data-pay="' + esc(p.id) + '">重新上傳</button></div>' : '') +
        (p.status === '已補件' ? '<div class="xc-fine" style="margin-top:8px">補件完成，改由 ' + fmt.date(p.resubmittedAt) + ' 的新回報處理' + (p.resubmittedStatus ? '（' + esc(PAY_FRONT[p.resubmittedStatus] || p.resubmittedStatus) + '）' : '') + '</div>' : '') +
        (p.status === '待核對' ? '<div class="xc-fine" style="margin-top:8px">星慈核對入帳後，可用貨款才會增加</div>' : '') +
      '</div>';
    }).join('') : '<div class="of-empty" style="padding:28px 20px"><div class="of-empty__title" style="font-size:15px">還沒有加值回報</div><div class="xc-fine">匯款後按「我要加值」回報，星慈核對後就會入帳。</div></div>';

    /* 走勢：帳面餘額（只取會改變帳面的明細） */
    var bookEntries = all.filter(function (e) { return e.book !== 0; });
    var t0 = bookEntries.length ? Date.parse(bookEntries[0].date.slice(0, 10)) : 0, tEnd = Date.parse(S.today());
    var pts = bookEntries.map(function (e) {
      return { x: Date.parse(e.date.slice(0, 10)), y: e.bookAfter, tip: fmt.date(e.date) + ' ' + e.frontLabel + '|帳面 ' + fmt.money(e.bookAfter),
        nav: e.orderId ? navAttr('/shipments', { id: e.orderId }) : navAttr('/wallet', { type: e.type }) };
    });
    var xt = [];
    if (pts.length) { var d0 = new Date(t0); var mm = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); while (mm.getTime() <= tEnd) { xt.push({ x: mm.getTime(), label: (mm.getMonth() + 1) + '月' }); mm = new Date(mm.getFullYear(), mm.getMonth() + 1, 1); } }
    var trend = pts.length ? lineChart(pts, { step: true, w: chartW(), h: chartW() < 500 ? 230 : 220, xMin: t0, xMax: tEnd, extendTo: tEnd, xTicks: xt, label: '帳面餘額走勢', yFmt: function (v) { return v >= 1000 ? Math.round(v / 1000) + 'k' : String(v); } }) : '';

    /* 明細篩選 */
    var group = qy.group || '', type = qy.type || '', sign = qy.sign || '';
    var rows = S.listLedger(id, { group: group || undefined, type: type || undefined }).filter(function (e) { return sign !== 'out' || e.book < 0; }).reverse();
    var ls = rows.reduce(function (a, e) { a.book += e.book; a.hold += e.hold; a.amount += Math.abs(e.amount); if (e.book < 0) a.out += -e.book; return a; }, { book: 0, hold: 0, amount: 0, out: 0 });
    var listSum = '<p class="xc-meta of-listsum" style="margin:0 0 12px" data-list-count="' + rows.length + '" data-list-book="' + ls.book + '" data-list-hold="' + ls.hold + '" data-list-available="' + (ls.book - ls.hold) + '" data-list-amount="' + ls.amount + '" data-list-out="' + ls.out + '">' +
      rows.length + ' 筆' + (group || type || sign ? (sign === 'out' ? '，帳面減少合計 ' + fmt.money(ls.out) : '，金額合計 ' + fmt.money(ls.amount)) : '，合計帳面 ' + fmt.money(ls.book) + '、預扣中 ' + fmt.money(ls.hold) + '、可用 ' + fmt.money(ls.book - ls.hold)) + '</p>';
    var typeLabel = type ? (PR.LEDGER_TYPES[type] ? PR.LEDGER_TYPES[type].front : type) : '';
    var groups = [['', '全部'], ['加值', '加值'], ['扣款', '扣款'], ['調整', '調整']];
    var ledger = rows.length ? '<ul class="of-ledger">' + rows.map(function (e) {
      var s = ledgerSigned(e);
      return '<li ' + (e.orderId ? navAttr('/shipments', { id: e.orderId }) : e.paymentId ? navAttr('/topup', { view: e.paymentId }) : '') + '>' +
        '<div class="of-ledger__top">' + fmt.date(e.date) + tagHtml(e.frontLabel, LEDGER_TAG[e.frontLabel] || 'muted') + '</div>' +
        '<div class="of-ledger__amt ' + s.cls + '">' + fmt.signed(s.v) + '</div>' +
        '<div class="of-ledger__note">' + esc(ledgerNote(e)) + '</div>' +
        '<div class="of-ledger__after">可用 ' + fmt.num(e.availableAfter) + '</div></li>';
    }).join('') + '</ul>' : '<div class="of-empty" style="padding:32px 20px"><div class="of-empty__title" style="font-size:15px">這個篩選沒有明細</div><div class="xc-fine">切回「全部」可看到所有貨款進出。</div></div>';

    return head('我的貨款', '可用貨款＝帳面餘額－預扣中') +
      '<div class="of-wal">' +
        '<section class="of-card of-pad">' +
          '<div class="of-ring">' + ring + '<ul class="of-legend">' +
            '<li ' + navAvail + '><i style="background:var(--xc-blue)"></i><span>可用貨款</span><span class="xc-num">' + Math.round(Math.max(0, b.available) / (basis || 1) * 100) + '%</span></li>' +
            '<li ' + navHold + '><i style="background:var(--xc-warn)"></i><span>預扣中</span><span class="xc-num">' + Math.round(b.hold / (basis || 1) * 100) + '%</span></li>' +
            '<li ' + navUsed + '><i style="background:#E4E1DA"></i><span>已用</span><span class="xc-num">' + Math.round(used / (basis || 1) * 100) + '%</span></li>' +
            '<li class="xc-fine" style="grid-template-columns:1fr">以入代金額加累計加值為總量</li></ul></div>' +
          '<div class="of-trio">' +
            '<div ' + navAvail + '><div class="xc-label">可用貨款</div><div class="of-trio__v">' + money(b.available, 'w-avail') + '</div></div>' +
            '<div ' + navHold + '><div class="xc-label">預扣中</div><div class="of-trio__v">' + money(b.hold, 'w-hold') + '</div></div>' +
            '<div ' + navAttr('/wallet', { focus: 'ledger' }) + mt('book', b.book) + '><div class="xc-label">帳面餘額</div><div class="of-trio__v">' + money(b.book, 'w-book') + '</div></div>' +
          '</div>' +
          '<div class="of-acts2"><a class="xc-btn" href="#/topup">' + icon('plus') + '我要加值</a><a class="xc-btn xc-btn--line" href="#/shop">' + ui.icon('cart') + '去叫貨</a></div>' +
        '</section>' +
        '<div class="xc-stack" style="gap:0">' +
          '<div class="of-sec__head"><h2 class="of-sec__title">加值回報進度</h2><span class="xc-meta">' + pays.filter(function (p) { return p.status === '待核對'; }).length + ' 筆處理中</span></div>' +
          '<section class="of-card">' + payHtml + '</section>' +
          '<div class="of-sec__head" style="margin-top:32px"><h2 class="of-sec__title">累計</h2><span class="xc-meta">自 ' + fmt.date(agent().entryDate) + ' 入代起</span></div>' +
          '<section class="of-card"><ul class="of-kvlist">' +
            '<li class="of-chev" ' + navAttr('/wallet', { type: '入代' }) + mt('amount', b.entryAmount) + '><span class="xc-meta">入代金額</span>' + ui.money(b.entryAmount) + '</li>' +
            '<li class="of-chev" ' + navAttr('/wallet', { type: '補貨加值' }) + mt('amount', b.totalTopUp) + '><span class="xc-meta">累計加值</span>' + ui.money(b.totalTopUp) + '</li>' +
            '<li class="of-chev" ' + navAttr('/wallet', { type: '叫貨扣款' }) + mt('amount', b.totalDeducted) + '><span class="xc-meta">累計叫貨扣款</span>' + ui.money(b.totalDeducted) + '</li>' +
          '</ul></section>' +
        '</div>' +
        '<section class="of-wal__full">' +
          '<div class="of-sec__head"><h2 class="of-sec__title">餘額走勢</h2><span class="xc-meta">帳面餘額，點節點看明細</span></div>' +
          '<div class="of-card">' + (trend || '<div class="of-empty">還沒有貨款進出</div>') + '</div>' +
        '</section>' +
        '<section class="of-wal__full" id="ledger">' +
          '<div class="of-sec__head"><h2 class="of-sec__title">貨款明細</h2><button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-act="statement">' + icon('image') + '下載月結對帳圖</button></div>' +
          '<div class="of-filters">' + groups.map(function (g) {
            return '<button type="button" class="xc-chip' + (!type && !sign && group === g[0] ? ' is-active' : '') + '" data-act="setq" data-q=\'' + JSON.stringify({ group: g[0] || null, type: null, sign: null, focus: null }) + '\'>' + g[1] + '</button>';
          }).join('') + (type ? '<button type="button" class="xc-chip is-active" data-act="setq" data-q=\'' + JSON.stringify({ type: null }) + '\'>類型：' + esc(typeLabel) + ' <span class="xc-chip__x">×</span></button>' : '') +
            (sign === 'out' ? '<button type="button" class="xc-chip is-active" data-act="setq" data-q=\'' + JSON.stringify({ sign: null }) + '\'>帳面減少 <span class="xc-chip__x">×</span></button>' : '') + '</div>' +
          listSum + '<div class="of-card">' + ledger + '</div>' +
        '</section>' +
      '</div>';
  }

  /* ================================================================
   * 回報加值付款
   * ================================================================ */
  var draft = null;
  function resetDraft(q) {
    var opts = S.getSettings().receiving.topUpOptions || [];
    var amt = q && q.amount ? Number(q.amount) : (opts[0] || 10000);
    draft = { agent: me(), amount: amt, custom: opts.indexOf(amt) < 0, paidAt: S.today(), last5: '', note: '', screenshot: null, shotName: '', resubmitOf: null, errors: {} };
    if (q && q.resubmit) {
      var p = S.listPayments({ agentId: me() }).filter(function (x) { return x.id === q.resubmit; })[0];
      /* 只有「需補資料」（已退回）的回報可以重新上傳；已補件的不再帶入 */
      if (p && p.status === '已退回') { draft.amount = p.amount; draft.custom = opts.indexOf(p.amount) < 0; draft.paidAt = p.paidAt; draft.last5 = p.last5 || ''; draft.resubmitOf = p.id; draft.returnReason = p.returnReason; }
    }
  }
  function payStatus(p) {
    var st = p.status;
    var steps = st === '已退回'
      ? '<span class="is-on">已回報</span><span class="is-bad">需補資料</span>'
      : '<span class="is-on">已回報</span><span class="' + (st === '已入帳' ? 'is-on' : 'is-cur') + '">' + (st === '已入帳' ? '已入帳' : '待核對') + '</span>';
    var nextP = p.resubmittedBy ? S.listPayments({ agentId: me() }).filter(function (x) { return x.id === p.resubmittedBy; })[0] : null;
    if (st === '已補件') steps = '<span class="is-on">已回報</span><span class="is-on">已補件</span>';
    var title = st === '待核對' ? '已回報，待核對' : st === '已入帳' ? '已入帳' : st === '已更正' ? '入帳已更正' : st === '已補件' ? '已補件' : '需補資料';
    var desc = st === '待核對' ? '星慈核對入帳後會通知妳，可用貨款才會增加。' : st === '已入帳' ? (p.recreditedAt ? '已依正確金額重新入帳，可以去叫貨了。' : '加值已入帳，可以去叫貨了。')
      : st === '已更正' ? '星慈更正了這筆入帳金額' + (p.correctTo ? '，會以正確金額 ' + fmt.money(p.correctTo) + ' 重新入帳' : '') + '；明細可在「我的貨款」查看。'
      : st === '已補件' ? '補件完成，這筆回報已結案，改由新的回報處理。' : '星慈這邊還對不上：' + (p.returnReason || '資料不完整') + '。請重新上傳。';
    return '<section class="of-card of-status">' +
      '<div class="of-done__seal" style="margin-bottom:0;' + (st === '已退回' ? 'color:var(--xc-danger);box-shadow:inset 0 0 0 1px rgba(178,58,58,.35)' : '') + '">' + (st === '已退回' ? '<span style="font:600 28px var(--xc-serif)">!</span>' : ui.icon('check')) + '</div>' +
      '<h2 class="of-status__title">' + title + '</h2><p class="xc-meta" style="margin:0">' + esc(desc) + '</p>' +
      '<div class="of-status__steps">' + steps + '</div>' +
      '<dl class="xc-kv"><dt>回報金額</dt><dd class="xc-num">' + fmt.money(p.amount) + '</dd>' +
        (p.creditedAmount ? '<dt>入帳金額</dt><dd class="xc-num">' + fmt.money(p.creditedAmount) + '</dd>' : '') +
        '<dt>匯款日期</dt><dd class="xc-num">' + fmt.date(p.paidAt) + '</dd>' +
        '<dt>帳號末五碼</dt><dd class="xc-num">' + esc(p.last5 || '—') + '</dd>' +
        '<dt>回報時間</dt><dd class="xc-num">' + fmt.datetime(p.reportedAt) + '</dd></dl>' +
      (p.screenshot && (/^data:image\//.test(p.screenshot) || (XC.blobs && XC.blobs.isRef(p.screenshot))) ? '<img ' + (XC.blobs && XC.blobs.isRef(p.screenshot) ? 'data-blob-src="' + esc(p.screenshot) + '"' + (XC.blobs.url(p.screenshot) ? ' src="' + esc(XC.blobs.url(p.screenshot)) + '"' : '') : 'src="' + p.screenshot + '"') + ' alt="匯款截圖" style="max-height:200px;width:auto;margin:20px auto 0;border-radius:10px;box-shadow:var(--xc-shadow-1)">' : '') +
      (st === '已更正' ? '<p class="xc-meta" style="margin:16px 0 0">這筆入帳已由星慈更正：' + esc(p.correctReason || '') + '，貨款已同步調整。</p>' : '') +
      (p.recreditedAt ? '<p class="xc-meta" style="margin:16px 0 0">原入帳 ' + fmt.money(p.correctedFrom) + ' 已更正，' + fmt.date(p.recreditedAt) + ' 以 ' + fmt.money(p.creditedAmount) + ' 重新入帳。</p>' : '') +
      (nextP ? '<p class="xc-meta" style="margin:16px 0 0">新的回報：' + fmt.datetime(nextP.reportedAt) + ' 送出，目前' + esc(PAY_FRONT[nextP.status] || nextP.status) + '。<a href="' + esc(nav.href('/topup', { view: nextP.id })) + '">查看新的回報</a></p>' : '') +
      noticesHtml({ paymentId: p.id, closed: st === '已補件' }) +
      '<div class="xc-row" style="justify-content:center;margin-top:24px">' +
        (st === '已退回' ? '<button type="button" class="xc-btn" data-act="resubmit" data-pay="' + esc(p.id) + '">' + icon('upload') + '重新上傳</button>' : '') +
        (st === '已入帳' ? '<a class="xc-btn" href="#/shop">去叫貨</a>' : '') +
        '<a class="xc-btn xc-btn--line" ' + navAttr('/wallet') + ' href="#/wallet">回到我的貨款</a></div>' +
    '</section>';
  }
  function renderTopup(ctx) {
    var qy = ctx.query;
    if (qy.view) {
      var p = S.listPayments({ agentId: me() }).filter(function (x) { return x.id === qy.view; })[0];
      return head('回報加值付款') + (p ? payStatus(p) : empty('找不到這筆回報', '到「我的貨款」查看加值回報進度。', '<a class="xc-btn" href="#/wallet">我的貨款</a>'));
    }
    if (!draft || draft.agent !== me() || qy.resubmit && draft.resubmitOf !== qy.resubmit || qy.amount && !draft.touched && Number(qy.amount) !== draft.amount) resetDraft(qy);
    var st = S.getSettings(), rc = st.receiving, opts = rc.topUpOptions || [];
    var hasBank = !!(rc.bankName && rc.accountNo);
    var er = draft.errors;
    var amounts = opts.map(function (v) {
      return '<button type="button" class="of-amount' + (!draft.custom && draft.amount === v ? ' is-active' : '') + '" data-act="amt" data-v="' + v + '"><small>加值</small><b>' + fmt.num(v) + '</b></button>';
    }).join('') + '<button type="button" class="of-amount' + (draft.custom ? ' is-active' : '') + '" data-act="amt" data-v="custom"><small>金額</small><b style="font-family:var(--xc-font);font-size:15px">自訂金額</b></button>';
    var b = S.getBalance(me());
    var pays = S.listPayments({ agentId: me() });
    var bank = '<section class="of-card of-bank BANKCLS"><div class="xc-row xc-row--between"><h2 class="of-sec__title">收款帳戶</h2>' +
          '<button type="button" class="xc-btn xc-btn--line xc-btn--sm" data-act="copy" data-copy="' + esc(rc.accountNo || '') + '"' + (hasBank ? '' : off('收款帳戶尚未設定，按下方「通知星慈我要補貨加值」取得帳戶')) + '>' + ui.icon('copy') + '複製帳號</button></div>' +
          (hasBank ? '<dl class="xc-kv"><dt>銀行</dt><dd>' + esc(rc.bankName) + '</dd><dt>戶名</dt><dd>' + esc(rc.accountName) + '</dd><dt>帳號</dt><dd class="xc-num">' + esc(rc.accountNo) + '</dd></dl>'
            : '<p class="xc-meta" style="margin:12px 0 0">收款帳戶尚未設定。可先按「通知星慈我要補貨加值」，星慈會把帳戶傳給你。</p><button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" style="margin-top:8px;padding:0" data-act="notify" data-short="0">通知星慈我要補貨加值</button>') +
        '</section>';
    return head('回報加值付款', '匯款後填寫回報，星慈核對入帳後可用貨款會增加') +
      '<div class="of-topup"><div class="xc-stack" style="gap:24px">' +
        (draft.resubmitOf ? '<div class="of-banner">' + '<span>!</span><div>重新上傳：' + esc(draft.returnReason || '請補齊匯款資料') + '</div></div>' : '') +
        '<section class="of-card of-pad"><h2 class="of-sec__title" style="margin-bottom:12px">選擇金額</h2><div class="of-amounts">' + amounts + '</div>' +
          '<p class="xc-fine" style="margin:12px 0 0">目前可用貨款 ' + fmt.money(b.available) + '，補貨單次滿 ' + fmt.num(st.replenishRules[agent().orderTier].threshold) + ' 可維持級別價</p></section>' +
        bank.replace('BANKCLS', 'of-only-m') +
        '<section class="of-card of-pad"><h2 class="of-sec__title" style="margin-bottom:16px">填寫匯款資料</h2><div class="of-form">' +
          '<div class="xc-field"><label class="xc-label" for="tp-amount">匯款金額<span class="of-req">*</span></label><input id="tp-amount" class="xc-input xc-num" inputmode="numeric" data-draft="amount" value="' + (draft.amount || '') + '" placeholder="例：10000">' + (er.amount ? '<span class="xc-error">' + esc(er.amount) + '</span>' : '') + '</div>' +
          '<div class="of-form__2">' +
            '<div class="xc-field"><label class="xc-label" for="tp-date">匯款日期<span class="of-req">*</span></label><input id="tp-date" type="date" class="xc-input xc-num" data-draft="paidAt" value="' + esc(draft.paidAt) + '" max="' + S.today() + '">' + (er.paidAt ? '<span class="xc-error">' + esc(er.paidAt) + '</span>' : '') + '</div>' +
            '<div class="xc-field"><label class="xc-label" for="tp-last5">帳號末五碼<span class="of-req">*</span></label><input id="tp-last5" class="xc-input xc-num" inputmode="numeric" maxlength="5" data-draft="last5" value="' + esc(draft.last5) + '" placeholder="12345">' + (er.last5 ? '<span class="xc-error">' + esc(er.last5) + '</span>' : '') + '</div>' +
          '</div>' +
          '<div class="xc-field"><span class="xc-label">匯款截圖<span class="of-req">*</span></span><label class="of-upload" data-upload>' +
            (draft.screenshot ? '<div><img src="' + draft.screenshot + '" alt="匯款截圖預覽"><span class="xc-fine">' + esc(draft.shotName) + '，點一下可重新選擇</span></div>' : '<div>' + icon('upload') + '上傳截圖<br><span class="xc-fine">支援 JPG、PNG，從相簿選擇</span></div>') +
            '<input type="file" accept="image/*" data-shot aria-label="上傳截圖"></label>' + (er.screenshot ? '<span class="xc-error">' + esc(er.screenshot) + '</span>' : '') + '</div>' +
          '<div class="xc-field"><label class="xc-label" for="tp-note">備註</label><input id="tp-note" class="xc-input" data-draft="note" value="' + esc(draft.note) + '" placeholder="選填"></div>' +
          '<button type="button" class="xc-btn xc-btn--lg xc-btn--block" data-act="report">送出付款回報</button>' +
        '</div></section>' +
      '</div>' +
      '<aside class="xc-stack" style="gap:24px">' +
        bank.replace('BANKCLS', 'of-only-d') +
        '<section><div class="of-sec__head"><h2 class="of-sec__title">回報紀錄</h2></div><div class="of-card">' + (pays.length ? '<ul class="of-ledger">' + pays.map(function (p) {
          return '<li ' + navAttr('/topup', { view: p.id }) + '><div class="of-ledger__top">' + fmt.date(p.paidAt) + tagHtml(PAY_FRONT[p.status], PAY_TAG[p.status]) + '</div><div class="of-ledger__amt">' + fmt.num(p.amount) + '</div>' +
            '<div class="of-ledger__note">' + (p.status === '已退回' ? esc(p.returnReason || '') : '末五碼 ' + esc(p.last5 || '—')) + '</div><div class="of-ledger__after">' + fmt.md(p.reportedAt) + ' 回報</div></li>';
        }).join('') + '</ul>' : '<div class="of-empty" style="padding:28px 20px"><div class="xc-fine">還沒有回報紀錄</div></div>') + '</div></section>' +
      '</aside></div>';
  }
  function validateDraft() {
    var e = {};
    if (!(Number(draft.amount) > 0)) e.amount = '請填寫匯款金額';
    if (!draft.paidAt) e.paidAt = '請選擇匯款日期'; else if (draft.paidAt > S.today()) e.paidAt = '匯款日期不可晚於今天';
    if (!/^\d{5}$/.test(draft.last5)) e.last5 = '請填寫 5 位數字';
    if (!draft.screenshot) e.screenshot = '請上傳匯款截圖';
    draft.errors = e;
    return !Object.keys(e).length;
  }
  function submitReport() {
    if (!validateDraft()) { soft(); ui.toast('請補齊標示的欄位', { type: 'error' }); return; }
    var input = { amount: Number(draft.amount), paidAt: draft.paidAt, last5: draft.last5, screenshot: draft.screenshot, note: draft.note, resubmitOf: draft.resubmitOf };
    var notices = S.previewNotices('payment.report', me(), input);
    XC.line.notice({ title: '送出付款回報前，確認通知內容', notices: notices, confirmLabel: '確認送出回報',
      summary: '<div class="xc-row xc-row--between" style="margin-bottom:14px"><span class="xc-meta">回報加值</span><span class="of-mid">' + ui.money(input.amount) + '</span></div>' }).then(function (ok) {
      if (!ok) return;
      /* 截圖先存入照片空間並確認成功，主狀態只存參照；存不進去就擋下，不送出回報 */
      var shot = XC.blobs ? XC.blobs.put(input.screenshot, { kind: 'screenshot', name: draft.shotName }) : Promise.resolve(input.screenshot);
      shot.then(function (ref) {
        input.screenshot = ref;
        var p = ui.act(function () { return S.reportPayment(me(), input); }, '已送出付款回報');
        if (!p) { if (XC.blobs) XC.blobs.remove(ref); return; }
        S.whenSaved().then(function (saved) {
          draft = null;
          nav.go('/topup', { view: (saved && saved.id) || p.id });
        }, function () { /* 已顯示「這次的變更沒有存入」，回報草稿保留 */ });
      }, function (err) { ui.toast((err && err.message) || '匯款截圖沒有存入，請再試一次', { type: 'error', duration: 5000 }); });
    });
  }
  function readShot(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) { draft.errors.screenshot = '請選擇圖片檔'; soft(); return; }
    var fr = new FileReader();
    fr.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1000, sc = Math.min(1, max / Math.max(img.width, img.height));
        var cv = document.createElement('canvas'); cv.width = Math.round(img.width * sc); cv.height = Math.round(img.height * sc);
        cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
        draft.screenshot = cv.toDataURL('image/jpeg', 0.72); draft.shotName = file.name; delete draft.errors.screenshot;
        soft();
      };
      img.onerror = function () { draft.errors.screenshot = '這張圖片無法讀取，請換一張'; soft(); };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  }

  /* ================================================================
   * 叫貨總覽
   * ================================================================ */
  var GREYS = ['#16181D', '#3A3D45', '#6B6E76', '#9A9CA2', '#C9C7C1', '#E4E1DA'];
  function periodBar(path, qy, options, defKey) {
    var cur = qy.period || defKey;
    var seg = '<div class="xc-segment" role="tablist">' + options.map(function (o) {
      return '<button type="button" role="tab" class="' + (cur === o[0] ? 'is-active' : '') + '" data-act="setq" data-q=\'' + JSON.stringify({ period: o[0] === defKey ? null : o[0] }) + '\'>' + o[1] + '</button>';
    }).join('') + '</div>';
    return { cur: cur, html: seg };
  }
  function renderOverview(ctx) {
    var qy = ctx.query, t = S.today();
    var pb = periodBar('/overview', qy, [['今年', '今年'], ['去年', '去年'], ['自訂', '自訂區間']], '今年');
    var from = qy.from || t.slice(0, 4) + '-01-01', to = qy.to || t;
    var sum = pb.cur === '自訂' ? S.orderSummary(me(), { from: from, to: to }) : S.orderSummary(me(), { period: pb.cur });
    /* 叫貨總覽排除已取消：點進出貨進度一律帶 status＝已送出、備貨中、已出貨，與卡片同一口徑 */
    var r = sum.range, rq = { from: r.from, to: r.to, status: '已送出,備貨中,已出貨' };
    var mt = function (k, v) { return ' data-metric="' + k + '" data-metric-value="' + v + '"'; };
    var custom = pb.cur === '自訂' ? '<div class="of-range"><input type="date" class="xc-input" data-range="from" value="' + esc(from) + '" max="' + t + '" aria-label="開始日期"><span class="xc-meta">至</span><input type="date" class="xc-input" data-range="to" value="' + esc(to) + '" max="' + t + '" aria-label="結束日期"></div>' : '';
    var hero = '<section class="of-card of-hero">' +
      '<a class="of-hero__main" ' + navAttr('/shipments', rq) + mt('amount', sum.amount) + ' style="text-decoration:none"><div class="xc-label of-chev" style="display:inline-block">累計叫貨金額</div><div class="of-big xc-blue" style="margin-top:6px">' + money(sum.amount, 'ov-amt') + '</div></a>' +
      '<div class="of-trio">' +
        '<div ' + navAttr('/shipments', rq) + mt('count', sum.count) + '><div class="xc-label">叫貨次數</div><div class="of-trio__v"><span data-count="' + sum.count + '" data-count-key="ov-cnt">' + sum.count + '</span> <small class="xc-fine">次</small></div></div>' +
        '<div ' + navAttr('/shipments', rq) + mt('qty', sum.qty) + '><div class="xc-label">叫貨總數量</div><div class="of-trio__v"><span data-count="' + sum.qty + '" data-count-key="ov-qty">' + sum.qty + '</span> <small class="xc-fine">件</small></div></div>' +
        '<div ' + navAttr('/shipments', rq) + '><div class="xc-label">平均間隔天數</div><div class="of-trio__v">' + (sum.avgInterval === null ? '—' : '<span data-count="' + sum.avgInterval + '" data-count-key="ov-int">' + sum.avgInterval + '</span> <small class="xc-fine">天</small>') + '</div></div>' +
      '</div></section>';
    var curve = '';
    if (sum.count) {
      var pts = sum.monthly.map(function (m, i) {
        var last = m.ym.slice(0, 7) + '-' + String(new Date(+m.ym.slice(0, 4), +m.ym.slice(5, 7), 0).getDate()).padStart(2, '0');
        return { x: i, y: m.amount, tip: (+m.ym.slice(5, 7)) + '月　' + fmt.money(m.amount) + '|' + m.count + ' 次叫貨', nav: navAttr('/shipments', { from: m.ym + '-01', to: last, status: rq.status }) + mt('amount', m.amount), dot: m.count > 0, big: m.count > 0 };
      });
      var xt = sum.monthly.map(function (m, i) { return { x: i, label: String(+m.ym.slice(5, 7)) }; }).filter(function (x, i, arr) { return arr.length <= 12 || i % 2 === 0; });
      curve = lineChart(pts, { w: chartW(), h: chartW() < 500 ? 240 : 240, xTicks: xt, area: true, color: 'var(--xc-blue)', dots: false, label: '每月叫貨金額', yFmt: function (v) { return v >= 1000 ? Math.round(v / 1000) + 'k' : String(v); } });
    }
    var top = sum.byProduct.slice(0, 5), rest = sum.byProduct.slice(5);
    var segs = top.map(function (p, i) { return { value: p.amount, color: GREYS[i], label: p.name, tip: fmt.money(p.amount) + '，' + fmt.pct(p.share), nav: navAttr('/shipments', Object.assign({ product: p.productId }, rq)) + mt('product-amount', p.amount), pid: p.productId, share: p.share }; });
    if (rest.length) { var ra = rest.reduce(function (s, p) { return s + p.amount; }, 0); segs.push({ value: ra, color: GREYS[5], label: '其他 ' + rest.length + ' 項', tip: fmt.money(ra), nav: navAttr('/shipments', Object.assign({ product: rest.map(function (p) { return p.productId; }).join(',') }, rq)) + mt('product-amount', ra), share: sum.amount ? ra / sum.amount : 0 }); }
    var mix = sum.count ? '<div class="of-donut">' + donut(segs, 168, 22, '<div class="xc-fine">共</div><div class="of-ring__center" style="font-size:22px">' + sum.byProduct.length + '<small style="font-size:12px"> 項</small></div>') +
      '<ul class="of-legend">' + segs.map(function (s) { return '<li ' + s.nav + '><i style="background:' + s.color + '"></i><span class="xc-truncate">' + esc(s.label) + '</span><span class="xc-num">' + fmt.pct(s.share) + '</span></li>'; }).join('') + '</ul></div>' : '';
    var none = empty('這段期間沒有叫貨', pb.cur === '去年' ? '去年還沒有叫貨紀錄，切回「今年」看看。' : '換個期間看看，或現在去叫貨。', '<a class="xc-btn" href="#/shop">去叫貨</a>');
    return head('我的叫貨總覽', '') +
      '<div class="of-period">' + pb.html + custom + '<span class="of-range-text">' + fmt.date(r.from) + ' – ' + fmt.date(r.to) + '</span></div>' +
      (sum.count ? '<div class="of-ov">' + hero +
        '<section><div class="of-sec__head"><h2 class="of-sec__title">品項占比</h2><span class="xc-meta">依叫貨金額</span></div><div class="of-card">' + mix + '</div></section>' +
        '<section class="of-ov__full"><div class="of-sec__head"><h2 class="of-sec__title">叫貨曲線</h2><span class="xc-meta">每月叫貨金額，點月份看叫貨單</span></div><div class="of-card">' + curve + '</div></section>' +
      '</div>' : hero.replace('of-card of-hero', 'of-card of-hero') + '<div style="margin-top:20px">' + none + '</div>');
  }

  /* ================================================================
   * 銷售情況
   * ================================================================ */
  function renderSales(ctx) {
    var qy = ctx.query;
    var pb = periodBar('/sales', qy, [['30', '近 30 天'], ['90', '近 90 天'], ['今年', '今年']], '今年');
    var opt = pb.cur === '今年' ? { period: '今年' } : { days: Number(pb.cur) };
    var sp = S.salesPace(me(), opt);
    var cat = qy.cat || '正品';
    var rows = sp.rows.filter(function (x) { return x.category === cat; });
    var maxPer = Math.max.apply(null, rows.map(function (x) { return x.perDay; }).concat([0.0001]));
    var t = S.today();
    var sugg = sp.suggestedDate;
    var dd = sugg ? dayDiff(t, sugg) : null;
    var reason = !sugg ? '還沒有出貨紀錄，第一張叫貨單出貨後會開始推估。'
      : sp.suggestedReason === 'stock' ? '依盤點庫存推估，主要品項賣完前 ' + sp.remindBeforeDays + ' 天叫貨'
      : '依叫貨規律：上次出貨 ' + fmt.date(sp.lastShippedAt) + ' 後 ' + sp.intervalDays + ' 天' + (dd === 0 ? '，已到建議叫貨時間' : '');
    var list = rows.length ? '<ul class="of-pace">' + rows.map(function (x) {
      return '<li ' + navAttr('/shipments', { product: x.productId }) + '>' +
        '<div><div>' + esc(x.name) + '</div><div class="of-pace__nums" style="margin-top:4px">' +
          '<span>消化速度 每月約 <b>' + (Math.round(x.perMonth) || x.perMonth) + '</b> 件</span>' +
          '<span>手上 ' + (x.onHand === null ? '<b>—</b>' : '約 <b>' + x.onHand + '</b> 件') + '</span>' +
          '<span>預估可賣 ' + (x.daysLeft === null ? '<b>—</b>' : '<b>' + x.daysLeft + '</b> 天') + '</span></div></div>' +
        '<div>' + tagHtml(x.status, { '即將賣完': 'danger', '需留意': 'warn', '充足': 'ok', '未盤點': 'muted', '暫無消化': 'muted' }[x.status]) + '</div>' +
        '<div class="of-pace__bar"><i style="width:' + (x.perDay / maxPer * 100).toFixed(1) + '%"></i></div></li>';
    }).join('') + '</ul>' : '<div class="of-empty" style="padding:32px 20px"><div class="of-empty__title" style="font-size:15px">這段期間沒有出貨的' + cat + '</div><div class="xc-fine">換個期間看看。消化速度以已出貨的叫貨數量推估。</div></div>';
    return head('我的銷售情況', '以叫貨出貨數量推估消化速度；盤點庫存後，可賣天數會更準') +
      '<div class="of-period">' + pb.html + '<span class="of-range-text">' + (sp.span ? fmt.date(sp.range.from) + ' – ' + fmt.date(sp.range.to) : '') + '</span></div>' +
      '<section class="of-card of-suggest"><div><div class="xc-label">下次建議叫貨日</div>' +
        '<div class="of-suggest__date xc-blue" style="margin-top:6px">' + (sugg ? fmt.date(sugg) : '—') + '</div>' +
        '<div class="xc-meta" style="margin-top:6px">' + (sugg ? '<span class="xc-num">' + fmt.days(dd) + '</span>　' : '') + esc(reason) + '</div></div>' +
        '<div class="xc-row"><button type="button" class="xc-btn xc-btn--line" data-act="count">盤點庫存</button><a class="xc-btn" href="#/shop">' + ui.icon('cart') + '現在去叫貨</a></div></section>' +
      '<section class="of-sec"><div class="of-sec__head"><h2 class="of-sec__title">各品項消化速度</h2><span class="xc-meta">' + (sp.countedAt ? '盤點日 ' + fmt.date(sp.countedAt) : '尚未盤點') + '</span></div>' +
        '<div class="xc-tabs of-tabs">' + ['正品', '體驗品'].map(function (c) {
          return '<a class="xc-tabs__item' + (cat === c ? ' is-active' : '') + '" href="' + esc(nav.href('/sales', Object.assign({}, qy, { cat: c === '正品' ? null : c }))) + '">' + c + '<span class="xc-num">' + sp.rows.filter(function (x) { return x.category === c; }).length + '</span></a>';
        }).join('') + '</div>' +
        '<div class="of-card">' + list + '</div></section>';
  }
  function countDialog() {
    var sp = S.salesPace(me(), { period: '今年' });
    var ids = sp.rows.map(function (x) { return x.productId; });
    var prods = S.orderableProducts(agent().orderTier).filter(function (p) { return p.category === '正品'; });
    prods.forEach(function (p) { if (ids.indexOf(p.id) < 0) ids.push(p.id); });
    var cur = {}; sp.rows.forEach(function (x) { if (x.counted !== null) cur[x.productId] = x.counted; });
    var md = ui.modal({
      title: '盤點庫存',
      body: '<p class="xc-meta" style="margin:0 0 8px">填寫目前手上的數量，空白代表不盤點此品項。</p><div class="of-count-grid">' + ids.map(function (pid) {
        var p = S.getProduct(pid); if (!p) return '';
        return '<label class="of-count-row"><span>' + esc(p.name) + (p.category === '體驗品' ? ' <span class="xc-fine">體驗品</span>' : '') + '</span><input class="xc-input" type="number" min="0" inputmode="numeric" data-count-pid="' + pid + '" value="' + (cur[pid] !== undefined ? cur[pid] : '') + '" placeholder="—"></label>';
      }).join('') + '</div>',
      foot: [{ label: '返回', variant: 'ghost' }, { label: '儲存盤點', onClick: function (close) {
        var counts = {}; var bad = false;
        md.body.querySelectorAll('[data-count-pid]').forEach(function (i) { if (i.value !== '') { var v = Number(i.value); if (!(v >= 0)) bad = true; counts[i.getAttribute('data-count-pid')] = v; } });
        if (bad) return ui.toast('數量需為 0 以上的數字', { type: 'error' });
        if (!Object.keys(counts).length) return ui.toast('至少填寫一個品項', { type: 'error' });
        if (ui.act(function () { return S.setStockCount(me(), counts); }, '已儲存盤點')) close();
      } }]
    });
  }

  /* ================================================================
   * 事件委派
   * ================================================================ */
  document.addEventListener('click', function (e) {
    /* 停用中的按鈕：按下顯示原因（不會沒有反應） */
    var offBtn = e.target.closest('[aria-disabled="true"][data-why]');
    if (offBtn) { e.preventDefault(); ui.toast(offBtn.getAttribute('data-why')); ui.shake(offBtn); return; }
    var stepBtn = e.target.closest('.of-step button[data-d]');
    if (stepBtn) {
      var st = stepBtn.closest('.of-step'); var pid = st.getAttribute('data-pid');
      setQty(pid, (cart().items[pid] || 0) + Number(stepBtn.getAttribute('data-d')));
      return;
    }
    if (menu.classList.contains('is-open') && !e.target.closest('.of-menu') && !e.target.closest('[data-act="menu"]')) closeMenu();
    var el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
    var act = el.getAttribute('data-act');
    switch (act) {
      case 'menu': menu.classList.contains('is-open') ? closeMenu() : openMenu(); break;
      case 'close-menu': closeMenu(); break;
      case 'switch': closeMenu(); switchDialog(); break;
      case 'logout': closeMenu(); setSignedIn(false); ui._numCache = {}; nav.go('/login'); break;
      case 'as-toggle': var box = el.closest('.of-login__as'); box.classList.toggle('is-open'); el.setAttribute('aria-expanded', box.classList.contains('is-open')); break;
      case 'as': loginAs = el.getAttribute('data-id'); view.innerHTML = renderLogin(); view.querySelector('.of-login__as').classList.add('is-open'); ui.toast('登入身分改為 ' + el.textContent + '，按「以 Google 帳號登入」繼續'); break;
      case 'signin': googleChooser(); break;
      case 'last': loadLast(); break;
      case 'clear':
        if (!cartItems().length) return ui.toast('目前沒有已選商品');
        ui.confirm({ title: '清空重選', message: '會移除目前已選的全部商品。', confirmLabel: '清空重選', danger: true }).then(function (y) { if (y) { var c = cart(); c.items = {}; saveCart(c); refreshShop(); ui.toast('已清空'); } });
        break;
      case 'sheet': openSheet(); break;
      case 'confirm': nav.go('/confirm'); break;
      case 'topup': nav.go('/topup', { amount: suggestTopUp(Number(el.getAttribute('data-amount')) || 0) }); break;
      case 'notify': notifyTopUp(Number(el.getAttribute('data-short')) || 0); break;
      case 'submit': submitOrder(); break;
      case 'reorder': reorder(el.getAttribute('data-order')); break;
      case 'img-order': orderImage(el.getAttribute('data-order')); break;
      case 'copy': if (el.getAttribute('data-copy')) copyText(el.getAttribute('data-copy')); break;
      case 'detail': var oid = el.getAttribute('data-order'); nav.setQuery({ id: nav.current().query.id === oid ? null : oid }); break;
      case 'unq': var patch = {}; el.getAttribute('data-key').split(',').forEach(function (k) { patch[k] = null; }); nav.setQuery(patch); break;
      case 'setq': nav.setQuery(JSON.parse(el.getAttribute('data-q'))); break;
      case 'statement': statementDialog(); break;
      case 'resubmit': nav.go('/topup', { resubmit: el.getAttribute('data-pay') }); break;
      case 'amt':
        var v = el.getAttribute('data-v'); draft.touched = true;
        if (v === 'custom') { draft.custom = true; draft.amount = ''; } else { draft.custom = false; draft.amount = Number(v); }
        delete draft.errors.amount; soft();
        if (v === 'custom') { var inp = document.getElementById('tp-amount'); if (inp) inp.focus(); }
        break;
      case 'report': submitReport(); break;
      case 'count': countDialog(); break;
    }
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.matches('.of-step input[data-qty]')) { setQty(t.closest('.of-step').getAttribute('data-pid'), t.value); return; }
    if (t.matches('[data-shot]')) { readShot(t.files && t.files[0]); return; }
    if (t.matches('[data-range]')) {
      var p = {}; p[t.getAttribute('data-range')] = t.value; var q = nav.current().query;
      var f = t.getAttribute('data-range') === 'from' ? t.value : (q.from || ''), to = t.getAttribute('data-range') === 'to' ? t.value : (q.to || '');
      if (f && to && f > to) { ui.toast('開始日期需早於結束日期', { type: 'error' }); return; }
      p.period = '自訂'; nav.setQuery(p);
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.matches('[data-cart-field]')) { var c = cart(); c[t.getAttribute('data-cart-field')] = t.value; saveCart(c); return; }
    if (t.matches('[data-ship-field]')) {
      var c2 = cart(), cur = shipObj(c2.shipTo !== null && c2.shipTo !== undefined ? c2.shipTo : (agent().shipTo || null));
      cur[t.getAttribute('data-ship-field')] = t.value; c2.shipTo = cur; saveCart(c2); return;
    }
    if (t.matches('[data-draft]') && draft) {
      var k = t.getAttribute('data-draft');
      if (k === 'last5') t.value = t.value.replace(/\D/g, '').slice(0, 5);
      if (k === 'amount') { t.value = t.value.replace(/\D/g, ''); draft.custom = (S.getSettings().receiving.topUpOptions || []).indexOf(Number(t.value)) < 0; draft.touched = true; }
      draft[k] = k === 'amount' ? (t.value ? Number(t.value) : '') : t.value;
      if (draft.errors[k]) { delete draft.errors[k]; var er = t.parentNode.querySelector('.xc-error'); if (er) er.remove(); }
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') closeMenu();
    if (e.key === 'Enter' && e.target.matches && e.target.matches('.of-step input[data-qty]')) e.target.blur();
  });

  /* ================================================================
   * 路由
   * ================================================================ */
  function guard(fn) {
    return function (ctx) {
      if (!signedIn()) { nav.go('/login', null, null, { replace: true }); return undefined; }
      return fn(ctx);
    };
  }
  function notFound() {
    return empty('找不到這個頁面', '連結可能已失效，回到「我要叫貨」重新開始。', '<a class="xc-btn" href="#/shop">回到首頁</a>');
  }
  var ROUTES = {
    '/login': function () { if (signedIn()) { nav.go('/shop', null, null, { replace: true }); return undefined; } return renderLogin(); },
    '/shop': guard(renderShop),
    '/confirm': guard(renderConfirm),
    '/done': guard(renderDone),
    '/shipments': guard(renderShipments),
    '/wallet': guard(renderWallet),
    '/topup': guard(renderTopup),
    '/overview': guard(renderOverview),
    '/sales': guard(renderSales),
    '*': guard(notFound)
  };
  /* 原地重繪（表單互動用，不捲回頂端） */
  function soft() {
    var c = nav.current(); var fn = ROUTES[c.path] || ROUTES['*']; var y = window.scrollY;
    var out = fn(c); if (typeof out === 'string') { view.innerHTML = out; ui.animateNumbers(view, true); window.scrollTo(0, y); }
  }
  nav.router(ROUTES, {
    outlet: view, default: '/shop',
    onChange: function (ctx) {
      var path = nav.current().path;
      var login = path === '/login';
      document.body.classList.toggle('of-is-login', login);
      if (login && XC.gas && XC.gas.active) XC.gas.mountButton(view.querySelector('[data-gsi]'));
      paintWho();   // 每次換頁都依目前登入身分重畫帳號列（登入、登出、身分失效）
      document.body.classList.toggle('xc-has-tabbar', !login);
      closeMenu();
      if (ctx.path === '/shipments' && ctx.query.id) {
        var el = document.getElementById('order-' + ctx.query.id);
        if (el) requestAnimationFrame(function () { el.scrollIntoView({ block: 'start' }); });
      }
      if (ctx.path === '/wallet' && (ctx.query.type || ctx.query.group || ctx.query.focus)) {
        var lg = document.getElementById('ledger');
        if (lg) requestAnimationFrame(function () { lg.scrollIntoView({ block: 'start' }); });
      }
      var names = { '/login': '登入', '/confirm': '確認叫貨內容', '/done': '送出完成', '/topup': '回報加值付款' };
      TABS.forEach(function (t) { names[t[0]] = t[1]; });
      document.title = (names[ctx.path] || '叫貨專區') + '｜直屬代理・叫貨專區';
    }
  });
  paintWho();
})();
