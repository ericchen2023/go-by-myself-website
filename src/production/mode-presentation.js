import { el } from '../app/dom.js';
import { runtimeConfig } from '../config/runtime.js';

const isProduction = runtimeConfig.deployEnv === 'production';

export const homeModeCopy = Object.freeze({
  divider: '',
  cta: '登入寄件',
  tag: isProduction ? '自走車投遞' : '整合測試',
  intro: isProduction
    ? '開放場地與站點以系統提供的路線為準。請依現場指引放件與取件。'
    : '整合測試環境使用獨立資料庫與受信任控制服務。實車須經現場核准才能行駛。'
});
export const googleDisabled = !runtimeConfig.googleAuthEnabled;
export const googleHelp = googleDisabled
  ? '此環境尚未完成 Google OAuth 設定，登入功能暫不可用。'
  : '網站會轉往 Google 登入；首次登入會自動建立專題帳號。本網站不會接收你的 Google 密碼。';
export const recoveryText = '請使用 Google 帳號復原；本網站沒有另外設定密碼。';
export const supportCopy = '聯絡專案指定的協助窗口時，請一併提供畫面上的操作編號。';
export const dispatchIntro = '按下「呼叫車輛」後，系統會確認車輛可用並建立派車要求。';
export const cancelledCopy = '本次投遞已取消；物品位置與後續處理由現場人員的處理紀錄確認。';
export const modePrivacyLead = '正式試行前，必須完成資料告知、保留政策與權利申請流程，並由校方和隱私管理人員確認。';

export function modeBanner() {
  return { className: 'project-banner', copy: isProduction ? '學生專題，非官方服務' : '整合測試 · 學生專題，非官方服務' };
}

export function recipientBadge() { return null; }

export function modeSupportSection() {
  return el('section', {},
    el('h2', {}, '場地與實車服務'),
    el('p', {}, '可選擇的投遞路線由系統提供。實車需通過現場核准，若車輛未抵達或站點有誤，請聯絡現場人員。')
  );
}

/** @param {{adapter:any,navigate:(path:string)=>void,run:(action:()=>unknown|Promise<unknown>)=>Promise<boolean>,setNotice:(message:string)=>void}} options */
export function authAlternative(options) {
  void options;
  return null;
}

export function modeToolbar() { return null; }
export function credentialCallout() { return null; }
export function notificationDisclaimer() { return null; }
export function manualLoadNotice() { return null; }
export function loadButtonLabel() { return '確認已放入並關門'; }

/**
 * 有艙門的車，取件完成要等車輛自己回報取物與關門 —— 網頁不能替感測器發言。
 * 沒有艙門的車沒有那個回報可等，收件人自己確認就是唯一存在的訊號；少了這個
 * 按鈕，取件頁就是一條走不完的路。
 * 有艙門但只有電鎖、沒有門感測器的車（GBM-01 的 ESP32 電鎖）同樣沒有回報可等：
 * 艙門由電鎖打開，關門與取物由收件人確認。
 * @param {() => void} onConfirm
 * @param {{hasCompartment?: boolean, hasDoorSensor?: boolean}} [vehicle]
 */
export function pickupOpenAction(onConfirm, vehicle = {}) {
  const doorless = vehicle.hasCompartment === false;
  const unsensedDoor = vehicle.hasCompartment === true && vehicle.hasDoorSensor === false;
  const recipientConfirms = doorless || unsensedDoor;
  return el('section', { className: 'pickup-phase pickup-phase--open', role: 'status' },
    el('h2', {}, doorless ? '可以取件了' : '艙門已確認開啟'),
    doorless
      ? el('ol', { className: 'instruction-list' },
        el('li', {}, '從車上的置物區取出你的物品。'),
        el('li', {}, '確認沒有遺留物。'),
        el('li', {}, '離開車輛周邊後再按下確認。'))
      : el('ol', { className: 'instruction-list' },
        el('li', {}, '取出你的物品。'),
        el('li', {}, '確認艙內沒有遺留物。'),
        el('li', {}, unsensedDoor ? '關好艙門後再按下確認。' : '完整關閉艙門。')),
    recipientConfirms
      ? el('button', { className: 'button button--primary button--full', type: 'button', onclick: onConfirm },
        unsensedDoor ? '確認已取走物品並關好艙門' : '確認已取走物品')
      : el('p', {}, '系統會等待車輛回報取物與關門結果；網頁不能自行把投遞標示為完成。')
  );
}

/** 收件人不是寄件人，取完件該回首頁，不是回別人的投遞進度。 */
export function pickupCompletionExit() {
  return el('a', { className: 'button button--secondary', href: '/' }, '回首頁');
}

/**
 * 取件是收件人的事：寄件人手上不該有一條直接進取件頁的路。那正是「取件碼不
 * 經過寄件人」要擋掉的同一件事 —— 有捷徑就等於沒擋。
 * @param {string} _publicRef
 * @param {{compact?: boolean}} [options]
 */
export function recipientHandoff(_publicRef, options = {}) {
  void _publicRef;
  return options.compact
    ? null
    : el('p', { className: 'field-help' }, '收件人會用信裡的取件代號和取件碼進入取件頁。');
}
