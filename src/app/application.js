import { el, liveRegion, projectMark } from './dom.js';
import { homeScreen } from './home.js';
import {
  emptyState,
  errorBanner,
  fieldShell,
  siteFooter,
  siteHeader,
  statusHero,
  stepper,
  summaryItem
} from './components.js';
import { clearVehicleMotionState, createRouteSelector, progressAlongJourney } from '../map/map-view.js';
import { estimateRemainingSeconds, trackProgress } from '../domain/arrival.js';
import { DEFAULT_SITE_ID, journeyToDraw, locationByCode, locationsForSite, siteOfCode, sitesWithService } from '../map/route-graph.js';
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
    this.siteId = null;
    this.route = window.location.pathname;
    /** 已經取過內容的那一筆，避免同一頁重複去拿。 */
    this.loadedPickupRef = '';
    /** 還沒查完之前不要說「找不到」—— 那是還沒有答案，不是答案是沒有。 */
    this.pickupContextLoading = this.route.startsWith('/pickup/');
    this.unsubscribe = adapter.subscribe((state) => {
      this.state = state;
      this.render();
    });
    window.addEventListener('popstate', () => {
      this.route = window.location.pathname;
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
      const publicRef = decodeURIComponent(this.route.split('/').pop() ?? '');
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
    const isRecipient = this.route.startsWith('/pickup/');
    document.title = isRecipient ? '安全取件｜Go by myself' : 'Go by myself｜校園智慧投遞';
    if (isRecipient) {
      this.root.replaceChildren(this.#recipientPage());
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
    else if (this.route === '/pickup') content = this.#pickupEntryPage();
    else if (!this.state.session || this.route === '/') content = this.#homePage();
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

  #homePage() {
    return homeScreen({
      homeModeCopy,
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
        this.render();
      },
      toggleRecovery: () => {
        this.recoveryOpen = !this.recoveryOpen;
        this.render();
      },
      google: () => void this.#run(async () => {
        await this.adapter.signInWithGoogle(this.authTab);
        this.navigate('/delivery/new');
      }),
      authAlternative: authAlternative({
        adapter: this.adapter,
        navigate: (path) => this.navigate(path),
        run: (action) => this.#run(action),
        setNotice: (message) => {
          this.authNotice = message;
          this.render();
        }
      }),
      dismissError: () => {
        this.uiError = null;
        this.adapter.clearError?.();
        this.render();
      }
    });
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
    return el('main', { id: 'main-content', className: 'flow-main' },
      stepper(current),
      errorBanner(this.uiError ?? this.state.actionError, () => {
        this.uiError = null;
        this.adapter.clearError?.();
        this.render();
      }),
      body
    );
  }

  /** 目前要顯示的場地：明確選過的優先，否則跟著已選的放件站，都沒有就用預設。 */
  #currentSiteId() {
    return this.siteId ?? siteOfCode(this.state.draft.pickupCode) ?? DEFAULT_SITE_ID;
  }

  /**
   * 不同場地之間沒有路，所以換場地時，先前選的站一律清掉 —— 留著就會組出一張
   * 伺服器必定拒絕的單。只有一個場地開放時不顯示選擇。
   * @param {string} currentSite
   */
  #sitePicker(currentSite) {
    const sites = sitesWithService(this.state.servicePairs);
    if (sites.length < 2) return null;
    return el('div', { className: 'segmented-tabs site-picker', role: 'group', 'aria-label': '投遞場地' },
      ...sites.map((site) => el('button', {
        type: 'button',
        'aria-pressed': site.id === currentSite ? 'true' : 'false',
        className: site.id === currentSite ? 'is-active' : '',
        'data-site-id': site.id,
        onclick: () => {
          if (site.id === currentSite) return;
          this.siteId = site.id;
          const draft = this.state.draft;
          if (siteOfCode(draft.pickupCode) !== site.id || siteOfCode(draft.dropoffCode) !== site.id) {
            this.adapter.saveDraft({ pickupCode: '', dropoffCode: '' });
          }
          this.render();
        }
      }, site.name))
    );
  }

  #pickupStep() {
    const selected = this.state.draft.pickupCode;
    const currentSite = this.#currentSiteId();
    const continueAction = el('div', { className: 'map-list-footer' },
      el('div', { className: 'selection-status', role: 'status' },
        selected
          ? `已選擇：${locationByCode(selected)?.name ?? '核准站點'}`
          : '請先選擇一個放件站點'),
      el('button', {
        className: 'button button--primary',
        type: 'button',
        disabled: !selected,
        onclick: () => this.#setWizardStep(3)
      }, '繼續填寫投遞資料')
    );
    const routeSelector = createRouteSelector({
      id: 'pickup-location',
      label: '選取放置物品地點',
      siteId: currentSite,
      selectedCode: selected,
      pickupCode: selected,
      interactive: true,
      footer: continueAction,
      onSelect: (code) => this.adapter.saveDraft({ pickupCode: code, dropoffCode: this.state.draft.dropoffCode === code ? '' : this.state.draft.dropoffCode })
    });
    return this.#flowMain(2, el('div', { className: 'flow-card' },
      el('div', { className: 'flow-heading' },
        el('h1', {}, '你要在哪裡放入物品？'),
        el('p', {}, '以下站點目前僅供專題展示；實際停靠位置仍需校方與車輛團隊確認。')
      ),
      this.#sitePicker(currentSite),
      routeSelector
    ));
  }

  #detailsStep() {
    const draft = this.state.draft;
    const pickup = locationByCode(draft.pickupCode);
    const dropoff = locationByCode(draft.dropoffCode);
    const form = el('form', { className: 'delivery-form', novalidate: true });
    form.append(el('section', { className: 'route-choice-summary', 'aria-label': '目前投遞路線' },
      el('div', { className: 'route-choice-summary__path' },
        el('span', {}, '放件'),
        el('strong', {}, pickup?.name ?? '尚未選擇'),
        el('span', { className: 'route-choice-summary__arrow', 'aria-hidden': 'true' }, '→'),
        el('span', {}, '收件'),
        el('strong', {}, dropoff?.name ?? '請選擇')
      ),
      el('button', { className: 'text-button', type: 'button', onclick: () => this.#setWizardStep(2) }, '修改放件地點')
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
    form.append(createRouteSelector({
      id: 'dropoff-location',
      label: '選取收件地點',
      hint: unreachable.length ? '灰色站點的路線尚未完成示教，暫不提供選取。' : undefined,
      selectedCode: draft.dropoffCode,
      pickupCode: draft.pickupCode,
      dropoffCode: draft.dropoffCode,
      // 沒有示教過的組合不給選：那不是偏好，是車上沒有那張圖也沒有那條路徑。
      disabledCodes: [draft.pickupCode, ...unreachable],
      interactive: true,
      compact: true,
      onSelect: (code) => this.adapter.saveDraft({ ...typedFields(), dropoffCode: code })
    }));

    const fields = el('div', { className: 'form-grid' });
    fields.append(
      this.#textField('recipientName', '收件人姓名', draft.recipientName, { autocomplete: 'name', maxlength: '50', required: true }),
      this.#textField('recipientPhone', '台灣手機號碼', draft.recipientPhone, { autocomplete: 'tel', inputmode: 'tel', placeholder: '0912345678', required: true, help: '現場需要協助時聯絡收件人。' }),
      // 取件碼是寄到這個信箱的 —— 沒有它，收件人就沒有辦法取件。
      this.#textField('recipientEmail', 'Email', draft.recipientEmail, { autocomplete: 'email', type: 'email', maxlength: '254', required: true, help: '取件代號與取件碼會寄到這個信箱。' }),
      this.#selectField('itemType', '物品類型', draft.itemType, ITEM_TYPES),
      this.#textArea('note', '備註（選填）', draft.note, { maxlength: '300', help: '請勿填入不必要的個人資料。最多 300 字。' })
    );
    form.append(fields);
    form.append(el('div', { className: 'action-row' },
      el('button', { className: 'button button--ghost', type: 'button', onclick: () => this.#setWizardStep(2) }, '返回放件地點'),
      el('button', { className: 'button button--primary', type: 'submit' }, '檢查並前往確認')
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
        requestAnimationFrame(() => /** @type {HTMLElement|null} */ (document.querySelector('.field--error input, .field--error textarea, .field--error select'))?.focus());
      }
    });
    return this.#flowMain(3, el('div', { className: 'flow-card' },
      el('div', { className: 'flow-heading flow-heading--compact' },
        el('h1', {}, '填寫投遞資料'),
        el('p', {}, '請填寫收件資訊。送出前仍可返回修改。')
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
    shell.wrapper.append(el('textarea', {
      id,
      name: id,
      rows: '4',
      maxlength: options.maxlength,
      'aria-invalid': error ? 'true' : 'false',
      'aria-describedby': [error ? `${id}-error` : '', options.help ? `${id}-help` : ''].filter(Boolean).join(' ') || null
    }, value));
    if (options.help) shell.wrapper.append(el('p', { id: `${id}-help`, className: 'field-help' }, options.help));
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
        el('p', {}, '確認後會建立這次投遞。重複點擊不會產生第二筆投遞。')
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
        el('strong', {}, '資料用途'),
        el('p', {}, '收件資料只用於這次投遞、取件與必要聯絡。展示模式不會使用真實資料。')
      ),
      el('p', { className: 'cancellation-copy' }, '尚未派車前可直接取消；車輛開始執行後，取消會先進入安全處理，不會立即宣稱完成。'),
      el('div', { className: 'action-row' },
        el('button', { className: 'button button--ghost', type: 'button', onclick: () => this.#setWizardStep(3) }, '返回編輯'),
        el('button', {
          className: 'button button--primary',
          type: 'button',
          disabled: this.busy,
          'aria-busy': this.busy ? 'true' : 'false',
          onclick: () => void this.#run(async () => {
            await this.adapter.confirmDraft();
            this.navigate('/delivery/current');
          })
        }, this.busy ? '正在建立投遞…' : '確認投遞')
      )
    ));
  }

  /** @param {any} delivery */
  #statusPage(delivery) {
    const currentStep = stepForStatus(delivery.status);
    const pickup = locationByCode(delivery.pickupCode);
    const dropoff = locationByCode(delivery.dropoffCode);
    const telemetry = this.state.telemetry;
    const journey = journeyToDraw({
      liveFromCode: telemetry.routeFromStopCode,
      liveToCode: telemetry.routeToStopCode,
      pickupCode: delivery.pickupCode,
      dropoffCode: delivery.dropoffCode
    });
    const activeRouteParts = journey.parts;
    // 進度要用**整趟**的比例，不是當前這一條邊的。一趟 LIBRARY→ADMIN 橫跨
    // 三條邊，直接用邊的比例會在每個站點歸零，而估算也會倒數到下一站而不是
    // 終點 —— 那正是「本段 100%」卻還要再走兩段的來源。
    const journeyKey = activeRouteParts.map((part) => part.edgeId).join('>');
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
      statusHero({ status: delivery.status, telemetry: { ...telemetry, etaSeconds, journeyProgress } })
    );
    if (transitionNotice) primary.append(transitionNotice);
    if (routeFirst && route) primary.append(route);
    primary.append(this.#statusActions(delivery));
    if (!routeFirst && route) primary.append(route);

    const body = el('div', { className: 'status-layout' },
      primary,
      el('aside', { className: 'status-aside', 'aria-label': '投遞摘要' },
        el('section', { className: 'aside-section' },
          el('h2', {}, '本次投遞'),
          el('dl', { className: 'compact-summary' },
            summaryItem('放件', pickup?.name ?? ''),
            summaryItem('收件', dropoff?.name ?? ''),
            summaryItem('車輛', 'GBM-01 · 綠白識別')
          )
        ),
        el('section', { className: 'aside-section' },
          el('h2', {}, '位置可信度'),
          el('p', { className: `status-chip status-chip--${telemetry.connectivity}` }, this.#connectivityLabel(telemetry.connectivity)),
          el('p', { className: 'muted' }, telemetry.observedAt ? `最後可信更新：${this.#formatTime(telemetry.observedAt)}` : '收到第一筆可靠位置後，地圖才會顯示車輛。')
        ),
        this.state.notificationState ? el('section', { className: 'aside-section' },
          el('h2', {}, '收件通知'),
          el('p', {}, notificationCopy(this.state.notificationState)),
          notificationDisclaimer()
        ) : null,
        el('section', { className: 'aside-section aside-section--help' },
          el('h2', {}, '需要協助？'),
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
    const action = el('section', { className: 'status-actions', 'aria-label': '目前可執行動作' });
    if (status === 'confirmed') {
      action.append(
        el('p', {}, dispatchIntro),
        el('button', { className: 'button button--primary', type: 'button', disabled: this.busy, onclick: () => void this.#run(() => this.adapter.startDispatch()) }, '呼叫車輛')
      );
    } else if (status === 'dispatching') {
      action.append(el('div', { className: 'pending-row', role: 'status' }, el('span', { className: 'spinner', 'aria-hidden': 'true' }), '派車命令已接受，等待車輛完成抵達。'));
    } else if (status === 'arrived_pickup') {
      const compartment = compartmentRequest(this.state.command);
      const doorless = this.state.vehicle?.hasCompartment === false;
      action.append(el('p', {}, doorless
        ? '請先核對車輛 GBM-01 與站點。這台車沒有艙門，按下後會直接開放放件。'
        : '請先核對車輛 GBM-01 與站點，再要求開啟置物艙。'));
      if (compartment.phase === 'refused') {
        // 車輛已經拒絕過。把理由說出來，並且不再把按鈕重新打開。
        action.append(el('p', { className: 'notice notice--warning', role: 'alert' }, compartment.message));
      } else {
        action.append(el('button', {
          className: 'button button--primary',
          type: 'button',
          disabled: this.busy || compartment.phase === 'waiting',
          onclick: () => void this.#run(() => this.adapter.requestSenderOpen())
        }, compartment.phase === 'waiting' ? '正在要求開艙…' : (doorless ? '開啟置物櫃' : '開啟置物艙')));
      }
    } else if (status === 'compartment_open_for_sender') {
      // 這台車是開放式載台，沒有艙門可關。照著關門的指示走只會讓人找不到艙門。
      const doorless = this.state.vehicle?.hasCompartment === false;
      action.append(
        doorless
          ? el('ol', { className: 'instruction-list' },
            el('li', {}, '將小型物品平穩放入車上的置物區。'),
            el('li', {}, '確認物品放穩，行進中不會滑落。'),
            el('li', {}, '放好後按下「關閉置物櫃」，車輛就會出發。')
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
        }, doorless ? '關閉置物櫃' : loadButtonLabel(this.state.scenario))
      );
    } else if (status === 'loaded') {
      action.append(el('div', { className: 'pending-row', role: 'status' }, el('span', { className: 'spinner', 'aria-hidden': 'true' }), '已取得放件證據，正在確認艙門與移動條件。'));
    } else if (status === 'in_transit') {
      action.append(el('p', {}, '車輛正在前往收件站。收到可靠位置後，地圖會自動更新。'));
    } else if (['arrived_dropoff', 'awaiting_recipient'].includes(status)) {
      // 取件碼是收件人的鑰匙，寄件人只看得到它寄出去了沒。
      const notice = recipientNotice(this.state.notification, status);
      action.append(el('p', { role: 'status' }, notice.message));
      if (notice.canReveal) {
        // 明碼只在剛產生的那一次回來過；重整之後就不在了，伺服器只留 digest。
        action.append(
          this.state.pickupCode
            ? el('div', { className: 'pickup-code-reveal', role: 'status' },
              el('span', {}, '取件碼'),
              el('strong', { className: 'pickup-code-value' }, this.state.pickupCode),
              el('small', {}, '只顯示這一次，離開畫面就看不到了。重新產生會讓舊碼立刻失效。'))
            : credentialCallout('sender'),
          el('button', {
            className: 'button button--secondary',
            type: 'button',
            disabled: this.busy,
            onclick: () => void this.#run(() => this.adapter.issuePickupCode())
          }, this.state.pickupCode ? '重新產生取件碼' : '改用人工轉交')
        );
      }
      if (status === 'awaiting_recipient') {
        // 取件是收件人的事，寄件人手上不該有一條直接進取件頁的路 —— 那正是
        // 「取件碼不經過寄件人」要擋掉的同一件事。展示模式例外：那裡本來就是
        // 一個人走完兩個角色，收起連結只會讓展示斷在半路。
        action.append(recipientHandoff(delivery.publicRef));
      }
    } else if (status === 'compartment_open_for_recipient') {
      action.append(
        el('p', {}, '收件艙已開啟，正在等待收件人取出物品並關好艙門。這時投遞尚未完成。'),
        recipientHandoff(delivery.publicRef, { compact: true })
      );
    } else if (status === 'picked_up') {
      action.append(el('div', { className: 'pending-row', role: 'status' }, el('span', { className: 'spinner', 'aria-hidden': 'true' }), '已收到取物與關門資訊，正在完成最後確認。'));
    } else if (status === 'completed') {
      action.append(this.#completionPanel(delivery));
    } else if (['cancel_requested', 'returning_to_base'].includes(status)) {
      action.append(el('div', { className: 'alert alert--warning', role: 'status' }, status === 'cancel_requested' ? '取消要求已收到，但尚未完成。系統正在決定安全處置。' : '車輛正在返回安全位置；物品保管責任確認後才會顯示已取消。'));
    } else if (status === 'cancelled') {
      action.append(el('p', {}, cancelledCopy), this.#newDeliveryButton());
    } else if (status === 'delivery_failed') {
      action.append(
        el('div', { className: 'alert alert--danger' }, '投遞無法繼續。請保持物品與艙門原狀，等待現場人員協助。'),
        // 這是終態：沒有按鈕的話，寄件人就停在一則公告前面，什麼都做不了。
        this.#newDeliveryButton()
      );
    }

    const cancelStatuses = ['confirmed', 'dispatching', 'arrived_pickup', 'compartment_open_for_sender', 'loaded', 'in_transit'];
    if (cancelStatuses.includes(status)) {
      action.append(el('button', {
        className: 'button button--danger-ghost',
        type: 'button',
        onclick: () => void this.#run(() => this.adapter.requestCancel())
      }, ['loaded', 'in_transit'].includes(status) ? '提出取消要求' : '取消本次投遞'));
    }
    return action;
  }

  /** @param {any} delivery */
  #completionPanel(delivery) {
    const pickup = locationByCode(delivery.pickupCode);
    const dropoff = locationByCode(delivery.dropoffCode);
    return el('div', { className: 'completion-panel' },
      el('div', { className: 'completion-check', 'aria-hidden': 'true' }, '✓'),
      el('dl', { className: 'summary-grid' },
        summaryItem('放件', pickup?.name ?? ''),
        summaryItem('收件', dropoff?.name ?? ''),
        summaryItem('完成時間', this.#formatTime(delivery.completedAt)),
        summaryItem('車輛', 'GBM-01'),
        summaryItem('取件證明', '一次性憑證＋開艙＋取物＋關門'),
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
    }, '再次投遞');
  }

  #recipientPage() {
    const publicRef = decodeURIComponent(this.route.split('/').pop() ?? '');
    const delivery = this.state.delivery;
    const safeMatch = delivery && delivery.publicRef === publicRef;
    const dropoff = safeMatch ? locationByCode(delivery.dropoffCode) : null;
    const header = el('header', { className: 'recipient-header' },
      el('a', { className: 'brand-link', href: '/' }, projectMark(), el('span', { className: 'brand-copy' }, el('strong', {}, '安全取件'), el('small', {}, 'Go by myself 學生專題'))),
      recipientBadge()
    );
    if (!safeMatch) {
      // 還在查的時候說「找不到」，等於把「還沒有答案」講成「答案是沒有」——
      // 每一次開取件連結都會先閃一次那句話。
      const body = this.pickupContextLoading
        ? el('section', { className: 'pickup-phase', 'aria-busy': 'true', role: 'status' },
          el('span', { className: 'spinner spinner--large', 'aria-hidden': 'true' }),
          el('h2', {}, '正在讀取取件資訊'))
        : emptyState('找不到可用的取件資訊', '連結可能無效、已過期或尚未準備。為保護隱私，系統不提供更多識別資訊。');
      return el('div', { className: 'recipient-shell' }, header, el('main', { id: 'main-content', className: 'recipient-main' }, body), siteFooter());
    }

    const status = delivery.status;
    const ready = ['awaiting_recipient', 'compartment_open_for_recipient', 'picked_up', 'completed'].includes(status);
    const attempt = this.state.recipientAttempt;
    const form = el('form', { className: 'pickup-form' },
      el('label', { htmlFor: 'pickup-code' }, '一次性人類取件碼'),
      el('input', {
        id: 'pickup-code',
        name: 'code',
        type: 'text',
        inputmode: 'text',
        autocomplete: 'one-time-code',
        autocapitalize: 'characters',
        placeholder: 'XXXX-XXXX',
        maxlength: '10',
        required: true,
        disabled: !ready || attempt.phase === 'locked' || status !== 'awaiting_recipient',
        'aria-describedby': 'pickup-code-help pickup-code-error'
      }),
      el('p', { id: 'pickup-code-help', className: 'field-help' }, '可直接貼上；系統會忽略空白與連字號。'),
      attempt.error ? el('p', { id: 'pickup-code-error', className: 'field-error', role: 'alert' }, attempt.error) : el('span', { id: 'pickup-code-error' }),
      el('button', { className: 'button button--primary button--full', type: 'submit', disabled: !ready || status !== 'awaiting_recipient' || attempt.phase === 'locked' }, attempt.phase === 'opening' ? '正在要求開艙…' : '驗證並開啟收件艙')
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
          el('h1', { id: 'pickup-title' }, '確認站點與車輛後取件'),
          el('div', { className: 'pickup-identity' },
            el('div', {}, el('span', {}, '收件站點'), el('strong', {}, dropoff?.name ?? '核准站點'), el('small', {}, dropoff?.detail ?? '')), 
            el('div', {}, el('span', {}, '車輛識別'), el('strong', {}, 'GBM-01'), el('small', {}, '綠白專題識別'))
          ),
          el('div', { className: `readiness readiness--${ready ? 'ready' : 'waiting'}`, role: 'status' }, ready ? '車輛已準備，可進行取件驗證' : '車輛尚未準備，請在安全區域等候')
        ),
        status === 'awaiting_recipient' ? credentialCallout('recipient') : null,
        errorBanner(this.uiError, () => { this.uiError = null; this.render(); }),
        phase === 'idle' || phase === 'locked' ? form : null,
        phase === 'opening' ? el('section', { className: 'pickup-phase', 'aria-busy': 'true' }, el('span', { className: 'spinner spinner--large', 'aria-hidden': 'true' }), el('h2', {}, '正在確認艙門開啟'), el('p', {}, '已收到開艙要求。艙門確認打開後，畫面才會進到下一步。')) : null,
        phase === 'open' && status === 'compartment_open_for_recipient'
          ? pickupOpenAction(() => void this.#run(() => this.adapter.confirmPickup()), this.state.vehicle ?? {})
          : null,
        phase === 'confirming' || status === 'picked_up' ? el('section', { className: 'pickup-phase', 'aria-busy': 'true' }, el('span', { className: 'spinner spinner--large', 'aria-hidden': 'true' }), el('h2', {}, '正在確認取件完成'), el('p', {}, '已收到取物與關門資訊，正在完成最後確認。')) : null,
        phase === 'confirmed' || status === 'completed' ? el('section', { className: 'pickup-phase pickup-phase--complete' },
          el('div', { className: 'completion-check', 'aria-hidden': 'true' }, '✓'),
          el('h2', {}, '取件完成'),
          el('p', {}, '取件碼已失效，本次取件已完成。'),
          pickupCompletionExit()
        ) : null,
        el('section', { className: 'recipient-safety' },
          el('h2', {}, '取件安全提醒'),
          el('p', {}, '艙門未顯示「已確認開啟」前請勿強行操作。車輛或環境異常時，請保持距離並聯絡現場人員。')
        )
      ),
      modeToolbar(this.state, this.adapter, (path) => this.navigate(path)),
      siteFooter(),
      liveRegion(this.#liveMessage())
    );
  }

  /** 沒有連結的收件人從這裡進來：輸入信上的取件代號。 */
  #pickupEntryPage() {
    const form = el('form', { className: 'pickup-ref-form', novalidate: true },
      el('h1', {}, '輸入取件代號'),
      el('p', {}, '取件代號寫在通知信裡，六個英數字。不必登入。'),
      errorBanner(this.uiError, () => { this.uiError = null; this.render(); }),
      el('div', { className: 'field pickup-ref-field' },
        el('label', { for: 'pickup-ref' }, '取件代號'),
        el('input', {
          id: 'pickup-ref',
          name: 'pickupRef',
          type: 'text',
          autocomplete: 'off',
          spellcheck: 'false',
          maxlength: '12',
          'aria-describedby': 'pickup-ref-help'
        }),
        el('p', { id: 'pickup-ref-help', className: 'field-help' }, '可直接貼上；系統會忽略空白與連字號。')
      ),
      el('button', { className: 'button button--primary button--full', type: 'submit', disabled: this.busy }, '前往取件')
    );
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const value = String(new FormData(form).get('pickupRef') ?? '');
      void this.#run(async () => {
        const publicRef = await this.adapter.resolvePickupRef(value);
        if (publicRef) this.navigate(`/pickup/${encodeURIComponent(publicRef)}`);
      });
    });
    return el('div', { className: 'recipient-shell' },
      el('main', { id: 'main-content', className: 'recipient-main' }, form),
      siteFooter(),
      liveRegion(this.#liveMessage())
    );
  }

  #privacyPage() {
    return el('main', { id: 'main-content', className: 'document-page' },
      el('h1', {}, '隱私說明'),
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
      el('h1', {}, '協助與安全'),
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
    const messages = {
      arrived_pickup: '車輛已抵達放件地點。',
      compartment_open_for_sender: '置物艙已確認開啟。',
      arrived_dropoff: '車輛已抵達收件地點，但投遞尚未完成。',
      awaiting_recipient: '取件憑證已啟用，正在等待收件人。',
      compartment_open_for_recipient: '收件艙已確認開啟。',
      completed: '投遞已完成。'
    };
    return messages[status] ?? '';
  }
}
