import { describe, expect, it } from 'vitest';
import { deliveryStatusCopy, notificationCopy, stepForStatus } from '../../src/domain/presentation.js';

describe('truthful UI projection', () => {
  it('describes a platform without telling people to operate a missing door', () => {
    for (const status of ['arrived_pickup', 'compartment_open_for_sender', 'loaded', 'awaiting_recipient', 'compartment_open_for_recipient', 'picked_up', 'completed']) {
      const { title, detail, eyebrow } = deliveryStatusCopy(status, {}, true);
      expect([title, detail, eyebrow].join('')).not.toMatch(/艙|關門/);
    }
    expect(deliveryStatusCopy('arrived_pickup').title).toContain('開艙');
    expect(deliveryStatusCopy('arrived_pickup', { connectivity: 'offline' }, true).title).toContain('離線');
  });

  it('keeps arrival and recipient pickup in step 7', () => {
    expect(stepForStatus('arrived_dropoff')).toBe(7);
    expect(stepForStatus('awaiting_recipient')).toBe(7);
    expect(stepForStatus('picked_up')).toBe(7);
    expect(stepForStatus('completed')).toBe(8);
  });

  it('does not claim provider delivery at accepted state', () => {
    expect(notificationCopy('accepted')).toBe('通知服務已接受');
    expect(notificationCopy('delivered')).toBe('通知已送達');
    expect(notificationCopy('unconfigured')).toMatch(/未設定/);
  });

  it('uses connectivity as an overlay instead of replacing lifecycle status', () => {
    const copy = deliveryStatusCopy('in_transit', { connectivity: 'offline' });
    expect(copy.title).toMatch(/離線/);
    expect(copy.detail).toMatch(/投遞狀態並未/);
  });

  it('distinguishes degraded positioning from invalid or off-route positioning', () => {
    expect(deliveryStatusCopy('in_transit', { positionQuality: 'degraded' }).title).toMatch(/可能不準/);
    expect(deliveryStatusCopy('in_transit', { positionQuality: 'invalid' }).detail).toMatch(/停止顯示/);
  });
});
