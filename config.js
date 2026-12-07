/*
 * 星慈・關係經營管理中心 — 正式部署設定（前台與後台共用這一個檔案）
 *
 * 部署時只需要改這裡的兩個值：
 *   gasUrl          Apps Script 網頁應用程式網址（部署後畫面上的「網頁應用程式」網址，結尾是 /exec）
 *   googleClientId  Google Cloud「OAuth 用戶端 ID」（網頁應用程式類型，結尾是 .apps.googleusercontent.com）
 * 其餘欄位不需要修改。
 */
window.XC_CONFIG = {
  mode: 'gas',
  gasUrl: 'https://script.google.com/macros/s/AKfycbzKdXLQs_HJJRIybZzPVhQwWXiCOK8BDHT4UHF2usaB41dgLpJE6-KnVbE31HYziCtF/exec',
  googleClientId: '373028681126-h1kleb1kv16ivfmthhk2sjqciagmghq6.apps.googleusercontent.com',
  /* 前台、後台資料夾名稱（與網站資料夾相同，不需要修改） */
  paths: { order: 'shop', desk: 'studio' },
  /* 多人同時使用時，每隔幾秒向資料中心確認是否有新資料 */
  pollSeconds: 30
};
