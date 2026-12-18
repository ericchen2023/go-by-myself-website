import { el } from './dom.js';
import { icon } from './icon.js';
import { errorBanner } from './components.js';
import { createRoutePreview } from '../map/map-view.js';

/** @typedef {{homeModeCopy:{divider:string,cta:string,tag:string,intro:string}, authTab: 'login'|'signup', recoveryOpen: boolean, authNotice:string, error: {code:string,message:string,retryable?:boolean}|null, googleDisabled:boolean, googleHelp:string, authAlternative:Node|null, heroAction?:HTMLElement|null, recoveryText:string, setAuthTab: (tab:'login'|'signup')=>void, toggleRecovery:()=>void, google:()=>void, dismissError:()=>void, goToPickup:()=>void}} HomeOptions */

/** @param {HomeOptions} options */
export function authPanel(options) {
  const modeCopy = options.homeModeCopy;
  const login = options.authTab === 'login';
  /** @param {'login'|'signup'} tab */
  function selectTab(tab) {
    if (tab === options.authTab) return;
    options.setAuthTab(tab);
    document.getElementById(`tab-${tab}`)?.focus({ preventScroll: true });
  }
  /** @param {'login'|'signup'} tab */
  function authTab(tab) {
    const selected = tab === options.authTab;
    return el('button', {
      id: `tab-${tab}`, role: 'tab', type: 'button',
      'aria-selected': String(selected), 'aria-controls': 'auth-content',
      tabindex: selected ? '0' : '-1', className: selected ? 'is-active' : '',
      onclick: () => selectTab(tab),
      onkeydown: (event) => {
        if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        if (event.key === 'Home') selectTab('login');
        else if (event.key === 'End') selectTab('signup');
        else selectTab(login ? 'signup' : 'login');
      }
    }, tab === 'login' ? '登入' : '註冊');
  }

  return el('section', { className: 'auth-panel', 'aria-labelledby': 'auth-title' },
    el('div', { className: 'auth-panel__header' },
      el('h2', { id: 'auth-title' }, icon('box'), '我要寄件'),
      el('div', { className: 'segmented-tabs', role: 'tablist', 'aria-label': '帳號操作' },
        authTab('login'), authTab('signup'))
    ),
    el('div', { id: 'auth-content', role: 'tabpanel', 'aria-labelledby': `tab-${options.authTab}` },
      el('h3', {}, login ? '登入後開始投遞' : '第一次使用'),
      el('p', { className: 'muted' }, login ? '登入後就能選擇放件地點、呼叫車輛和追蹤進度。' : '使用 Google 驗證身分，不需要另外設定密碼。'),
      errorBanner(options.error, options.dismissError),
      el('button', {
        className: 'button button--primary button--full',
        type: 'button', disabled: options.googleDisabled,
        'aria-describedby': options.googleHelp ? 'google-auth-help' : null,
        onclick: options.google
      }, icon('user'), login ? '使用 Google 帳號登入' : '使用 Google 帳號建立帳號'),
      options.googleHelp ? el('p', { id: 'google-auth-help', className: 'field-help' }, options.googleHelp) : null,
      options.authAlternative ? el('div', { className: 'divider' }, modeCopy.divider) : null,
      options.authAlternative,
      options.authNotice ? el('p', { className: 'auth-notice', role: 'status' }, options.authNotice) : null,
      el('button', {
        id: 'auth-help', className: 'text-button', type: 'button', 'aria-expanded': String(options.recoveryOpen),
        onclick: () => {
          options.toggleRecovery();
          document.getElementById('auth-help')?.focus({ preventScroll: true });
        }
      }, '登入遇到問題？', icon('chevron')),
      options.recoveryOpen ? el('p', { className: 'recovery-note', role: 'status' }, options.recoveryText) : null
    )
  );
}

/** @param {HomeOptions} options */
export function homeScreen(options) {
  const modeCopy = options.homeModeCopy;
  const preview = createRoutePreview();
  const map = preview.querySelector('svg');
  return el('main', { id: 'main-content', className: 'home-main' },
    el('section', { className: 'home-hero', 'aria-labelledby': 'home-title' },
      el('div', { className: 'hero-copy' },
        el('h1', { id: 'home-title' },
          el('span', { className: 'hero-title-zh' }, '校園自走車投遞網站'),
          el('span', { className: 'hero-title-en' }, 'Go by ', el('span', {}, 'myself'))
        ),
        el('p', { className: 'lead' }, '在校園四站之間寄送物品。', el('br'), '選好起點和終點，沿途追蹤自走車。'),
        options.heroAction ?? el('a', { className: 'button button--signal hero-cta', href: '#home-access' }, modeCopy.cta, icon('arrow'))
      ),
      el('div', { className: 'hero-map-shell' },
        preview,
        el('div', { className: 'hero-map-caption' },
          el('span', {}, icon('map'), '校園路線示意'),
          map?.querySelector('animateMotion') ? el('button', {
            className: 'map-replay', type: 'button', onclick: () => map.setCurrentTime(0)
          }, icon('replay'), '重播路線') : null
        )
      ),
      el('div', { className: 'hero-guide' },
        el('ol', { className: 'hero-steps', 'aria-label': '投遞流程摘要' },
          el('li', {}, icon('box'), '放入物品'),
          el('li', {}, icon('route'), '沿線追蹤'),
          el('li', {}, icon('shield'), '憑碼取件')
        ),
        el('a', { href: '#home-access' }, '寄件與取件', icon('down'))
      )
    ),
    el('section', { id: 'home-access', className: 'home-access', 'aria-label': '選擇你要做的事' },
      authPanel(options),
      el('div', { className: 'access-intro' },
        el('section', { className: 'role-choice', 'aria-label': '取件入口' },
          el('h2', {}, icon('pickup'), '我要取件'),
          el('h3', {}, '收到取件通知了嗎？'),
          el('p', {}, '開啟信中的連結，或輸入取件代號。取件不需登入或註冊。'),
          el('button', {
            className: 'button button--secondary button--full', type: 'button', onclick: options.goToPickup
          }, '輸入取件代號', icon('arrow'))
        ),
        el('div', { className: 'access-safety-note' },
          icon('shield'),
          el('div', {}, el('strong', {}, '學生專題，非官方服務'), el('p', {}, modeCopy.intro))
        )
      )
    )
  );
}
