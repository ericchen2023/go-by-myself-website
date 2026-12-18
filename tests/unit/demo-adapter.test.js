import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DemoAdapter } from '../../src/demo/adapter.js';

function configure(adapter, pickupCode = 'LIBRARY', dropoffCode = 'ADMIN') {
  adapter.authenticateGuest();
  adapter.saveDraft({
    pickupCode,
    dropoffCode,
    recipientName: '展示收件人',
    recipientPhone: '0912345678',
    recipientEmail: 'recipient@example.com',
    itemType: 'document',
    note: ''
  });
  adapter.confirmDraft();
}

describe('deterministic demo adapter', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('completes the eight-step sender and recipient journey without external services', async () => {
    const adapter = new DemoAdapter({ storage: null });
    configure(adapter);
    expect(adapter.snapshot().delivery.status).toBe('confirmed');
    adapter.startDispatch('same-key');
    await vi.runAllTimersAsync();
    expect(adapter.snapshot().delivery.status).toBe('arrived_pickup');
    adapter.requestSenderOpen('open-key');
    await vi.runAllTimersAsync();
    expect(adapter.snapshot().delivery.status).toBe('compartment_open_for_sender');
    adapter.confirmLoaded();
    await vi.runAllTimersAsync();
    expect(adapter.snapshot().delivery.status).toBe('awaiting_recipient');
    expect(adapter.snapshot().notification.maskedDestination).toBe('r•••@example.com');
    expect(adapter.redeemCredential('DEMO-4826')).toBe(true);
    await vi.runAllTimersAsync();
    expect(adapter.snapshot().delivery.status).toBe('compartment_open_for_recipient');
    adapter.confirmPickup();
    await vi.runAllTimersAsync();
    expect(adapter.snapshot().delivery.status).toBe('completed');
  });

  it.each([['MAIN_GATE', 'SIDE_GATE'], ['SIDE_GATE', 'MAIN_GATE']])(
    'stays within Huachuang for collection and delivery from %s to %s',
    async (from, to) => {
      const adapter = new DemoAdapter({ storage: null });
      configure(adapter, from, to);
      adapter.startDispatch();
      expect(adapter.snapshot().telemetry).toMatchObject({
        routeFromStopCode: to, routeToStopCode: from, position: { segmentId: 'edge-main-gate-side-gate' }
      });
      await vi.runAllTimersAsync();
      adapter.requestSenderOpen();
      await vi.runAllTimersAsync();
      adapter.confirmLoaded();
      await vi.runAllTimersAsync();
      expect(adapter.snapshot().telemetry).toMatchObject({
        routeFromStopCode: from, routeToStopCode: to,
        position: { segmentId: 'edge-main-gate-side-gate', progress: to === 'MAIN_GATE' ? 0 : 1 }
      });
      expect(adapter.snapshot().notification.state).toBe(adapter.snapshot().notificationState);
      expect(adapter.snapshot().delivery.status).toBe('awaiting_recipient');
    }
  );

  it('restores an older draft without restoring an obsolete catalogue', () => {
    const draft = { pickupCode: 'LIBRARY' };
    sessionStorage.setItem('go-by-myself:demo:v1', JSON.stringify({ mode: 'demo', draft, servicePairs: [] }));
    const adapter = new DemoAdapter({ storage: sessionStorage });
    expect(adapter.snapshot().draft).toEqual(draft);
    expect(adapter.snapshot().servicePairs).toContainEqual({ fromStopCode: 'MAIN_GATE', toStopCode: 'SIDE_GATE' });
  });

  it('deduplicates repeated dispatch idempotency keys', () => {
    const adapter = new DemoAdapter({ storage: null });
    configure(adapter);
    adapter.startDispatch('duplicate-key');
    const version = adapter.snapshot().delivery.version;
    adapter.startDispatch('duplicate-key');
    expect(adapter.snapshot().delivery.version).toBe(version);
  });

  it('never fabricates a marker when robot is offline before dispatch', () => {
    const adapter = new DemoAdapter({ storage: null });
    configure(adapter);
    adapter.setScenario('robot-offline-before-dispatch');
    configure(adapter);
    adapter.startDispatch();
    expect(adapter.snapshot().delivery.status).toBe('confirmed');
    expect(adapter.snapshot().telemetry.position).toBeNull();
    expect(adapter.snapshot().actionError.code).toBe('ROBOT_OFFLINE');
  });

  it('locks a human credential after five invalid attempts', () => {
    const adapter = new DemoAdapter({ storage: null });
    configure(adapter);
    adapter.startDispatch();
    return vi.runAllTimersAsync().then(async () => {
      adapter.requestSenderOpen();
      await vi.runAllTimersAsync();
      adapter.confirmLoaded();
      await vi.runAllTimersAsync();
      for (let attempt = 0; attempt < 5; attempt += 1) expect(adapter.redeemCredential('WRONG')).toBe(false);
      expect(adapter.snapshot().recipientAttempt.phase).toBe('locked');
      expect(adapter.redeemCredential('DEMO 4826')).toBe(false);
    });
  });
});
