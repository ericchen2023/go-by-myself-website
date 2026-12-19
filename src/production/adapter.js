import { createClient } from '@supabase/supabase-js';
import { DomainError } from '../domain/errors.js';
import { assertValidDeliveryInput } from '../domain/validation.js';
import { runtimeConfig, assertProductionBrowserConfig } from '../config/runtime.js';

/** @returns {any} */
/**
 * Recovers the Edge Function's own error envelope from a supabase-js
 * FunctionsHttpError, whose `context` is the unread Response.
 * @param {unknown} error
 */
export async function edgeErrorEnvelope(error) {
  const context = error && typeof error === 'object' ? Reflect.get(error, 'context') : null;
  if (!context || typeof context.json !== 'function') return null;
  try {
    const source = typeof context.clone === 'function' ? context.clone() : context;
    const body = await source.json();
    return body && typeof body === 'object' ? body : null;
  } catch {
    return null;
  }
}

/**
 * Reports the cause the Edge Function actually returned. Collapsing every
 * failure into one code makes VEHICLE_UNAVAILABLE, DELIVERY_INVALID_TRANSITION
 * and an expired session indistinguishable to whoever has to act on them.
 * @param {Record<string, any> | null} body
 * @param {{code: string, message: string, retryable: boolean}} fallback
 */
export function domainErrorFrom(body, fallback) {
  const detail = body?.error;
  const code = typeof detail?.code === 'string' && detail.code ? detail.code : fallback.code;
  const message = typeof detail?.message === 'string' && detail.message ? detail.message : fallback.message;
  const reference = typeof body?.requestId === 'string' && body.requestId ? body.requestId : '';
  const retryable = typeof detail?.retryable === 'boolean' ? detail.retryable : fallback.retryable;
  return new DomainError(code, reference ? `${message}（request reference: ${reference}）` : message, { retryable });
}

function initialState() {
  return {
    mode: 'production',
    session: null,
    wizardStep: 1,
    scenario: null,
    draft: {
      pickupCode: '',
      dropoffCode: '',
      recipientName: '',
      recipientPhone: '',
      recipientEmail: '',
      itemType: 'document',
      note: ''
    },
    delivery: null,
    telemetry: {
      position: null,
      /** @type {{segmentId: string, progress: number}|null} 車輛自己在哪，與投遞進度無關 */
      vehiclePosition: null,
      observedAt: null,
      receivedAt: null,
      connectivity: 'offline',
      positionQuality: 'pending',
      activeEdgeIds: [],
      projectionVersion: 0,
      vehicleState: 'idle',
      routePhase: null,
      routeFromStopCode: null,
      routeToStopCode: null,
      legIndex: null,
      legCount: null
    },
    commandState: null,
    /** @type {{fromStopCode: string, toStopCode: string}[]} 可下單的站點配對，不代表已核准實車行駛。 */
    servicePairs: [],
    /** @type {{type: string, state: string, errorCode: string|null}|null} 車輛對最近一筆指令的回應 */
    command: null,
    /** @type {{hasCompartment: boolean, hasDoorSensor?: boolean}|null} 車輛能力；沒有艙門或沒有門感測器時流程改由當事人確認 */
    vehicle: null,
    /** @type {string|null} 剛產生的取件碼。只活在這一輪畫面裡，伺服器只存 digest */
    pickupCode: null,
    /** @type {{state: string, channel: string, maskedDestination: string}|null} 取件碼通知的結果 */
    notification: null,
    notificationState: null,
    recipientAttempt: { attempts: 0, verified: false, phase: 'idle', error: '' },
    routeValidation: {
      capabilityEnabled: false,
      mappingStatus: 'unapproved',
      vehicles: [],
      legs: [],
      activeRun: null,
      loading: false
    },
    actionError: null,
    manualLoadEvidence: false
  };
}

export class ProductionAdapter {
  constructor() {
    this.mode = 'production';
    this.state = initialState();
    this.listeners = new Set();
    this.supabase = runtimeConfig.supabaseUrl && runtimeConfig.supabasePublishableKey
      ? createClient(runtimeConfig.supabaseUrl, runtimeConfig.supabasePublishableKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      })
      : null;
    this.channel = null;
    this.routeValidationChannel = null;
    this.connectivityTimer = null;
    this.deliveryRefreshTimer = null;
  }

  snapshot() {
    return structuredClone(this.state);
  }

  /** @param {(state: ReturnType<ProductionAdapter['snapshot']>) => void} listener */
  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  #patch(patch) {
    this.state = { ...this.state, ...patch };
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  #withLocalTelemetryReceipt(projection) {
    if (!projection?.telemetry) return projection;
    const receivedAt = projection.telemetry.connectivity === 'online'
      ? new Date().toISOString()
      : this.state.telemetry?.receivedAt ?? null;
    return { ...projection, telemetry: { ...projection.telemetry, receivedAt } };
  }

  #requireClient() {
    try {
      assertProductionBrowserConfig();
    } catch (error) {
      throw new DomainError('ENV_CONFIG_INVALID', error instanceof Error ? error.message : 'Production 環境未設定。');
    }
    if (!this.supabase) throw new DomainError('ENV_CONFIG_INVALID', 'Production Supabase client 尚未設定。');
    return this.supabase;
  }

  /**
   * 由伺服器提供各場地開放下單的站點組合。
   * 拿不到就不擋：伺服器端的 trigger 才是權威，畫面只是提早說。
   */
  async #loadServicePairs() {
    const client = this.supabase;
    if (!client) return;
    const { data, error } = await client.rpc('get_serviceable_stop_pairs');
    if (!error && Array.isArray(data)) this.#patch({ servicePairs: data });
  }

  async initialize() {
    if (!this.supabase) {
      this.#patch({
        actionError: {
          code: 'ENV_CONFIG_INVALID',
          message: 'Production build 尚未連接 staging/production control plane；guest simulator 已停用。',
          retryable: false
        }
      });
      return;
    }
    await this.#loadServicePairs();
    const { data, error } = await this.supabase.auth.getSession();
    if (error) throw new DomainError('AUTH_SESSION_EXPIRED', '無法取得登入狀態。', { retryable: true });
    if (data.session) await this.#applySession(data.session);
    this.supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        void this.#forgetDeliveryState();
        this.#patch({ session: null, wizardStep: 1 });
        return;
      }
      // 同一個瀏覽器換帳號登入時，上一個人的投遞不能留在畫面上 —— 那是別人的
      // 收件人姓名、站點與進度，還連著一條仍在收更新的即時頻道。
      if (session.user.id !== this.state.session?.id) void this.#forgetDeliveryState();
      void this.#applySession(session);
    });
  }

  async #applySession(session) {
    let assurance = 'pending';
    if (this.supabase) {
      const assuranceResult = await this.supabase.rpc('finalize_auth_assurance');
      if (!assuranceResult.error && typeof assuranceResult.data === 'string') assurance = assuranceResult.data;
    }
    const workspaceResult = assurance !== 'pending' && this.supabase
      ? await this.supabase.rpc('get_operator_route_validation_workspace')
      : { data: null, error: null };
    const isOperator = !workspaceResult.error && workspaceResult.data && !workspaceResult.data.error;
    this.#patch({
      session: {
        id: session.user.id,
        displayName: String(session.user.user_metadata?.full_name ?? 'Google 使用者'),
        email: session.user.email ?? '',
        assurance,
        roles: isOperator ? ['operator'] : []
      },
      ...(isOperator ? { routeValidation: { ...this.state.routeValidation, ...workspaceResult.data } } : {}),
      wizardStep: 2,
      actionError: assurance === 'pending'
        ? { code: 'AUTH_EMAIL_UNVERIFIED', message: 'Google 尚未確認此帳號的 Email，無法啟用投遞功能。', retryable: false }
        : null
    });
    if (assurance !== 'pending') await this.#loadActiveDelivery();
  }

  async signInWithGoogle() {
    if (!runtimeConfig.googleAuthEnabled) {
      throw new DomainError('AUTH_PROVIDER_UNAVAILABLE', 'Google 登入尚未在此環境啟用。');
    }
    const client = this.#requireClient();
    const { error } = await client.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: new URL('/', window.location.origin).toString(),
        queryParams: { prompt: 'select_account' }
      }
    });
    if (error) throw new DomainError('AUTH_PROVIDER_ERROR', '無法啟動 Google 登入。', { retryable: true });
  }

  async signOut() {
    const client = this.#requireClient();
    await client.auth.signOut();
    this.#stopConnectivityClock();
    this.#patch({ ...initialState(), servicePairs: this.state.servicePairs });
  }

  /** @param {Record<string, unknown>} patch */
  saveDraft(patch) {
    this.#patch({ draft: { ...this.state.draft, ...patch }, actionError: null });
  }

  /** @param {number} step */
  setWizardStep(step) {
    if (step >= 1 && step <= 4) this.#patch({ wizardStep: step, actionError: null });
  }

  async confirmDraft() {
    const input = assertValidDeliveryInput(this.state.draft);
    const projection = await this.#invoke('CREATE_AND_CONFIRM', { input }, 0);
    this.#patch({ ...this.#withLocalTelemetryReceipt(projection), wizardStep: 5, actionError: null });
    await this.#subscribeToDelivery(projection.delivery.id);
  }

  async startDispatch(idempotencyKey = crypto.randomUUID()) {
    await this.#sendIntent('REQUEST_DISPATCH', idempotencyKey);
  }

  async requestSenderOpen(idempotencyKey = crypto.randomUUID()) {
    await this.#sendIntent('REQUEST_SENDER_OPEN', idempotencyKey);
  }

  async confirmLoaded() {
    await this.#sendIntent('LOAD_CONFIRMED', crypto.randomUUID());
  }

  async requestCancel() {
    await this.#sendIntent('REQUEST_CANCEL', crypto.randomUUID());
  }

  /** @param {string} rawCode */
  async redeemCredential(rawCode) {
    if (!this.state.delivery) return false;
    try {
      const projection = await this.#publicInvoke('REDEEM_PICKUP_CREDENTIAL', {
        publicRef: this.state.delivery.publicRef,
        code: rawCode,
        idempotencyKey: crypto.randomUUID()
      });
      const opened = projection?.delivery?.status === 'compartment_open_for_recipient';
      this.#patch({ recipientAttempt: { ...this.state.recipientAttempt, verified: true, phase: opened ? 'open' : 'opening', error: '' }, ...projection });
      return true;
    } catch {
      this.#patch({ recipientAttempt: { ...this.state.recipientAttempt, error: '取件資訊無效或已失效。' } });
      return false;
    }
  }

  async confirmPickup() {
    if (!this.state.delivery) return;
    // 有艙門的車仍然只能由車輛回報取物與關門 —— 伺服器會拒絕這個呼叫，
    // 這裡不自己判斷，讓那道檢查留在唯一有權威的地方。
    const projection = await this.#publicInvoke('CONFIRM_PICKUP', {
      publicRef: this.state.delivery.publicRef,
      idempotencyKey: crypto.randomUUID()
    });
    this.#patch({ recipientAttempt: { ...this.state.recipientAttempt, phase: 'confirmed' }, ...projection });
  }

  /** 產生一組交給收件人的取件碼。明碼只回來這一次，伺服器只留 HMAC digest。 */
  async issuePickupCode() {
    if (!this.state.delivery) return;
    const response = await this.#invoke('ISSUE_PICKUP_CODE', { deliveryId: this.state.delivery.id }, 0);
    const { pickupCode, ...projection } = response ?? {};
    this.#patch({ ...this.#withLocalTelemetryReceipt(projection), pickupCode: pickupCode ?? null, actionError: null });
  }

  /**
   * 用信裡的取件代號換到取件頁。代號不是秘密，但伺服器對「查無此代號」和
   * 「還不能取件」回同一種答案，所以這裡也只會得到一句話。
   * @param {string} rawRef
   */
  async resolvePickupRef(rawRef) {
    const pickupRef = String(rawRef).toUpperCase().replace(/[^A-Z0-9]/g, '');
    const resolved = await this.#publicInvoke('RESOLVE_PICKUP_REF', { pickupRef });
    return resolved?.publicRef ?? null;
  }

  /** @param {string} publicRef */
  async loadPickupContext(publicRef) {
    const projection = await this.#publicInvoke('GET_PICKUP_CONTEXT', { publicRef });
    // 取件頁要知道這台車有沒有艙門才知道該顯示什麼；context 把它放在 pickupContext 裡。
    const hasCompartment = projection?.pickupContext?.hasCompartment;
    // 有電鎖但沒有門感測器時，取件完成由收件人確認；舊的 context 沒有這個欄位，就不帶。
    const hasDoorSensor = projection?.pickupContext?.hasDoorSensor;
    this.#patch({
      ...this.#withLocalTelemetryReceipt(projection),
      vehicle: hasCompartment === undefined ? this.state.vehicle
        : (hasDoorSensor === undefined ? { hasCompartment } : { hasCompartment, hasDoorSensor }),
      actionError: null
    });
  }

  clearError() {
    this.#patch({ actionError: null });
  }

  async beginNewDelivery() {
    if (this.channel && this.supabase) {
      await this.supabase.removeChannel(this.channel);
      this.channel = null;
    }
    if (this.routeValidationChannel && this.supabase) {
      await this.supabase.removeChannel(this.routeValidationChannel);
      this.routeValidationChannel = null;
    }
    this.#stopConnectivityClock();
    this.#stopDeliveryRefreshClock();
    const session = this.state.session;
    // Preserve the public site catalogue loaded at startup across deliveries.
    this.#patch({ ...initialState(), servicePairs: this.state.servicePairs, session, wizardStep: session ? 2 : 1 });
  }

  async loadRouteValidationWorkspace() {
    const client = this.#requireClient();
    this.#patch({ routeValidation: { ...this.state.routeValidation, loading: true } });
    const { data, error } = await client.rpc('get_operator_route_validation_workspace');
    if (error || data?.error) throw new DomainError('RLS_DENIED', '此頁面只開放給已授權的操作人員。');
    this.#patch({ routeValidation: { ...this.state.routeValidation, ...data, loading: false } });
    if (data.activeRun?.routeJob?.id) await this.#subscribeToRouteValidation(data.activeRun.routeJob.id);
  }

  async startRouteValidation(vehicleId, legId, idempotencyKey = crypto.randomUUID()) {
    const client = this.#requireClient();
    const { data, error } = await client.rpc('create_route_validation_job', {
      p_vehicle_id: vehicleId,
      p_leg_id: legId,
      p_idempotency_key: idempotencyKey
    });
    if (error) throw new DomainError('PHYSICAL_CAPABILITY_DISABLED', '實體站點對照或車輛能力尚未完成簽核，不能開始路線驗證。');
    this.#patch({ routeValidation: { ...this.state.routeValidation, activeRun: data } });
    await this.#subscribeToRouteValidation(data.routeJob.id);
  }

  async requestRouteValidationStop(idempotencyKey = crypto.randomUUID()) {
    const runId = this.state.routeValidation.activeRun?.routeJob?.id;
    if (!runId) throw new DomainError('DELIVERY_INVALID_TRANSITION', '目前沒有可停止的路線驗證。');
    const client = this.#requireClient();
    const { data, error } = await client.rpc('request_route_validation_stop', {
      p_route_job_id: runId,
      p_idempotency_key: idempotencyKey
    });
    if (error) throw new DomainError('ROBOT_COMMAND_TIMEOUT', '安全停止要求尚未被控制平面接受。', { retryable: true });
    this.#patch({ routeValidation: { ...this.state.routeValidation, activeRun: data } });
  }

  async #sendIntent(intent, idempotencyKey) {
    if (!this.state.delivery) throw new DomainError('DELIVERY_NOT_FOUND', '找不到目前投遞。');
    const projection = await this.#invoke(intent, { deliveryId: this.state.delivery.id }, this.state.delivery.version, idempotencyKey);
    this.#patch({ ...this.#withLocalTelemetryReceipt(projection), actionError: null });
  }

  async #invoke(intent, payload, expectedVersion, idempotencyKey = crypto.randomUUID()) {
    const client = this.#requireClient();
    const { data, error } = await client.functions.invoke('delivery-intent', {
      body: { schemaVersion: 1, intent, expectedVersion, idempotencyKey, ...payload }
    });
    if (error) {
      throw domainErrorFrom(await edgeErrorEnvelope(error), {
        code: 'DELIVERY_INTENT_FAILED',
        message: '投遞操作未完成，請依 request reference 安全重試。',
        retryable: true
      });
    }
    return data.data;
  }

  async #publicInvoke(intent, payload) {
    const client = this.#requireClient();
    const { data, error } = await client.functions.invoke('pickup', {
      body: { schemaVersion: 1, intent, ...payload }
    });
    // Deliberately generic: the pickup endpoint is unauthenticated and already
    // collapses its own failures into one code so a credential cannot be probed.
    if (error) throw new DomainError('PICKUP_CREDENTIAL_INVALID', '取件資訊無效或已失效。');
    return data.data;
  }

  /** 測試用的入口：帳號切換的後果只有從這條路徑才驗得到。 */
  loadActiveDeliveryForTest() {
    return this.#loadActiveDelivery();
  }

  async #loadActiveDelivery() {
    const projection = await this.#invoke('GET_ACTIVE_DELIVERY', {}, 0);
    if (projection?.delivery) {
      this.#patch({ ...this.#withLocalTelemetryReceipt(projection), wizardStep: 5 });
      await this.#subscribeToDelivery(projection.delivery.id);
      return;
    }
    // 「這個帳號沒有進行中的投遞」也是一個答案。只在有投遞時才更新，等於讓上
    // 一個帳號的投遞留在畫面上給下一個人看。
    await this.#forgetDeliveryState();
  }

  /** 放掉與某一筆投遞有關的一切：頻道、時鐘、畫面上的資料。 */
  async #forgetDeliveryState() {
    const client = this.supabase;
    if (client && this.channel) {
      const channel = this.channel;
      this.channel = null;
      await client.removeChannel(channel);
    }
    if (client && this.routeValidationChannel) {
      const channel = this.routeValidationChannel;
      this.routeValidationChannel = null;
      await client.removeChannel(channel);
    }
    this.#stopConnectivityClock();
    this.#stopDeliveryRefreshClock();
    const fresh = initialState();
    this.#patch({
      delivery: fresh.delivery,
      draft: fresh.draft,
      telemetry: fresh.telemetry,
      commandState: fresh.commandState,
      command: fresh.command,
      vehicle: fresh.vehicle,
      pickupCode: fresh.pickupCode,
      notification: fresh.notification,
      notificationState: fresh.notificationState,
      recipientAttempt: fresh.recipientAttempt,
      routeValidation: fresh.routeValidation
    });
  }

  async #subscribeToDelivery(deliveryId) {
    const client = this.#requireClient();
    if (this.channel) await client.removeChannel(this.channel);
    let subscribedOnce = false;
    this.channel = client.channel(`delivery:${deliveryId}`, { config: { private: true } });
    this.channel.on('broadcast', { event: 'projection' }, ({ payload }) => {
      const currentVersion = this.state.delivery?.version ?? -1;
      const currentProjection = this.state.telemetry?.projectionVersion ?? -1;
      const nextVersion = payload?.delivery?.version ?? -1;
      const nextProjection = payload?.telemetry?.projectionVersion ?? -1;
      if (nextVersion > currentVersion || nextProjection > currentProjection) this.#patch(this.#withLocalTelemetryReceipt(payload));
    });
    await this.channel.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      if (subscribedOnce) void this.refreshActiveDeliverySnapshot();
      subscribedOnce = true;
    });
    this.#startConnectivityClock();
    this.#startDeliveryRefreshClock();
  }

  async #subscribeToRouteValidation(routeJobId) {
    const client = this.#requireClient();
    if (this.routeValidationChannel) await client.removeChannel(this.routeValidationChannel);
    let subscribedOnce = false;
    this.routeValidationChannel = client.channel(`route-validation:${routeJobId}`, { config: { private: true } });
    this.routeValidationChannel.on('broadcast', { event: 'projection' }, ({ payload }) => {
      const currentUpdatedAt = this.state.routeValidation.activeRun?.routeJob?.updatedAt ?? '';
      if ((payload?.routeJob?.updatedAt ?? '') >= currentUpdatedAt) {
        this.#patch({ routeValidation: { ...this.state.routeValidation, activeRun: payload } });
      }
    });
    await this.routeValidationChannel.subscribe((status) => {
      if (status !== 'SUBSCRIBED') return;
      if (subscribedOnce) void this.#refreshRouteValidationSnapshot();
      subscribedOnce = true;
    });
  }

  /** Re-reads the sender's delivery from the server. Public so the recovery path can be tested. */
  async refreshActiveDeliverySnapshot() {
    try {
      const projection = await this.#invoke('GET_ACTIVE_DELIVERY', {}, 0);
      if (!projection?.delivery) {
        // The server has no delivery in flight for this sender, so the one on
        // screen has reached a terminal state. Comparing versions here left the
        // page showing it for ever — nothing is newer than a delivery that no
        // longer exists — and with no way back to the form the reader could not
        // start another one.
        if (this.state.delivery && await this.#confirmNoDelivery()) await this.#settleFinishedDelivery();
        return;
      }
      const currentVersion = this.state.delivery?.version ?? -1;
      const currentProjection = this.state.telemetry?.projectionVersion ?? -1;
      if ((projection.delivery.version ?? -1) > currentVersion || (projection?.telemetry?.projectionVersion ?? -1) > currentProjection) {
        this.#patch(this.#withLocalTelemetryReceipt(projection));
      }
    } catch {
      this.#patch({ actionError: { code: 'REALTIME_RESYNC_FAILED', message: '重新連線後無法取得最新投遞狀態。', retryable: true } });
    }
  }

  async #refreshRouteValidationSnapshot() {
    try {
      const client = this.#requireClient();
      const { data, error } = await client.rpc('get_operator_route_validation_workspace');
      if (error || data?.error) throw error ?? new Error('RLS_DENIED');
      this.#patch({ routeValidation: { ...this.state.routeValidation, ...data } });
    } catch {
      this.#patch({ actionError: { code: 'REALTIME_RESYNC_FAILED', message: '重新連線後無法取得最新路線驗證狀態。', retryable: true } });
    }
  }

  /**
   * One empty read can be a blip; the screen is only cleared when a second read
   * agrees, so a delivery still in flight is never taken away from its sender.
   * A throw here leaves the delivery on screen, which is the safe direction.
   */
  async #confirmNoDelivery() {
    const confirmation = await this.#invoke('GET_ACTIVE_DELIVERY', {}, 0);
    return !confirmation?.delivery;
  }

  /**
   * 投遞結束了。不要把畫面清掉：寄件人還沒看到結果，而收件人的取件頁也是靠這
   * 筆資料才認得自己在看哪一筆 —— 清掉的話那頁會變成「找不到取件資訊」。
   * 改成把最後的狀態抓回來、停掉時鐘，下一步交給人自己按。
   */
  async #settleFinishedDelivery() {
    const deliveryId = this.state.delivery?.id;
    this.#stopConnectivityClock();
    this.#stopDeliveryRefreshClock();
    if (!deliveryId) return;
    try {
      const final = await this.#invoke('GET_DELIVERY', { deliveryId }, 0);
      if (final?.delivery) this.#patch(this.#withLocalTelemetryReceipt(final));
    } catch {
      // 抓不到結局就維持畫面上最後看到的狀態 —— 那仍然比把它清掉好。
    }
  }

  /**
   * Realtime is the fast path, not the only one. When a broadcast is missed the
   * page has no other way to learn its delivery ended, and it strands there.
   */
  #startDeliveryRefreshClock() {
    this.#stopDeliveryRefreshClock();
    this.deliveryRefreshTimer = window.setInterval(() => {
      void this.refreshActiveDeliverySnapshot();
    }, 15_000);
  }

  #stopDeliveryRefreshClock() {
    if (this.deliveryRefreshTimer) window.clearInterval(this.deliveryRefreshTimer);
    this.deliveryRefreshTimer = null;
  }

  #startConnectivityClock() {
    this.#stopConnectivityClock();
    this.connectivityTimer = window.setInterval(() => {
      const receivedAt = this.state.telemetry?.receivedAt;
      if (!receivedAt) return;
      const age = Date.now() - Date.parse(receivedAt);
      const connectivity = age >= 60_000 ? 'offline' : age >= 10_000 ? 'stale' : 'online';
      if (connectivity !== this.state.telemetry.connectivity) {
        this.#patch({ telemetry: { ...this.state.telemetry, connectivity } });
      }
    }, 1_000);
  }

  #stopConnectivityClock() {
    if (this.connectivityTimer) window.clearInterval(this.connectivityTimer);
    this.connectivityTimer = null;
  }
}

export function createRuntimeAdapter() {
  return new ProductionAdapter();
}
