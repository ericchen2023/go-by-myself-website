import { beforeEach, expect, test, vi } from 'vitest';
import { homeScreen } from '../../src/app/home.js';
import { ProductionAdapter } from '../../src/production/adapter.js';

vi.mock('#mode-presentation', async () => import('../../src/production/mode-presentation.js'));

const { Application } = await import('../../src/app/application.js');

function productionAdapter() {
  return {
    snapshot() {
      return { session: null, delivery: null, actionError: null };
    },
    subscribe() {
      return () => {};
    }
  };
}

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  document.body.replaceChildren();
});

test('production shell omits nullable mode UI and never claims simulator behavior', () => {
  const root = document.createElement('div');
  document.body.append(root);
  const app = new Application(root, productionAdapter());

  app.render();

  expect(root.textContent).not.toContain('null');
  expect(root.textContent).toContain('自走車投遞 · 學生專題');
  expect(root.textContent).toContain('整合測試環境使用獨立資料庫與受信任控制服務');
  expect(root.textContent).not.toContain('展示模式使用測試帳號與模擬車輛');
});

test('production home fails closed without showing a legacy email-login fallback', () => {
  const screen = homeScreen({
    homeModeCopy: {
      divider: '或使用專題登入連結',
      cta: '進入整合測試',
      tag: '整合測試',
      intro: '整合測試環境使用獨立資料庫與受信任控制服務；真實車輛功能在現場核准前維持關閉。'
    },
    authTab: 'login',
    recoveryOpen: false,
    authNotice: '',
    error: null,
    googleDisabled: true,
    googleHelp: '此環境尚未完成 Google OAuth 設定，登入功能暫不可用。',
    authAlternative: null,
    recoveryText: '',
    setAuthTab: () => {},
    toggleRecovery: () => {},
    google: () => {},
    dismissError: () => {},
    goToPickup: () => {}
  });

  expect(screen.textContent).not.toContain('展示模式使用測試帳號與模擬車輛');
  expect(screen.textContent).toContain('整合測試環境使用獨立資料庫與受信任控制服務');
  expect(screen.textContent).not.toContain('專題登入連結');
  expect(screen.querySelector('.divider')).toBeNull();
  const googleButton = /** @type {HTMLButtonElement|null} */ (screen.querySelector('button.button--primary'));
  expect(googleButton?.disabled).toBe(true);
  expect(googleButton?.getAttribute('aria-describedby')).toBe('google-auth-help');
});

test('production adapter rejects Google OAuth while the capability is disabled', async () => {
  const adapter = new ProductionAdapter();
  await expect(adapter.signInWithGoogle()).rejects.toMatchObject({ code: 'AUTH_PROVIDER_UNAVAILABLE' });
});

const gates = [
  { fromStopCode: 'MAIN_GATE', toStopCode: 'SIDE_GATE' },
  { fromStopCode: 'SIDE_GATE', toStopCode: 'MAIN_GATE' }
];

test.each(['compartment_open_for_sender', 'awaiting_recipient', 'compartment_open_for_recipient', 'cancelled', 'delivery_failed'])(
  'production sender view omits absent controls, door instructions and demo text for %s',
  (status) => {
    window.history.replaceState({}, '', '/delivery/current');
    const adapter = new ProductionAdapter();
    adapter.state.session = { id: 'sender' };
    adapter.state.vehicle = { hasCompartment: false };
    adapter.state.telemetry.connectivity = 'online';
    adapter.state.delivery = { id: 'delivery', status, pickupCode: 'MAIN_GATE', dropoffCode: 'SIDE_GATE' };
    const root = document.createElement('div');
    new Application(root, adapter).render();
    const view = root.querySelector('.status-primary');
    expect(view.textContent).not.toMatch(/null|undefined|展示|艙門|關門|DEMO 4826/);
    expect(view.querySelector('a[href^="/pickup/"]')).toBeNull();
    if (status === 'awaiting_recipient') expect(view.textContent).toContain('改用人工轉交');
    if (status === 'compartment_open_for_sender') expect(view.textContent).toContain('確認放妥，準備出發');
  }
);

test('production keeps the selected venue through a new page load without using a guest session', () => {
  const adapter = new ProductionAdapter();
  adapter.state.servicePairs = [...gates, { fromStopCode: 'LIBRARY', toStopCode: 'ADMIN' }];
  const root = document.createElement('div');
  document.body.append(root);
  new Application(root, adapter).render();
  /** @type {HTMLButtonElement} */ (root.querySelector('button[data-site-id="huachuang"]')).click();
  expect(root.querySelector('.route-preview').getAttribute('data-site')).toBe('huachuang');
  expect(root.querySelector('.demo-toolbar')).toBeNull();
  expect(adapter.snapshot().session).toBeNull();
  window.history.replaceState({}, '', '/delivery/new');
  adapter.state.session = { id: 'sender' };
  new Application(root, adapter).render();
  expect(root.querySelector('.route-map').getAttribute('data-site')).toBe('huachuang');
  expect(root.querySelector('.site-picker [aria-pressed=true]').getAttribute('data-site-id')).toBe('huachuang');
  expect(root.textContent).not.toContain('DEMO 4826');
});

test('a sole production site overrides a stale preference, including a one-way service', () => {
  window.history.replaceState({}, '', '/delivery/new?site=campus');
  const adapter = new ProductionAdapter();
  adapter.state.session = { id: 'sender' };
  adapter.state.servicePairs = gates.slice(0, 1);
  const root = document.createElement('div');
  const app = new Application(root, adapter);
  app.render();
  expect(root.querySelector('.site-picker')).toBeNull();
  expect(root.querySelector('.route-map')?.getAttribute('data-site')).toBe('huachuang');
  expect(root.querySelector('.map-landmark')).toBeTruthy();
  expect(root.querySelector('input[value="SIDE_GATE"]').matches(':disabled')).toBe(true);
  expect(root.querySelector('input[value="MAIN_GATE"]').matches(':disabled')).toBe(false);
  expect(root.querySelector('input[value="LIBRARY"]')).toBeNull();
});

test('a link cannot offer exhibition bookings if production only offers campus', () => {
  window.history.replaceState({}, '', '/delivery/new?site=huachuang');
  const adapter = new ProductionAdapter();
  adapter.state.session = { id: 'sender' };
  adapter.state.servicePairs = [{ fromStopCode: 'LIBRARY', toStopCode: 'ADMIN' }];
  const root = document.createElement('div');
  new Application(root, adapter).render();
  expect(root.querySelector('.route-map')?.getAttribute('data-site')).toBe('campus');
  expect(root.querySelector('input[value="MAIN_GATE"]')).toBeNull();
  expect(root.querySelector('.demo-toolbar')).toBeNull();
});

test('new delivery and logout reset private fields but retain the public catalogue', async () => {
  const adapter = new ProductionAdapter();
  adapter.state.servicePairs = gates;
  adapter.state.session = { id: 'sender' };
  adapter.saveDraft({ pickupCode: 'MAIN_GATE', recipientName: '測試' });
  await adapter.beginNewDelivery();
  expect(adapter.snapshot()).toMatchObject({
    servicePairs: gates, draft: { pickupCode: '', recipientName: '' }, session: { id: 'sender' }
  });
  adapter.supabase = /** @type {any} */ ({ auth: { signOut: vi.fn() } });
  await adapter.signOut();
  expect(adapter.snapshot()).toMatchObject({ servicePairs: gates, session: null });
});
