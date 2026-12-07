/*!
 * 星慈・關係經營管理中心 — LINE 預覽視窗（core/line-preview.js）
 *
 * 所有能發送 LINE 的地方都先開這個視窗：
 *   XC.line.open({
 *     targets:    [{ type: 'agent'|'customer', id }]   // 一人或多人（批次）
 *     scene:      '回訪關心'                           // 預設情境（可省略）
 *     templateId: 't-revisit-1'                         // 指定範本（可省略）
 *     vars:       { 叫貨單號: 'XC…' } 或 (target) => ({…})  // 額外變數
 *     type:       '節點到期關心'                        // 寫入發送紀錄的訊息類型
 *     nodeKey:    'customer:c-b:revisit:…'              // 對應節點（可省略）
 *     content:    '預先帶入的文字' 或 (target) => '…'   // 取代範本內容（可省略，例：重新發送）
 *     notice:     { confirmLabel, onConfirm(content, target) }
 *                 // 通知預覽模式：按鈕改為 confirmLabel，不寫發送紀錄，改由 onConfirm 執行動作
 *                 // （store 的自動通知會帶入修改後的內容，見 CORE_GUIDE）
 *   }) → Promise<{ sent: Message[], cancelled: boolean, confirmed?: boolean }>
 *
 * 目標 { type: 'self' }＝星慈本人（發送測試給自己）：不寫發送紀錄，只顯示成功提示。
 *
 * 送出後寫入 store 的訊息發送紀錄並顯示成功提示。
 */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  var doc = root.document;

  function esc(s) { return XC.ui.esc(s); }
  function nowLocal() {
    var d = new Date(); d.setMinutes(d.getMinutes() + 60 - d.getMinutes() % 30);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function copyText(text) {
    try {
      if (root.navigator && root.navigator.clipboard && root.isSecureContext) return root.navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
    } catch (e) { /* 改用備援 */ }
    return Promise.resolve(fallback());
    function fallback() {
      try {
        var ta = doc.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
        doc.body.appendChild(ta); ta.select(); var ok = doc.execCommand('copy'); ta.remove(); return ok;
      } catch (e) { return false; }
    }
  }
  function isMobile() { return /iPhone|iPad|Android/i.test((root.navigator && root.navigator.userAgent) || ''); }

  var line = XC.line = {
    /** 未綁定時開啟聊天的方式；可由前後台覆寫 */
    openChat: function (person) {
      if (isMobile()) root.open('https://line.me/R/', '_blank');
    },
    open: function (opt) {
      opt = opt || {};
      var store = XC.store;
      var settings = store.getSettings();
      var targets = (opt.targets || []).map(function (t) {
        if (t.type === 'self') {
          var me = store.getSelf();
          return { type: 'self', id: 'self', person: { name: me.displayName, nickname: me.displayName, line: { bound: true } }, bound: true, done: false };
        }
        var p = t.type === 'customer' ? store.getCustomer(t.id) : store.getAgent(t.id);
        return p ? { type: t.type, id: t.id, person: p, bound: !!(p.line && p.line.bound), done: false } : null;
      }).filter(Boolean);
      if (!targets.length) { XC.ui.toast('請先選擇對象', { type: 'error' }); return Promise.resolve({ sent: [], cancelled: true }); }

      /* 只列啟用中的範本；指定的範本若設為未啟用，改用同情境第一則啟用中的範本（通知預覽模式例外：自動發送使用中的範本不可設為未啟用） */
      var lineTemplates = store.listTemplates({ usage: 'LINE 發送', activeOnly: true });
      var scenes = settings.templateScenes.filter(function (s) { return lineTemplates.some(function (t) { return t.scene === s; }); });
      var asked = opt.templateId ? store.getTemplate(opt.templateId) : null;
      var first = asked && (asked.active !== false || opt.notice) && asked.status === 'active' ? asked : null;
      if (!first && asked && scenes.indexOf(asked.scene) >= 0 && !opt.scene) opt.scene = asked.scene;
      var st = {
        idx: 0,
        scene: (first && first.scene) || (scenes.indexOf(opt.scene) >= 0 ? opt.scene : scenes[0]),
        tplId: first ? first.id : null,
        edits: {},            // targetIndex → 已編輯文字
        when: 'now',
        at: nowLocal()
      };
      function sceneTemplates() {
        var aud = targets[0].type === 'customer' ? '客人' : '代理';
        var list = lineTemplates.filter(function (t) { return t.scene === st.scene; });
        var fit = list.filter(function (t) { return t.audience === aud || t.audience === '共用'; });
        return fit.length ? fit : list;
      }
      if (!st.tplId) { var l0 = sceneTemplates(); st.tplId = l0.length ? l0[0].id : null; }
      function varsFor(t) {
        var v = typeof opt.vars === 'function' ? opt.vars(t) : (opt.vars || {});
        if (t.type === 'self') v = Object.assign({ '稱呼': store.getSelf().displayName }, v);
        return v;
      }
      if (opt.content !== undefined) targets.forEach(function (t, i) { st.edits[i] = typeof opt.content === 'function' ? opt.content(t) : String(opt.content); });
      function rendered(i) {
        var t = targets[i];
        if (st.edits[i] !== undefined) return { text: st.edits[i], missing: [] };
        return store.renderTemplate(st.tplId, { targetType: t.type === 'self' ? null : t.type, targetId: t.id, vars: varsFor(t) });
      }

      return new Promise(function (resolve) {
        var sent = [];
        var resolved = false;
        var m = XC.ui.modal({
          title: targets.length > 1 ? '發送訊息預覽（' + targets.length + ' 人）' : '發送訊息預覽',
          className: 'xc-lp', body: '<div class="xc-lp__grid"><div class="xc-lp__form"></div><div class="xc-lp__phone"></div></div><div class="xc-lp__foot"></div>',
          onClose: function () { if (!resolved) { resolved = true; resolve({ sent: sent, cancelled: sent.length === 0 }); } }
        });
        m.body.style.padding = '0';
        var form = m.body.querySelector('.xc-lp__form');
        var phone = m.body.querySelector('.xc-lp__phone');
        var foot = m.body.querySelector('.xc-lp__foot');

        function paint() {
          var t = targets[st.idx];
          var r = rendered(st.idx);
          var tpl = store.getTemplate(st.tplId);
          var list = sceneTemplates();
          var boundCount = targets.filter(function (x) { return x.bound; }).length;
          form.innerHTML =
            '<div class="xc-row xc-row--between">' +
              '<div class="xc-lp__who">' + XC.ui.avatar(t.person.name) +
                '<div><div class="xc-lp__who-name">' + esc(t.person.nickname || t.person.name) + '</div>' +
                '<div class="xc-row" style="gap:6px;margin-top:4px">' + XC.ui.tag(t.bound ? '已綁定' : '未綁定', t.bound ? 'ok' : 'muted') +
                '<span class="xc-fine">' + (t.type === 'self' ? '測試給自己' : t.type === 'agent' ? '直屬代理' : '客人') + (t.done ? '，已處理' : '') + '</span></div></div>' +
              '</div>' +
              (targets.length > 1 ? '<div class="xc-lp__batch"><button type="button" data-act="prev" aria-label="上一位">‹</button><span class="xc-num xc-meta">' + (st.idx + 1) + ' / ' + targets.length + '</span><button type="button" data-act="next" aria-label="下一位">›</button></div>' : '') +
            '</div>' +
            '<div class="xc-field"><span class="xc-label">情境</span><div class="xc-lp__scenes">' +
              scenes.map(function (s) { return '<button type="button" class="xc-chip' + (s === st.scene ? ' is-active' : '') + '" data-scene="' + esc(s) + '">' + esc(s) + '</button>'; }).join('') +
            '</div></div>' +
            '<div class="xc-field"><div class="xc-row xc-row--between"><span class="xc-label">範本　' + esc(tpl ? tpl.title : '') + (list.length > 1 ? '<span class="xc-fine">　' + (list.findIndex(function (x) { return x.id === st.tplId; }) + 1) + ' / ' + list.length + '</span>' : '') + '</span>' +
              '<button type="button" class="xc-btn xc-btn--ghost xc-btn--sm" data-act="swap"' + (list.length > 1 ? '' : ' disabled') + '>換一則</button></div>' +
              '<textarea class="xc-textarea" rows="6" aria-label="訊息內容">' + esc(r.text) + '</textarea>' +
              '<div class="xc-lp__count"><span class="xc-lp__missing">' + (r.missing.length ? '變數無資料：' + esc(r.missing.join('、')) + '（已留白）' : '') + '</span><span><span class="xc-num" data-len>' + r.text.length + '</span> 字</span></div>' +
            '</div>' +
            '<div class="xc-field"><span class="xc-label">預計發送時間</span><div class="xc-row">' +
              '<div class="xc-segment"><button type="button" data-when="now" class="' + (st.when === 'now' ? 'is-active' : '') + '">立即發送</button><button type="button" data-when="later" class="' + (st.when === 'later' ? 'is-active' : '') + '">排程</button></div>' +
              (st.when === 'later' ? '<input type="datetime-local" class="xc-input" style="width:auto" value="' + esc(st.at) + '" data-at>' : '') +
            '</div></div>';

          phone.innerHTML =
            '<div class="xc-chat" aria-label="LINE 聊天室預覽">' +
              '<div class="xc-chat__bar">' + XC.ui.avatar('慈', 'xc-avatar--sm') + '<div><div class="xc-chat__bar-name">' + esc(store.getSelf().lineOfficialName) + '</div><div class="xc-chat__bar-sub">官方帳號　傳給 ' + esc(t.person.nickname || t.person.name) + '</div></div></div>' +
              '<div class="xc-chat__body"><span class="xc-chat__day">' + (st.when === 'later' ? XC.fmt.datetime(st.at) : '今天') + '</span>' +
                '<div class="xc-chat__msg"><div class="xc-chat__time">' + (st.when === 'later' ? '排程<br>' : '') + (st.when === 'later' ? st.at.slice(11, 16) : new Date().toTimeString().slice(0, 5)) + '</div><div class="xc-chat__bubble" data-bubble>' + esc(r.text) + '</div></div>' +
              '</div>' +
              '<div class="xc-chat__input"><i></i><span></span><i></i></div>' +
            '</div>';

          var pendingBound = targets.filter(function (x) { return x.bound && !x.done; }).length;
          var info = targets.length > 1
            ? '共 ' + targets.length + ' 人，已綁定 ' + boundCount + ' 人' + (targets.length - boundCount ? '，未綁定者逐人複製' : '')
            : (t.bound ? '將由官方帳號傳送' : '尚未綁定官方 LINE，複製後貼到聊天室');
          var primary;
          if (opt.notice) {
            info = t.bound ? '確認後由官方帳號自動送出這則通知' : '尚未綁定官方 LINE，通知會列入今日自動發送結果的「未綁定 LINE」';
            primary = '<button type="button" class="xc-btn" data-act="notice">' + esc(opt.notice.confirmLabel || '確認並送出通知') + '</button>';
          } else if (targets.length > 1) {
            primary = '<button type="button" class="xc-btn" data-act="send-batch"' + (pendingBound ? '' : ' disabled') + '>透過官方 LINE 發送（' + pendingBound + ' 人）</button>' +
              (!t.bound ? '<button type="button" class="xc-btn xc-btn--line" data-act="copy"' + (t.done ? ' disabled' : '') + '>複製訊息並開啟聊天</button>' : '');
          } else {
            primary = t.bound ? '<button type="button" class="xc-btn" data-act="send">' + (st.when === 'later' ? '排程透過官方 LINE 發送' : '透過官方 LINE 發送') + '</button>'
              : '<button type="button" class="xc-btn" data-act="copy">複製訊息並開啟聊天</button>';
          }
          /* 官方 LINE 額度：本次將經官方 LINE 推播的則數（未綁定、複製訊息不計；排程送出時才計入，這裡只提示） */
          var willPush = t.type === 'self' ? 0 : opt.notice ? (t.bound ? 1 : 0) : targets.length > 1 ? pendingBound : (t.bound ? 1 : 0);
          var qc = store.lineQuotaCheck ? store.lineQuotaCheck(willPush) : null;
          var blocked = !!(qc && qc.blocked && willPush && st.when === 'now');
          if (blocked && !opt.notice) {
            /* 超過上限且不允許超量：停用官方 LINE 發送，改提供「複製訊息並開啟聊天」 */
            primary = (targets.length > 1 ? '<button type="button" class="xc-btn" data-act="send-batch" disabled>透過官方 LINE 發送（' + pendingBound + ' 人）</button>' : '') +
              '<button type="button" class="xc-btn' + (targets.length > 1 ? ' xc-btn--line' : '') + '" data-act="copy"' + (t.done ? ' disabled' : '') + '>複製訊息並開啟聊天</button>';
          }
          var qmsg = !qc || !willPush || !qc.message ? '' : opt.notice && qc.blocked ? '本月官方 LINE 額度已用完，這則通知會記為「發送失敗」，可在訊息發送紀錄改用複製訊息補發' : qc.message;
          foot.innerHTML = (qmsg ? '<div class="xc-lp__quota ' + (qc.blocked ? 'is-danger' : 'is-warn') + '" data-quota>' + esc(qmsg) + '</div>' : '') +
            '<span class="xc-meta">' + esc(info) + '</span><div class="xc-row"><button type="button" class="xc-btn xc-btn--ghost" data-act="cancel">取消</button>' + primary + '</div>';
        }

        function record(i, method) {
          var t = targets[i];
          var r = rendered(i);
          if (t.type === 'self') { t.done = true; return { test: true, content: r.text }; }
          var msg = store.sendMessage({
            targetType: t.type, targetId: t.id, type: opt.type || (store.getTemplate(st.tplId) || {}).title || '手動訊息',
            templateId: st.tplId, content: r.text, method: method,
            scheduledAt: st.when === 'later' ? st.at.replace(' ', 'T') : null,
            nodeKey: typeof opt.nodeKey === 'function' ? opt.nodeKey(t) : opt.nodeKey,
            /* 由今日工作台「待發送通知」開啟：送出後該則待辦完成；orderId／paymentId 讓前台在該筆紀錄下看到這則通知 */
            pendingId: opt.pendingId || null, orderId: opt.orderId || null, paymentId: opt.paymentId || null
          });
          t.done = true; sent.push(msg);
          return msg;
        }
        function finish(message) {
          XC.ui.toast(message);
          resolved = true; resolve({ sent: sent, cancelled: false });
          m.close();
        }

        m.body.addEventListener('click', function (e) {
          var b = e.target.closest('button'); if (!b || b.disabled) return;
          if (b.dataset.scene) { st.scene = b.dataset.scene; var l = sceneTemplates(); st.tplId = l.length ? l[0].id : null; st.edits = {}; return paint(); }
          if (b.dataset.when) { st.when = b.dataset.when; return paint(); }
          var act = b.dataset.act;
          if (act === 'prev') { st.idx = (st.idx - 1 + targets.length) % targets.length; return paint(); }
          if (act === 'next') { st.idx = (st.idx + 1) % targets.length; return paint(); }
          if (act === 'swap') {
            var list = sceneTemplates(); var k = list.findIndex(function (x) { return x.id === st.tplId; });
            st.tplId = list[(k + 1) % list.length].id; st.edits = {}; return paint();
          }
          if (act === 'cancel') return m.close();
          try {
            if (act === 'notice') {
              var nt = targets[st.idx];
              var ok = opt.notice.onConfirm ? opt.notice.onConfirm(rendered(st.idx).text, nt) : true;
              if (ok === false) return;
              resolved = true; resolve({ sent: [], cancelled: false, confirmed: true });
              return m.close();
            }
            if (act === 'send' && targets[st.idx].type === 'self') {
              /* 正式部署版：經資料中心真的推播到星慈本人的 LINE（需先在「待配對 LINE 好友」配對為星慈本人） */
              if (XC.gas && XC.gas.active) {
                var tt = rendered(st.idx).text; b.disabled = true;
                XC.gas.lineTest(tt).then(function () { record(st.idx); finish('測試訊息已傳到你的 LINE'); },
                  function (er) { b.disabled = false; XC.ui.toast((er && er.message) || '測試訊息沒有送出', { type: 'error', duration: 6000 }); });
                return;
              }
              record(st.idx); return finish('測試訊息已傳到你的 LINE');
            }
            if (act === 'send') { record(st.idx, '官方 LINE'); return finish(st.when === 'later' ? '已記錄排程 ' + XC.fmt.datetime(st.at) + ((XC.gas && XC.gas.active) ? '，到時間由資料中心送出' : '；串接官方 LINE 後依排程送出') : '已透過官方 LINE 送出'); }
            if (act === 'send-batch') {
              var n = 0; targets.forEach(function (t, i) { if (t.bound && !t.done) { record(i, '官方 LINE'); n++; } });
              var left = targets.filter(function (t) { return !t.done; }).length;
              if (!left) return finish('已送出 ' + n + ' 則訊息');
              XC.ui.toast('已送出 ' + n + ' 則，剩 ' + left + ' 位未綁定');
              st.idx = targets.findIndex(function (t) { return !t.done; }); return paint();
            }
            if (act === 'copy') {
              var t = targets[st.idx]; var text = rendered(st.idx).text;
              copyText(text).then(function () {
                record(st.idx, '複製訊息並開啟聊天');
                line.openChat(t.person);
                var rest = targets.filter(function (x) { return !x.done; }).length;
                if (!rest) return finish('訊息已複製，貼到與 ' + (t.person.nickname || t.person.name) + ' 的聊天室即可');
                XC.ui.toast('訊息已複製');
                st.idx = targets.findIndex(function (x) { return !x.done; }); paint();
              });
            }
          } catch (err) { XC.ui.toast(err.message, { type: 'error' }); }
        });
        m.body.addEventListener('input', function (e) {
          if (e.target.matches('textarea')) {
            st.edits[st.idx] = e.target.value;
            m.body.querySelector('[data-bubble]').textContent = e.target.value;
            m.body.querySelector('[data-len]').textContent = e.target.value.length;
          }
          if (e.target.matches('[data-at]')) { st.at = e.target.value; }
        });
        m.body.addEventListener('change', function (e) { if (e.target.matches('[data-at]')) paint(); });
        paint();
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);

/* ================================================================
 * XC.line.notice — 前台觸發通知的唯讀預覽（送出叫貨、付款回報、通知補貨加值）
 *   XC.line.notice({
 *     title:        '送出叫貨前，確認通知內容',
 *     notices:      XC.store.previewNotices(kind, agentId, data),   // 星慈＋代理本人
 *     confirmLabel: '確認送出叫貨',
 *     summary:      'HTML（可省略）：放在通知上方的摘要'
 *   }) → Promise<boolean>（true＝確認送出；畫面再呼叫 store 寫入）
 *   通知文字不可編輯；實際寫入由 store（submitOrder／reportPayment／requestTopUp）以同一份文字完成。
 * ================================================================ */
(function (root) {
  'use strict';
  var XC = root.XC = root.XC || {};
  if (!XC.line) return;
  function esc(s) { return XC.ui.esc(s); }
  XC.line.notice = function (opt) {
    opt = opt || {};
    var store = XC.store, self = store.getSelf();
    var list = opt.notices || [];
    var now = new Date().toTimeString().slice(0, 5);
    function card(n) {
      var toSelf = n.targetType === 'self';
      var person = toSelf ? null : store.getAgent(n.targetId);
      var toName = toSelf ? self.displayName : (person ? (person.nickname || person.name) : '');
      var bound = toSelf ? true : !!n.bound;
      return '<section class="xc-ln__item">' +
        '<header class="xc-ln__head">' + XC.ui.avatar(toSelf ? self.displayName : toName, 'xc-avatar--sm' + (toSelf ? '' : ' xc-avatar--light')) +
          '<div class="xc-ln__to"><div class="xc-ln__name">傳給' + (toSelf ? '星慈' : '你本人') + '<span class="xc-fine">　' + esc(n.type) + '</span></div>' +
          '<div class="xc-fine">' + esc(n.timingLabel || '送出後立即') + (bound ? '' : '，你尚未綁定官方 LINE，可在紀錄中查看') + '</div></div>' +
        '</header>' +
        '<div class="xc-ln__chat"><div class="xc-chat__msg"><div class="xc-chat__time">' + (n.timing === 'now' ? now : '入帳後') + '</div>' +
          '<div class="xc-chat__bubble">' + esc(n.text) + '</div></div></div>' +
        '</section>';
    }
    return new Promise(function (resolve) {
      var done = false;
      XC.ui.modal({
        title: opt.title || '通知內容預覽', className: 'xc-ln',
        body: (opt.summary || '') +
          '<div class="xc-ln__bar">' + XC.ui.avatar('慈', 'xc-avatar--sm') + '<span>' + esc(self.lineOfficialName) + '</span><span class="xc-fine">官方 LINE</span></div>' +
          (list.length ? '<div class="xc-ln__list">' + list.map(card).join('') + '</div>' : '<p class="xc-meta">這個動作不會發送 LINE 通知。</p>') +
          '<p class="xc-fine xc-ln__note">通知內容由系統產生，送出後依此內容傳送。</p>',
        foot: [
          { label: opt.cancelLabel || '返回修改', variant: 'ghost', onClick: function (c) { done = true; resolve(false); c(); } },
          { label: opt.confirmLabel || '確認送出', onClick: function (c) { done = true; resolve(true); c(); } }
        ],
        onClose: function () { if (!done) resolve(false); }
      });
    });
  };
})(typeof window !== 'undefined' ? window : globalThis);
