import { el, liveRegion, PROJECT_NAME, projectMark } from './dom.js';
import { icon } from './icon.js';
import { authPanel, homeScreen } from './home.js';
import {
  emptyState,
  errorBanner,
  fieldShell,
  siteFooter,
  siteHeader,
  sitePicker,
  statusHero,
  stepper,
  summaryItem
} from './components.js';
import { clearVehicleMotionState, createRouteSelector, progressAlongJourney } from '../map/map-view.js';
import { estimateRemainingSeconds, trackProgress } from '../domain/arrival.js';
import { DEFAULT_SITE_ID, journeyToDraw, locationByCode, locationsForSite, siteById, siteOfCode, sitesWithService } from '../map/route-graph.js';
import { ITEM_TYPES, maskEmail, maskPhone, validateDeliveryInput } from '../domain/validation.js';
import { compartmentRequest, notificationCopy, pickupPhase, recipientNotice, stepForStatus, unreachableFrom } from '../domain/presentation.js';
import { routeValidationView } from '../operator/route-validation-view.js';
import {
  authAlternative,
  cancelledCopy,
  credentialCallout,
  dispatchIntro,
  googleDisabled,
  googleHelp,
  loadButtonLabel,
  manualLoadNotice,
  modeBanner,
  modePrivacyLead,
  modeSupportSection,
  modeToolbar,
  pickupCompletionExit,
  recipientHandoff,
  homeModeCopy,
  notificationDisclaimer,
  pickupOpenAction,
  recipientBadge,
  recoveryText,
  supportCopy
} from '#mode-presentation';

// Remember only a display preference across the existing Google redirect.
// A preference cannot grant access to a site.
const SITE_KEY = 'go-by-myself:site';
function preferredSite() {
  const requested = siteById(new URLSearchParams(window.location.search).get('site'));
  if (requested) return requested.id;
  try {
    return siteById(window.sessionStorage.getItem(SITE_KEY))?.id ?? null;
  } catch { return null; }
}

/** @param {string} path */
function pickupRefFromPath(path) {
  const match = /^\/pickup\/([^/]+)\/?$/.exec(path);
  if (!match) return '';
  try { return decodeURIComponent(match[1]); } catch { return ''; }
}

export class Application {
  /** @param {HTMLElement} root @param {any} adapter */
  constructor(root, adapter) {
    this.root = root;
    this.adapter = adapter;
    this.state = adapter.snapshot();
    /** @type {'login'|'signup'} */
    this.authTab = 'login';
    this.recoveryOpen = false;
    this.authNotice = '';
    this.uiError = null;
    /** @type {Record<string, string>} */
    this.fieldErrors = {};
    this.arrivalSamples = [];
    this.arrivalJourneyKey = null;
    this.busy = false;
    this.operatorSelection = { vehicleId: '', legId: '' };
    /** 寄件人在第一步選的場地；還沒選時由已選的放件站推出。 @type {string|null} */
    this.siteId = preferredSite();
    this.route = window.location.pathname;
    /** 已經取過內容的那一筆，避免同一頁重複去拿。 */
    this.loadedPickupRef = '';
    /** 還沒查完之前不要說「找不到」—— 那是還沒有答案，不是答案是沒有。 */
    this.pickupContextLoading = Boolean(pickupRefFromPath(this.route));
    this.unsubscribe = adapter.subscribe((state) => {
      this.state = state;
      this.render();
    });
    window.addEventListener('popstate', () => {
      this.route = window.location.pathname;
      if (this.route === '/') this.siteId = preferredSite();
      this.render();
      void this.#enterRoute();
    });
  }

  async start() {
    this.render();
    if (typeof this.adapter.initialize === 'function') {
      await this.#run(() => this.adapter.initialize(), false);
    }
    if (this.route === '/' && this.state.session) {
      this.navigate(this.state.delivery ? '/delivery/current' : '/delivery/new');
    }
    await this.#enterRoute();
  }

  /**
   * 有些路由要先去拿資料才畫得出來。三個進入點 —— 開站、站內導覽、上一頁 ——
   * 都必須經過這裡：先前只有開站會載入，所以從「我要取件」輸入代號跳過去的
   * 收件人，會永遠停在「找不到可用的取件資訊」，除非他自己重新整理。
   */
  async #enterRoute() {
    if (this.route.startsWith('/pickup/') && typeof this.adapter.loadPickupContext === 'function') {
      const publicRef = pickupRefFromPath(this.route);
      if (publicRef && publicRef !== this.loadedPickupRef) {
        this.loadedPickupRef = publicRef;
        this.pickupContextLoading = true;
        this.render();
        await this.#run(() => this.adapter.loadPickupContext(publicRef), false);
        this.pickupContextLoading = false;
        this.render();
      }
      return;
    }
    if (this.route === '/operator/route-validation' && typeof this.adapter.loadRouteValidationWorkspace === 'function') {
      await this.#run(() => this.adapter.loadRouteValidationWorkspace(), false);
    }
  }

  /** @param {string} path */
  navigate(path) {
    if (path !== window.location.pathname) window.history.pushState({}, '', path);
    this.route = path;
    window.scrollTo({ top: 0, behavior: 'instant' });
    this.render();
    void this.#enterRoute();
  }

  /** @param {number} step */
  #setWizardStep(step) {
    if (this.uiError?.fieldErrors) {
      this.uiError = null;
      this.fieldErrors = {};
    }
    this.adapter.setWizardStep(step);
    window.scrollTo({ top: 0, behavior: 'instant' });
    requestAnimationFrame(() => {
      const heading = /** @type {HTMLElement|null} */ (document.querySelector('#main-content h1'));
      if (!heading) return;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      heading.addEventListener('blur', () => heading.removeAttribute('tabindex'), { once: true });
    });
  }

  /** @param {() => unknown|Promise<unknown>} action @param {boolean} [markBusy] */
  async #run(action, markBusy = true) {
    if (this.busy && markBusy) return false;
    if (markBusy) this.busy = true;
    this.uiError = null;
    this.render();
    try {
      await action();
      return true;
    } catch (error) {
      const fieldErrors = error && typeof error === 'object' && 'fieldErrors' in error && error.fieldErrors
        ? /** @type {Record<string,string>} */ (error.fieldErrors)
        : null;
      this.uiError = {
        code: error && typeof error === 'object' && 'code' in error ? String(error.code) : 'UNEXPECTED_ERROR',
        message: error instanceof Error ? error.message : '操作未完成，請安全重試。',
        retryable: Boolean(error && typeof error === 'object' && 'retryable' in error && error.retryable),
        // Carried so the banner can tell a form the reader can fix from a fault
        // they would have to report.
        fieldErrors
      };
      if (fieldErrors) this.fieldErrors = fieldErrors;
      return false;
    } finally {
      if (markBusy) this.busy = false;
      this.render();
    }
  }

  render() {
    const pickupRef = pickupRefFromPath(this.route);
    const isPickup = this.route === '/pickup' || this.route.startsWith('/pickup/');
    document.title = isPickup ? `安全取件｜${PROJECT_NAME}` : `${PROJECT_NAME}｜自走車投遞`;
    if (pickupRef) {
      this.root.replaceChildren(this.#recipientPage(pickupRef));
      return;
    }

    const header = siteHeader({
      banner: modeBanner(),
      session: this.state.session,
      hasDelivery: Boolean(this.state.delivery),
      navigate: (path) => this.navigate(path),
      onSignOut: () => {
        if (this.state.delivery && !['completed', 'cancelled', 'delivery_failed'].includes(this.state.delivery.status)) {
          const confirmed = window.confirm('登出不會中止目前投遞。確定要登出嗎？');
          if (!confirmed) return;
        }
        void this.#run(async () => {
          await this.adapter.signOut();
          this.navigate('/');
        });
      }
    });

    let content;
    if (this.route === '/privacy') content = this.#privacyPage();
    else if (this.route === '/support') content = this.#supportPage();
    else if (this.route === '/operator/route-validation') content = this.#routeValidationPage();
    // 取件不需要帳號，所以這一條必須排在 session 檢查前面 —— 否則沒登入的
    // 收件人一按「我要取件」就被彈回首頁，而那正是他唯一該走的入口。
    else if (isPickup) content = this.#pickupEntryPage();
    else if (!this.state.session || this.route === '/') content = homeScreen(this.#homeOptions());
    else if (this.route.startsWith('/delivery')) content = this.#deliveryPage();
    else content = this.#notFound();

    const toolbar = modeToolbar(this.state, this.adapter, (path) => this.navigate(path));
    this.root.replaceChildren(
      header,
      content,
      ...(toolbar ? [toolbar] : []),
      siteFooter(),
      liveRegion(this.#liveMessage())
    );
  }

  #homeOptions() {
    // Account tabs and help change one panel. Keep the map's playback position.
    const refreshPanel = () => {
      this.root.querySelector('.auth-panel')?.replaceWith(authPanel(this.#homeOptions()));
    };
    const guestOptions = {
      adapter: this.adapter,
      navigate: (path) => this.navigate(path),
      run: (action) => this.#run(action),
      setNotice: (message) => {
        this.authNotice = message;
        this.render();
      }
    };
    return {
      homeModeCopy,
      sites: sitesWithService(this.state.servicePairs),
      siteId: this.siteId ?? siteOfCode(this.state.draft?.pickupCode) ?? DEFAULT_SITE_ID,
      selectSite: (id) => {
        this.#rememberSite(id);
        const url = new URL(window.location.href);
        url.searchParams.set('site', id);
        window.history.replaceState(window.history.state, '', url);
      },
      resume: this.state.session ? () => this.navigate(this.state.delivery ? '/delivery/current' : '/delivery/new') : undefined,
      authTab: this.authTab,
      recoveryOpen: this.recoveryOpen,
      authNotice: this.authNotice,
      error: this.uiError ?? this.state.actionError,
      googleDisabled,
      googleHelp,
      recoveryText,
      goToPickup: () => this.navigate('/pickup'),
      setAuthTab: (tab) => {
        this.authTab = tab;
        this.authNotice = '';
        this.uiError = null;
        refreshPanel();
      },
      toggleRecovery: () => {
        this.recoveryOpen = !this.recoveryOpen;
        refreshPanel();
      },
      google: () => void this.#run(async () => {
        if (this.siteId) this.#rememberSite(this.siteId);
        await this.adapter.signInWithGoogle(this.authTab);
        this.navigate('/delivery/new');
      }),
      authAlternative: authAlternative(guestOptions),
      heroAction: authAlternative({ ...guestOptions, hero: true }),
      dismissError: () => {
        this.uiError = null;
        this.adapter.clearError?.();
        this.render();
      }
    };
  }

  #deliveryPage() {
    const delivery = this.state.delivery;
    if (delivery) return this.#statusPage(delivery);
    const step = Math.max(2, Math.min(4, this.state.wizardStep));
    if (step === 2) return this.#pickupStep();
    if (step === 3) return this.#detailsStep();
    return this.#confirmationStep();
  }

  /** @param {number} current @param {Node} body */
  #flowMain(current, body) {
    // Only animate a new step, never a refresh of the same vehicle position.
    const changed = this.root.querySelector('.flow-main')?.getAttribute('data-step') !== String(current);
    return el('main', { id: 'main-content', className: changed ? 'flow-main is-entering' : 'flow-main', 'data-step': current },
      stepper(current),
      errorBanner(this.uiError ?? this.state.actionError, () => {
        if (this.uiError?.fieldErrors && current === 3 && !this.state.actionError) {
          // A full render here would erase corrections still in the form.
          this.uiError = null;
          this.root.querySelector('.flow-main > .alert')?.remove();
          this.#focusInvalidField();
          return;
        }
        this.uiError = null;
        this.adapter.clearError?.();
        this.render();
      }),
      body
    );
  }

  /** @param {string} siteId */
  #rememberSite(siteId) {
    this.siteId = siteId;
    try { window.sessionStorage.setItem(SITE_KEY, siteId); } catch { /* In-memory preference still works. */ }
  }

  #currentSiteId() {
    const sites = sitesWithService(this.state.servicePairs);
    const preferred = this.siteId ?? siteOfCode(this.state.draft.pickupCode);
    return sites.find((site) => site.id === preferred)?.id ?? sites[0]?.id ?? DEFAULT_SITE_ID;
  }

  #pickupStep() {
    const sites = sitesWithService(this.state.servicePairs);
    const currentSite = this.#currentSiteId();
    const pairs = this.state.servicePairs ?? [];
    const unavailable = locationsForSite(currentSite)
      .filter((stop) => pairs.length && !pairs.some((pair) =>
        pair.fromStopCode === stop.code && siteOfCode(pair.toStopCode) === currentSite && pair.toStopCode !== stop.code))
      .map((stop) => stop.code);
    const pickup = this.state.draft.pickupCode;
    const selected = siteOfCode(pickup) === currentSite && !unavailable.includes(pickup) ? pickup : '';
    const continueAction = el('div', { className: 'map-list-footer' },
      el('div', { className: 'selection-status', role: 'status' }, icon(selected ? 'check' : 'pin'),
        selected
          ? `已選擇：${locationByCode(selected)?.name ?? '核准站點'}`
          : '請先選擇一個放件站點'),
      el('button', {
        className: 'button button--primary',
        type: 'button',
        disabled: !selected,
        onclick: () => this.#setWizardStep(3)
      }, '繼續填寫投遞資料', icon('arrow'))
    );
    const routeSelector = createRouteSelector({
      id: 'pickup-location',
      label: '放件站點',
      siteId: currentSite,
      disabledCodes: unavailable,
      selectedCode: selected,
      pickupCode: selected,
      interactive: true,
      footer: continueAction,
      onSelect: (code) => {
        this.#rememberSite(currentSite);
        const previous = this.state.draft.dropoffCode;
        const valid = previous && previous !== code && siteOfCode(previous) === currentSite
          && (!pairs.length || pairs.some((pair) => pair.fromStopCode === code && pair.toStopCode === previous));
        this.adapter.saveDraft({ pickupCode: code, dropoffCode: valid ? previous : '' });
      }
    });
    return this.#flowMain(2, el('div', { className: 'flow-card' },
      el('div', { className: 'flow-heading site-heading' },
        el('div', {}, el('h1', {}, '你要在哪裡放入物品？'),
          el('p', {}, '選擇碰面站點，放件與收件須在同一場地。')),
        sites.length > 1 ? sitePicker(sites, currentSite, (id) => {
          this.#rememberSite(id);
          this.adapter.saveDraft({ pickupCode: '', dropoffCode: '' });
        }, '投遞場地') : el('strong', { className: 'site-name' }, icon('map'), siteById(currentSite)?.name)
      ),
      routeSelector
    ));
  }

  #focusInvalidField() {
    const field = this.root.querySelector('fieldset[aria-invalid="true"] input:enabled, .field--error :is(input, textarea, select)');
    if (field instanceof HTMLElement) field.focus();
  }

  #detailsStep() {
    const draft = this.state.draft;
    const pickup = locationByCode(draft.pickupCode);
    const dropoff = locationByCode(draft.dropoffCode);
    const form = el('form', { className: 'delivery-form', novalidate: true });
    const editPickup = () => {
      this.adapter.saveDraft(typedFields());
      this.#setWizardStep(2);
    };
    form.append(el('section', { className: 'route-choice-summary', 'aria-label': '目前投遞路線' },
      el('div', { className: 'route-choice-summary__path' },
        el('div', {}, el('span', {}, '放件'), el('strong', {}, pickup?.name ?? '尚未選擇')),
        icon('arrow'),
        el('div', {}, el('span', {}, '收件'), el('strong', {}, dropoff?.name ?? '請選擇'))
      ),
      el('button', { className: 'text-button', type: 'button', onclick: editPickup }, icon('edit'), '修改放件地點')
    ));
    // Choosing a stop saves the draft, which re-renders this whole form from the
    // draft. Anything typed but not yet saved would be rebuilt as empty — so the
    // reader fills the form in, picks a stop, and silently loses the lot, then
    // gets told the fields are missing. Carry what is on screen along with it.
    const typedFields = () => {
      const data = new FormData(form);
      return {
        recipientName: String(data.get('recipientName') ?? ''),
        recipientPhone: String(data.get('recipientPhone') ?? ''),
        recipientEmail: String(data.get('recipientEmail') ?? ''),
        itemType: String(data.get('itemType') ?? ''),
        note: String(data.get('note') ?? '')
      };
    };
    const unreachable = unreachableFrom(
      draft.pickupCode, this.state.servicePairs,
      locationsForSite(siteOfCode(draft.pickupCode) ?? this.#currentSiteId()).map((location) => location.code));
    const destinations = createRouteSelector({
      id: 'dropoff-location',
      label: '選取收件地點',
      hint: unreachable.length ? '灰色站點的路線尚未完成示教，暫不提供選取。' : '選擇收件站後，可展開地圖查看方向。',
      activeRouteParts: journeyToDraw(draft).parts,
      selectedCode: draft.dropoffCode,
      pickupCode: draft.pickupCode,
      dropoffCode: draft.dropoffCode,
      // 沒有示教過的組合不給選：那不是偏好，是車上沒有那張圖也沒有那條路徑。
      disabledCodes: [draft.pickupCode, ...unreachable],
      interactive: true,
      compact: true,
      onSelect: (code) => this.adapter.saveDraft({ ...typedFields(), dropoffCode: code })
    });
    if (this.fieldErrors.dropoffCode && !draft.dropoffCode) {
      const list = destinations.querySelector('fieldset');
      list?.setAttribute('aria-invalid', 'true');
      list?.setAttribute('aria-describedby', 'dropoff-error');
      destinations.append(el('p', { id: 'dropoff-error', className: 'field-error' }, this.fieldErrors.dropoffCode));
    }
    form.append(destinations);

    const fields = el('div', { className: 'form-grid' });
    fields.append(
      this.#textField('recipientName', '收件人姓名', draft.recipientName, { autocomplete: 'name', maxlength: '50', required: true, placeholder: '請輸入姓名' }),
      this.#textField('recipientPhone', '台灣手機號碼', draft.recipientPhone, { autocomplete: 'tel', inputmode: 'tel', placeholder: '0912345678', required: true, help: '現場需要協助時聯絡收件人。' }),
      // 取件碼是寄到這個信箱的 —— 沒有它，收件人就沒有辦法取件。
      this.#textField('recipientEmail', 'Email', draft.recipientEmail, { autocomplete: 'email', type: 'email', maxlength: '254', required: true, placeholder: 'name@example.com', help: '請確認信箱正確，收件人需要用它接收取件碼。' }),
      this.#selectField('itemType', '物品類型', draft.itemType, ITEM_TYPES),
      this.#textArea('note', '備註（選填）', draft.note, { maxlength: '300', help: '請勿填入不必要的個人資料。最多 300 字。' })
    );
    form.append(fields);
    form.append(el('div', { className: 'action-row' },
      el('button', { className: 'button button--ghost', type: 'button', onclick: editPickup }, icon('back'), '返回放件地點'),
      el('button', { className: 'button button--primary', type: 'submit' }, '檢查並前往確認', icon('arrow'))
    ));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const candidate = {
        ...draft,
        recipientName: data.get('recipientName'),
        recipientPhone: data.get('recipientPhone'),
        recipientEmail: data.get('recipientEmail'),
        itemType: data.get('itemType'),
        note: data.get('note')
      };
      const validation = validateDeliveryInput(candidate);
      this.adapter.saveDraft(candidate);
      this.fieldErrors = validation.errors;
      if (!Object.keys(validation.errors).length) this.#setWizardStep(4);
      else {
        // 帶上欄位錯誤，橫幅才知道這是可以自己修好的表單，而不是要回報的當機。
        this.uiError = { code: 'DELIVERY_VALIDATION_FAILED', message: '請修正標示的欄位。', retryable: false, fieldErrors: validation.errors };
        this.render();
        requestAnimationFrame(() => this.#focusInvalidField());
      }
    });
    return this.#flowMain(3, el('div', { className: 'flow-card' },
      el('div', { className: 'flow-heading flow-heading--compact' },
        el('h1', {}, '填寫投遞資料'),
        el('p', {}, `${siteById(pickup?.siteId)?.name ?? ''} · 選擇收件站，再填寫收件人和物品資訊。`)
      ),
      form
    ));
  }

  /** @param {string} id @param {string} label @param {string} value @param {{autocomplete?:string,maxlength?:string,required?:boolean,inputmode?:string,placeholder?:string,type?:string,help?:string}} [options] */
  #textField(id, label, value, options = {}) {
    const error = this.fieldErrors[id];
    const shell = fieldShell(id, label, error);
    const { help, ...inputOptions } = options;
    const describedBy = [error ? `${id}-error` : '', help ? `${id}-help` : ''].filter(Boolean).join(' ');
    shell.wrapper.append(el('input', {
      id,
      name: id,
      type: inputOptions.type ?? 'text',
      value,
      'aria-invalid': error ? 'true' : 'false',
      'aria-describedby': describedBy || null,
      ...inputOptions
    }));
    if (help) shell.wrapper.append(el('p', { id: `${id}-help`, className: 'field-help' }, help));
    shell.appendError();
    return shell.wrapper;
  }

  /** @param {string} id @param {string} label @param {string} value @param {ReadonlyArray<readonly [string,string]>} choices */
  #selectField(id, label, value, choices) {
    const error = this.fieldErrors[id];
    const shell = fieldShell(id, label, error);
    shell.wrapper.append(el('select', { id, name: id, value, 'aria-invalid': error ? 'true' : 'false', 'aria-describedby': error ? `${id}-error` : null },
      ...choices.map(([optionValue, optionLabel]) => el('option', { value: optionValue, selected: value === optionValue }, optionLabel))
    ));
    shell.appendError();
    return shell.wrapper;
  }

  /** @param {string} id @param {string} label @param {string} value @param {{maxlength?:string,help?:string}} [options] */
  #textArea(id, label, value, options = {}) {
    const error = this.fieldErrors[id];
    const shell = fieldShell(id, label, error);
    shell.wrapper.classList.add('field--wide');
    const textarea = el('textarea', {
      id,
      name: id,
      rows: '3',
      maxlength: options.maxlength,
      'aria-invalid': error ? 'true' : 'false',
      'aria-describedby': [error ? `${id}-error` : '', options.help ? `${id}-help` : ''].filter(Boolean).join(' ') || null
    }, value);
    const count = el('span', { className: 'field-count', 'aria-hidden': 'true' });
    const updateCount = () => { count.textContent = `${textarea.textLength} / ${textarea.maxLength}`; };
    updateCount();
    textarea.addEventListener('input', updateCount);
    shell.wrapper.append(textarea, el('p', { id: `${id}-help`, className: 'field-help' }, options.help, count));
    shell.appendError();
    return shell.wrapper;
  }

  #confirmationStep() {
    const draft = this.state.draft;
    const pickup = locationByCode(draft.pickupCode);
    const dropoff = locationByCode(draft.dropoffCode);
    const item = ITEM_TYPES.find(([value]) => value === draft.itemType)?.[1] ?? draft.itemType;
    return this.#flowMain(4, el('div', { className: 'flow-card flow-card--narrow' },
      el('div', { className: 'flow-heading' },
        el('h1', {}, '確認投遞內容'),
        el('p', {}, '請核對站點與收件資料。確認後再叫車。')
      ),
      el('dl', { className: 'summary-grid' },
        summaryItem('放件地點', pickup ? `${pickup.name}｜${pickup.detail}` : '未選擇'),
        summaryItem('收件地點', dropoff ? `${dropoff.name}｜${dropoff.detail}` : '未選擇'),
        summaryItem('收件人', draft.recipientName),
        summaryItem('手機', maskPhone(draft.recipientPhone.startsWith('+886') ? draft.recipientPhone : (validateDeliveryInput(draft).value.recipientPhone))),
        summaryItem('Email', maskEmail(draft.recipientEmail)),
        summaryItem('物品', item),
        summaryItem('備註', draft.note || '無')
      ),
      el('div', { className: 'privacy-callout' },
        icon('shield'),
        el('p', {}, '收件資料只用於這次投遞、取件與必要聯絡。')
      ),
      el('p', { className: 'cancellation-copy' }, '派車前可直接取消。車輛開始執行後，需等系統確認車輛和物品安全，才會完成取消。'),
      el('div', { className: 'action-row' },
        el('button', { className: 'button button--ghost', type: 'button', onclick: () => this.#setWizardStep(3) }, icon('back'), '返回編輯'),
        el('button', {
          className: 'button button--primary',
          type: 'button',
          disabled: this.busy,
          'aria-busy': this.busy ? 'true' : 'false',
          onclick: () => void this.#run(async () => {
            await this.adapter.confirmDraft();
            this.navigate('/delivery/current');
          })
        }, this.busy ? '正在建立投遞…' : '確認投遞', icon(this.busy ? 'clock' : 'check'))
      )
    ));
  }

  /** @param {any} delivery */
  #statusPage(delivery) {
    const currentStep = stepForStatus(delivery.status);
    const pickup = locationByCode(delivery.pickupCode);
    const dropoff = locationByCode(delivery.dropoffCode);
    const telemetry = this.state.telemetry;
    const sameSite = pickup && siteOfCode(telemetry.routeFromStopCode) === pickup.siteId
      && siteOfCode(telemetry.routeToStopCode) === pickup.siteId;
    const journey = journeyToDraw({
      liveFromCode: sameSite ? telemetry.routeFromStopCode : null,
      liveToCode: sameSite ? telemetry.routeToStopCode : null,
      pickupCode: delivery.pickupCode,
      dropoffCode: delivery.dropoffCode
    });
    const activeRouteParts = journey.parts;
    // 進度要用**整趟**的比例，不是當前這一條邊的。一趟 LIBRARY→ADMIN 橫跨
    // 三條邊，直接用邊的比例會在每個站點歸零，而估算也會倒數到下一站而不是
    // 終點 —— 那正是「本段 100%」卻還要再走兩段的來源。
    const journeyKey = activeRouteParts.map((part) => `${part.edgeId}:${part.forward}`).join('>');
    const journeyProgress = progressAlongJourney(activeRouteParts, telemetry.position);
    // Sampled here rather than in the adapter: the estimate belongs to what is
    // on screen, and both adapters feed this same state.
    this.arrivalSamples = trackProgress(this.arrivalSamples, journeyProgress, journeyKey,
                                        this.arrivalJourneyKey, Date.now());
    this.arrivalJourneyKey = journeyKey;
    const etaSeconds = estimateRemainingSeconds(this.arrivalSamples);
    const changingLeg = ['preparing', 'localizing'].includes(telemetry.vehicleState);
    const routeId = `delivery-route-${delivery.id}`;
    const routeFirst = ['dispatching', 'loaded', 'in_transit', 'arrived_dropoff', 'awaiting_recipient', 'compartment_open_for_recipient', 'picked_up'].includes(delivery.status);
    const showRoute = !['completed', 'cancelled', 'delivery_failed'].includes(delivery.status);
    const route = showRoute ? createRouteSelector({
      id: routeId,
      // 標題要說出畫的是什麼：實際派車中才是「車輛前往…」，否則是投遞的路線計畫。
      label: journey.live ? '車輛行駛路線' : '投遞路線與站點',
      hint: [siteById(pickup?.siteId)?.name,
        [locationByCode(journey.live ? telemetry.routeFromStopCode : delivery.pickupCode)?.name,
          locationByCode(journey.live ? telemetry.routeToStopCode : delivery.dropoffCode)?.name].filter(Boolean).join(' → ')
      ].filter(Boolean).join(' · '),
      pickupCode: delivery.pickupCode,
      dropoffCode: delivery.dropoffCode,
      interactive: false,
      // 狀態頁只留放件與收件兩站。中途經過的站在這裡沒有作用，畫出來只是把
      // 注意力從「我的東西在哪」拉走。
      onlyDeliveryStops: true,
      activeEdgeIds: telemetry.activeEdgeIds,
      activeRouteParts,
      showLocationList: false,
      // 這筆投遞的進度優先；沒有進度時（還沒出發、已經送達、或根本沒在送件）
      // 就畫車輛自己在哪 —— 車停著不代表它不在地圖上。
      vehiclePosition: ['off_route', 'invalid'].includes(telemetry.positionQuality)
        ? null
        : (telemetry.position ?? telemetry.vehiclePosition ?? null),
      animateVehicle: telemetry.positionQuality === 'valid' && telemetry.connectivity === 'online' && telemetry.vehicleState === 'moving'
    }) : null;
    if (!showRoute) clearVehicleMotionState(routeId);
    const transitionNotice = changingLeg ? el('div', { className: 'route-transition-notice', role: 'status' },
      el('strong', {}, '車輛正在準備下一段路線'),
      el('span', {}, '重新定位完成前，地圖保留最後一筆可信位置。')) : null;
    const primary = el('div', { className: `status-primary${routeFirst ? ' status-primary--route-first' : ''}` },
      statusHero({ status: delivery.status, telemetry: { ...telemetry, etaSeconds, journeyProgress }, doorless: this.state.vehicle?.hasCompartment === false })
    );
    if (transitionNotice) primary.append(transitionNotice);
    if (routeFirst && route) primary.append(route);
    primary.append(this.#statusActions(delivery));
    if (!routeFirst && route) primary.append(route);

    const body = el('div', { className: 'status-layout' },
      primary,
      el('aside', { className: 'status-aside', 'aria-label': '投遞摘要' },
        el('section', { className: 'aside-section' },
          el('h2', {}, icon('box'), '本次投遞'),
          el('dl', { className: 'compact-summary' },
            summaryItem('場地', siteById(pickup?.siteId)?.name ?? '—'),
            summaryItem('放件', pickup?.name ?? ''),
            summaryItem('收件', dropoff?.name ?? ''),
            summaryItem('車輛', 'GBM-01 · 綠白識別')
          )
        ),
        el('section', { className: 'aside-section' },
          el('h2', {}, icon('pin'), '車輛位置'),
          el('p', { className: `status-chip status-chip--${telemetry.connectivity}` }, icon(telemetry.connectivity === 'online' ? 'signal' : 'clock'), this.#connectivityLabel(telemetry.connectivity)),
          el('p', { className: 'muted' }, telemetry.observedAt ? `最後可信更新：${this.#formatTime(telemetry.observedAt)}` : '收到第一筆可靠位置後，地圖才會顯示車輛。')
        ),
        this.state.notificationState ? el('section', { className: 'aside-section' },
          el('h2', {}, icon('mail'), '收件通知'),
          el('p', {}, notificationCopy(this.state.notificationState)),
          notificationDisclaimer()
        ) : null,
        el('section', { className: 'aside-section aside-section--help' },
          el('h2', {}, icon('help'), '需要協助？'),
          el('p', {}, supportCopy),
          el('a', { href: '/support' }, '查看協助與安全說明')
        )
      )
    );
    return this.#flowMain(currentStep, body);
  }

  /** @param {any} delivery */
  #statusActions(delivery) {
    const status = delivery.status;
    const doorless = this.state.vehicle?.hasCompartment === false;
    // Some controls only exist in one build. Let el() omit absent children.
    const actions = [];
    if (status === 'confirmed') {
      actions.push(
        el('p', {}, dispatchIntro),
        el('button', { className: 'button button--primary', type: 'button', disabled: this.busy, onclick: () => void this.#run(() => this.adapter.startDispatch()) }, icon('robot'), '呼叫車輛')
      );
    } else if (status === 'dispatching') {
      actions.push(el('div', { className: 'pending-row', role: 'status' }, el('span', { className: 'spinner', 'aria-hidden': 'true' }), '已派車，請等候車輛抵達放件站。'));
    } else if (status === 'arrived_pickup') {
      const compartment = compartmentRequest(this.state.command);
      actions.push(el('p', {}, doorless
        ? '請先核對車輛 GBM-01 與站點。這台車沒有艙門，按下後會直接開放放件。'
        : '請先核對車輛 GBM-01 與站點，再要求開啟置物艙。'));
      if (compartment.phase === 'refused') {
        // 車輛已經拒絕過。把理由說出來，並且不再把按鈕重新打開。
        actions.push(el('p', { className: 'notice notice--warning', role: 'alert' }, compartment.message));
      } else {
        actions.push(el('button', {
          className: 'button button--primary',
          type: 'button',
          disabled: this.busy || compartment.phase === 'waiting',
          onclick: () => void this.#run(() => this.adapter.requestSenderOpen())
        }, icon(compartment.phase === 'waiting' ? 'clock' : doorless ? 'box' : 'unlock'),
        compartment.phase === 'waiting' ? '正在確認車輛…' : (doorless ? '開始放件' : '開啟置物艙')));
      }
    } else if (status === 'compartment_open_for_sender') {
      // 這台車是開放式載台，沒有艙門可關。照著關門的指示走只會讓人找不到艙門。
      actions.push(
        doorless
          ? el('ol', { className: 'instruction-list' },
            el('li', {}, '將小型物品平穩放入車上的置物區。'),
            el('li', {}, '確認物品放穩，行進中不會滑落。'),
            el('li', {}, '退到安全距離後，按下「確認放妥，準備出發」。')
          )
          : el('ol', { className: 'instruction-list' },
            el('li', {}, '將小型物品平穩放入置物艙。'),
            el('li', {}, '確認物品不會阻擋艙門。'),
            el('li', {}, '關閉艙門後再按下確認。')
          ),
        manualLoadNotice(this.state.scenario),
        el('button', {
          className: 'button button--primary',
          type: 'button',
          disabled: this.busy,
          onclick: () => void this.#run(() => this.adapter.confirmLoaded())
        }, icon('check'), doorless ? '確認放妥，準備出發' : loadButtonLabel(this.state.scenario))
      );
    } else if (status === 'loaded') {
      actions.push(el('div', { className: 'pending-row', role: 'status' }, el('span', { className: 'spinner', 'aria-hidden': 'true' }), '已收到放件確認，正在檢查出發條件。'));
    } else if (status === 'in_transit') {
      actions.push(el('p', {}, '車輛正在前往收件站。收到可靠位置後，地圖會自動更新。'));
    } else if (['arrived_dropoff', 'awaiting_recipient'].includes(status)) {
      // 取件碼是收件人的鑰匙，寄件人只看得到它寄出去了沒。
      const notice = recipientNotice(this.state.notification, status);
      actions.push(el('p', { role: 'status' }, notice.canReveal && !this.adapter.issuePickupCode
        ? '通知服務未設定，請使用下方取件碼。' : notice.message));
      if (notice.canReveal) {
        // 明碼只在剛產生的那一次回來過；重整之後就不在了，伺服器只留 digest。
        actions.push(
          this.state.pickupCode
            ? el('div', { className: 'pickup-code-reveal', role: 'status' },
              el('span', {}, '取件碼'),
              el('strong', { className: 'pickup-code-value' }, this.state.pickupCode),
              el('small', {}, '只顯示這一次，離開畫面就看不到了。重新產生會讓舊碼立刻失效。'))
            : credentialCallout('sender'),
          typeof this.adapter.issuePickupCode === 'function' ? el('button', {
            className: 'button button--secondary',
            type: 'button',
            disabled: this.busy,
            onclick: () => void this.#run(() => this.adapter.issuePickupCode())
          }, this.state.pickupCode ? '重新產生取件碼' : '改用人工轉交') : null
        );
      }
      if (status === 'awaiting_recipient') {
        // 取件是收件人的事，寄件人手上不該有一條直接進取件頁的路 —— 那正是
        // 「取件碼不經過寄件人」要擋掉的同一件事。展示模式例外：那裡本來就是
        // 一個人走完兩個角色，收起連結只會讓展示斷在半路。
        actions.push(recipientHandoff(delivery.publicRef));
      }
    } else if (status === 'compartment_open_for_recipient') {
      actions.push(
        el('p', {}, doorless ? '收件人已通過驗證，正在等待取件確認。' : '收件艙已開啟，請等待收件人取出物品並關好艙門。'),
        recipientHandoff(delivery.publicRef, { compact: true })
      );
    } else if (status === 'picked_up') {
      actions.push(el('div', { className: 'pending-row', role: 'status' }, el('span', { className: 'spinner', 'aria-hidden': 'true' }), '已收到取件資訊，正在完成最後確認。'));
    } else if (status === 'completed') {
      actions.push(this.#completionPanel(delivery));
    } else if (['cancel_requested', 'returning_to_base'].includes(status)) {
      actions.push(el('div', { className: 'alert alert--warning', role: 'status' }, status === 'cancel_requested' ? '取消要求已收到，但尚未完成。系統正在決定安全處置。' : '車輛正在返回安全位置；物品保管責任確認後才會顯示已取消。'));
    } else if (status === 'cancelled') {
      actions.push(el('p', {}, cancelledCopy), this.#newDeliveryButton());
    } else if (status === 'delivery_failed') {
      actions.push(
        el('div', { className: 'alert alert--danger' }, doorless
          ? '投遞無法繼續。請保持物品原狀，等待現場人員協助。'
          : '投遞無法繼續。請保持物品與艙門原狀，等待現場人員協助。'),
        // 這是終態：沒有按鈕的話，寄件人就停在一則公告前面，什麼都做不了。
        this.#newDeliveryButton()
      );
    }

    const cancelStatuses = ['confirmed', 'dispatching', 'arrived_pickup', 'compartment_open_for_sender', 'loaded', 'in_transit'];
    if (cancelStatuses.includes(status)) {
      actions.push(el('button', {
        className: 'button button--danger-ghost',
        type: 'button',
        onclick: () => void this.#run(() => this.adapter.requestCancel())
      }, ['loaded', 'in_transit'].includes(status) ? '提出取消要求' : '取消本次投遞'));
    }
    return el('section', { className: 'status-actions', 'aria-label': '目前可執行動作' }, ...actions);
  }

  /** @param {any} delivery */
  #completionPanel(delivery) {
    const pickup = locationByCode(delivery.pickupCode);
    const dropoff = locationByCode(delivery.dropoffCode);
    return el('div', { className: 'completion-panel' },
      el('div', { className: 'completion-check', 'aria-hidden': 'true' }, icon('check')),
      el('dl', { className: 'summary-grid' },
        summaryItem('放件', pickup?.name ?? ''),
        summaryItem('收件', dropoff?.name ?? ''),
        summaryItem('完成時間', this.#formatTime(delivery.completedAt)),
        summaryItem('車輛', 'GBM-01'),
        summaryItem('取件證明', this.state.vehicle?.hasCompartment === false ? '一次性憑證與收件人確認' : '一次性憑證、開艙、取物與關門'),
        summaryItem('通知摘要', notificationCopy(this.state.notificationState))
      ),
      el('p', { className: 'muted' }, '完成頁不顯示或重用取件碼。'),
      this.#newDeliveryButton()
    );
  }

  #newDeliveryButton() {
    return el('button', {
      className: 'button button--primary',
      type: 'button',
      onclick: () => void this.#run(async () => {
        await this.adapter.beginNewDelivery();
        this.navigate('/delivery/new');
      })
    }, icon('box'), '再次投遞');
  }

  /** @param {string} publicRef */
  #recipientPage(publicRef) {
    const delivery = this.state.delivery;
    const safeMatch = delivery && delivery.publicRef === publicRef;
    const dropoff = safeMatch ? locationByCode(delivery.dropoffCode) : null;
    const header = el('header', { className: 'recipient-header' },
      el('a', { className: 'brand-link', href: '/' }, projectMark(), el('span', { className: 'brand-copy' }, el('strong', {}, '安全取件'), el('small', {}, `${PROJECT_NAME} 學生專題`))),
      recipientBadge()
    );
    if (!safeMatch) {
      // 還在查的時候說「找不到」，等於把「還沒有答案」講成「答案是沒有」——
      // 每一次開取件連結都會先閃一次那句話。
      const body = this.pickupContextLoading
        ? el('section', { className: 'pickup-phase', 'aria-busy': 'true', role: 'status' },
          el('span', { className: 'spinner spinner--large', 'aria-hidden': 'true' }),
          el('h1', {}, '正在讀取取件資訊'))
        : emptyState('找不到可用的取件資訊', '連結可能無效、已過期或尚未準備。為保護隱私，系統不提供更多識別資訊。');
      if (!this.pickupContextLoading) {
        body.append(el('a', { className: 'button button--secondary', href: '/pickup' }, icon('key'), '改用取件代號'));
      }
      return el('div', { className: 'recipient-shell' }, header, el('main', { id: 'main-content', className: 'recipient-main' }, body), siteFooter());
    }

    const status = delivery.status;
    const ready = ['awaiting_recipient', 'compartment_open_for_recipient', 'picked_up', 'completed'].includes(status);
    const attempt = this.state.recipientAttempt;
    const doorless = this.state.vehicle?.hasCompartment === false;
    const form = el('form', { className: 'pickup-form' },
      el('label', { htmlFor: 'pickup-code' }, icon('key'), '一次性取件碼'),
      el('input', {
        id: 'pickup-code',
        name: 'code',
        type: 'text',
        inputmode: 'text',
        autocomplete: 'one-time-code',
        autocapitalize: 'characters',
        spellcheck: 'false',
        'aria-invalid': String(Boolean(attempt.error)),
        placeholder: 'XXXX-XXXX',
        maxlength: '10',
        required: true,
        disabled: !ready || attempt.phase === 'locked' || status !== 'awaiting_recipient',
        'aria-describedby': 'pickup-code-help pickup-code-error'
      }),
      el('p', { id: 'pickup-code-help', className: 'field-help' }, '可直接貼上取件碼，空白與連字號會自動略過。'),
      attempt.error ? el('p', { id: 'pickup-code-error', className: 'field-error', role: 'alert' }, attempt.error) : el('span', { id: 'pickup-code-error' }),
      el('button', { className: 'button button--primary button--full', type: 'submit', disabled: !ready || status !== 'awaiting_recipient' || attempt.phase === 'locked' }, icon('unlock'), doorless ? '驗證取件碼' : '驗證並開啟收件艙')
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const code = String(new FormData(form).get('code') ?? '');
      void this.#run(() => this.adapter.redeemCredential(code));
    });

    const phase = pickupPhase(status, attempt.phase);
    return el('div', { className: 'recipient-shell' },
      header,
      el('main', { id: 'main-content', className: 'recipient-main' },
        el('section', { className: 'pickup-context', 'aria-labelledby': 'pickup-title' },
          el('h1', { id: 'pickup-title' }, phase === 'confirmed' ? '取件紀錄' : '確認站點與車輛後取件'),
          el('div', { className: 'pickup-identity' },
            el('div', {}, el('span', {}, icon('pin'), '收件站點'), el('strong', {}, dropoff?.name ?? '核准站點'), el('small', {}, dropoff?.detail ?? '')),
            el('div', {}, el('span', {}, icon('robot'), '車輛識別'), el('strong', {}, 'GBM-01'), el('small', {}, '綠白專題識別'))
          ),
          phase === 'idle' ? el('div', { className: `readiness readiness--${ready ? 'ready' : 'waiting'}`, role: 'status' },
            icon(ready ? 'check' : 'clock'), ready ? '車輛已準備，可進行取件驗證' : '車輛尚未準備，請在安全區域等候') : null
        ),
        status === 'awaiting_recipient' && phase === 'idle' ? credentialCallout('recipient') : null,
        errorBanner(this.uiError, () => { this.uiError = null; this.render(); }),
        phase === 'idle' || phase === 'locked' ? form : null,
        phase === 'opening' ? el('section', { className: 'pickup-phase', 'aria-busy': 'true' }, el('span', { className: 'spinner spinner--large', 'aria-hidden': 'true' }), el('h2', {}, doorless ? '正在確認取件資格' : '正在確認艙門開啟'), el('p', {}, '請等畫面顯示可以取件後再取出物品。')) : null,
        phase === 'open' && status === 'compartment_open_for_recipient'
          ? pickupOpenAction(() => void this.#run(() => this.adapter.confirmPickup()), this.state.vehicle ?? {})
          : null,
        phase === 'confirming' || status === 'picked_up' ? el('section', { className: 'pickup-phase', 'aria-busy': 'true' }, el('span', { className: 'spinner spinner--large', 'aria-hidden': 'true' }), el('h2', {}, '正在確認取件完成'), el('p', {}, '已收到取件資訊，正在完成最後確認。')) : null,
        phase === 'confirmed' || status === 'completed' ? el('section', { className: 'pickup-phase pickup-phase--complete' },
          el('div', { className: 'completion-check', 'aria-hidden': 'true' }, icon('check')),
          el('h2', {}, '取件完成'),
          el('p', {}, '取件碼已失效，本次取件已完成。'),
          pickupCompletionExit()
        ) : null,
        phase !== 'confirmed' ? el('section', { className: 'recipient-safety' },
          el('h2', {}, icon('shield'), '取件安全提醒'),
          el('p', {}, doorless ? '驗證成功後再從置物區取件。車輛或環境異常時，請保持距離並聯絡現場人員。' : '請等畫面顯示「艙門已確認開啟」，切勿強行操作。車輛或環境異常時，請保持距離並聯絡現場人員。')
        ) : null
      ),
      modeToolbar(this.state, this.adapter, (path) => this.navigate(path)),
      siteFooter(),
      liveRegion(this.#liveMessage())
    );
  }

  /** 沒有連結的收件人從這裡進來：輸入信上的取件代號。 */
  #pickupEntryPage() {
    const feedback = el('p', { id: 'pickup-ref-error', className: 'field-error', role: 'alert', hidden: true });
    const form = el('form', { className: 'pickup-ref-form', novalidate: true },
      el('p', { className: 'eyebrow' }, icon('mail'), '免登入取件'),
      el('h1', {}, '輸入取件代號'),
      el('p', {}, '在通知信中找到 6 位英數代號。下一步，核對車輛後再輸入一次性取件碼。'),
      errorBanner(this.uiError, () => { this.uiError = null; this.render(); }),
      el('div', { className: 'field pickup-ref-field' },
        el('label', { for: 'pickup-ref' }, '取件代號'),
        el('input', {
          id: 'pickup-ref',
          name: 'pickupRef',
          type: 'text',
          placeholder: 'XXXXXX',
          autocapitalize: 'characters',
          autocomplete: 'off',
          spellcheck: 'false',
          maxlength: '12',
          required: true,
          'aria-describedby': 'pickup-ref-help pickup-ref-error',
          oninput: (event) => {
            event.currentTarget.removeAttribute('aria-invalid');
            feedback.hidden = true;
            feedback.textContent = '';
          }
        }),
        el('p', { id: 'pickup-ref-help', className: 'field-help' }, '可直接貼上代號，空白與連字號會自動略過。'),
        feedback
      ),
      el('button', { className: 'button button--primary button--full', type: 'submit', disabled: this.busy }, this.busy ? '查詢中…' : '前往取件', icon('arrow')),
      el('a', { className: 'text-button', href: '/', onclick: (event) => { event.preventDefault(); this.navigate('/'); } }, icon('back'), '返回首頁')
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const input = form.querySelector('input');
      const value = input.value;
      if (!/^[a-z0-9]{6}$/i.test(value.replace(/[\s-]/g, ''))) {
        feedback.hidden = false;
        feedback.textContent = '請輸入通知信中的 6 位英數代號。';
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      void this.#run(async () => {
        const publicRef = await this.adapter.resolvePickupRef(value);
        if (publicRef) this.navigate(`/pickup/${encodeURIComponent(publicRef)}`);
      });
    });
    return el('main', { id: 'main-content', className: 'recipient-main' }, form);
  }

  #privacyPage() {
    return el('main', { id: 'main-content', className: 'document-page' },
      el('h1', {}, icon('shield'), '隱私說明'),
      el('p', { className: 'lead' }, modePrivacyLead),
      el('h2', {}, '蒐集目的與欄位'),
      el('p', {}, '寄件人身份、收件聯絡方式、投遞紀錄和概略路線進度，只會用於投遞、通知、取件、異常處理與必要查核。'),
      el('h2', {}, '預設保留期間'),
      el('ul', {},
        el('li', {}, '取件碼驗證資料：投遞結束或到期後 24 小時。'),
        el('li', {}, '收件姓名、手機、Email 與通知紀錄：90 天。'),
        el('li', {}, '一般精確車輛資料：7 天；事故相關片段最多 180 天。'),
        el('li', {}, '車輛指令、故障與稽核紀錄：365 天。'),
        el('li', {}, '備份中的刪除延遲：目標不超過 30 天。')
      ),
      el('h2', {}, '權利與聯絡'),
      el('p', {}, '正式試行前，專案必須公布資料管理與聯絡窗口，並提供查詢、更正、刪除及停止使用資料的申請方式。在窗口尚未確認前，本網站只提供展示與測試。')
    );
  }

  #supportPage() {
    return el('main', { id: 'main-content', className: 'document-page' },
      el('h1', {}, icon('help'), '協助與安全'),
      el('div', { className: 'alert alert--warning' }, '正式服務目前沒有即時客服或事故值班人員，因此真實車輛功能仍保持關閉。'),
      modeSupportSection(),
      el('h2', {}, '實機安全'),
      el('p', {}, '網頁上的取消不能取代車輛緊急停止。遇到車輛離線、偏離路線、艙門異常或物品未妥善交接時，請保持距離並通知受訓的現場人員。'),
      el('h2', {}, '正式試行條件'),
      el('p', {}, '只有在校方核准路線、車輛規格確認、緊急應變人員到位、隱私告知完成、通知服務驗證通過，並完成現場演練後，才會進行小規模試行。')
    );
  }

  #routeValidationPage() {
    if (!this.state.session?.roles?.includes('operator') || typeof this.adapter.startRouteValidation !== 'function') {
      return el('main', { id: 'main-content', className: 'document-page' }, emptyState('無法開啟路線驗證', '此頁面只開放給已授權的操作人員。'));
    }
    const workspace = this.state.routeValidation;
    const vehicleId = this.operatorSelection.vehicleId || workspace.vehicles[0]?.id || '';
    const approvedLegs = workspace.legs.filter((leg) => leg.mappingApproved);
    const legId = this.operatorSelection.legId || approvedLegs[0]?.legId || '';
    return routeValidationView({
      workspace,
      selection: { vehicleId, legId },
      busy: this.busy,
      onSelection: (patch) => {
        this.operatorSelection = { ...this.operatorSelection, ...patch };
        this.render();
      },
      onStart: () => void this.#run(() => this.adapter.startRouteValidation(vehicleId, legId)),
      onStop: () => void this.#run(() => this.adapter.requestRouteValidationStop())
    });
  }

  #notFound() {
    return el('main', { id: 'main-content', className: 'document-page' }, emptyState('找不到這個頁面', '請返回首頁或目前投遞。'));
  }

  /** @param {string} connectivity */
  #connectivityLabel(connectivity) {
    return { online: '位置連線正常', stale: '位置資訊逾時', offline: '車輛離線' }[connectivity] ?? '等待車輛位置';
  }

  /** @param {string|null|undefined} value */
  #formatTime(value) {
    if (!value) return '—';
    return new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'medium', timeZone: 'Asia/Taipei' }).format(new Date(value));
  }

  #liveMessage() {
    const status = this.state.delivery?.status;
    if (!status) return '';
    const doorless = this.state.vehicle?.hasCompartment === false;
    const messages = {
      arrived_pickup: '車輛已抵達放件地點。',
      compartment_open_for_sender: doorless ? '可以開始放件。' : '置物艙已確認開啟。',
      arrived_dropoff: '車輛已抵達收件地點，但投遞尚未完成。',
      awaiting_recipient: '取件憑證已啟用，正在等待收件人。',
      compartment_open_for_recipient: doorless ? '可以取件。' : '收件艙已確認開啟。',
      completed: '投遞已完成。'
    };
    return messages[status] ?? '';
  }
}
