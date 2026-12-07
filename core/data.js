/*!
 * 星慈・關係經營管理中心 — 正式部署版的空白結構（由 build/build_deploy.py 產生）
 * 營運資料（代理、叫貨單、貨款、客人、價格）存在星慈的 Google 試算表，登入後由資料中心提供；網站不含這些資料。
 */
(function (root, factory) {
  var data = factory();
  if (typeof module === 'object' && module.exports) module.exports = data;
  root.XC = root.XC || {};
  root.XC.data = data;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  return {
 "version": "2026.11.24-1",
 "settings": {
  "tiers": [
   {
    "key": "ceo",
    "name": "CEO",
    "fullName": "大區 CEO",
    "entryThreshold": 287000,
    "entryLabel": "287K",
    "rank": 1
   },
   {
    "key": "director",
    "name": "市場總監",
    "fullName": "市場總監",
    "entryThreshold": 103000,
    "entryLabel": "103K",
    "rank": 2
   },
   {
    "key": "manager",
    "name": "特約經理",
    "fullName": "特約經理",
    "entryThreshold": 34000,
    "entryLabel": "34K",
    "rank": 3
   },
   {
    "key": "vip",
    "name": "鑽石 VIP",
    "fullName": "鑽石 VIP",
    "entryThreshold": 7800,
    "entryLabel": "7.8K",
    "rank": 4
   }
  ],
  "priceColumns": [
   {
    "key": "ceo",
    "name": "CEO 價"
   },
   {
    "key": "director",
    "name": "市場總監價"
   },
   {
    "key": "manager",
    "name": "特約經理價"
   },
   {
    "key": "vip",
    "name": "鑽石 VIP 價"
   },
   {
    "key": "global",
    "name": "全球統一價"
   }
  ],
  "leaderTiers": [
   {
    "key": "zunjue",
    "name": "尊爵",
    "fullName": "尊爵聯合創始人",
    "condition": "直推 CEO×3、個人業績 10 萬／月"
   },
   {
    "key": "royal",
    "name": "皇家",
    "fullName": "皇家聯合創始人",
    "condition": "傘下 CEO×9、團績 30 萬／月含個績 10 萬"
   },
   {
    "key": "haomen",
    "name": "豪門",
    "fullName": "豪門聯合創始人",
    "condition": "傘下 CEO×14、團績 60 萬／月含個績 15 萬"
   }
  ],
  "replenishRules": {
   "ceo": {
    "threshold": 10000,
    "below": "fallback",
    "fallbackTier": "director",
    "minOrder": null
   },
   "director": {
    "threshold": 10000,
    "below": "fallback",
    "fallbackTier": "director",
    "minOrder": null
   },
   "manager": {
    "threshold": 10000,
    "below": "fallback",
    "fallbackTier": "director",
    "minOrder": null
   },
   "vip": {
    "threshold": 10000,
    "below": "fallback",
    "fallbackTier": "director",
    "minOrder": null
   }
  },
  "newProductPriceTier": "director",
  "profitRules": {},
  "partnerBonusPerReferral": 1000,
  "balance": {
   "insufficient": "block",
   "lowThreshold": 10000,
   "trialDeducted": true
  },
  "shipping": {
   "enabled": false,
   "fee": 0,
   "freeThreshold": null,
   "fromBalance": true
  },
  "receiving": {
   "bankName": "",
   "accountName": "",
   "accountNo": "",
   "topUpOptions": [
    10000,
    30000,
    50000
   ]
  },
  "rhythm": {
   "agentOrderIntervalDays": 30,
   "agentRemindBeforeDays": 3,
   "productUsage": [
    {
     "productId": "p-exosome",
     "name": "純・真高活性外泌體",
     "normalDays": 21,
     "revisitMin": 14,
     "revisitMax": 28,
     "scene": "回訪關心"
    }
   ],
   "importantDayLeadDays": {
    "birthday": 3,
    "anniversary": 3
   },
   "maxUnanswered": 2,
   "revisitLeadDays": 3,
   "activeDays": 30,
   "slowDays": 60,
   "stockSoonDays": 7,
   "stockWatchDays": 21
  },
  "plans": [
   {
    "id": "plan-goddess-12",
    "name": "女神機療程",
    "sessions": 12,
    "amount": null,
    "remindAt": 2
   },
   {
    "id": "plan-sv-30000",
    "name": "儲值 30,000",
    "sessions": 8,
    "amount": 30000,
    "bonus": 3000,
    "discount": "全系列 9 折",
    "remindAt": 2
   },
   {
    "id": "plan-sv-50000",
    "name": "儲值 50,000",
    "sessions": 14,
    "amount": 50000,
    "bonus": 6000,
    "discount": "全系列 85 折",
    "remindAt": 2
   },
   {
    "id": "plan-exo-6p1",
    "name": "外泌體買六送一",
    "sessions": 7,
    "amount": 19800,
    "remindAt": 2
   }
  ],
  "customerStages": [
   {
    "key": "s3300",
    "name": "3,300",
    "label": "基礎服務"
   },
   {
    "key": "s4280",
    "name": "4,280",
    "label": "加購面膜"
   },
   {
    "key": "s7800",
    "name": "7,800",
    "label": "綜合套組"
   },
   {
    "key": "s19800",
    "name": "19,800",
    "label": "消費套組"
   },
   {
    "key": "s34000",
    "name": "34,000",
    "label": "全方位保養套組"
   }
  ],
  "sourceChannels": [
   "IG",
   "LINE",
   "朋友介紹",
   "巡迴場次",
   "工作室"
  ],
  "templateScenes": [
   "邀約開發",
   "體驗後追蹤",
   "回訪關心",
   "常見問答",
   "重要日子",
   "叫貨歷程",
   "關係溫度",
   "節慶時令",
   "困難時刻",
   "限動素材"
  ]
 },
 "self": {
  "name": "",
  "displayName": "星慈",
  "title": "",
  "ig": null,
  "orderTier": "ceo",
  "leaderTier": "",
  "upline": "",
  "uplineLeaderTier": "",
  "customerHeadcount": 0,
  "lineOfficialName": "星慈・關係經營管理中心"
 },
 "products": [],
 "productIdAliases": {},
 "retiredProducts": [],
 "agents": [],
 "customers": [],
 "orders": [],
 "ledgerOpening": [],
 "payments": [],
 "templates": [],
 "templateDefaultHistory": {},
 "autoSend": [],
 "messages": [],
 "contacts": [],
 "importantDates": [],
 "priceLog": [],
 "nodeState": {}
};
});
