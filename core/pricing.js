/*!
 * 星慈・關係經營管理中心 — 計價與帳務運算（core/pricing.js）
 *
 * 純函式模組：不讀寫 localStorage、不碰畫面。store.js 與前後台都透過這裡計價，
 * 確保前台叫貨頁、後台叫貨單、測試腳本算出的數字完全一致。
 *
 * 主要介面（詳見 CORE_GUIDE.md「計價 API」）
 *   XC.pricing.quote(input)              叫貨試算（補貨計價規則、提示、可否送出）
 *   XC.pricing.unitPrice(product, col)   取單一價格欄
 *   XC.pricing.availability(product, t)  該級別能否叫此品項
 *   XC.pricing.newProductPrices(price)   新品預設價格（各級帶入同一價）
 *   XC.pricing.profit(order, rule, opt)  本單利潤
 *   XC.pricing.entryEffect(entry)        單筆貨款明細對帳面／預扣的影響
 *   XC.pricing.balances(entries)         帳面餘額、預扣中、可用貨款
 */
(function (root, factory) {
  var mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  root.XC = root.XC || {};
  root.XC.pricing = mod;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var TIER_KEYS = ['ceo', 'director', 'manager', 'vip'];
  var PRICE_COLUMNS = ['ceo', 'director', 'manager', 'vip', 'global'];
  var COLUMN_NAMES = { ceo: 'CEO', director: '市場總監', manager: '特約經理', vip: '鑽石 VIP', global: '全球統一' };

  /* 未滿門檻時的處理方式 */
  var BELOW_MODES = {
    fallback: '改用指定級別價',
    block: '不可送出',
    keep: '維持原級別價'
  };

  /* 「CEO 價」「市場總監價」：拉丁字結尾補半形空白 */
  function priceName(col, names) {
    var n = (names && names[col]) || COLUMN_NAMES[col] || col;
    return /[A-Za-z0-9]$/.test(n) ? n + ' 價' : n + '價';
  }
  function money(n) {
    return 'NT$ ' + Math.round(n).toLocaleString('en-US');
  }
  function int(n) { return Math.round(Number(n) || 0); }

  function unitPrice(product, col) {
    if (!product || !product.prices) return null;
    var v = product.prices[col];
    return (v === null || v === undefined || v === '') ? null : Number(v);
  }

  /**
   * 該級別能否叫此品項
   * @returns {{ok:boolean, code?:string, label?:string}}
   *   code：'delisted' 已下架｜'closed' 未開放｜'unpriced' 價格未填
   */
  function availability(product, tierKey) {
    if (!product) return { ok: false, code: 'missing', label: '查無品項' };
    if (product.status && product.status !== '上架') return { ok: false, code: 'delisted', label: '已下架' };
    if (product.closedTiers && product.closedTiers.indexOf(tierKey) >= 0) return { ok: false, code: 'closed', label: '未開放' };
    if (unitPrice(product, tierKey) === null) return { ok: false, code: 'unpriced', label: '價格未填' };
    return { ok: true };
  }

  /** 新品預設價格：各叫貨級別都帶入同一個價格（預設＝市場總監價），全球統一價留空 */
  function newProductPrices(basePrice) {
    var p = int(basePrice);
    return { ceo: p, director: p, manager: p, vip: p, global: null };
  }

  function lookupFn(products) {
    if (typeof products === 'function') return products;
    var map = {};
    (products || []).forEach(function (p) { map[p.id] = p; });
    return function (id) { return map[id]; };
  }

  /**
   * 叫貨試算
   * @param {object} input
   *   tierKey      代理叫貨級別（'ceo'|'director'|'manager'|'vip'）
   *   items        [{productId, qty}]
   *   products     產品陣列或 (id)=>product
   *   rules        settings.replenishRules（每級一列：threshold, below, fallbackTier, minOrder）
   *   available    可用貨款（可省略；提供時檢查餘額）
   *   trialDeducted 體驗品是否扣款（預設 true）
   *   fromXingci   是否向星慈補貨（預設 true；false 時不適用滿額保級）
   *   names        價格欄顯示名稱（可省略）
   *   shipping     運費設定（可省略＝不收運費）：{enabled, fee, freeThreshold, fromBalance}
   *                運費不計入保級門檻、業績與利潤；fromBalance 時併入本次扣款（charge）
   * @returns 試算結果，欄位見 CORE_GUIDE.md
   */
  function quote(input) {
    var tierKey = input.tierKey;
    var find = lookupFn(input.products);
    var rules = input.rules || {};
    /* 規則一律來自後台設定（settings.replenishRules，叫貨單送出時鎖定）；沒有這個級別的規則時不設門檻、維持本身級別價（程式內不寫死金額） */
    var rule = rules[tierKey] || { threshold: 0, below: 'keep', fallbackTier: tierKey, minOrder: null };
    var threshold = int(rule.threshold);
    var names = input.names;
    var fromXingci = input.fromXingci !== false;
    var trialDeducted = input.trialDeducted !== false;
    var blockers = [];

    /* 1. 先以本身級別價算出混搭合計（判斷是否滿額） */
    var rows = [];
    (input.items || []).forEach(function (it) {
      var qty = int(it.qty);
      if (qty <= 0) return;
      var p = find(it.productId);
      var av = availability(p, tierKey);
      if (!av.ok) {
        blockers.push({ code: 'unavailable', productId: it.productId, message: (p ? p.name : it.productId) + '：' + av.label });
        return;
      }
      rows.push({ product: p, qty: qty, own: unitPrice(p, tierKey) });
    });
    var tierTotal = rows.reduce(function (s, r) { return s + r.own * r.qty; }, 0);

    /* 2. 判斷保級 */
    var meets = fromXingci && tierTotal >= threshold;
    var mode = meets ? 'tier' : (rule.below || 'fallback');
    var fallbackTier = rule.fallbackTier || tierKey;

    /* 3. 逐品項決定套用單價（不升價原則：取本身級別價與指定級別價較高者） */
    var upgraded = false;
    var lines = rows.map(function (r) {
      var price = r.own;
      if (mode === 'fallback') {
        var fb = unitPrice(r.product, fallbackTier);
        if (fb !== null && fb > price) { price = fb; upgraded = true; }
      }
      return {
        productId: r.product.id, name: r.product.name, spec: r.product.spec || null, category: r.product.category,
        qty: r.qty, tierUnitPrice: r.own, unitPrice: price, subtotal: price * r.qty
      };
    });

    var mainSubtotal = 0, trialSubtotal = 0;
    lines.forEach(function (l) { if (l.category === '體驗品') trialSubtotal += l.subtotal; else mainSubtotal += l.subtotal; });
    var total = mainSubtotal + trialSubtotal;
    var goodsCharge = trialDeducted ? total : mainSubtotal;
    var ship = shippingFee(lines.length ? total : 0, lines.length ? input.shipping : null);
    var charge = goodsCharge + ship.charged;
    var qtyTotal = lines.reduce(function (s, l) { return s + l.qty; }, 0);
    var shortfall = Math.max(0, threshold - tierTotal);

    /* 4. 實際套用的價格欄與標籤 */
    var appliedTier = (mode === 'fallback' && upgraded) ? fallbackTier : tierKey;
    var thresholdText = threshold.toLocaleString('en-US');
    var label = priceName(appliedTier, names) + (meets ? '（已滿 ' + thresholdText + '）' : '（未滿 ' + thresholdText + '）');

    /* 5. 提示文字 */
    var hint = '';
    var tierPrice = priceName(tierKey, names);
    if (lines.length === 0) {
      hint = '';
    } else if (meets) {
      hint = '已享 ' + tierPrice;
    } else if (mode === 'fallback' && upgraded) {
      hint = '目前以' + priceName(fallbackTier, names) + '計算，再加 ' + money(shortfall) + ' 即可享 ' + tierPrice;
    } else if (mode === 'block') {
      hint = '補貨需滿 ' + money(threshold) + '，再加 ' + money(shortfall) + ' 即可送出';
    } else {
      hint = '目前以' + tierPrice + '計算';
    }

    /* 6. 可否送出 */
    if (lines.length === 0 && blockers.length === 0) blockers.push({ code: 'empty', message: '尚未選擇商品' });
    if (lines.length && mode === 'block') {
      blockers.push({ code: 'below-threshold', amount: shortfall, message: '補貨需滿 ' + money(threshold) + '，還差 ' + money(shortfall) });
    }
    var minOrder = (rule.minOrder === null || rule.minOrder === undefined || rule.minOrder === '') ? null : int(rule.minOrder);
    if (lines.length && minOrder !== null && total < minOrder) {
      blockers.push({ code: 'below-min', amount: minOrder - total, message: '最低叫貨金額 ' + money(minOrder) + '，還差 ' + money(minOrder - total) });
    }
    var balance = null;
    if (typeof input.available === 'number') {
      var after = input.available - charge;
      balance = { available: input.available, charge: charge, after: after, insufficient: after < 0 ? -after : 0 };
      if (after < 0 && lines.length) {
        blockers.push({ code: 'insufficient', amount: -after, message: '貨款不足 ' + money(-after) });
      }
    }

    return {
      tierKey: tierKey,
      lines: lines,
      qtyTotal: qtyTotal,
      itemCount: lines.length,
      mainSubtotal: mainSubtotal,
      trialSubtotal: trialSubtotal,
      total: total,
      charge: charge,                     // 本次扣款＝貨品扣款＋從貨款扣的運費
      goodsCharge: goodsCharge,           // 貨品扣款（不含運費）
      shipping: ship,                     // 運費：{enabled, base, fee, waived, freeThreshold, toFree, fromBalance, charged, hint}
      shippingFee: ship.fee,
      payable: total + ship.fee,          // 貨品小計＋運費
      tierTotal: tierTotal,
      threshold: threshold,
      shortfall: shortfall,
      protected: meets,
      mode: mode,                         // 'tier'｜'fallback'｜'block'｜'keep'
      appliedTier: appliedTier,
      label: label,                       // 例：「CEO 價（已滿 10,000）」「市場總監價（未滿 10,000）」
      hint: hint,
      balance: balance,
      canSubmit: blockers.length === 0,
      blockers: blockers,
      /* 送出時寫入叫貨單的計價鎖定資料 */
      lock: {
        tier: tierKey, appliedTier: appliedTier, protected: meets, threshold: threshold,
        mode: mode, fallbackTier: mode === 'fallback' ? fallbackTier : null, label: label
      }
    };
  }

  /* ------------------------------------------------------------------
   * 運費
   *   goodsTotal  貨品小計（套用單價後的合計，含體驗品；不含運費）
   *   cfg         {enabled, fee, freeThreshold, fromBalance}；null 或 enabled=false＝不收運費
   *   滿額免運：freeThreshold 有值且 goodsTotal ≥ freeThreshold 時運費為 0
   *   回傳 charged＝從貨款扣的運費（fromBalance 關閉時為 0，只記錄）
   * ------------------------------------------------------------------ */
  function shippingFee(goodsTotal, cfg) {
    var on = !!(cfg && cfg.enabled);
    var base = on ? Math.max(0, int(cfg.fee)) : 0;
    var th = on && cfg.freeThreshold !== null && cfg.freeThreshold !== undefined && cfg.freeThreshold !== '' && int(cfg.freeThreshold) > 0 ? int(cfg.freeThreshold) : null;
    var waived = !!(on && base > 0 && th !== null && goodsTotal >= th);
    var fee = waived ? 0 : base;
    var fromBalance = on ? cfg.fromBalance !== false : false;
    var toFree = (on && base > 0 && th !== null && !waived) ? th - int(goodsTotal) : 0;
    var hint = '';
    if (on && base > 0 && th !== null && goodsTotal > 0) hint = waived ? '已達 ' + money(th) + '，本單免運' : '再加 ' + money(toFree) + ' 即可免運';
    return { enabled: on, base: base, fee: fee, waived: waived, freeThreshold: th, toFree: toFree,
      fromBalance: fromBalance, charged: fromBalance ? fee : 0, hint: hint };
  }
  /** 叫貨單鎖定的運費規則（送出當下）；舊單沒有運費資料時回傳 null */
  function shippingRule(lock) {
    if (!lock) return null;
    return { enabled: !!lock.enabled, fee: lock.base, freeThreshold: lock.freeThreshold, fromBalance: lock.fromBalance };
  }

  /* ------------------------------------------------------------------
   * 利潤
   * ------------------------------------------------------------------ */
  function round(value, mode) {
    if (mode === 'ten') return Math.floor(value / 10) * 10;
    if (mode === 'hundred') return Math.floor(value / 100) * 100;
    return Math.round(value);
  }
  /**
   * 本單利潤
   * @param order  {items:[{productId, category, unitPrice, qty, subtotal}]}
   * @param rule   {method:'ratio'|'spread'|'both', rate, base:'all'|'main', rounding:'none'|'ten'|'hundred'}
   * @param opt    {selfCost:(productId)=>number|null}
   */
  function profit(order, rule, opt) {
    /* 利潤規則來自後台設定（settings.profitRules）；沒有設定時利潤為 0，不寫死比例 */
    rule = rule || { method: 'ratio', rate: 0, base: 'all', rounding: 'none' };
    var items = order.items || [];
    var base = items.reduce(function (s, l) {
      return (rule.base === 'main' && l.category === '體驗品') ? s : s + int(l.subtotal);
    }, 0);
    var ratio = base * (Number(rule.rate) || 0);
    var spread = 0;
    if (rule.method === 'spread' || rule.method === 'both') {
      var cost = (opt && opt.selfCost) || function () { return null; };
      items.forEach(function (l) {
        if (rule.base === 'main' && l.category === '體驗品') return;
        var c = cost(l.productId);
        if (c !== null && c !== undefined) spread += (l.unitPrice - c) * l.qty;
      });
    }
    var v = rule.method === 'spread' ? spread : rule.method === 'both' ? ratio + spread : ratio;
    return round(v, rule.rounding);
  }

  /* ------------------------------------------------------------------
   * 貨款明細
   *   book：帳面餘額變動　hold：預扣中變動　可用貨款＝帳面餘額－預扣中
   * ------------------------------------------------------------------ */
  var LEDGER_TYPES = {
    '入代':     { book: +1, hold: 0,  front: '入代貨款' },
    '補貨加值': { book: +1, hold: 0,  front: '加值入帳' },
    '叫貨預扣': { book: 0,  hold: +1, front: '預扣中' },
    '叫貨扣款': { book: -1, hold: -1, front: '叫貨扣款' },
    '取消釋回': { book: 0,  hold: -1, front: '取消退回' },
    '退貨退回': { book: +1, hold: 0,  front: '退貨退回' },
    '金額更正': { book: +1, hold: 0,  front: '金額更正' },   // amount 可正可負
    '退款結清': { book: -1, hold: 0,  front: '退款結清' }
  };
  function entryEffect(entry) {
    if (entry.book !== undefined && entry.hold !== undefined) return { book: entry.book, hold: entry.hold };
    var t = LEDGER_TYPES[entry.type];
    if (!t) throw new Error('未知的貨款明細類型：' + entry.type);
    var amt = int(entry.amount);
    if (entry.type !== '金額更正') amt = Math.abs(amt);
    return { book: t.book * amt, hold: t.hold * amt };
  }
  function balances(entries) {
    var book = 0, hold = 0;
    (entries || []).forEach(function (e) {
      var f = entryEffect(e); book += f.book; hold += f.hold;
    });
    return { book: book, hold: hold, available: book - hold };
  }

  return {
    TIER_KEYS: TIER_KEYS,
    PRICE_COLUMNS: PRICE_COLUMNS,
    BELOW_MODES: BELOW_MODES,
    LEDGER_TYPES: LEDGER_TYPES,
    priceName: priceName,
    money: money,
    unitPrice: unitPrice,
    availability: availability,
    newProductPrices: newProductPrices,
    quote: quote,
    shippingFee: shippingFee,
    shippingRule: shippingRule,
    profit: profit,
    round: round,
    entryEffect: entryEffect,
    balances: balances
  };
});
